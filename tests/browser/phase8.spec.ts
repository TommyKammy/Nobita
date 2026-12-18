import { expect, test } from '@playwright/test';
import { openFixture } from './helpers';

test('stale cleanup cannot remove a later registration of the same renderer', async ({ page }) => {
  await openFixture(page);
  const result = await page.evaluate(() => {
    const editor = window.__editor!;
    const type = 'custom:counter';
    editor.setDoc({ ...editor.doc, blocks: [{ ...editor.doc.blocks[0]!, type }] });
    const signals: AbortSignal[] = [];
    const render = (_block: unknown, _readonly: boolean, signal: AbortSignal) => {
      signals.push(signal);
      return 'Render ' + signals.length;
    };
    const stale = editor.registerCustomBlock(type, render);
    const remove = editor.registerCustomBlock(type, render);
    stale();
    const current = editor.root.querySelector('.nb-custom')!.textContent;
    const before = signals.map(s => s.aborted);
    remove();
    remove();
    return { current, before, after: signals.map(s => s.aborted) };
  });
  expect(result).toEqual({ current: 'Render 2', before: [true, false], after: [true, true] });
  await expect(page.locator('.nb-custom')).toHaveText('custom:counter');
});

test('uninstalling the outline keeps a host replacement mounted', async ({ page }) => {
  await page.goto('/toc.html');
  await page.evaluate(() => {
    const editor = window.__editor!;
    const type = 'custom:table-of-contents';
    editor.setDoc({ ...editor.doc, blocks: [{ ...editor.doc.blocks[0]!, type }] });
    editor.registerCustomBlock(type, () => 'My outline');
    document.dispatchEvent(new Event('unregister-toc'));
  });
  await expect(page.locator('.nb-custom')).toHaveText('My outline');
});

for (const change of ['readonly', 'replace']) {
  test('cancels a captured block drag on ' + change, async ({ page }) => {
    await openFixture(page);
    const handle = page.locator('[data-block-id="b1"] .nb-drag');
    await handle.hover();
    const row = await page.locator('[data-block-id="b3"] .nb-row').boundingBox();
    await page.mouse.down();
    await page.mouse.move(row!.x + 12, row!.y + row!.height - 3, { steps: 6 });
    await expect(page.locator('.nb-drop-line')).toBeVisible();
    await page.evaluate(change => {
      const editor = window.__editor!;
      if (change === 'readonly') editor.setReadonly(true);
      else editor.setDoc({ ...editor.doc, id: 'next' });
    }, change);
    await expect(page.locator('.nb-drop-line, .nb-dragging')).toHaveCount(0);
    await page.mouse.up();
    expect(await page.evaluate(() => window.__editor!.doc.blocks.map(b => b.id))).toEqual(['b1', 'b2', 'b3']);
  });
}

test('group search and readonly expansion are invalidated independently of saved views', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    const host = window.__host;
    host.setReadonly(true);
    const doc = host.doc!;
    host.doc = { ...doc, blocks: [{ ...doc.blocks[0]!, type: 'database', props: { database: {
      variant: 'database',
      columns: [{ id: 'name', name: 'Name', type: 'text' }, { id: 'status', name: 'Status', type: 'select' }],
      views: [{ id: 'v', type: 'table', name: 'Grouped', groupBy: 'status',
        groupProperties: [{ key: 'Done', collapsed: true }] }],
      rows: ['Alpha', 'Beta'].map(text => ({ id: text, cells: { name: { text }, status: { text: 'Done' } } })),
    } } }] };
    window.__changes = [];
  });
  const group = page.locator('.nb-db-group[data-group="Done"]');
  const rows = group.locator('tbody tr[data-row-id]');
  await expect(group).toBeVisible();
  await expect(rows).toHaveCount(0);
  await group.locator('.nb-db-group-toggle').click();
  await expect(rows).toHaveCount(2);
  await page.locator('.nb-db-search-toggle').click();
  await page.locator('.nb-db-search').fill('Alpha');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Alpha');
  await page.locator('.nb-db-search').fill('');
  await expect(rows).toHaveCount(2);
  await page.evaluate(() => window.__host.setReadonly(false));
  await expect(rows).toHaveCount(0);
  expect(await page.evaluate(() => window.__changes.length)).toBe(0);
});

test('inline Markdown and grapheme deletion preserve the surrounding text and undo', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    const editor = window.__editor!;
    editor.setDoc({ ...editor.doc, blocks: [{ ...editor.doc.blocks[0]!, text: [{ text: 'X👩‍💻**日本**' }] }] });
    editor.focus('b1', 'X👩‍💻**日本**'.length);
  });
  await page.keyboard.press('Space');
  const text = page.locator('.nb-text');
  await expect(text).toHaveText('X👩‍💻日本 ');
  await expect(text.locator('.nb-m-bold')).toContainText('日本');
  await page.evaluate(() => window.__editor!.focus('b1', 1));
  await page.keyboard.press('Delete');
  await expect(text).toHaveText('X日本 ');
  await page.keyboard.press('Control+z');
  await expect(text).toHaveText('X👩‍💻日本 ');
});
