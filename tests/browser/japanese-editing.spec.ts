import { expect, test, type Page } from '@playwright/test';
import { focusBlock, openFixture, selectRange } from './helpers';

async function setup(page: Page, shared: boolean) {
  await openFixture(page);
  await page.evaluate(async shared => {
    if (shared) {
      const path = '/peers.ts';
      await (await import(path)).setupPeers();
    }
    const editor = window.__editor!;
    editor.store.update(doc => ({
      ...doc, title: 'AB',
      blocks: [{ ...doc.blocks[0]!, id: 'p', text: [{ text: 'AXYB' }] }],
    }));
    window.__changes = [];
  }, shared);
  const cdp = await page.context().newCDPSession(page);
  return {
    start: () => cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }),
    confirm: (text = '日') => cdp.send('Input.insertText', { text }),
    cancel: () => cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 }),
  };
}

async function peerEdit(page: Page, title?: string) {
  await page.evaluate(title => {
    const peer = (document.querySelector('#peer') as typeof window.__host).editor!;
    peer.store.update(doc => ({
      ...doc, title: title ?? doc.title,
      blocks: [{ ...doc.blocks[0]!, text: [{ text: 'ZAXYB' }] }],
    }));
  }, title);
}

async function checkBody(page: Page, value: string, shared: boolean) {
  const expected = shared ? [value, value] : [value];
  await expect(page.locator('.nb-text')).toHaveText(expected);
  expect(await page.locator('nobita-editor').evaluateAll(hosts => hosts.map(host =>
    JSON.parse((host as typeof window.__host).value).blocks[0].text.map((r: { text: string }) => r.text).join('')
  ))).toEqual(expected);
}

async function titleRange(page: Page, end: number) {
  const title = page.locator('#editor .nb-title');
  await title.focus();
  await title.evaluate((el, end) => {
    const root = el.getRootNode() as ShadowRoot & { getSelection(): Selection };
    root.getSelection().setBaseAndExtent(el.firstChild!, 1, el.firstChild!, end);
  }, end);
  return title;
}

async function setupCell(page: Page, kind: 'table' | 'database', shared: boolean, anchor = 1, focus = 3) {
  const ime = await setup(page, shared);
  await page.evaluate(kind => {
    window.__editor!.store.update(doc => ({
      ...doc,
      blocks: [{
        id: 'grid', type: kind, text: [], children: [],
        props: { [kind]: {
          ...(kind === 'database' && { variant: kind }),
          columns: [{ id: 'c', name: 'Col', type: 'text' }],
          rows: [{ id: 'r', cells: { c: { text: 'AXYB' } } }],
        } },
      }],
    }));
    window.__changes = [];
  }, kind);
  const selector = kind === 'table' ? '.nb-table-cell' : '.nb-db-rich-text';
  const cell = page.locator('#editor ' + selector).first();
  await cell.click();
  await cell.evaluate((el, { anchor, focus }) => {
    const n = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const root = el.getRootNode() as ShadowRoot & { getSelection(): Selection };
    root.getSelection().setBaseAndExtent(n, anchor, n, focus);
  }, { anchor, focus });
  const check = async (text: string) => {
    const expected = shared ? [text, text] : [text];
    await expect(page.locator(selector)).toHaveText(expected);
    expect(await page.locator('nobita-editor').evaluateAll((hosts, kind) => hosts.map(host =>
      JSON.parse((host as typeof window.__host).value).blocks[0].props[kind].rows[0].cells.c.text
    ), kind)).toEqual(expected);
  };
  return { ime, cell, check };
}

test.describe('Japanese composition', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Uses the Chromium IME protocol');
  for (const shared of [false, true]) {
    const mode = shared ? 'Yjs' : 'local';
    test(mode + ' confirms Japanese bold and undoes to literal text', async ({ page }) => {
      const ime = await setup(page, shared);
      await selectRange(page, 'p', 0, 'p', 4);
      await page.keyboard.type('ここは**太字**');
      await ime.start();
      await expect(page.locator('.nb-m-bold')).toHaveCount(0);
      await ime.confirm('です');
      await checkBody(page, 'ここは太字です', shared);
      await expect(page.locator('.nb-m-bold')).toHaveText(shared ? ['太字', '太字'] : ['太字']);
      await page.keyboard.press('Control+z');
      await checkBody(page, 'ここは**太字**です', shared);
    });
    for (const kind of ['table', 'database'] as const) {
      test(mode + ' restores a selected ' + kind + ' cell on cancellation', async ({ page }) => {
        const { ime, cell, check } = await setupCell(page, kind, shared);
        await ime.start();
        await expect(cell).toHaveText('AにB');
        await ime.cancel();
        await check('AXYB');
        expect(await page.evaluate(() => window.__changes.length)).toBe(0);
        await page.keyboard.type('q');
        await check('AqB');
      });
    }

    test(mode + ' cancellation restores a backwards range, the model and the next edit', async ({ page }) => {
      const ime = await setup(page, shared);
      await selectRange(page, 'p', 3, 'p', 1);
      await ime.start();
      await expect(page.locator('#editor .nb-text')).toHaveText('AにB');
      await ime.cancel();
      await checkBody(page, 'AXYB', shared);
      expect(await page.evaluate(() => window.__changes.length)).toBe(0);
      expect(await page.evaluate(() => window.__editor!.getSelection())).toEqual({
        anchor: { blockId: 'p', offset: 3 }, focus: { blockId: 'p', offset: 1 },
      });
      await page.keyboard.type('x');
      await checkBody(page, 'AxB', shared);
      await page.evaluate(() => window.__editor!.undo());
      await checkBody(page, 'AXYB', shared);
    });

    test(mode + ' applies pending bold and explicit unbold to confirmed text', async ({ page }) => {
      const ime = await setup(page, shared);
      await focusBlock(page, 'p', 4);
      const runs = () => page.locator('nobita-editor').evaluateAll(hosts => hosts.map(host =>
        (host as typeof window.__host).doc!.blocks[0]!.text));
      for (const offset of [4, 5]) {
        await page.keyboard.press('Control+b');
        await ime.start();
        await expect(page.locator('#editor .nb-text')).toContainText('に');
        await ime.confirm();
        const expected = [{ text: 'AXYB' }, { text: '日', marks: { bold: true } }, ...(offset === 5 ? [{ text: '日' }] : [])];
        expect(await runs()).toEqual(shared ? [expected, expected] : [expected]);
        expect(await page.evaluate(() => window.__editor!.getSelection()?.focus.offset)).toBe(offset + 1);
      }
      await page.evaluate(() => window.__editor!.undo());
      await checkBody(page, 'AXYB日', shared);
      await page.evaluate(() => window.__editor!.redo());
      await checkBody(page, 'AXYB日日', shared);
    });

    test(mode + ' cancellation clears pending marks without inserting text', async ({ page }) => {
      const ime = await setup(page, shared);
      await focusBlock(page, 'p', 2);
      await page.keyboard.press('Control+b');
      await ime.start();
      await ime.cancel();
      await page.keyboard.type('z');
      await checkBody(page, 'AXzYB', shared);
      expect(await page.evaluate(() => window.__editor!.doc.blocks[0]!.text)).toEqual([{ text: 'AXzYB' }]);
    });
  }

  for (const kind of ['table', 'database'] as const) {
    for (const scenario of [
      { name: 'prefix', anchor: 1, focus: 3, edits: ['ZAXYB'], selected: 'XY', next: 'ZAqB' },
      { name: 'prefix and deletion', anchor: 3, focus: 1, edits: ['ZAXYB', 'ZAXB'], selected: 'X', next: 'ZAqB' },
      { name: 'caret', anchor: 1, focus: 1, edits: ['ZAXYB'], selected: '', next: 'ZAqXYB' },
    ]) {
      test(`Yjs remaps cancelled ${kind} selection after peer ${scenario.name}`, async ({ page }) => {
        const { anchor, focus, edits, selected, next } = scenario;
        const { ime, cell, check } = await setupCell(page, kind, true, anchor, focus);
        await ime.start();
        const draft = anchor === focus ? 'AにXYB' : 'AにB';
        await expect(cell).toHaveText(draft);
        for (const text of edits) {
          await page.evaluate(({ kind, text }) => {
            const peer = (document.querySelector('#peer') as typeof window.__host).editor!;
            peer.store.update(doc => {
              const copy = structuredClone(doc);
              copy.blocks[0]!.props[kind]!.rows[0]!.cells.c = { text };
              return copy;
            });
          }, { kind, text });
          await expect(cell).toHaveText(draft);
        }
        await ime.cancel();
        await check(edits.at(-1)!);
        expect(await cell.evaluate(el => {
          const root = el.getRootNode() as ShadowRoot & { getSelection(): Selection };
          const selection = root.getSelection();
          return [selection.toString(), selection.anchorOffset > selection.focusOffset];
        })).toEqual([selected, anchor > focus]);
        await page.keyboard.type('q');
        await check(next);
      });
    }
  }

  test('Yjs cancellation restores the original selection over a remote prefix', async ({ page }) => {
    const ime = await setup(page, true);
    await selectRange(page, 'p', 1, 'p', 3);
    await ime.start();
    await peerEdit(page);
    await ime.cancel();
    await checkBody(page, 'ZAXYB', true);
    await page.keyboard.type('x');
    await checkBody(page, 'ZAxB', true);
  });

  for (const end of [1, 2]) {
    test('title composition survives a peer body edit with selection end ' + end, async ({ page }) => {
      const ime = await setup(page, true);
      const title = await titleRange(page, end);
      const expected = end === 1 ? 'A日B' : 'A日';
      await ime.start();
      await peerEdit(page);
      await expect(title).toHaveText(end === 1 ? 'AにB' : 'Aに');
      await expect(page.locator('#peer .nb-title')).toHaveText('AB');
      await ime.confirm();
      await expect(page.locator('.nb-title')).toHaveText([expected, expected]);
      expect(await page.evaluate(() => window.__changes.filter(c => c.source === 'title').map(c => c.doc.title))).toEqual([expected]);
      await page.evaluate(() => window.__editor!.undo());
      await expect(page.locator('.nb-title')).toHaveText(['AB', 'AB']);
      await checkBody(page, 'ZAXYB', true);
      await page.evaluate(() => window.__editor!.redo());
      await expect(page.locator('.nb-title')).toHaveText([expected, expected]);
    });
  }

  test('title cancellation restores the selection without notifying the document', async ({ page }) => {
    const ime = await setup(page, false);
    const title = await titleRange(page, 2);
    await ime.start();
    await expect(title).toHaveText('Aに');
    await ime.cancel();
    await expect(title).toHaveText('AB');
    expect(await page.evaluate(() => window.__changes.length)).toBe(0);
    await page.keyboard.type('x');
    await expect(title).toHaveText('Ax');
  });

  test('a peer replacement overlapping a title selection keeps both edits', async ({ page }) => {
    const ime = await setup(page, true);
    await titleRange(page, 2);
    await ime.start();
    await peerEdit(page, '別の題');
    await ime.confirm();
    await expect(page.locator('.nb-title')).toHaveText(['別の題日', '別の題日']);
    await page.evaluate(() => window.__editor!.undo());
    await expect(page.locator('.nb-title')).toHaveText(['別の題', '別の題']);
  });

  for (const cancel of [false, true]) {
    test('concurrent title edit is retained on ' + (cancel ? 'cancel' : 'confirm'), async ({ page }) => {
      const ime = await setup(page, true);
      const title = await titleRange(page, 1);
      await ime.start();
      await peerEdit(page, 'ZAB');
      await expect(title).toHaveText('AにB');
      if (cancel) await ime.cancel();
      else await ime.confirm();
      const expected = cancel ? 'ZAB' : 'ZA日B';
      await expect(page.locator('.nb-title')).toHaveText([expected, expected]);
      expect(await page.evaluate(() => window.__editor!.doc.title)).toBe(expected);
      expect(await page.evaluate(() => window.__changes.filter(c => c.source === 'title').length)).toBe(cancel ? 0 : 1);
    });
  }
});

test('Escape returns to the DB tab, outside clicks keep their own focus', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    window.__editor!.setDoc(JSON.stringify({ id: 'note', blocks: [{ id: 'd', type: 'database', props: { database: {
      variant: 'database', columns: [{ id: 'c', name: 'Name', type: 'text' }], rows: [{ id: 'r', cells: {} }],
      views: [{ id: 'v', type: 'table', name: 'First' }, { id: 'other', type: 'table', name: 'Next' }],
    } } }] }));
    document.body.prepend(document.createElement('input'));
  });
  const tab = page.getByRole('tab', { name: 'First' });
  await tab.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.nb-db-view-name')).toBeFocused();
  await page.locator('.nb-db-view-name').dispatchEvent('keydown', { key: 'Escape', isComposing: true });
  await expect(page.locator('.nb-db-view-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nb-db-popover')).toHaveCount(0);
  await expect(tab).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('body > input').click();
  await expect(page.locator('body > input')).toBeFocused();
  await expect(page.locator('.nb-db-popover')).toHaveCount(0);
  await expect(page.locator('[role=tablist] .nb-db-viewadd')).toHaveCount(0);
});
