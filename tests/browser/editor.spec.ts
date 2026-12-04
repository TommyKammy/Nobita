import { expect, test } from '@playwright/test';
import {
  blockById,
  focusBlock,
  getDoc,
  openFixture,
  resetDoc,
  selectRange,
  selectText,
} from './helpers';

test('mounts the public custom element with a document', async ({ page }) => {
  await openFixture(page);
  const doc = await getDoc(page);
  expect(doc.blocks.map(block => block.text)).toEqual([
    'Alpha',
    'Beta',
    'Gamma',
  ]);
  expect(doc.blocks[0]?.type).toBe('paragraph');
});

for (const { width, bottomPadding } of [
  { width: 1440, bottomPadding: 180 },
  { width: 320, bottomPadding: 140 },
]) {
  test(`lets hosts shrink the editor bottom spacing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await openFixture(page);
    const host = page.locator('nobita-editor');
    const editorPage = host.locator('.nb-page');
    const tail = host.locator('.nb-tail');
    await expect(editorPage).toHaveCSS('padding-bottom', `${bottomPadding}px`);
    await expect(tail).toHaveCSS('min-height', '140px');
    await host.evaluate(element => { element.style.minHeight = '0px'; });
    const defaultHeight = await host.evaluate(element => element.getBoundingClientRect().height);

    await host.evaluate(element => {
      element.style.setProperty('--nb-page-padding-bottom', '8px');
      element.style.setProperty('--nb-tail-min-height', '24px');
    });
    await expect(editorPage).toHaveCSS('padding-bottom', '8px');
    await expect(tail).toHaveCSS('min-height', '24px');
    const compactHeight = await host.evaluate(element => element.getBoundingClientRect().height);
    expect(defaultHeight - compactHeight).toBeCloseTo((bottomPadding - 8) + (140 - 24));

    await host.evaluate(element => element.style.setProperty('--nb-tail-min-height', '0px'));
    await expect(tail).toHaveCSS('min-height', '8px');
  });
}

test('types at the end after clicking the compact tail', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 1000 });
  await openFixture(page);
  await page.locator('nobita-editor').evaluate(element => {
    element.style.setProperty('--nb-page-padding-bottom', '8px');
    element.style.setProperty('--nb-tail-min-height', '0px');
  });
  const tail = page.locator('.nb-tail');
  await expect(tail).toHaveCSS('min-height', '8px');
  await tail.click();
  await page.keyboard.type('!');
  expect((await getDoc(page)).blocks.map(block => block.text)).toEqual(['Alpha', 'Beta', 'Gamma!']);
});

test('preserves forward and backward keyboard selections inside the shadow root', async ({ page }) => {
  await openFixture(page);
  const readSelection = () => page.evaluate(() => window.__host.editor!.getSelection());
  const point = (offset: number) => ({ blockId: 'b1', offset });
  await focusBlock(page, 'b1', 2);
  await page.keyboard.press('Shift+ArrowRight');
  expect(await readSelection()).toEqual({ anchor: point(2), focus: point(3) });
  await focusBlock(page, 'b1', 2);
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await readSelection()).toEqual({ anchor: point(2), focus: point(1) });
  await page.keyboard.type('!');
  expect(blockById(await getDoc(page), 'b1')?.text).toBe('A!pha');
});

test('retries the legacy composed selection signature for scoped and rejected ranges', async ({ page }) => {
  await openFixture(page);
  const selections = await page.evaluate(() => {
    const host = window.__host;
    const root = host.shadowRoot!;
    const block = root.querySelector('[data-block-id="b1"] .nb-text')!;
    const text = document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode()!;
    const internal = {
      startContainer: text, startOffset: 1, endContainer: text, endOffset: 3,
    };
    return [false, true].map(rejectOptions => {
      Object.defineProperty(root, 'getSelection', {
        configurable: true,
        value: () => ({
          rangeCount: 1,
          anchorNode: host,
          focusNode: host,
          direction: 'backward',
          getComposedRanges(options: unknown) {
            if (options === root) return [internal];
            if (rejectOptions) throw new TypeError('Expected positional shadow roots');
            return [{ ...internal, startContainer: host, endContainer: host }];
          },
        }),
      });
      try {
        return host.editor!.getSelection();
      } finally {
        Reflect.deleteProperty(root, 'getSelection');
      }
    });
  });
  const backward = { anchor: { blockId: 'b1', offset: 3 }, focus: { blockId: 'b1', offset: 1 } };
  expect(selections).toEqual([backward, backward]);
});

test('types text and emits nobita-change', async ({ page }) => {
  await openFixture(page);
  await page.locator('.nb-block[data-block-id="b1"] .nb-text').click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');

  const doc = await getDoc(page);
  expect(blockById(doc, 'b1')?.text).toBe('Alpha!');
  const changes = await page.evaluate(
    () => (window as unknown as { __changes: unknown[] }).__changes.length
  );
  expect(changes).toBeGreaterThan(0);
});

test('applies bold, color and alignment from the toolbar', async ({ page }) => {
  await openFixture(page);
  await selectText(page, 'b1', 0, 5);
  await page.locator('[data-key="bold"]').click();

  let doc = await getDoc(page);
  expect(blockById(doc, 'b1')?.runs).toEqual([
    { text: 'Alpha', marks: { bold: true } },
  ]);

  await selectText(page, 'b1', 0, 5);
  await page.locator('[data-key="color"]').click();
  await page.locator('[data-row-key="color:green"]').click();

  doc = await getDoc(page);
  expect(blockById(doc, 'b1')?.runs[0]?.marks).toMatchObject({
    bold: true,
    color: 'green',
  });

  await selectText(page, 'b1', 0, 5);
  await page.locator('[data-key="align"]').click();
  await page.locator('[data-row-key="align:center"]').click();

  doc = await getDoc(page);
  expect(blockById(doc, 'b1')?.props.align).toBe('center');
});

test('turns a block into a heading from the toolbar and slash menu', async ({
  page,
}) => {
  await openFixture(page);
  await selectText(page, 'b1', 0, 5);
  await page.locator('[data-key="turn-into"]').click();
  await page.locator('[data-row-key="turn:heading:2"]').click();

  let doc = await getDoc(page);
  expect(blockById(doc, 'b1')?.type).toBe('heading');
  expect(blockById(doc, 'b1')?.props.level).toBe(2);

  await resetDoc(page);
  await focusBlock(page, 'b1');
  await page.keyboard.type('/');
  await expect(page.locator('.nb-menu')).toBeVisible();
  await page.keyboard.type('head');
  await page.locator('.nb-menu-item').filter({ hasText: 'Heading 2' }).click();

  doc = await getDoc(page);
  expect(blockById(doc, 'b1')?.type).toBe('heading');
  expect(blockById(doc, 'b1')?.text).toBe('Alpha');
});

test('deletes across block boundaries', async ({ page }) => {
  await openFixture(page);
  await selectRange(page, 'b1', 2, 'b2', 3);
  await page.keyboard.press('Backspace');

  const doc = await getDoc(page);
  expect(doc.blocks.map(block => block.text)).toEqual(['Ala', 'Gamma']);
  expect(doc.blocks.map(block => block.id)).toEqual(['b1', 'b3']);
});

test('supports readonly and keeps floating UI inside a mobile viewport', async ({
  page,
}) => {
  await openFixture(page);
  await page.evaluate(() => {
    const element = document.querySelector('nobita-editor') as unknown as {
      setReadonly(value: boolean): void;
    };
    element.setReadonly(true);
  });
  await expect(page.locator('.nb-body')).toHaveAttribute(
    'contenteditable',
    'false'
  );
  await page.evaluate(() => {
    const element = document.querySelector('nobita-editor') as unknown as {
      setReadonly(value: boolean): void;
    };
    element.setReadonly(false);
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await resetDoc(page);
  await selectText(page, 'b1', 0, 5);
  await expect(page.locator('.nb-toolbar')).toBeVisible();
  const toolbar = await page.locator('.nb-toolbar').boundingBox();
  expect(toolbar).not.toBeNull();
  expect(toolbar!.x).toBeGreaterThanOrEqual(0);
  expect(toolbar!.x + toolbar!.width).toBeLessThanOrEqual(375);

  await page.locator('[data-key="color"]').click();
  const popover = await page.locator('.nb-color-popover').boundingBox();
  expect(popover).not.toBeNull();
  expect(popover!.x).toBeGreaterThanOrEqual(0);
  expect(popover!.x + popover!.width).toBeLessThanOrEqual(375);
});
