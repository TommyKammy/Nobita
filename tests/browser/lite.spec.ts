import { expect, test, type Page } from '@playwright/test';
import type { NobitaEditor } from '@nobita-editor/element/lite';
import { buildExample } from '../../packages/element/scripts/lite-bundles.mjs';

declare global {
  interface Window {
    liteEditor: NobitaEditor;
    loadFull: () => Promise<typeof import('@nobita-editor/element')>;
  }
}

const table = (text = 'Original') => ({
  id: 'table', type: 'table', text: [], children: [],
  props: { table: {
    columns: [{ id: 'c1', width: 160 }],
    rows: [{ id: 'r1', cells: { c1: { text } } }],
  } },
});
const database = {
  id: 'database', type: 'database', text: [], children: [],
  props: { database: {
    variant: 'database', columns: [{ id: 'name', name: 'Name', type: 'text', width: 200 }],
    rows: [{ id: 'r1', cells: { name: { text: 'Example row' } } }],
    views: [{ id: 'v1', name: 'Table', type: 'table', filters: [] }], activeViewId: 'v1',
  } },
};

async function open(page: Page, lite = true, mixed = false) {
  const { entry, files, modules } = await buildExample(lite, {
    source: process.env.NOBITA_TEST_BUNDLE !== '1', mixed,
  });
  const requests: string[] = [];
  await page.route('http://example.test/**', route => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (!path) return route.fulfill({
      contentType: 'text/html',
      body: `<main></main><script type="module">
        import * as example from './${entry}';
        window.liteEditor = example.editor;
        window.loadFull = example.loadFull;
      </script>`,
    });
    if (!files.has(path)) return route.abort();
    requests.push(path);
    return route.fulfill({ contentType: 'text/javascript', body: Buffer.from(files.get(path)) });
  });
  await page.goto('http://example.test/');
  await page.waitForFunction(() => !!window.liteEditor);
  return { requests, modules };
}

async function holdModule(page: Page, file: string) {
  const url = '**/' + file;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url, async route => {
    await gate;
    await route.fallback();
  });
  return async () => {
    release();
    await page.evaluate(async path => { await import('/' + path); }, file);
  };
}

async function setBlocks(page: Page, ...blocks: unknown[]) {
  return page.evaluate(value => {
    const editor = window.liteEditor;
    editor.setDoc(value);
    return editor.getDoc();
  }, JSON.stringify({ id: 'example', version: 1, title: '', blocks }));
}

for (const readonly of [false, true]) {
  test('lite DB tab activation preserves focus after lazy loading, readonly=' + readonly, async ({ page }) => {
    await open(page);
    const data = database.props.database;
    const original = await setBlocks(page, {
      ...database, props: { database: {
        ...data, views: [...data.views, { id: 'v2', name: 'Cards', type: 'board' }],
      } },
    });
    await page.evaluate(value => window.liteEditor.setReadonly(value), readonly);
    const tab = page.getByRole('tab', { name: 'Cards' });
    await page.getByRole('tab', { name: 'Table', exact: true }).press('ArrowRight');
    await expect(tab).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tab).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: 'Cards' })).toBeVisible();
    if (readonly) expect(await page.evaluate(() => window.liteEditor.getDoc())).toEqual(original);
  });
}

test('lite text, formatting and mentions download no extra modules', async ({ page }) => {
  const { requests } = await open(page);
  const initial = [...requests];
  expect(await page.evaluate(() => !!customElements.get('nobita-editor'))).toBe(false);
  await page.evaluate(() => window.liteEditor.focus());
  await page.keyboard.insertText('Hello');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.insertText(' ');
  await page.keyboard.type('@');
  await page.getByText('Alice', { exact: true }).first().waitFor();
  await page.keyboard.press('Enter');
  const runs = await page.evaluate(() => window.liteEditor.doc.blocks[0].text);
  expect(runs[0].marks?.bold).toBe(true);
  expect(runs.at(-1)?.marks?.mention?.id).toBe('alice');
  expect(requests).toEqual(initial);
});

test('printing mounts offscreen table and database contents synchronously without loading their UIs', async ({ page }) => {
  const { requests, modules } = await open(page);
  const paragraphs = Array.from({ length: 400 }, (_, i) => ({
    id: 'p' + i, type: 'paragraph', props: {}, text: [{ text: 'Line ' + i }], children: [],
  }));
  const data = database.props.database;
  const filtered = {
    ...database, props: { database: {
      ...data, title: 'Inventory',
      columns: [...data.columns, { id: 'secret', name: 'Hidden', type: 'text', width: 120 }],
      rows: [
        { id: 'r1', cells: { name: { text: 'Example row' }, secret: { text: 'Private cell' } } },
        { id: 'r2', cells: { name: { text: 'Excluded row' } } },
      ],
      views: [{ ...data.views[0], hiddenColumns: ['secret'],
        filters: [{ columnId: 'name', operator: 'contains', value: 'Example' }] }],
    } },
  };
  const expected = await setBlocks(page, ...paragraphs, table('Offscreen cell'), filtered);
  await expect(page.locator('[data-block-id="table"], [data-block-id="database"]')).toHaveCount(0);
  const snapshot = await page.evaluate(() => {
    const { root } = window.liteEditor;
    window.dispatchEvent(new Event('beforeprint'));
    const table = root.querySelector('[data-block-id="table"]')?.textContent;
    const database = root.querySelector('[data-block-id="database"]')?.textContent;
    window.dispatchEvent(new Event('afterprint'));
    return { table, database, mounted: root.querySelectorAll('.nb-block').length };
  });
  expect(snapshot.table).toContain('Offscreen cell');
  expect(snapshot.database).toContain('Inventory');
  expect(snapshot.database).toContain('Name');
  expect(snapshot.database).toContain('Example row');
  expect(snapshot.database).not.toMatch(/Loading|Private cell|Hidden|Excluded row/);
  expect(snapshot.mounted).toBeLessThan(150);
  expect(await page.evaluate(() => window.liteEditor.doc)).toEqual(expected);
  expect(requests).not.toContain(modules['table-view']);
  expect(requests).not.toContain(modules['database-view']);
  await page.evaluate(() => window.liteEditor.scrollToBlock('table'));
  await expect(page.locator('.nb-table-cell').first()).toHaveText('Offscreen cell');
});

test('printing uses current data while a renderer is loading and preserves a failed retry', async ({ page }) => {
  const { modules } = await open(page);
  const release = await holdModule(page, modules['table-view']);
  await page.route('**/' + modules['database-view'], route => route.abort(), { times: 1 });
  await setBlocks(page, table(), database);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await setBlocks(page, table('Updated'), database);
  const printed = await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeprint'));
    const text = window.liteEditor.root.querySelector('.nb-body')!.textContent;
    window.dispatchEvent(new Event('afterprint'));
    return text;
  });
  expect(printed).toContain('Updated');
  expect(printed).toContain('Example row');
  expect(printed).not.toMatch(/Loading|Could not load|Retry/);
  await expect(page.getByText('Loading table…')).toBeVisible();
  await release();
  await expect(page.locator('.nb-table-cell').first()).toHaveText('Updated');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.nb-db')).toContainText('Example row');
});

test('a nested table that finishes loading during print stays printable until afterprint', async ({ page }) => {
  const { modules } = await open(page);
  const release = await holdModule(page, modules['table-view']);
  await setBlocks(page, {
    id: 'parent', type: 'paragraph', text: [{ text: 'Parent' }], props: {},
    children: [table('Nested cell')],
  });
  await expect(page.getByRole('status')).toHaveText('Loading table…');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await release();
  await expect(page.locator('[data-block-id="table"] td')).toHaveText('Nested cell');
  await expect(page.locator('.nb-table-cell')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('.nb-table-cell').first()).toHaveText('Nested cell');
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('lite loads the requested renderer, uses the latest data and restores focus', async ({ page }) => {
  const { requests, modules } = await open(page);
  const release = await holdModule(page, modules['table-view']);
  await setBlocks(page, table());
  await expect(page.getByRole('status')).toHaveText('Loading table…');
  const expected = await setBlocks(page, table('Updated'));
  await page.evaluate(() => window.liteEditor.focus());
  await release();
  const cell = page.locator('.nb-table-cell').first();
  await expect(cell).toHaveText('Updated');
  await expect(cell).toBeFocused();
  expect(await page.evaluate(() => window.liteEditor.doc)).toEqual(expected);
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  expect(await page.evaluate(() => window.liteEditor.doc.blocks[0].props.table?.rows[0].cells.c1.text))
    .toBe('Updated!');
  expect(requests).not.toContain(modules['database-view']);
  await setBlocks(page, database);
  await expect(page.locator('.nb-db')).toContainText('Example row');
  expect(requests).toContain(modules['database-view']);
});

test('a failed import preserves the document and allows a retry', async ({ page }) => {
  const { modules } = await open(page);
  await page.route('**/' + modules['database-view'], route => route.abort(), { times: 1 });
  const before = await setBlocks(page, database);
  await expect(page.getByRole('status')).toContainText('Could not load database.');
  expect(await page.evaluate(() => window.liteEditor.doc)).toEqual(before);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.nb-db')).toContainText('Example row');
  expect(await page.evaluate(() => window.liteEditor.doc)).toEqual(before);
});

test('undoing a pasted HTML table while loading does not resurrect it', async ({ page }) => {
  const { modules } = await open(page);
  const release = await holdModule(page, modules['table-view']);
  const before = await page.evaluate(() => {
    const editor = window.liteEditor;
    editor.focus();
    const doc = editor.doc;
    const data = new DataTransfer();
    data.setData('text/html', '<table><tr><td>Pasted</td><td>Cell</td></tr></table>');
    editor.root.querySelector('.nb-text')!.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, clipboardData: data })
    );
    return doc;
  });
  await expect(page.getByRole('status')).toBeVisible();
  expect(await page.evaluate(() => window.liteEditor.undo())).toBe(true);
  await release();
  expect(await page.evaluate(() => window.liteEditor.doc)).toEqual(before);
  await expect(page.locator('.nb-table')).toHaveCount(0);
  await page.evaluate(() => window.liteEditor.redo());
  await expect(page.locator('.nb-table-cell').first()).toHaveText('Pasted');
});

test('destroy invalidates a pending renderer even in the detached block', async ({ page }) => {
  const { modules } = await open(page);
  const release = await holdModule(page, modules['database-view']);
  await setBlocks(page, database);
  const block = await page.locator('.nb-block').first().elementHandle();
  await page.evaluate(() => window.liteEditor.destroy());
  await release();
  expect(await block!.evaluate(node => !!node.querySelector('.nb-db'))).toBe(false);
});

test('lite can share the page with the full custom element', async ({ page }) => {
  await open(page, true, true);
  await setBlocks(page, table());
  await expect(page.locator('.nb-table-cell').first()).toHaveText('Original');
  const registered = await page.evaluate(async () => {
    const { NobitaEditorElement } = await window.loadFull();
    const element = document.createElement('nobita-editor') as InstanceType<typeof NobitaEditorElement>;
    element.doc = window.liteEditor.doc;
    document.body.append(element);
    return element instanceof NobitaEditorElement && !!element.shadowRoot?.querySelector('.nb-table');
  });
  expect(registered).toBe(true);
  await expect(page.locator('.nb-table')).toHaveCount(2);
});

test('the full entry still registers and renders both views synchronously', async ({ page }) => {
  const { requests } = await open(page, false);
  const initial = [...requests];
  expect(await page.evaluate(() => !!customElements.get('nobita-editor'))).toBe(true);
  await setBlocks(page, table(), database);
  await expect(page.locator('.nb-table-cell').first()).toHaveText('Original');
  await expect(page.locator('.nb-db')).toContainText('Example row');
  expect(requests).toEqual(initial);
});

for (const kind of ['table', 'database'] as const) {
  test('retry replaces all waiting ' + kind + ' placeholders', async ({ page }) => {
    const { modules } = await open(page);
    await page.route('**/' + modules[kind + '-view'], route => route.abort(), { times: 1 });
    const block = kind === 'table' ? table() : database;
    await setBlocks(page, block, { ...block, id: 'second' });
    const retry = page.getByRole('button', { name: 'Retry' });
    await expect(retry).toHaveCount(2);
    await retry.first().click();
    await expect(page.locator(kind === 'table' ? '.nb-table-cell' : '.nb-db-rich-text')).toHaveCount(2);
    await expect(retry).toHaveCount(0);
  });
}
test('lite adopts styles on demand once per root and removes them on destroy', async ({ page }) => {
  const { modules, requests } = await open(page);
  const count = () => page.evaluate(() => window.liteEditor.root.adoptedStyleSheets.length);
  expect(await count()).toBe(1);
  expect(requests).not.toContain(modules['database-styles']);
  await setBlocks(page, table(), { ...table(), id: 'second' });
  await expect(page.locator('.nb-table-grid')).toHaveCount(2);
  await expect(page.locator('.nb-table-grid').first()).toHaveCSS('table-layout', 'fixed');
  expect(await count()).toBe(2);
  expect(requests).toContain(modules['grid-dom']);
  expect(requests).not.toContain(modules['database-dom']);
  expect(requests).not.toContain(modules['database-fields']);
  await setBlocks(page, database, table());
  await expect(page.locator('.nb-db')).toHaveCSS('margin-top', '8px');
  expect(await count()).toBe(3);
  expect(requests).toContain(modules['database-dom']);
  expect(requests).toContain(modules['database-fields']);
  await page.evaluate(() => window.liteEditor.destroy());
  expect(await count()).toBe(0);
});
