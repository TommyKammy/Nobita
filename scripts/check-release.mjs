// Read only the shipped archives. Never rely on a workspace import for the editor.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';

const version = JSON.parse(readFileSync(new URL('../packages/element/package.json', import.meta.url))).version;
const name = 'nobita-' + version;
const dir = fileURLToPath(new URL('../dist/release/' + name + '/', import.meta.url));
const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n');
const zip = name + '-standalone.zip';
const expected = new Set([zip, ...['core', 'element', 'storage', 'react', 'collab-yjs', 'collab-automerge']
  .map(pkg => `nobita-editor-${pkg}-${version}.tgz`)]);
for (const line of sums) {
  const [hash, file] = line.split('  ');
  assert(expected.delete(file), 'Unexpected file: ' + file);
  assert.equal(createHash('sha256').update(readFileSync(join(dir, file))).digest('hex'), hash, file);
}
assert.equal(expected.size, 0, 'Incomplete SHA256SUMS');

const tmp = mkdtempSync(join(tmpdir(), 'nobita-check-'));
const folder = join(tmp, name);
let browser;
try {
  execFileSync('unzip', ['-q', join(dir, zip), '-d', tmp]);
  browser = await chromium.launch(process.env.CHROME ? { channel: 'chrome' } : {});
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(join(folder, 'index.html')).href);
  await page.locator('.nb-text').first().click();
  await page.keyboard.insertText('ノート');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), 'note.json');
  const contents = readFileSync(await download.path(), 'utf8');
  const doc = JSON.parse(contents);
  assert.equal(doc.version, 1);
  assert.equal(doc.blocks[0].text[0].text, 'ノート');

  // Reopen the IIFE export with the ESM build and Japanese dictionary.
  await page.route('https://release.test/**', route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    if (!file) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' });
    if (!['nobita.js', 'locales/ja.js'].includes(file)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', path: join(folder, file) });
  });
  await page.goto('https://release.test/');
  await page.evaluate(async json => {
    const { createEditor } = await import('/nobita.js');
    const { ja } = await import('/locales/ja.js');
    createEditor(document.querySelector('main'), { dictionary: ja }).setDoc(json);
  }, contents);
  await expect(page.locator('.nb-text').first()).toHaveText('ノート');
  assert.deepEqual(errors, []);
  console.log(name, browser.version(), 'checksums, offline editing, JSON download and ESM reload passed');
} finally {
  await browser?.close();
  rmSync(tmp, { recursive: true, force: true });
}
