import { expect, test, type Page } from '@playwright/test';
import type { NobitaEditor } from '@nobita/element/lite';
import { buildExample } from '../../packages/element/scripts/lite-bundles.mjs';

declare global {
  interface Window {
    liteEditor: NobitaEditor;
    loadFull: () => Promise<typeof import('@nobita/element')>;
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
