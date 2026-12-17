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
const limits = { 200: 2.6, 1000: 10, 3000: 12, 10000: 15 };
const counts = Object.keys(limits).map(Number);
const samples = 5;
const threshold = 0.5;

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
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(url);
await page.waitForFunction(() => window.__ready === true);

const result = {};
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return [0.5, 0.95].map(q => sorted[Math.ceil(q * sorted.length) - 1].toFixed(2)).join('/');
}
for (const count of counts) {
  // Prime once with the same IDs so the existing strict limits apply to updates only.
  await page.evaluate(n => window.__benchSetSize(n), count);
  const values = [];
  for (let sample = 0; sample < samples; sample += 1) {
    values.push(
      await page.evaluate(n => window.__benchSetSize(n), count)
    );
  }
  values.sort((a, b) => a - b);
  result[count] = values[Math.floor(values.length / 2)] ?? 0;
  console.log(
    `same-ID setDoc ${String(count).padStart(4)} blocks: ${result[count].toFixed(1)} ms (median of ${samples})`
  );
}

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
await browser.close();
if (server) server.kill();

const baseline = existsSync(baselinePath)
  ? JSON.parse(readFileSync(baselinePath, 'utf8'))
  : {};
let failed = strict && (formulaMedian >= 2 || interactionMax > 16.6 || interaction.mounted >= 150);
if (formulaMedian >= 2) console.warn('  warning: formula evaluation reached the 2 ms limit');
for (const count of counts) {
  if (result[count] > limits[count]) {
    console.warn(`  warning: ${count} blocks exceeded ${limits[count]} ms`);
    if (strict) failed = true;
  }
  const before = baseline[count];
  if (before === undefined) continue;
  const delta = (result[count] - before) / before;
  const change = `${(delta * 100).toFixed(1)}%`;
  console.log(`  ${count} blocks vs baseline: ${change}`);
  if (delta > threshold) {
    console.warn(`  warning: more than ${threshold * 100}% slower`);
    if (strict) failed = true;
  }
}

if (write) {
  mkdirSync(join(root, 'benchmarks'), { recursive: true });
  writeFileSync(baselinePath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`wrote ${baselinePath}`);
}
if (failed) process.exitCode = 1;
