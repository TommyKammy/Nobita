import { expect, test } from '@playwright/test';
import examples from '../../docs/fixtures/markdown-code.json' with { type: 'json' };
import { openFixture } from './helpers';

for (const example of examples) {
  test(`Markdown export and reimport preserve ${example.id}`, async ({ page }) => {
    await openFixture(page);
    const result = await page.evaluate(json => {
      const editor = window.__editor!;
      editor.setDoc(json);
      const markdown = editor.getMarkdown();
      editor.setDoc(JSON.stringify({ version: 1, blocks: [] }));
      editor.insertMarkdown(markdown);
      const { body } = new DOMParser().parseFromString(editor.getHTML(), 'text/html');
      const rendered = Array.from(body.children, block => ({
        tag: block.localName,
        text: block.textContent,
        code: Array.from(block.querySelectorAll('code'), node => node.textContent),
      }));
      return { markdown, rendered };
    }, JSON.stringify(example.doc));
    expect(result.markdown).toBe(example.markdown);
    expect(result.rendered).toEqual(example.rendered);
  });
}
