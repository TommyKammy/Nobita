import { expect, test, type Page } from '@playwright/test';
import type { createEditor, icon } from '@nobita/element';

declare global {
  interface Window {
    trustedTypesFixture: {
      mount(): void;
      destroy(): void;
      editor: ReturnType<typeof createEditor>;
      icon: typeof icon;
      violations: string[];
    };
  }
}

async function openStrictFixture(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const response = await page.goto('/trusted-types.html');
  expect(response?.headers()['content-security-policy']).toContain(
    "require-trusted-types-for 'script'; trusted-types 'none'"
  );
  expect(errors).toEqual([]);
  return async () => {
    expect(await page.evaluate(() => window.trustedTypesFixture.violations)).toEqual([]);
    expect(errors).toEqual([]);
  };
}

test('mounts, formats input, and remounts under a policy-free Trusted Types CSP', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit does not expose the shadow-tree selection used by the formatting toolbar.');
  const assertClean = await openStrictFixture(page);
  const paragraph = page.locator('.nb-block .nb-text').first();
  await expect(paragraph).toBeVisible();
  await expect(page.locator('.nb-page')).toHaveCSS('padding-bottom', '8px');
  await expect(page.locator('.nb-tail')).toHaveCSS('min-height', '24px');
  await expect(page.getByRole('button', { name: 'Add block below', includeHidden: true }).locator('svg')).toHaveCount(1);
  await expect(page.locator('.nb-gutter-btn.nb-drag svg')).toHaveCount(1);
  await paragraph.click();
  await page.keyboard.type('Reply');
  await expect(paragraph).toHaveText('Reply');
  await paragraph.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    window.trustedTypesFixture.editor.selectionChanged();
  });
  await expect(page.getByRole('toolbar', { name: 'Text formatting' })).toBeVisible();
  const bold = page.getByRole('button', { name: 'Bold (B)' });
  await expect(bold.locator('svg')).toBeVisible();
  await bold.click();
  await expect(paragraph.locator('.nb-m-bold')).toHaveText('Reply');
  expect(await page.evaluate(() => window.trustedTypesFixture.editor.getDoc().blocks[0]?.text))
    .toEqual([{ text: 'Reply', marks: { bold: true } }]);

  const alignment = page.getByRole('button', { name: 'Alignment: Left' });
  await alignment.click();
  const center = page.getByRole('menuitemradio', { name: 'Align center' });
  await expect(center.locator('.nb-align-icon svg')).toBeVisible();
  const centerPath = await center.locator('.nb-align-icon path').getAttribute('d');
  await page.keyboard.press('ArrowDown');
  await expect(center).toHaveAttribute('data-focus', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Alignment: Center' }).locator('svg').first().locator('path'))
    .toHaveAttribute('d', centerPath!);
  expect(await page.evaluate(() => window.trustedTypesFixture.editor.getDoc().blocks[0]?.props.align))
    .toBe('center');
  expect(await page.evaluate(() => window.trustedTypesFixture.icon.bold)).toMatch(/^<svg .*<path /);

  await page.evaluate(() => window.trustedTypesFixture.destroy());
  await expect(paragraph).toHaveCount(0);
  await page.evaluate(() => window.trustedTypesFixture.mount());
  await expect(paragraph).toBeVisible();
  await assertClean();
});

test('renders slash, page, table and database controls under Trusted Types', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit does not expose the shadow-tree selection used by the page and slash menus.');
  const assertClean = await openStrictFixture(page);
  await page.locator('.nb-block .nb-text').first().click();
  await page.keyboard.type('[[Roadmap');
  const pageItem = page.getByRole('menuitem', { name: /Roadmap/ });
  const pageIcon = pageItem.locator('.nb-menu-icon');
  await expect(pageIcon).toHaveText('<b>🗺️</b>');
  await expect(pageIcon.locator('b')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('.nb-text')).toContainText('Roadmap');

  await page.keyboard.press('Enter');
  await page.keyboard.type('/ticket');
  const ticket = page.getByRole('menuitem', { name: 'Ticket <draft>' });
  await expect(ticket.locator('svg')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Ticket preview')).toBeVisible();

  await page.keyboard.type('/table');
  await page.getByRole('menuitem', { name: /Table Simple editable table/ }).click();
  const table = page.locator('.nb-table-grid');
  await expect(table).toBeVisible();
  await table.locator('.nb-table-cell').first().hover();
  await page.locator('.nb-table-row-handle').first().click();
  await expect(page.locator('.nb-table-menu-actions button', { hasText: 'Duplicate' }).locator('svg')).toBeVisible();

  await page.keyboard.press('Escape');
  const tableBlock = page.locator('.nb-block').filter({ has: table });
  await tableBlock.hover();
  await tableBlock.getByRole('button', { name: 'Add block below' }).click();
  await page.keyboard.type('/database');
  await page.getByRole('menuitem', { name: /Database Rows with typed properties/ }).click();
  await expect(page.locator('.nb-db-table')).toBeVisible();
  await page.getByRole('button', { name: 'View settings' }).click();
  await expect(page.locator('.nb-db-view-menu')).toBeVisible();
  await assertClean();
});

test('renders marked content and keyboard-operable block controls after remounting', async ({ page }) => {
  const assertClean = await openStrictFixture(page);
  await page.evaluate(() => {
    const { editor, destroy, mount } = window.trustedTypesFixture;
    const doc = editor.getDoc();
    const block = doc.blocks[0]!;
    const formatted = { ...block, text: [{ text: 'First', marks: { bold: true } }] };
    destroy();
    mount();
    window.trustedTypesFixture.editor.setDoc({
      ...doc,
      blocks: [formatted, { ...formatted, id: 'second' }],
    });
  });
  await expect(page.locator('.nb-m-bold')).toHaveText(['First', 'First']);
  const add = page.getByRole('button', { name: 'Add block below', includeHidden: true });
  await expect(add.locator('svg')).toHaveCount(2);
  expect(await add.locator('svg').first().evaluate(svg => svg.namespaceURI)).toBe('http://www.w3.org/2000/svg');
  await add.first().press('Enter');
  await expect(page.locator('.nb-block')).toHaveCount(3);
  await assertClean();
});
