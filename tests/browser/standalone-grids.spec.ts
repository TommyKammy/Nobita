import { expect, test, type Page } from '@playwright/test';

test.skip(process.env.NOBITA_TEST_BUNDLE !== '1', 'Exercises the standalone distribution');

async function openBundle(page: Page, format: 'ESM' | 'IIFE') {
  const file = format === 'ESM' ? 'nobita.js' : 'nobita.global.js';
  const scripts: string[] = [];
  await page.route('**/*', route => {
    const request = route.request();
    if (request.resourceType() === 'script') scripts.push(request.url());
    if (request.url() === 'https://grids.test/') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' });
    }
    if (request.url() === 'https://grids.test/' + file) {
      return route.fulfill({ contentType: 'text/javascript', path: 'packages/element/dist/' + file });
    }
    return route.abort();
  });
  await page.goto('https://grids.test/');
  if (format === 'IIFE') await page.addScriptTag({ url: '/' + file });
  await page.evaluate(async file => {
    const api = file === 'nobita.js' ? await import('/' + file) : window.Nobita!;
    const editor = window.__editor = api.createEditor(document.querySelector('main')!);
    editor.setDoc(JSON.stringify({
      id: 'grids', blocks: [
        { id: 'db', type: 'database', props: { database: {
          variant: 'database', titleColumnId: 'name',
          columns: [
            { id: 'name', type: 'text', name: 'Name' },
            { id: 'memo', type: 'text', name: 'Memo' },
            { id: 'cost', type: 'number', name: 'Cost', data: { decimal: 2 } },
            { id: 'done', type: 'checkbox', name: 'Done' },
            { id: 'state', type: 'select', name: 'State', options: ['Todo', 'Ready'] },
          ],
          rows: [{ id: 'r', cells: { name: { text: 'One' }, cost: { text: '12' } } }],
        } } },
        { id: 'table', type: 'table', props: { table: {
          columns: [{ id: 'a' }, { id: 'b' }],
          rows: [{ id: 'first', cells: { a: { text: 'A' }, b: { text: 'B' } } }],
        } } },
      ],
    }));
  }, file);
  return () => expect(scripts).toEqual(['https://grids.test/' + file]);
}

for (const format of ['ESM', 'IIFE'] as const) {
  test(format + ' shares field edits between grid and record without loading another script', async ({ page }) => {
    const checkScripts = await openBundle(page, format);
    const memo = page.locator('.nb-db-cell[data-column-id="memo"] .nb-db-rich-text');
    const cost = page.locator('.nb-db-cell[data-column-id="cost"] input');
    const done = page.locator('.nb-db-cell[data-column-id="done"] button');
    await cost.focus();
    await expect(cost).toHaveValue('12');
    await cost.fill('37.5');
    await memo.click();
    await expect(cost).toHaveValue('37.50');
    await page.keyboard.insertText('確認');
    await memo.press('Control+Enter');
    const detail = page.locator('.nb-db-detail');
    const detailCost = detail.locator('[data-column-id="cost"] input');
    await expect(detail.locator('[data-column-id="memo"] .nb-db-detail-text')).toHaveText('確認');
    await expect(detailCost).toHaveValue('37.50');
    await detailCost.focus();
    await expect(detailCost).toHaveValue('37.5');
    await detailCost.fill('45.25');
    await detail.locator('[data-column-id="done"] button').click();
    await detail.locator('[data-column-id="state"] select').selectOption('Ready');
    await detail.locator('.nb-db-detail-close').click();
    await expect(cost).toHaveValue('45.25');
    await expect(done).toHaveAttribute('aria-checked', 'true');
    const state = page.locator('.nb-db-cell[data-column-id="state"] button');
    await expect(state).toContainText('Ready');
    await state.press('Enter');
    await page.locator('.nb-db-popover').getByText('Todo', { exact: true }).click();
    await expect(state).toContainText('Todo');
    await page.evaluate(() => window.__editor!.setReadonly(true));
    await expect(cost).toBeDisabled();
    await expect(done).toBeDisabled();
    await expect(memo).toHaveAttribute('contenteditable', 'false');
    checkScripts();
  });

  test(format + ' keeps table menu commands, corner focus and undo in sync', async ({ page }) => {
    const checkScripts = await openBundle(page, format);
    const cells = page.locator('.nb-table-cell');
    await cells.last().hover();
    await page.locator('.nb-table-add-corner').click();
    await expect(cells).toHaveCount(6);
    await expect(cells.last()).toBeFocused();
    await page.evaluate(() => window.__editor!.undo());
    await expect(cells).toHaveText(['A', 'B']);
    await cells.first().click({ button: 'right' });
    const menu = page.locator('.nb-table-menu-actions');
    await menu.getByText('Duplicate column', { exact: true }).click();
    await expect(cells).toHaveText(['A', 'A', 'B']);
    await cells.first().hover();
    await page.locator('.nb-table-row-handle').first().click();
    await menu.getByText('Insert Below', { exact: true }).click();
    await expect(cells).toHaveCount(6);
    await expect(cells.nth(3)).toBeFocused();
    await page.keyboard.insertText('追加');
    await expect(cells.nth(3)).toHaveText('追加');
    checkScripts();
  });
}
