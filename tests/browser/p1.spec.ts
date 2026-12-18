import { expect, test, type Page } from '@playwright/test';
import { focusBlock, getDoc, openFixture, selectRange } from './helpers';

const paragraph = (id: string, text = 'hello world') => ({
  id, type: 'paragraph', text: [{ text }],
});

async function load(page: Page, ...blocks: unknown[]) {
  await page.evaluate(json => {
    window.__editor!.setDoc(json);
    window.__changes = [];
  }, JSON.stringify({ version: 1, id: 'doc', title: '', blocks }));
}

function grid(type: 'table' | 'database', rows = 1) {
  return { id: 'grid', type, props: { [type]: {
    ...(type === 'database' ? { variant: type } : {}),
    columns: [
      { id: 'c1', name: 'Title', type: 'text', width: 160 },
      { id: 'c2', name: 'Done', type: 'checkbox', width: 160 },
    ],
    rows: Array.from({ length: rows }, (_, i) => ({ id: 'r' + i, cells: {} })),
  } } };
}

test.beforeEach(async ({ page }) => openFixture(page));

for (const type of ['table', 'database'] as const) {
  test(type + ' exits through either end without inserting a row', async ({ page }) => {
    await load(page, paragraph('a'), grid(type), paragraph('b'));
    const cell = page.locator(type === 'table' ? '.nb-table-cell' : '.nb-db-rich-text');
    await cell.first().focus();
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => window.__editor!.getSelection()?.focus.blockId)).toBe('a');
    await cell.first().focus();
    await page.keyboard.press('Tab');
    await expect(type === 'table' ? cell.last() : page.locator('.nb-db-check')).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => window.__editor!.getSelection()?.focus.blockId)).toBe('b');
    expect(await page.evaluate(() => window.__changes.length)).toBe(0);
  });
}

test('checkbox arrows navigate rows without appending', async ({ page }) => {
  await load(page, grid('database', 2));
  const checks = page.locator('.nb-db-check');
  await checks.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(checks.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(checks).toHaveCount(2);
});

for (const [inputType, remaining] of [
  ['deleteWordBackward', 'hello '], ['deleteSoftLineBackward', ''], ['deleteHardLineForward', 'hel'],
]) {
  test(inputType + ' observes the requested boundary', async ({ page }) => {
    await load(page, paragraph('a'));
    await focusBlock(page, 'a', inputType.endsWith('Forward') ? 3 : 11);
    await page.locator('.nb-text').evaluate((el, inputType) => {
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType, cancelable: true }));
    }, inputType);
    expect((await getDoc(page)).blocks[0].text).toBe(remaining);
    await page.evaluate(() => window.__editor!.undo());
    expect((await getDoc(page)).blocks[0].text).toBe('hello world');
  });
}

test('copy includes a selected child once and clips its text', async ({ page }) => {
  await load(page, { ...paragraph('a'), children: [paragraph('b', 'child'), paragraph('c', 'outside')] });
  await selectRange(page, 'a', 1, 'b', 2);
  const blocks = await page.locator('.nb-text').first().evaluate(el => {
    const clipboardData = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }));
    return JSON.parse(clipboardData.getData('application/x-nobita+json')).blocks;
  });
  expect(blocks).toHaveLength(1);
  expect(blocks[0].text).toEqual([{ text: 'ello world' }]);
  expect(blocks[0].children).toHaveLength(1);
  expect(blocks[0].children[0].text).toEqual([{ text: 'ch' }]);
});

test('caption keeps IME Enter and blur leaves external input alone', async ({ page }) => {
  await load(page, { id: 'a', type: 'image', props: { src: '/test.png', caption: 'Caption' } });
  const caption = page.locator('.nb-caption');
  await caption.focus();
  await caption.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(caption).toBeFocused();
  expect(await page.evaluate(() => {
    const input = document.body.appendChild(document.createElement('input'));
    input.focus();
    window.__editor!.blur();
    return document.activeElement === input;
  })).toBe(true);
});

test('menu exposes the active option on the focused editor and restores focus', async ({ page }) => {
  await load(page, paragraph('a', ''));
  await focusBlock(page, 'a');
  await page.keyboard.type('/');
  await page.keyboard.press('ArrowDown');
  const text = page.locator('.nb-body');
  await expect(text).toHaveAttribute('aria-controls', 'nb-menu');
  await expect(text).toHaveAttribute('aria-activedescendant', 'nb-menu-item-1');
  await page.keyboard.press('Escape');
  await expect(text).not.toHaveAttribute('aria-activedescendant');
  await expect(text).not.toHaveAttribute('aria-controls');
  await page.keyboard.press('Shift+F10');
  await expect(page.locator('.nb-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(text).toBeFocused();
});

test('selection toolbar can be reached and dismissed from the keyboard', async ({ page }) => {
  await load(page, paragraph('a'));
  await selectRange(page, 'a', 0, 'a', 4);
  await expect(page.locator('.nb-toolbar')).toBeVisible();
  await page.keyboard.press('Alt+F10');
  await expect(page.locator('.nb-toolbar button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nb-body')).toBeFocused();
  expect(await page.evaluate(() => window.__editor!.getSelection()?.focus.offset)).toBe(4);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('a cancelled press leaves slash menu open until a tap', async ({ page }) => {
    await load(page, paragraph('a', ''));
    await focusBlock(page, 'a');
    await page.keyboard.type('/');
    const item = page.locator('.nb-menu-item').nth(1);
    await item.dispatchEvent('pointerdown', { pointerType: 'touch' });
    await item.dispatchEvent('pointercancel', { pointerType: 'touch' });
    await expect(item).toBeVisible();
    await item.tap();
    await expect(item).toBeHidden();
    expect((await getDoc(page)).blocks[0].type).not.toBe('paragraph');
  });
});

test('future document version fails before replacing the current document', async ({ page }) => {
  await load(page, paragraph('a'));
  await expect(page.evaluate(() => {
    window.__editor!.setDoc(JSON.stringify({ ...window.__editor!.getDoc(), version: 2 }));
  })).rejects.toThrow(/version/i);
  expect((await getDoc(page)).blocks[0].id).toBe('a');
});

test('HTML image retains alt without loading remote media by default', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://media.test/**', route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await load(page, paragraph('a', ''));
  await focusBlock(page, 'a');
  await page.locator('.nb-text').evaluate(el => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/html', '<img src="https://media.test/img" alt="Diagram">');
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  });
  await expect(page.locator('.nb-text').first()).toHaveText('Diagram');
  expect(requests).toEqual([]);
});

test('an unconstrained overflow ancestor does not disable virtualization', async ({ page }) => {
  await page.evaluate(() => {
    window.__host.style.overflow = 'auto';
  });
  await load(page, ...Array.from({ length: 1000 }, (_, i) => paragraph('p' + i)));
  await expect(page.locator('.nb-text').first()).toBeVisible();
  await expect.poll(() => page.locator('.nb-text').count()).toBeLessThan(150);
});

test('cancel restores preview width without committing a change', async ({ page }) => {
  await load(page, grid('database'));
  const col = page.locator('.nb-db-table col').nth(1);
  const width = await col.evaluate(el => el.getBoundingClientRect().width);
  const handle = page.locator('.nb-db-resizer').first();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 71, box.y + 2);
  await expect.poll(() => col.evaluate(el => el.getBoundingClientRect().width)).not.toBe(width);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
  await page.mouse.up();
  expect(await col.evaluate(el => el.getBoundingClientRect().width)).toBe(width);
  expect(await page.evaluate(() => window.__changes.length)).toBe(0);
});
for (const type of ['table', 'database'] as const) {
  test(type + ' header resizes twice from the keyboard and retains focus', async ({ page }) => {
    await load(page, grid(type));
    const handle = page.locator(type === 'table' ? '.nb-table-column-handle' : '.nb-db-col-head').first();
    await handle.focus();
    for (const width of [170, 180]) {
      await page.keyboard.press('Alt+ArrowRight');
      await expect(handle).toBeFocused();
      const data = (await getDoc(page)).blocks[0].props[type] as { columns: { width: number }[] };
      expect(data.columns[0].width).toBe(width);
    }
  });
}

test('moves an unsorted row through the keyboard actions menu', async ({ page }) => {
  await load(page, grid('database', 2));
  await page.locator('.nb-db-rowmenu').first().press('Enter');
  await page.getByRole('button', { name: 'Move down', exact: true }).press('Enter');
  await expect(page.locator('.nb-db-rich-text').first().locator('xpath=ancestor::tr')).toHaveAttribute('data-row-id', 'r1');
});

test('changing number format also saves a pending column rename', async ({ page }) => {
  const block = grid('database');
  block.props.database.columns[1].type = 'number';
  await load(page, block);
  await page.locator('.nb-db-col-head').nth(1).click();
  await page.locator('.nb-db-column-popover input').first().fill('Price');
  await page.locator('.nb-db-number-format select').selectOption('currency');
  expect((await getDoc(page)).blocks[0].props.database).toMatchObject({
    columns: [{ id: 'c1' }, { name: 'Price', data: { format: 'currency' } }],
  });
});

test.describe('touch board', () => {
  test.use({ hasTouch: true });
  test('a card can change groups without dragging', async ({ page }) => {
    const block = grid('database');
    const db = block.props.database;
    Object.assign(db.columns[1], { type: 'select', options: ['Todo', 'Done'] });
    db.rows[0].cells = { c2: { text: 'Todo' } };
    Object.assign(db, { views: [{ id: 'v', type: 'board', groupBy: 'c2', name: 'Board' }], activeViewId: 'v' });
    await load(page, block);
    await page.getByRole('button', { name: 'Card actions' }).tap();
    await page.getByRole('button', { name: '→ Done' }).tap();
    await expect(page.locator('[data-group="Done"] .nb-db-card')).toHaveCount(1);
  });
});
for (const type of ['table', 'database'] as const) {
  test(type + ' read-only Tab reaches the end of the grid and leaves it', async ({ page }) => {
    await load(page, paragraph('a'), grid(type), paragraph('b'));
    await page.evaluate(() => window.__editor!.setReadonly(true));
    const cells = page.locator(type === 'table' ? '.nb-table-cell' : 'td.nb-db-cell');
    await cells.first().focus();
    await page.keyboard.press('Tab');
    await expect(cells.last()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(cells.last()).not.toBeFocused();
    expect(await page.evaluate(() => window.__changes.length)).toBe(0);
  });
}

test('native word delete and undo keep the caret in the edited block', async ({ page }) => {
  await load(page, paragraph('a'));
  await focusBlock(page, 'a', 11);
  const mac = await page.evaluate(() => navigator.platform.startsWith('Mac'));
  await page.keyboard.press(mac ? 'Alt+Backspace' : 'Control+Backspace');
  expect((await getDoc(page)).blocks[0].text).toBe('hello ');
  await page.keyboard.press('ControlOrMeta+z');
  expect((await getDoc(page)).blocks[0].text).toBe('hello world');
  expect(await page.evaluate(() => window.__editor!.getSelection()?.focus.blockId)).toBe('a');
});

test('title IME commits a single change after composition', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium IME protocol');
  await load(page, paragraph('a'));
  await page.locator('.nb-title').focus();
  const cdp = await page.context().newCDPSession(page);
  for (const text of ['あ', '安']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
    expect(await page.evaluate(() => window.__changes.length)).toBe(0);
  }
  await cdp.send('Input.insertText', { text: '安' });
  expect(await page.evaluate(() => window.__changes.map(c => c.doc.title))).toEqual(['安']);
});
test('Enter on the toolbar formats only the keyboard selection', async ({ page }) => {
  await load(page, paragraph('a'));
  await selectRange(page, 'a', 0, 'a', 5);
  await page.keyboard.press('Alt+F10');
  const bold = page.locator('.nb-toolbar [data-key="bold"]');
  await expect(bold).toBeVisible();
  for (let i = 0; i < 12 && !await bold.evaluate(el => el.matches(':focus')); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(bold).toBeFocused();
  await page.keyboard.press('Enter');
  expect((await getDoc(page)).blocks[0].runs).toEqual([
    { text: 'hello', marks: { bold: true } }, { text: ' world' },
  ]);
});

test('keyboard activates page links and the ts language alias survives display', async ({ page }) => {
  await load(page, {
    ...paragraph('a'), text: [{ text: 'Page', marks: { page: { id: 'link', title: 'Page' } } }],
  }, { id: 'code', type: 'code', props: { language: 'ts' } });
  await expect(page.locator('.nb-code-lang')).toHaveValue('typescript');
  expect((await getDoc(page)).blocks[1].props.language).toBe('ts');
  await page.evaluate(() => window.__host.addEventListener('nobita-page-open', event => {
    window.__host.dataset.openPage = (event as CustomEvent).detail.pageId;
  }));
  await page.locator('.nb-m-page').press('Enter');
  await expect(page.locator('nobita-editor')).toHaveAttribute('data-open-page', 'link');
});

test('deferred peer changes do not emit editor changes on IME teardown', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium IME protocol');
  await page.evaluate(async () => {
    const path = '/peers.ts';
    await (await import(path)).setupPeers();
    window.__editor!.focus('p', 1);
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
  expect(await page.evaluate(() => {
    const peer = document.querySelector<typeof window.__host>('#peer')!.editor!;
    peer.store.update(d => ({ ...d, title: 'Peer' }));
    window.__changes = [];
    window.__editor!.destroy();
    return window.__changes.length;
  })).toBe(0);
});

test('peer marker tracks window scrolling outside the editor', async ({ page }) => {
  await page.evaluate(async () => {
    document.body.style.minHeight = '2500px';
    const path = '/peers.ts';
    await (await import(path)).setupPeers();
    window.__editor!.focus('p', 1);
  });
  const marker = page.locator('#peer .nb-peer-selection');
  await expect(marker).toBeVisible();
  // Scrolling replaces the marker. Resolve and measure it in the same browser task.
  const position = () => page.evaluate(() => {
    const current = document.querySelector('#peer')?.shadowRoot?.querySelector('.nb-peer-selection');
    return { scrollY: window.scrollY, top: current?.getBoundingClientRect().top };
  });
  const before = await position();
  if (before.top === undefined) throw new Error('Missing peer marker before scroll');
  const distance = 100;
  await page.evaluate(dy => window.scrollBy(0, dy), distance);
  await expect.poll(position).toEqual({
    scrollY: before.scrollY + distance,
    top: expect.closeTo(before.top - distance, 0),
  });
  await expect(marker).toBeVisible();
});
test('Tab skips covered cells in both directions and leaves the merged table', async ({ page }) => {
  const table = grid('table', 2);
  table.props.table.rows[0].cells = { c1: { text: 'Merged', colspan: 2 } };
  await load(page, paragraph('a'), table, paragraph('b'));
  const cells = page.locator('.nb-table-cell');
  await expect(cells).toHaveCount(3);
  await cells.first().focus();
  await page.keyboard.press('Tab');
  await expect(cells.nth(1)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cells.first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => window.__editor!.getSelection()?.focus.blockId)).toBe('a');
  await cells.last().press('Tab');
  expect(await page.evaluate(() => window.__editor!.getSelection()?.focus.blockId)).toBe('b');
});

test('Tab can leave a final 2×2 table for the next host control', async ({ page }) => {
  await load(page, grid('table', 2));
  await page.evaluate(() => {
    // Default WebKit Tab navigation skips plain buttons even outside the editor.
    const input = document.createElement('input');
    input.id = 'after';
    window.__host.after(input);
  });
  await page.locator('.nb-table-cell').last().focus();
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.id === 'after')) break;
  }
  await expect(page.locator('#after')).toBeFocused();
  expect(await page.evaluate(() => window.__changes.length)).toBe(0);
});
