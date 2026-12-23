import { expect, test, type Page } from '@playwright/test';
import { focusBlock, getDoc, openFixture, selectRange } from './helpers';

test.beforeEach(async ({ page }) => openFixture(page));

async function load(page: Page, blocks: unknown[]) {
  await page.evaluate(json => {
    window.__editor!.setDoc(json);
    window.__changes = [];
  }, JSON.stringify({ id: 'doc', version: 1, title: '', blocks }));
}

async function texts(page: Page) {
  return (await getDoc(page)).blocks.map(block => block.text);
}

const paragraphs = [
  { id: 'a', type: 'paragraph', text: [{ text: 'Hello' }] },
  { id: 'b', type: 'paragraph', text: [{ text: 'World' }] },
];

test('link dismissal leaves the document and history intact, explicit removal is undoable', async ({ page }) => {
  const link = 'https://example.com';
  await load(page, [{ id: 'a', type: 'paragraph', text: [{ text: 'link', marks: { link } }] }]);
  for (const action of ['outside', 'escape', 'remove']) {
    await selectRange(page, 'a', 0, 'a', 4);
    await page.keyboard.press('Control+k');
    const input = page.locator('.nb-link-input');
    await expect(input).toHaveValue(link);
    await input.fill('');
    if (action === 'outside') await page.mouse.click(3, 3);
    else if (action === 'escape') await page.keyboard.press('Escape');
    else await page.locator('.nb-link-apply').click();
    await expect(input).toHaveCount(0);
    if (action === 'remove') {
      expect((await getDoc(page)).blocks[0]!.runs[0]!.marks?.link).toBeUndefined();
      await page.evaluate(() => window.__editor!.undo());
    } else {
      expect(await page.evaluate(() => [window.__changes.length, window.__editor!.store.canUndo])).toEqual([0, false]);
    }
    expect((await getDoc(page)).blocks[0]!.runs[0]!.marks?.link).toBe(link);
  }
});

test('Escape restores a cross-block link selection and apply edits it once', async ({ page }) => {
  await load(page, paragraphs);
  await selectRange(page, 'a', 2, 'b', 3);
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__editor!.getSelection())).toEqual({
    anchor: { blockId: 'a', offset: 2 }, focus: { blockId: 'b', offset: 3 },
  });
  await page.keyboard.press('Control+k');
  const link = 'https://example.com/docs';
  await page.locator('.nb-link-input').fill(link);
  await page.keyboard.press('Enter');
  const [a, b] = (await getDoc(page)).blocks;
  expect(a!.runs[1]).toMatchObject({ text: 'llo', marks: { link } });
  expect(b!.runs[0]).toMatchObject({ text: 'Wor', marks: { link } });
  await page.evaluate(() => window.__editor!.undo());
  expect((await getDoc(page)).blocks.map(block => block.runs)).toEqual(paragraphs.map(block => block.text));
});

test('readonly tail and focus after a terminal block never append a paragraph', async ({ page }) => {
  await load(page, [{ id: 'end', type: 'divider' }]);
  await page.evaluate(() => window.__host.setReadonly(true));
  await page.locator('.nb-tail').click();
  await page.evaluate(() => window.__editor!.focusAfterBlock('end'));
  expect(await page.evaluate(() => [
    window.__editor!.doc.blocks.length, window.__changes.length, window.__editor!.store.canUndo,
  ])).toEqual([1, 0, false]);
  await page.evaluate(() => window.__host.setReadonly(false));
  await page.locator('.nb-tail').click();
  expect(await texts(page)).toHaveLength(2);
});

test('code keeps markdown literal and pastes multiline text as one edit', async ({ page }) => {
  const code = { id: 'a', type: 'code', props: { language: 'python' } };
  await load(page, [code]);
  await focusBlock(page, 'a');
  await page.keyboard.type('# **text** ');
  expect((await getDoc(page)).blocks[0]).toMatchObject({ ...code, runs: [{ text: '# **text** ' }] });
  await load(page, [{ ...code, text: [{ text: 'ab' }] }]);
  await focusBlock(page, 'a', 1);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'one\r\ntwo\n');
    data.setData('text/html', '<b>ignored</b>');
    window.__editor!.root.activeElement!.dispatchEvent(new ClipboardEvent('paste', {
      clipboardData: data, bubbles: true, cancelable: true,
    }));
  });
  expect((await getDoc(page)).blocks).toMatchObject([{ ...code, text: 'aone\ntwo\nb' }]);
  await page.evaluate(() => window.__editor!.undo());
  expect(await texts(page)).toEqual(['ab']);
});

test('HTML-only paste replaces selected code without splitting its block', async ({ page }) => {
  await load(page, [{ id: 'a', type: 'code', text: [{ text: 'aXb' }] }]);
  await selectRange(page, 'a', 1, 'a', 2);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/html', '<p>one</p><p><b>two</b></p>');
    window.__editor!.root.activeElement!.dispatchEvent(new ClipboardEvent('paste', {
      clipboardData: data, bubbles: true, cancelable: true,
    }));
  });
  expect(await texts(page)).toEqual(['aone\ntwob']);
  await page.evaluate(() => window.__editor!.undo());
  expect(await texts(page)).toEqual(['aXb']);
});

test('Backspace and Delete remove entire graphemes without splitting UTF-16', async ({ page }) => {
  for (const glyph of ['😀', '👨‍👩‍👧', 'か\u3099', '👍🏾']) {
    await load(page, [{ id: 'a', type: 'paragraph', text: [{ text: 'X' + glyph + 'Y' }] }]);
    await focusBlock(page, 'a', 1 + glyph.length);
    await page.keyboard.press('Backspace');
    expect(await texts(page)).toEqual(['XY']);
    await page.evaluate(() => window.__editor!.undo());
    await focusBlock(page, 'a', 1);
    await page.keyboard.press('Delete');
    expect(await texts(page)).toEqual(['XY']);
  }
});

test('Enter replaces either direction of a selection in one history entry', async ({ page }) => {
  for (const [from, to] of [['a', 'b'], ['b', 'a'], ['a', 'a']] as const) {
    await load(page, paragraphs);
    const backwards = from === 'b';
    await selectRange(page, from, backwards ? 3 : 2, to, backwards ? 2 : 3);
    await page.keyboard.press('Enter');
    expect(await texts(page)).toEqual(from === to ? ['He', 'lo', 'World'] : ['He', 'ld']);
    expect(await page.evaluate(() => window.__changes.length)).toBe(1);
    await page.evaluate(() => window.__editor!.undo());
    expect(await texts(page)).toEqual(['Hello', 'World']);
  }
});

for (const cancel of [false, true]) {
  test('cross-block IME ' + (cancel ? 'cancellation restores the range' : 'confirmation survives save and undo'), async ({ page }) => {
    await load(page, paragraphs);
    await selectRange(page, 'a', 2, 'b', 3);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'あ', selectionStart: 1, selectionEnd: 1 });
    if (cancel) await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
    else await cdp.send('Input.insertText', { text: '安' });
    const expected = cancel ? ['Hello', 'World'] : ['He安ld'];
    expect(await texts(page)).toEqual(expected);
    expect(await page.locator('.nb-text').allTextContents()).toEqual(expected);
    expect(await page.evaluate(() => window.__changes.length)).toBe(cancel ? 0 : 1);
    if (cancel) {
      expect(await page.evaluate(() => window.__editor!.getSelection())).toEqual({
        anchor: { blockId: 'a', offset: 2 }, focus: { blockId: 'b', offset: 3 },
      });
    } else {
      await page.evaluate(() => window.__editor!.undo());
      expect(await texts(page)).toEqual(['Hello', 'World']);
      await page.evaluate(() => window.__editor!.redo());
      await page.evaluate(() => { window.__host.value = window.__host.value; });
      expect(await texts(page)).toEqual(expected);
    }
  });
}

test('a backward IME replacement reaches the other peer only on confirmation and undoes once', async ({ page }) => {
  await page.evaluate(async () => {
    const path = '/peers.ts';
    await (await import(path)).setupPeers();
    window.__editor!.store.update(doc => ({
      ...doc, blocks: [
        { ...doc.blocks[0]!, text: [{ text: 'Hello' }] },
        { ...doc.blocks[0]!, id: 'end', text: [{ text: 'World' }] },
      ],
    }));
  });
  const peer = page.locator('#peer .nb-text');
  await selectRange(page, 'end', 3, 'p', 2);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'あ', selectionStart: 1, selectionEnd: 1 });
  await expect(peer).toHaveText(['Hello', 'World']);
  await cdp.send('Input.insertText', { text: '安' });
  expect(await texts(page)).toEqual(['He安ld']);
  await expect(peer).toHaveText(['He安ld']);
  await page.evaluate(() => window.__editor!.undo());
  expect(await texts(page)).toEqual(['Hello', 'World']);
  await expect(peer).toHaveText(['Hello', 'World']);
});

test('HTML export preserves the attribute value and children exactly once', async ({ page }) => {
  const id = 'A "note" & <B>';
  await load(page, [{ id, type: 'heading', children: [paragraphs[1]] }]);
  expect(await page.evaluate(() => {
    const html = new DOMParser().parseFromString(window.__editor!.getHTML(), 'text/html');
    return [...html.querySelectorAll<HTMLElement>('[data-block-id]')].map(el => el.dataset.blockId);
  })).toEqual([id, 'b']);
});

const paragraph = (id: string, children: unknown[] = []) => ({
  id, type: 'paragraph', text: [{ text: id }], children,
});

test('partial deletion joins text and keeps trailing subtrees from each depth in order', async ({ page }) => {
  const inner = paragraph('inner');
  const middle = paragraph('middle');
  const outer = paragraph('outer');
  await load(page, [
    paragraph('start', [paragraph('parent', [paragraph('end', [inner]), middle]), outer]),
  ]);
  await selectRange(page, 'start', 2, 'end', 1);
  await page.keyboard.press('Backspace');
  expect(await page.evaluate(() => window.__editor!.doc.blocks)).toMatchObject([
    { id: 'start', text: [{ text: 'stnd' }], children: [inner, middle, outer] },
  ]);
});

for (const action of ['paste', 'type', 'Backspace']) {
  for (const nestedStart of [false, true]) {
    const scenario = nestedStart ? 'keeps grandchildren before siblings' : 'retains children of a removed parent';
    test(`${action} across nested blocks ${scenario}`, async ({ page }) => {
      const g = paragraph('g');
      const c2 = paragraph('c2', [paragraph('note')]);
      const z = paragraph('z');
      await load(page, nestedStart
        ? [paragraph('a', [paragraph('c1', [g]), c2]), z]
        : [paragraph('a'), paragraph('b', [paragraph('c1'), c2]), z]);
      const blocks = () => page.evaluate(() => window.__editor!.doc.blocks);
      const original = await blocks();
      await selectRange(page, 'a', 0, 'c1', 2);
      if (action === 'paste') {
        await page.evaluate(() => {
          const data = new DataTransfer();
          data.setData('text/plain', 'X');
          window.__editor!.root.activeElement!.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: data, bubbles: true, cancelable: true,
          }));
        });
      } else if (action === 'type') await page.keyboard.type('X');
      else await page.keyboard.press('Backspace');

      expect(await blocks()).toMatchObject([
        { id: 'a', children: nestedStart ? [g, c2] : [c2] }, z,
      ]);
      expect(await texts(page)).toEqual([action === 'Backspace' ? '' : 'X', 'z']);
      await page.evaluate(() => window.__editor!.undo());
      expect(await blocks()).toEqual(original);
    });
  }
}
