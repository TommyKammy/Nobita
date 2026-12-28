// Run after pnpm build in both checkouts. The reference only needs the full React entry.
import { chromium } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { build } = createRequire(resolve('packages/element/package.json'))('esbuild');
const browser = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});

async function open(root) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: resolve(root, 'packages/react'),
      contents: `
        import { createElement, createRef, useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import { NobitaEditor } from '@nobita-editor/react';

        const ref = createRef();
        const host = document.querySelector('main');
        const root = createRoot(host);
        const seed = JSON.stringify({ id: 'bench', blocks: Array.from({ length: 1000 },
          (_, i) => ({ id: 'b' + i, type: 'paragraph', text: [{ text: 'Row ' + i }] })) });
        let replacements = 0;
        let changes = 0;
        function App() {
          const [doc, setDoc] = useState(seed);
          return createElement(NobitaEditor, {
            doc, ref,
            onChange(next, meta) {
              if (meta.source !== 'replace') {
                changes++;
                setDoc(JSON.stringify(next));
              }
            },
          });
        }
        flushSync(() => root.render(createElement(App)));
        const editor = ref.current.element.editor;
        let serial = 0;
        window.sample = count => {
          const samples = [];
          replacements = changes = 0;
          host.getBoundingClientRect();
          for (let i = 0; i < count; i++) {
            const text = 'Edit ' + serial++;
            let edited;
            const start = performance.now();
            flushSync(() => editor.store.update(doc => {
              const blocks = doc.blocks.slice();
              blocks[0] = { ...blocks[0], text: [{ text }] };
              edited = { ...doc, blocks };
              return edited;
            }));
            host.getBoundingClientRect();
            samples.push(performance.now() - start);
            // An effect cleanup may detach the listener during replacement, so compare the documents directly.
            if (editor.store.doc !== edited) replacements++;
            if (editor.root.querySelector('.nb-text').textContent !== text) throw Error('Lost edit');
          }
          if (changes !== count) throw Error('Unexpected change count ' + changes);
          return { samples, replacements };
        };
      `,
    },
    bundle: true, minify: true, write: false, platform: 'browser', target: 'es2022',
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.setContent('<!doctype html><main></main>');
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.evaluate(() => window.sample(10));
  return { root, page, samples: [], replacements: 0 };
}

try {
  const targets = [];
  if (process.argv[2]) targets.push(await open(process.argv[2]));
  targets.push(await open('.'));
  for (let i = 0; i < 6; i++) {
    for (const target of targets) {
      await target.page.bringToFront();
      const batch = await target.page.evaluate(() => window.sample(20));
      target.samples.push(...batch.samples);
      target.replacements += batch.replacements;
    }
    targets.reverse();
  }
  console.log(browser.version(), 'React controlled JSON, 1000 blocks, synchronous edit + feedback + layout');
  for (const { root, samples, replacements } of targets) {
    samples.sort((a, b) => a - b);
    const stats = [0.5, 0.95].map(q => samples[Math.ceil(q * samples.length) - 1].toFixed(2));
    console.log(root, 'p50/p95 ms', stats.join('/'), 'replacements', replacements, '/', samples.length);
  }
} finally {
  await browser.close();
}
