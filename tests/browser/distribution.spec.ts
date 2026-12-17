import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

test.skip(process.env.NOBITA_TEST_BUNDLE !== '1', 'Runs against built artifacts');
const { build } = createRequire(resolve('packages/element/package.json'))('esbuild');

// Bundle consumer code using only compiled entrypoints, without the fixture's source aliases.
async function consumer(page: Page, contents: string) {
  const result = await build({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true, write: false, platform: 'browser', minify: true,
    conditions: ['webpack'], // Automerge's inline WASM browser entry
  });
  await page.route('https://consumer.test/**', async route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({
      contentType: 'text/html', body: '<main></main>',
    });
    if (!['nobita.global.js', 'nobita.collaboration.js'].includes(name)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', path: 'packages/element/dist/' + name });
  });
  await page.goto('https://consumer.test/');
  await page.addScriptTag({ content: result.outputFiles[0].text });
}

test('standalone IIFE loads its collaboration chunk and syncs with compiled Automerge', async ({ page }) => {
  await consumer(page, `
    import { AutomergeCollaborationAdapter } from './packages/collab-automerge/dist/index.js';
    window.Adapter = AutomergeCollaborationAdapter;
  `);
  await page.addScriptTag({ url: '/nobita.global.js' });
  await page.evaluate(async () => {
    const editor = window.Nobita!.createEditor(document.querySelector('main')!);
    editor.setDoc(JSON.stringify({ id: 'doc', blocks: [{ id: 'a', type: 'paragraph', text: [{ text: 'ab' }] }] }));
    const Adapter = (window as any).Adapter;
    const a = new Adapter(editor.getDoc());
    const b = new Adapter(a.save());
    (window as any).sync = () => {
      b.receive(a.save());
      return b.getDoc().blocks[0].text[0].text;
    };
    await editor.setCollaboration(a);
    editor.focus('a', 1);
  });
  await page.keyboard.insertText('あ');
  await expect(page.locator('.nb-text')).toHaveText('aあb');
  expect(await page.evaluate(() => (window as any).sync())).toBe('aあb');
});

test('React applies dictionary and media policy on the first controlled render', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://blocked.test/**', route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await consumer(page, `
    import { createElement } from 'react';
    import { createRoot } from 'react-dom/client';
    import { NobitaEditor } from './packages/react/dist/index.js';
    createRoot(document.querySelector('main')).render(createElement(NobitaEditor, {
      dictionary: { Untitled: '無題' },
      doc: JSON.stringify({ blocks: [{ id: 'photo', type: 'image', props: { src: 'https://blocked.test/img' } }] }),
      sanitizeMediaUrl: () => { document.body.dataset.checked = 'yes'; return null; },
      onBlockedMediaUrl: () => document.body.dataset.blocked = 'yes',
    }));
  `);
  await expect(page.locator('body')).toHaveAttribute('data-checked', 'yes');
  await expect(page.locator('body')).not.toHaveAttribute('data-blocked');
  await expect(page.locator('.nb-title')).toHaveAttribute('data-placeholder', '無題');
  await expect(page.locator('img.nb-image')).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('production demo keeps a future workspace intact when editing the fallback', async ({ page }) => {
  const original = JSON.stringify({ pages: { a: { doc: { id: 'a', version: 2, blocks: [] } } } });
  await page.addInitScript(raw => localStorage.setItem('nobita.demo.v2', raw), original);
  await page.route('http://demo.test/**', async route => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (name !== 'index.html' && !/^assets\/[\w.-]+$/.test(name)) return route.abort();
    return route.fulfill({
      contentType: name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html',
      body: await readFile('apps/demo/dist/' + name),
    });
  });
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto('http://demo.test/');
  await expect(page.locator('#save-text')).toBeVisible();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download original' }).click();
  expect(await readFile(await (await saved).path(), 'utf8')).toBe(original);
  const title = page.locator('.nb-title').first();
  await title.fill('Edited fallback');
  await expect(title).toHaveText('Edited fallback');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await page.evaluate(() => localStorage.getItem('nobita.demo.v2'))).toBe(original);
});
test('two cooperating tabs cannot both save the same Web Storage revision', async ({ page, context }) => {
  const store = `
    import { LocalStorageDocumentStore } from './packages/storage/dist/index.js';
    const db = new LocalStorageDocumentStore();
    window.write = async (version) => {
      try {
        await db.save({ id: 'a', version: 1, title: 'Test', blocks: [] }, { version });
        return 'saved';
      } catch (error) { return error.name; }
    };
  `;
  const other = await context.newPage();
  await Promise.all([consumer(page, store), consumer(other, store)]);
  const write = (tab: Page, version: number) => tab.evaluate(n => (window as any).write(n), version);
  expect(await write(page, 0)).toBe('saved');
  // Hold the key until both writes queue, so an accidental unlocked path fails deterministically.
  await page.evaluate(() => new Promise<void>(ready => {
    void navigator.locks.request('nobita:doc:a', () => new Promise<void>(release => {
      (window as any).release = release;
      ready();
    }));
  }));
  const writes = Promise.all([write(page, 1), write(other, 1)]);
  try {
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).pending?.length)).toBe(2);
  } finally {
    await page.evaluate(() => (window as any).release());
  }
  const results = await writes;
  expect(results.sort()).toEqual(['DocumentConflictError', 'saved']);
});
test('React forwards both disabled and configured virtualization on mount', async ({ page }) => {
  await consumer(page, `
    import { createElement } from 'react';
    import { createRoot } from 'react-dom/client';
    import { NobitaEditor } from './packages/react/dist/index.js';
    for (const virtualize of [false, { threshold: 80, overscanPx: 0 }]) {
      const doc = JSON.stringify({ blocks: Array.from({ length: virtualize ? 180 : 320 },
        (_, i) => ({ id: 'p' + i, type: 'paragraph', text: [{ text: 'row' }] })) });
      createRoot(document.body.appendChild(document.createElement('div')))
        .render(createElement(NobitaEditor, { doc, virtualize }));
    }
  `);
  const hosts = page.locator('nobita-editor');
  await expect(hosts.first().locator('.nb-text')).toHaveCount(320);
  await hosts.last().scrollIntoViewIfNeeded();
  await expect(hosts.last().locator('[data-block-id="p0"], [data-block-id="p179"]')).not.toHaveCount(2);
  await expect.poll(() => hosts.last().locator('.nb-text').count()).toBeGreaterThan(1);
  expect(await hosts.last().locator('.nb-text').count()).toBeLessThan(100);
});
