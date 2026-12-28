import { expect, test } from '@playwright/test';
import type { createEditor } from '@nobita-editor/element';

declare global {
  interface Window {
    strictStyleFixture: {
      createEditor: typeof createEditor;
      editor: ReturnType<typeof createEditor>;
      hostSheet: CSSStyleSheet;
      violations: string[];
    };
  }
}

test('styles editors and the table of contents under strict CSP', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const response = await page.goto('/strict-style-csp.html');
  expect(response?.headers()['content-security-policy']).toBe(
    "default-src 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'"
  );

  const host = page.locator('#host');
  const customElement = page.locator('nobita-editor');
  await expect(host.locator('.nb-root')).toHaveCSS('font-size', '19px');
  await expect(customElement.locator('.nb-page')).toHaveCSS('padding-bottom', '180px');
  await expect(page.locator('style')).toHaveCount(0);
  const toc = host.getByRole('navigation', { name: 'Table of contents' });
  await expect(toc.getByRole('link')).toHaveText('First heading');
  await expect(toc.locator('ul')).toHaveCSS('list-style-type', 'none');
  await expect(toc.locator('ul')).toHaveCSS('padding-top', '0px');

  expect(await page.evaluate(() => {
    const { createEditor, editor, hostSheet } = window.strictStyleFixture;
    const root = editor.root;
    const sheet = root.adoptedStyleSheets[0];
    const otherRoot = document.querySelector('nobita-editor')!.shadowRoot!;
    const shared = root.adoptedStyleSheets.length === 2 && otherRoot.adoptedStyleSheets[0] === sheet;
    const hostLast = root.adoptedStyleSheets[1] === hostSheet;
    const added = new CSSStyleSheet();
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, added];
    editor.destroy();
    const hostPreserved = root.adoptedStyleSheets.length === 2 &&
      root.adoptedStyleSheets[0] === hostSheet && root.adoptedStyleSheets[1] === added;
    const replacement = createEditor(root.host as HTMLElement);
    const remounted = root.adoptedStyleSheets.length === 3 && root.adoptedStyleSheets[0] === sheet;
    replacement.destroy();
    return { shared, hostLast, hostPreserved, remounted };
  })).toEqual({ shared: true, hostLast: true, hostPreserved: true, remounted: true });

  expect(await page.evaluate(() => window.strictStyleFixture.violations)).toEqual([]);
  expect(errors).toEqual([]);
});

test('creates a separate shared stylesheet for a same-origin iframe document', async ({ page }) => {
  await page.goto('/strict-style-csp.html');
  expect(await page.evaluate(() => {
    const { createEditor, editor } = window.strictStyleFixture;
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const frameDocument = frame.contentDocument!;
    const first = createEditor(frameDocument.body.appendChild(frameDocument.createElement('div')));
    const second = createEditor(frameDocument.body.appendChild(frameDocument.createElement('div')));
    const sheet = first.root.adoptedStyleSheets[0];
    const separate = Boolean(sheet) && sheet !== editor.root.adoptedStyleSheets[0];
    const shared = sheet === second.root.adoptedStyleSheets[0];
    first.destroy();
    second.destroy();
    frame.remove();
    return { separate, shared };
  })).toEqual({ separate: true, shared: true });
});

test('falls back to a style element when the root cannot adopt stylesheets', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await customElements.whenDefined('nobita-editor');
    const host = document.createElement('nobita-editor');
    host.id = 'fallback-editor';
    Object.defineProperty(host.shadowRoot, 'adoptedStyleSheets', { value: undefined });
    document.body.append(host);
  });
  const host = page.locator('#fallback-editor');
  await expect(host.locator('style')).toHaveCount(1);
  await expect(host.locator('.nb-page')).toHaveCSS('padding-bottom', '180px');
});
