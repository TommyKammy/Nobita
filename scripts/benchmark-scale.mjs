// Compare two built checkouts in one browser. No dev server or baseline updates.
import { chromium } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';

const { build } = createRequire(resolve('packages/element/package.json'))('esbuild');
const base = process.argv[2];
if (!base) throw new Error('Pass the path to a built reference checkout');

async function open(browser, root) {
  const editor = await readFile(resolve(root, 'packages/element/dist/nobita.js'));
  const { outputFiles } = await build({
    stdin: { resolveDir: resolve(root), contents: `
      export { diffDocs, removeBlocks, DatabaseEvalContext } from './packages/core/dist/index.js';
      export { YjsCollaborationAdapter } from './packages/collab-yjs/dist/index.js';
      export { Doc as YDoc } from 'yjs';
    ` },
    bundle: true, minify: true, write: false, format: 'esm', target: 'es2022',
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route('https://bench.test/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<main></main>' });
    const body = path === '/editor.js' ? editor : outputFiles[0].text;
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.goto('https://bench.test/');
  await page.evaluate(async () => {
    const { createEditor } = await import('/editor.js');
    const { diffDocs, removeBlocks, DatabaseEvalContext, YjsCollaborationAdapter, YDoc } =
      await import('/core.js');
    const blocks = Array.from({ length: 10000 }, (_, i) => ({
      id: 'p' + i, type: 'paragraph', text: [{ text: 'Line ' + i }], children: [], props: {},
    }));
    const doc = { version: 1, id: 'bench', title: '', blocks };
    const editor = createEditor(document.querySelector('main'), { doc });
    const ids = blocks.slice(-2000).reverse().map(b => b.id);
    const remove = new Set(ids);
    const rotate = doc => ({ ...doc, blocks: [doc.blocks.at(-1), ...doc.blocks.slice(0, -1)] });
    const next = rotate(doc);
    const db = {
      variant: 'database',
      columns: [{ id: 'f', name: 'Total', type: 'formula',
        formula: { expression: '2*3', format: { numberFormat: 'number', decimals: 2 } } }],
      rows: Array.from({ length: 1000 }, (_, i) => ({ id: 'r' + i, cells: {} })),
    };
    const y = new YjsCollaborationAdapter(new YDoc(), { ...doc, blocks: blocks.slice(0, 1000) });
    window.run = () => {
      const result = {};
      function time(name, action) {
        const start = performance.now();
        const value = action();
        result[name] = performance.now() - start;
        return value;
      }
      editor.clearBlockSelection();
      time('select 2000/10000', () => editor.selectBlocks(ids));
      if (editor.getSelectedBlockIds().length !== ids.length) throw new Error('Missing selection');
      const removed = time('remove 2000/10000', () => removeBlocks(doc, remove));
      if (removed.doc.blocks.length !== 8000) throw new Error('Missing removal');
      const patches = time('diff 10000', () => diffDocs(doc, next));
      result['move patches'] = patches.filter(p => p.type === 'moveBlock').length;
      const rows = time('format 1000', () => new DatabaseEvalContext().project(db).rows);
      if (rows.at(-1).cells.f.text !== '6') throw new Error('Invalid formula');
      const previous = y.getDoc();
      const target = rotate(previous);
      time('Yjs reorder 1000', () => y.applyLocalChange(
        { previous, doc: target, source: 'input', selection: null }, diffDocs(previous, target)
      ));
      if (y.getDoc().blocks.some((b, i) => b.id !== target.blocks[i].id))
        throw new Error('Invalid Yjs order');
      return result;
    };
  });
  return page;
}

const browser = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
try {
  console.log(browser.version(), 'milliseconds except patch counts');
  const pages = [await open(browser, base), await open(browser, '.')];
  const samples = [[], []];
  for (let round = 0; round < 6; round++) {
    for (const i of round % 2 ? [1, 0] : [0, 1]) {
      const page = pages[i];
      await page.bringToFront();
      if (!round) await page.evaluate(() => { window.run(); window.run(); });
      for (let j = 0; j < 5; j++) samples[i].push(await page.evaluate(() => window.run()));
    }
  }
  for (const key of Object.keys(samples[0][0])) {
    const stats = samples.map(series => {
      const values = series.map(row => row[key]).sort((a, b) => a - b);
      return [0.5, 0.95].map(q => values[Math.ceil(values.length * q) - 1].toFixed(2)).join('/');
    });
    console.log(key, 'p50/p95', ...stats);
  }
} finally {
  await browser.close();
}
