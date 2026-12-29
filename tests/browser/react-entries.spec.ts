import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { basename, resolve } from 'node:path';

test.skip(process.env.NOBITA_TEST_BUNDLE !== '1', 'Exercises the compiled package exports');
const { build } = createRequire(resolve('packages/element/package.json'))('esbuild');

async function openReact(page: Page, lite: boolean) {
  // Resolve the self-reference through package.json, with code splitting enabled.
  const result = await build({
    stdin: {
      resolveDir: resolve('packages/react'),
      contents: `
        import { createElement, createRef, useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { NobitaEditor } from '@nobita-editor/react${lite ? '/lite' : ''}';
        const ref = createRef();
        const log = window.events = [];
        const root = createRoot(document.querySelector('main'));
        const card = { id: 'widget', type: 'custom:widget', props: { data: 42 } };
        const initial = JSON.stringify({ id: 'page', blocks: [
          { id: 'text', type: 'paragraph', text: [{ text: 'Alpha' }] }, card,
        ] });
        const install = name => editor => {
          log.push('install ' + name);
          const remove = editor.registerCustomBlock('custom:widget', (block, readonly, signal) => {
            signal.addEventListener('abort', () => log.push('abort ' + name));
            return name + ' ' + block.props.data;
          });
          return () => { log.push('remove ' + name); remove(); };
        };
        const extensions = [install('First'), install('Second')];
        function App() {
          const [doc, setDoc] = useState(initial);
          const [plugins, setPlugins] = useState(extensions);
          const [revision, update] = useState(0);
          Object.assign(window, {
            replace: blocks => setDoc(JSON.stringify({ id: 'external', blocks })),
            rerender: () => update(1),
            change: () => setPlugins([install('Next')]),
            unmount: () => root.unmount(),
            handle: ref,
          });
          return createElement(NobitaEditor, {
            ref, doc, extensions: plugins, allowedBlockTypes: ['quote'], dictionary: { Untitled: '無題' },
            onRelationSync() {},
            onChange(next, { source }) {
              log.push(source + ':' + revision);
              if (source !== 'replace') setDoc(JSON.stringify(next));
            },
          });
        }
        root.render(createElement(App));
      `,
    },
    bundle: true, splitting: true, minify: true, format: 'esm', target: 'es2022',
    write: false, metafile: true, outdir: 'out', entryNames: 'entry',
  });
  const files = new Map<string, Uint8Array>(result.outputFiles.map((f: { path: string; contents: Uint8Array }) =>
    [basename(f.path), f.contents]));
  const requests: string[] = [];
  await page.route('https://react.test/**', route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><main></main><script type="module" src="/entry.js"></script>',
    });
    if (!files.has(name)) return route.abort();
    requests.push(name);
    return route.fulfill({ contentType: 'text/javascript', body: Buffer.from(files.get(name)!) });
  });
  await page.goto('https://react.test/');
  await expect(page.locator(lite ? 'nobita-editor-lite' : 'nobita-editor')).toBeVisible();
  await expect(page.locator('.nb-custom')).toHaveText('Second 42');
  await expect(page.locator('.nb-title')).toHaveAttribute('data-placeholder', '無題');
  return (file: string) => requests.some(name =>
    Object.keys(result.metafile.outputs['out/' + name].inputs).some(path => path.endsWith('/' + file + '.js')));
}

for (const lite of [false, true]) {
  test('React ' + (lite ? 'lite' : 'full') + ' restricts conversions on mount', async ({ page }) => {
    await openReact(page, lite);
    await page.locator('[data-block-id="text"] .nb-text').click();
    await page.keyboard.press('ControlOrMeta+Alt+1');
    expect(await page.evaluate(() => (window as any).handle.current.getDoc().blocks[0].type)).toBe('paragraph');
  });

  test('React ' + (lite ? 'lite' : 'full') + ' preserves JSON feedback, undo and extension ownership', async ({ page }) => {
    await openReact(page, lite);
    const text = page.locator('[data-block-id="text"] .nb-text');
    await page.evaluate(() => {
      const w = window as any;
      w.refreshes = 0;
      w.handle.current.element.editor.observeDatabases(() => w.refreshes++);
      w.rerender();
    });
    await text.click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await expect(text).toHaveText('AlphaX');
    await page.keyboard.press('Control+z');
    await expect(text).toHaveText('Alpha');
    await page.keyboard.press('Control+Shift+z');
    await expect(text).toHaveText('AlphaX');
    const state = await page.evaluate(() => {
      const w = window as any;
      return { events: w.events, refreshes: w.refreshes };
    });
    expect(state.events.slice(0, 2)).toEqual(['install First', 'install Second']);
    expect(state.events.slice(2)).toHaveLength(3);
    expect(state.events.slice(2).every((event: string) => event.endsWith(':1') && !event.startsWith('replace'))).toBe(true);
    expect(state.refreshes).toBe(3);
    await page.evaluate(() => (window as any).change());
    await expect(page.locator('.nb-custom')).toHaveText('Next 42');
    await page.evaluate(() => (window as any).unmount());
    await expect(page.locator('.nb-custom')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).events.slice(-6))).toEqual([
      'remove Second', 'abort Second', 'remove First', 'install Next', 'remove Next', 'abort Next',
    ]);
  });
}

test('React lite downloads database UI on demand, keeps edits and leaves table UI unloaded', async ({ page }) => {
  const requested = await openReact(page, true);
  expect(await page.evaluate(() => !!customElements.get('nobita-editor'))).toBe(false);
  for (const file of ['database-view', 'database-query', 'database-styles', 'table-view', 'table-styles']) {
    expect(requested(file)).toBe(false);
  }
  await page.evaluate(() => (window as any).replace([{
    id: 'db', type: 'database', props: { database: {
      variant: 'database', columns: [{ id: 'name', type: 'text', name: 'Name' }],
      rows: [{ id: 'item', cells: { name: { text: 'Value' } } }],
    } },
  }]));
  const cell = page.locator('.nb-db-text');
  await expect(cell).toHaveText('Value');
  expect(requested('database-view')).toBe(true);
  expect(requested('database-query')).toBe(true);
  expect(requested('table-view')).toBe(false);
  await cell.click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(cell).toHaveText('Value!');
  expect(await page.evaluate(() => (window as any).handle.current.getDoc().blocks[0].props.database.rows[0].cells.name.text)).toBe('Value!');
  await page.evaluate(() => (window as any).handle.current.undo());
  await expect(cell).toHaveText('Value');
});
