import { expect, test, type Page } from '@playwright/test';
import { openFixture } from './helpers';

const rows = '.nb-db-table tbody tr[data-row-id]';
const children = '.nb-children .nb-block';
const cell = (i: number) => `tr[data-row-id="r${i}"] .nb-db-text`;

async function database(page: Page, count = 1000) {
  await openFixture(page);
  await page.evaluate(n => {
    const editor = window.__editor!;
    editor.setDoc({ ...editor.doc, blocks: [{
      ...editor.doc.blocks[0]!, type: 'database', props: { database: {
        variant: 'database',
        columns: [{ id: 'name', name: 'Name', type: 'text' }],
        rows: Array.from({ length: n }, (_, i) => ({
          id: 'r' + i, cells: { name: { text: 'Row ' + i } },
        })),
      } },
    }] });
  }, count);
}

async function jump(page: Page, end = true) {
  await page.evaluate(bottom => window.scrollTo(0, bottom ? document.documentElement.scrollHeight : 0), end);
}

test('small tables render fully, large tables expose logical row counts and copy across gaps', async ({ page }) => {
  await database(page, 149);
  await expect(page.locator(rows)).toHaveCount(149);
  await database(page, 200);
  await expect(page.locator('.nb-db-table')).toHaveAttribute('aria-rowcount', '203');
  await expect(page.locator(cell(199))).toHaveCount(0);
  await page.locator(cell(0)).click();
  await jump(page);
  await expect(page.locator(cell(199))).toBeInViewport();
  await expect(page.locator('tr[data-row-id="r199"]')).toHaveAttribute('aria-rowindex', '201');
  await page.locator(cell(199)).click({ modifiers: ['Shift'] });
  await expect(page.locator(cell(100))).toHaveCount(0);
  const text = await page.locator(cell(199)).evaluate(el => {
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData });
    el.dispatchEvent(event);
    return event.clipboardData!.getData('text/plain');
  });
  expect(text.split('\n')).toEqual(Array.from({ length: 200 }, (_, i) => 'Row ' + i));
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
  await expect(page.locator('td[data-row-id="r100"]')).toHaveAttribute('aria-selected', 'true');
});

test('windowed rows read offscreen edits and release old rows after each scroll', async ({ page }) => {
  await database(page);
  await expect(page.locator(cell(0))).toBeVisible();
  await expect(page.locator(cell(999))).toHaveCount(0);
  const first = await page.locator(cell(0)).elementHandle();
  await page.evaluate(() => window.__editor!.store.update(doc => {
    const block = doc.blocks[0]!;
    const db = block.props.database!;
    const rows = [...db.rows];
    rows[999] = { ...rows[999]!, cells: { name: { text: 'Updated' } } };
    return { ...doc, blocks: [{ ...block, props: { database: { ...db, rows } } }] };
  }));
  expect(await first!.evaluate(el => el.isConnected)).toBe(true);
  for (let i = 0; i < 3; i++) {
    await jump(page);
    await expect(page.locator(cell(999))).toBeInViewport();
    await expect(page.locator(cell(999))).toHaveText('Updated');
    await expect(page.locator(cell(0))).toHaveCount(0);
    await jump(page, false);
    await expect(page.locator(cell(0))).toBeInViewport();
    await expect(page.locator(cell(999))).toHaveCount(0);
    expect(await page.locator(rows).count()).toBeLessThan(120);
  }
  await page.locator('.nb-db-search-toggle').click();
  await page.locator('.nb-db-search').fill('Updated');
  await expect(page.locator(rows)).toHaveCount(1);
  await expect(page.locator(cell(999))).toBeVisible();
  await page.locator('.nb-db-search').fill('');
  await expect(page.locator(cell(0))).toBeVisible();
  await expect(page.locator(cell(999))).toHaveCount(0);
});

test('database keeps the composing node, commits once and follows logical Tab order', async ({ page }) => {
  await database(page);
  const first = page.locator(cell(0));
  await first.click();
  const node = await first.elementHandle();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '編集', selectionStart: 2, selectionEnd: 2 });
  await jump(page);
  await expect(page.locator(cell(999))).toBeInViewport();
  expect(await node!.evaluate(el => el.isConnected && el.textContent?.includes('編集'))).toBe(true);
  await expect(first).toBeFocused();
  await cdp.send('Input.insertText', { text: '編集' });
  await expect.poll(() => page.evaluate(() => window.__changes.filter(c =>
    c.doc.blocks[0]?.props.database?.rows[0]?.cells.name?.text?.includes('編集')).length)).toBe(1);
  await page.keyboard.press('Tab');
  await expect(page.locator(cell(1))).toBeFocused();
  await expect(page.locator(cell(1))).toBeInViewport();
});

test('printing mounts every database row and returns to the same interactive table', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await database(page, 400);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await expect(page.locator(rows)).toHaveCount(400);
  await expect(page.locator('tbody tr[aria-hidden]')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator(cell(399))).toHaveCount(0);
  await jump(page);
  await expect(page.locator(cell(399))).toBeInViewport();
  const last = page.locator(cell(399));
  await last.click();
  await expect(last).toBeFocused();
  // Select only this cell's text. WebKit's Select All can leave the editing host.
  for (let i = 0; i < 'Row 399'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.type('Edited');
  await expect(last).toHaveText('Edited');
  await expect.poll(() => page.evaluate(() =>
    window.__editor!.doc.blocks[0]?.props.database?.rows[399]?.cells.name?.text)).toBe('Edited');
  expect(errors).toEqual([]);
});

test('a nested window preserves numbering, selection, edits and the composing node', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    window.__benchSetSize(2000);
    const editor = window.__editor!;
    editor.setDoc({ ...editor.doc, blocks: [{ ...editor.doc.blocks[0]!, id: 'parent',
      children: editor.doc.blocks.map(b => ({ ...b, type: 'numbered' as const })) }] });
  });
  expect(await page.locator(children).count()).toBeLessThan(120);
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => window.__editor!.focus('bench-9', 7));
  const node = await page.locator('[data-block-id="bench-9"] .nb-text').elementHandle();
  await cdp.send('Input.imeSetComposition', { text: '入力', selectionStart: 2, selectionEnd: 2 });
  await jump(page);
  const last = page.locator('[data-block-id="bench-1999"]');
  await expect(last).toBeInViewport();
  await expect(last.locator('.nb-number')).toHaveText('2000');
  expect(await node!.evaluate(el => el.isConnected && el.textContent === 'Block 9入力')).toBe(true);
  await cdp.send('Input.insertText', { text: '入力' });
  await expect.poll(() => page.evaluate(() =>
    window.__editor!.doc.blocks[0]!.children[9]!.text[0]?.text)).toBe('Block 9入力');
  await page.evaluate(() => {
    const editor = window.__editor!;
    editor.selectBlocks(['bench-700', 'bench-1400']);
    editor.scrollToBlock('bench-1400');
  });
  await expect(page.locator('[data-block-id="bench-1400"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-block-id="bench-1400"]')).toBeInViewport();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator(children)).toHaveCount(2000);
  await page.emulateMedia({ media: 'screen' });
  await expect.poll(() => page.locator(children).count()).toBeLessThan(160);
});

test('reveals through virtual ancestors, including a folded parent and a custom scroll box', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    const host = window.__host;
    const panel = document.createElement('section');
    panel.style.cssText = 'height:360px;overflow:auto';
    document.body.append(panel);
    panel.append(host);
    window.__benchSetSize(500);
    const editor = window.__editor!;
    const blocks = editor.doc.blocks.slice();
    blocks[450] = { ...blocks[450]!, props: { collapsed: true },
      children: blocks.map(b => ({ ...b, id: 'child-' + b.id })) };
    editor.setDoc({ ...editor.doc, blocks });
  });
  const target = page.locator('[data-block-id="child-bench-400"]');
  await expect(target).toHaveCount(0);
  expect(await page.evaluate(() => window.__editor!.scrollToBlock('child-bench-400'))).toBe(true);
  await expect(target).toBeInViewport();
  await page.evaluate(() => window.__editor!.focus('child-bench-400', 0));
  await page.keyboard.type('new ');
  await expect(target.locator('.nb-text')).toHaveText('new Block 400');
  expect(await page.locator(children).count()).toBeLessThan(120);
});

test('windows a branching tree even when its sibling lists are individually small', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    const editor = window.__editor!;
    const block = editor.doc.blocks[0]!;
    const children = Array.from({ length: 80 }, (_, i) => ({ ...block, id: 'g' + i,
      children: Array.from({ length: 25 }, (_, j) => ({ ...block, id: i + '-' + j })) }));
    editor.setDoc({ ...editor.doc, blocks: [{ ...block, children }] });
  });
  expect(await page.locator(children).count()).toBeLessThan(160);
  await jump(page);
  await expect(page.locator('[data-block-id="79-24"]')).toBeInViewport();
  expect(await page.locator(children).count()).toBeLessThan(160);
});

test('virtualize false retains all child blocks and table rows', async ({ page }) => {
  await database(page, 320);
  await page.evaluate(() => {
    const host = document.createElement('nobita-editor') as typeof window.__host;
    host.virtualize = false;
    const doc = window.__editor!.doc;
    window.__benchSetSize(320);
    host.doc = { ...doc, blocks: [{ ...doc.blocks[0]!, children: window.__editor!.doc.blocks }] };
    window.__host.replaceWith(host);
  });
  await expect(page.locator(rows)).toHaveCount(320);
  await expect(page.locator(children)).toHaveCount(320);
});
