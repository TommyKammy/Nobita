import { expect, test } from '@playwright/test';
import { openFixture, selectRange } from './helpers';

test('detached element reflects pending document, reconnect and placeholder resets', async ({ page }) => {
  await openFixture(page);
  expect(await page.evaluate(async () => {
    const host = document.createElement('nobita-editor') as typeof window.__host;
    host.value = window.__host.value;
    const pending = [host.doc?.id, JSON.parse(host.getJSON()).id, host.getMarkdown().includes('Alpha')];
    host.setAttribute('placeholder', '');
    document.body.append(host);
    const empty = host.editor!.placeholder;
    host.removeAttribute('placeholder');
    const reset = host.editor!.placeholder;
    host.remove();
    await Promise.resolve();
    host.doc = { ...window.__host.doc!, id: 'next', title: 'New' };
    const next = JSON.parse(host.value).title;
    document.body.append(host);
    return { pending, empty, reset, next, id: host.editor!.doc.id };
  })).toEqual({ pending: ['browser-fixture', 'browser-fixture', true], empty: '',
    reset: "Type '/' for commands", next: 'New', id: 'next' });
});

test('selection retains valid offscreen children and drops deleted or unknown ids', async ({ page }) => {
  await openFixture(page);
  const selected = await page.evaluate(() => {
    window.__benchSetSize(1000);
    const editor = window.__editor!;
    const blocks = editor.doc.blocks.slice();
    blocks[900] = { ...blocks[900]!, children: [{ ...blocks[0]!, id: 'nested' }] };
    editor.setDoc({ ...editor.doc, blocks });
    editor.selectBlocks(['unknown', 'nested', 'bench-100', 'bench-0', 'bench-0']);
    editor.store.update(doc => ({ ...doc, blocks: doc.blocks.filter(b => b.id !== 'bench-100') }));
    return editor.getSelectedBlockIds();
  });
  expect(selected).toEqual(['bench-0', 'nested']);
});

test('print media exit restores virtualization without afterprint', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => window.__benchSetSize(500));
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.nb-text')).toHaveCount(500);
  await page.emulateMedia({ media: 'screen' });
  await expect.poll(() => page.locator('.nb-text').count()).toBeLessThan(150);
});

test('temporary reveal survives parent formatting but not a replacement document', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    const editor = window.__editor!;
    const [a, b] = editor.doc.blocks;
    editor.setDoc({ ...editor.doc, blocks: [{ ...a!, props: { collapsed: true }, children: [b!] }] });
    editor.scrollToBlock('b2');
    editor.store.update(doc => ({ ...doc, blocks: doc.blocks.map(b => ({
      ...b, props: { ...b.props, align: 'center' as const },
    })) }));
  });
  const child = page.locator('[data-block-id="b2"] .nb-text');
  await expect(child).toBeVisible();
  await page.evaluate(() => window.__editor!.setDoc(window.__editor!.getJSON()));
  await expect(child).toBeHidden();
});

test('custom renderers receive cleanup on failure, replacement, eviction and destruction', async ({ page }) => {
  await openFixture(page);
  const result = await page.evaluate(async () => {
    window.__benchSetSize(1000);
    const editor = window.__editor!;
    const signals: AbortSignal[] = [];
    const blocks = editor.doc.blocks.slice();
    blocks[0] = { ...blocks[0]!, type: 'custom:widget' };
    editor.setDoc({ ...editor.doc, blocks });
    editor.registerCustomBlock('custom:widget', (_, __, signal) => {
      signals.push(signal);
      throw new Error('bad widget');
    });
    editor.registerCustomBlock('custom:widget', (_, __, signal) => {
      signals.push(signal);
      return 'Widget';
    });
    editor.setReadonly(true);
    const prior = signals.map(s => s.aborted);
    editor.scrollToBlock('bench-999');
    for (let frame = 0; frame < 30 && editor.root.querySelector('.nb-custom'); frame++)
      await new Promise(requestAnimationFrame);
    const evicted = signals.every(s => s.aborted);
    editor.scrollToBlock('bench-0');
    const remounted = !signals.at(-1)!.aborted;
    editor.destroy();
    return { prior, evicted, remounted, destroyed: signals.every(s => s.aborted) };
  });
  expect(result).toEqual({ prior: [true, true, false], evicted: true, remounted: true, destroyed: true });
});

test('page-qualified relations use the host even when database or page IDs coincide', async ({ page }) => {
  await openFixture(page);
  expect(await page.evaluate(() => {
    const host = window.__host;
    host.doc = JSON.stringify({ id: 'here', blocks: [{ id: 'db', type: 'database',
      props: { database: { variant: 'database', title: 'local', columns: [{ id: 'c', type: 'text', name: 'Text' }],
        rows: [{ id: 'row', cells: {} }] } } }] });
    const editor = host.editor!;
    const local = editor.resolveDatabase('db')!;
    const calls: string[] = [];
    host.resolveDatabase = (id, pageId) => {
      calls.push(id + '/' + pageId);
      return { ...local, title: pageId! };
    };
    return [editor.resolveDatabase('db')?.title, editor.resolveDatabase('db', 'here')?.title,
      editor.resolveDatabase('db', 'other')?.title, calls];
  })).toEqual(['local', 'here', 'other', ['db/here', 'db/other']]);
});

test('demo ignores composing shortcuts and respects the editor text selection', async ({ page }) => {
  await page.goto('/demo.html');
  const text = page.locator('.nb-text').first();
  await text.click();
  const search = page.getByPlaceholder('Search pages…');
  await text.dispatchEvent('keydown', { key: 'k', ctrlKey: true, isComposing: true, composed: true });
  await expect(search).toHaveCount(0);
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Control+k');
  await expect(search).toHaveCount(0);
  await page.keyboard.press('Escape');
  await text.click();
  await page.keyboard.press('Control+k');
  await expect(search).toBeVisible();
});
test('deleting across a parent and child preserves trailing descendants and undo', async ({ page }) => {
  await openFixture(page);
  const original = await page.evaluate(() => {
    const editor = window.__editor!;
    const [a, b, c] = editor.doc.blocks;
    editor.setDoc({ ...editor.doc, blocks: [{ ...a!, children: [{ ...b!, children: [c!] }] }] });
    return editor.getJSON();
  });
  await selectRange(page, 'b1', 2, 'b2', 2);
  await page.keyboard.press('Backspace');
  expect(await page.evaluate(() => window.__editor!.doc.blocks)).toMatchObject([
    { id: 'b1', text: [{ text: 'Alta' }], children: [{ id: 'b3' }] },
  ]);
  await page.evaluate(() => window.__editor!.undo());
  expect(await page.evaluate(() => window.__editor!.getJSON())).toBe(original);
});
