// Run after pnpm build. Optionally pass another built checkout to compare.
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const browser = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
async function open(root) {
  const bundle = await readFile(resolve(root, 'packages/element/dist/nobita.js'));
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route('https://render.test/**', route => route.request().url().endsWith('.js')
    ? route.fulfill({ contentType: 'text/javascript', body: bundle })
    : route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }));
  await page.goto('https://render.test/');
  await page.evaluate(async () => {
    const { createEditor } = await import('/editor.js');
    const host = document.querySelector('main');
    const editor = createEditor(host);
    const frame = () => new Promise(requestAnimationFrame);
    const layout = () => host.getBoundingClientRect();
    let serial = 0;
    window.runScenario = async (kind, count) => {
      const prefix = 'd' + serial++ + '-';
      const columns = Array.from({ length: 4 }, (_, i) => ({ id: 'c' + i, name: 'Col ' + i, type: 'text' }));
      const database = kind === 'db';
      const leaves = Array.from({ length: count }, (_, i) => database
        ? { id: prefix + i, cells: Object.fromEntries(columns.map(c => [c.id, { text: c.id + ' row ' + i }])) }
        : { id: prefix + i, type: 'paragraph', text: [{ text: 'Line ' + i }] });
      const rows = kind === 'tree'
        ? Array.from({ length: count / 25 }, (_, i) => ({
            id: prefix + 'g' + i, type: 'paragraph', text: [{ text: 'Group ' + i }],
            children: leaves.slice(i * 25, (i + 1) * 25),
          }))
        : leaves;
      const blocks = database
        ? [{ id: prefix, type: 'database', props: { database: { variant: 'database', columns, rows } } }]
        : [{ id: prefix, type: 'paragraph', text: [{ text: 'Parent' }], children: rows }];
      editor.setDoc({ id: 'reset', version: 1, blocks: [] });
      window.scrollTo(0, 0);
      await frame();
      layout();
      let start = performance.now();
      editor.setDoc({ id: prefix, version: 1, title: '', blocks });
      layout();
      const mount = performance.now() - start;
      await frame();
      await frame();
      const selector = database ? 'tbody tr[data-row-id]' : '.nb-children .nb-block';
      const mounted = editor.root.querySelectorAll(selector).length;
      const doc = editor.doc;
      const block = doc.blocks[0];
      const db = block.props.database;
      const list = [...(db ? db.rows : block.children)];
      list[0] = db
        ? { ...list[0], cells: { ...list[0].cells, c0: { text: 'changed' } } }
        : { ...list[0], text: [{ text: 'changed' }] };
      const next = db
        ? { ...block, props: { ...block.props, database: { ...db, rows: list } } }
        : { ...block, children: list };
      start = performance.now();
      editor.store.update(() => ({ ...doc, blocks: [next] }));
      layout();
      const update = performance.now() - start;
      if (!editor.root.querySelector(selector)?.textContent.includes('changed')) throw Error('Missing edit');
      const last = database ? '[data-row-id="' + leaves.at(-1).id + '"]' : '[data-block-id="' + leaves.at(-1).id + '"]';
      await frame();
      // Start after the current frame. Read after all scroll handlers' RAFs,
      // including those enqueued by the scroll event in the next frame.
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
      window.scrollTo(0, document.documentElement.scrollHeight);
      for (let i = 0; i < 10; i++) {
        await frame();
        await new Promise(resolve => setTimeout(resolve, 0));
        const rect = editor.root.querySelector(last)?.getBoundingClientRect();
        if (rect?.bottom > 0 && rect.top < innerHeight) break;
        if (i === 9) throw Error('Missing end of ' + kind + ' ' + count);
      }
      const jump = performance.now() - start;
      await frame();
      await frame();
      // Scroll by 300 px per frame. Measure event dispatch through layout,
      // excluding the wait for vsync. Sample the viewport after each frame.
      let scrollMax = 0;
      for (let i = 0; i < 12; i++) {
        await new Promise(resolve => {
          window.addEventListener('scroll', () => {
            const t = performance.now();
            requestAnimationFrame(() => {
              layout();
              scrollMax = Math.max(scrollMax, performance.now() - t);
              resolve();
            });
          }, { once: true });
          window.scrollBy(0, -300);
        });
        const hit = editor.root.elementFromPoint(innerWidth / 2, innerHeight / 2);
        if (!hit?.closest(selector)) throw Error('Missing viewport content: ' + kind + ' ' + count);
      }
      return { mount, update, jump, scrollMax, mounted };
    };
  });
  return page;
}

try {
  const roots = process.argv[2] ? [process.argv[2], '.'] : ['.'];
  const pages = [];
  for (const root of roots) pages.push(await open(root));
  console.log(browser.version(), 'p50/p95 ms including layout, jump includes frame wait, scrollMax is max of 12 steps, mounted in rows/blocks');
  const rounds = Number(process.env.ROUNDS ?? 20);
  for (const [kind, count] of [['db', 200], ['db', 1000], ['children', 2000], ['tree', 2000]]) {
    const samples = pages.map(() => []);
    for (let i = -1; i < rounds; i++) {
      for (const j of i % 2 ? [...pages.keys()].reverse() : pages.keys()) {
        await pages[j].bringToFront();
        const result = await pages[j].evaluate(args => window.runScenario(...args), [kind, count]);
        if (i >= 0) samples[j].push(result);
      }
    }
    for (const [i, series] of samples.entries()) {
      const stats = Object.keys(series[0]).map(key => {
        const values = series.map(row => row[key]).sort((a, b) => a - b);
        return key + '=' + [0.5, 0.95].map(q => values[Math.ceil(rounds * q) - 1].toFixed(2)).join('/');
      });
      console.log(roots[i], kind, count, ...stats);
    }
  }
} finally {
  await browser.close();
}
