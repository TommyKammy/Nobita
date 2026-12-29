import { expect, test } from '@playwright/test';
import { openFixture } from './helpers';

test.beforeEach(async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    const editor = window.__editor!;
    editor.setDoc({ ...editor.doc, blocks: [{ ...editor.doc.blocks[0]!, type: 'paragraph', text: [] }] });
    editor.focus('b1', 0);
  });
});

test('Japanese text closes bold without capturing the suffix', async ({ page }) => {
  const input = page.locator('.nb-text');
  await page.keyboard.type('ここは**太字*');
  await expect(input).toHaveText('ここは**太字*');
  await page.keyboard.type('*です');
  await expect(input).toHaveText('ここは太字です');
  await expect(input.locator('.nb-m-bold')).toHaveText('太字');
  await page.keyboard.press('Control+z');
  await expect(input).toHaveText('ここは**太字**です');
  expect(await page.evaluate(() => window.__editor!.doc.blocks[0]!.text))
    .toEqual([{ text: 'ここは**太字**です' }]);
});

test('IME commit formats once and undo restores literal input', async ({ page }) => {
  const input = page.locator('.nb-text');
  await page.keyboard.type('ここは**太字**');
  await input.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const node = el.appendChild(document.createTextNode('です'));
    window.getSelection()!.collapse(node, 2);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
  });
  await expect(input.locator('.nb-m-bold')).toHaveCount(0);
  await input.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'です' })));
  await expect(input.locator('.nb-m-bold')).toHaveText('太字');
  await page.keyboard.press('Control+z');
  await expect(input).toHaveText('ここは**太字**です');
});

test('arithmetic and identifiers stay literal', async ({ page }) => {
  const literal = '2*3*4とsnake_case_name。';
  await page.keyboard.type(literal);
  await expect(page.locator('.nb-text')).toHaveText(literal);
});

test('typing at the beginning after conversion starts separate history', async ({ page }) => {
  await page.keyboard.type('**a**日');
  await page.evaluate(() => window.__editor!.focus('b1', 0));
  await page.keyboard.type('xyz');
  await expect(page.locator('.nb-text')).toHaveText('xyza日');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.nb-text')).toHaveText('a日');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.nb-text')).toHaveText('**a**日');
});
