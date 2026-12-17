import { checkUpdate, counts, measureUpdates } from './benchmark-check.mjs';
import { measureScenarios } from './benchmark-scenarios.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const root = process.cwd();
const port = process.env.BENCH_PORT || '4174';
const url = 'http://127.0.0.1:' + port;
const baselinePath = join(root, 'benchmarks', 'perf-baseline.json');
const strict = process.argv.includes('--strict');
const write = process.argv.includes('--write');
const baseBundle = process.env.BENCH_BASE_BUNDLE;
if (baseBundle && (write || process.env.NOBITA_TEST_BUNDLE !== '1')) {
  throw new Error('A comparison requires production bundles and cannot update the local baseline');
}

async function reachable() {
  try {
    const response = await fetch(url);
    return response.ok;
  } catch {
    return false;
  }
}

let server = null;
if (!(await reachable())) {
  server = spawn(
    'pnpm',
    ['exec', 'vite', '--config', 'tests/browser/vite.config.ts', '--port', port],
    { cwd: root, stdio: 'inherit' }
  );
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await reachable()) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!(await reachable())) {
    server.kill();
    throw new Error('Vite fixture did not start');
  }
}

const browser = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
console.log(process.platform, process.arch, process.version, browser.version(), process.env.NOBITA_TEST_BUNDLE === '1' ? 'bundle' : 'source');
async function openFixture(bundle) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  let loaded = false;
  if (bundle) {
    // Both pages use the candidate's fixture and data generator. Only the
    // standalone editor response differs. No old benchmark code is invoked.
    const body = readFileSync(bundle);
    await page.route(/\/nobita\.js(?:\?.*)?$/, async route => {
      loaded = true;
      await route.fulfill({ contentType: 'text/javascript', body });
    });
  }
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true);
  if (bundle && !loaded) throw new Error(`Fixture did not request the bundle: ${bundle}`);
  return page;
}

const result = {};
const baseline = !baseBundle && existsSync(baselinePath)
  ? JSON.parse(readFileSync(baselinePath, 'utf8'))
  : {};

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return [0.5, 0.95].map(q => sorted[Math.ceil(q * sorted.length) - 1].toFixed(2)).join('/');
}
const measure = page => count => page.evaluate(n => window.__benchSetSize(n), count);
async function run() {
  const reference = baseBundle && await openFixture(baseBundle);
  const page = await openFixture(baseBundle && join(root, 'packages/element/dist/nobita.js'));
  const candidate = measure(page);
  const previous = reference && measure(reference);
  for (const count of counts) {
    const { current, before } = await measureUpdates(count, candidate, previous);
    result[count] = current;
    if (previous) baseline[count] = before;
    console.log(`same-ID setDoc ${count} blocks: ${current.toFixed(2)} ms (${previous ? '6 rounds, ' : ''}median of 5)`);
  }
  if (reference) await reference.close();

  // Time the browser work within a frame, including layout but excluding the wait for vsync.
  const interaction = await page.evaluate(async () => {
    const host = window.__host;
    const body = host.shadowRoot.querySelector('.nb-body');
    const nextFrame = () => new Promise(requestAnimationFrame);
    const input = [], scroll = [];
    let mounted = 0;
    for (let i = 1; i <= 15; i++) {
      await nextFrame();
      let start;
      requestAnimationFrame(() => { start = performance.now(); });
      window.scrollTo(0, document.documentElement.scrollHeight * i / 16);
      window.dispatchEvent(new Event('scroll'));
      await nextFrame();
      const nodes = body.querySelectorAll(':scope > .nb-block');
      mounted = Math.max(mounted, nodes.length);
      body.getBoundingClientRect();
      scroll.push(performance.now() - start);
      const block = [...nodes].find(el => {
        const y = el.getBoundingClientRect().top;
        return y >= 0 && y < innerHeight;
      });
      if (!block) throw new Error('Viewport has no mounted block');
      host.editor.focus(block.dataset.blockId, 0);
      await nextFrame();
      start = performance.now();
      body.dispatchEvent(new InputEvent('beforeinput', {
        inputType: 'insertText', data: 'x', bubbles: true, cancelable: true,
      }));
      body.getBoundingClientRect();
      input.push(performance.now() - start);
      if (!block.querySelector('.nb-text').textContent.startsWith('x')) throw new Error('Input was not committed');
    }
    return { scroll, input, mounted };
  });
  const interactionMax = Math.max(...interaction.scroll, ...interaction.input);
  console.log(`10k blocks, 15 frames: input max ${Math.max(...interaction.input).toFixed(2)} ms, scroll max ${Math.max(...interaction.scroll).toFixed(2)} ms, ${interaction.mounted} mounted blocks max`);

  const formulas = [];
  for (let i = 0; i < 15; i++) formulas.push(await page.evaluate(() => window.__benchFormulas()));
  const formulaMedian = formulas.sort((a,b) => a-b)[7];
  console.log(`100 rows × 5 formulas: ${formulaMedian.toFixed(2)} ms (median of 15 full evaluations)`);
  console.log('input, scroll p50/p95 ms', stats(interaction.input), stats(interaction.scroll));
  for (const n of [200, 10000]) {
    const runs = await page.evaluate(count => {
      const times = [];
      const host = window.__host;
      for (let i = 0; i < 15; i++) {
        const doc = {
          id: 'doc-' + i, version: 1, title: '',
          blocks: Array.from({ length: count }, (_, j) => ({
            id: i + '-' + j, type: 'paragraph', props: {}, children: [], text: [{text: 'Block ' + j}],
          })),
        };
        const other = document.createElement('nobita-editor');
        other.doc = doc;
        let start = performance.now();
        host.after(other);
        other.getBoundingClientRect();
        const mount = performance.now() - start;
        other.remove();
        host.getBoundingClientRect();
        start = performance.now();
        host.doc = doc;
        const replace = performance.now() - start;
        host.getBoundingClientRect();
        const layout = performance.now() - start;
        doc.blocks[0].text[0].text += ' updated';
        start = performance.now();
        host.doc = doc;
        host.getBoundingClientRect();
        times.push([mount, replace, layout, performance.now() - start]);
      }
      return times;
    }, n);
    console.log(n, 'blocks p50/p95 ms (mount+layout, fresh IDs, fresh+layout, update+layout)',
      ...runs[0].map((_, i) => stats(runs.map(row => row[i]))));
  }
  await measureScenarios(page, stats);
  return { formulaMedian, interactionMax, mounted: interaction.mounted };
}

const { formulaMedian, interactionMax, mounted } = await run().finally(async () => {
  if (server) server.kill();
  await browser.close();
});

let failed = strict && (formulaMedian >= 2 || interactionMax > 16.6 || mounted >= 150);
if (formulaMedian >= 2) console.warn('  warning: formula evaluation reached the 2 ms limit');
for (const count of counts) {
  const before = baseline[count];
  if (baseBundle && before === undefined) throw new Error(`Missing reference for ${count} blocks`);
  const warnings = checkUpdate(count, result[count], before);
  if (before !== undefined) {
    const change = (result[count] / before - 1) * 100;
    console.log(`  ${count} blocks: ${before.toFixed(2)} -> ${result[count].toFixed(2)} ms (${change.toFixed(1)}%)`);
  }
  for (const warning of warnings) console.warn('  warning: ' + warning);
  if (strict && warnings.length) failed = true;
}

if (write) {
  mkdirSync(join(root, 'benchmarks'), { recursive: true });
  writeFileSync(baselinePath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`wrote ${baselinePath}`);
}
if (failed) process.exitCode = 1;
