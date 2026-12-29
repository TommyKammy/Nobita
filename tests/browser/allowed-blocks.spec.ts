import { expect, test } from '@playwright/test';
import { openFixture } from './helpers';
import type { NobitaOptions } from '@nobita-editor/element';

test('allow list retains loaded content and limits slash, conversion, shortcuts and paste', async ({ page }) => {
  await openFixture(page);
  await page.evaluate(() => {
    const host = document.createElement('nobita-editor') as HTMLElement & Pick<NobitaOptions, 'allowedBlockTypes'>;
    host.allowedBlockTypes = ['quote'];
    host.setAttribute('doc', JSON.stringify({ version: 1, id: 'test', title: '', blocks:
      ['paragraph', 'heading'].map((type, i) => ({
        id: 'b' + i, type, props: {}, children: [], text: i ? [{ text: 'original' }] : [],
      })) }));
    document.body.replaceChildren(host);
  });
  const input = page.locator('[data-block-id="b0"] .nb-text');
  await input.click();
  await page.keyboard.type('/');
  const menu = page.locator('.nb-menu');
  await expect(menu).toContainText('Quote');
  await expect(menu).not.toContainText(/Database|Heading/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('ControlOrMeta+Alt+1');
  await page.keyboard.type('# ');
  await expect(input).toHaveText('#');
  await input.evaluate(el => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([""], "image.png", { type: "image/png" }));
    clipboardData.setData('text/html', '<h2>pasted</h2>');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, composed: true }));
  });
  await page.keyboard.type("!");
  await page.keyboard.press('Enter');
  await page.locator('nobita-editor').evaluate(host => {
    const clipboardData = new DataTransfer();
    const database = {
      title: '議事録', columns: [{ id: 'c', name: '内容', type: 'text' }],
      rows: [{ id: 'r', cells: { c: { text: '詳細' } }, page: { content: [{ text: '行の本文' }] } }],
    };
    clipboardData.setData('application/x-nobita+json', JSON.stringify({
      blocks: [{ type: 'database', props: { database } }],
    }));
    host.shadowRoot!.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  const blocks = await page.locator('nobita-editor').evaluate(el =>
    (el as HTMLElement & { doc: import('@nobita-editor/core').Doc }).doc.blocks);
  expect(blocks.some(b => b.type === 'database')).toBe(false);
  const paragraphs = blocks.filter(b => b.type === 'paragraph').flatMap(b => b.text.map(r => r.text)).join('');
  for (const value of ['議事録', '詳細', '行の本文']) expect(paragraphs).toContain(value);
  expect(blocks.filter(b => b.type === 'heading').map(b => b.id)).toEqual(['b1']);
  expect(blocks.some(b => b.type === 'paragraph' && b.text.some(r => r.text.includes('pasted!')))).toBe(true);
});
