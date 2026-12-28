import { createBlock, createDoc } from '@nobita-editor/core';
import { createEditor } from '@nobita-editor/element';
import { registerTableOfContents } from '@nobita-editor/element/table-of-contents';

const violations: string[] = [];
document.addEventListener('securitypolicyviolation', event => violations.push(event.effectiveDirective));

const host = document.querySelector<HTMLElement>('#host')!;
const root = host.attachShadow({ mode: 'open' });
const hostSheet = new CSSStyleSheet();
hostSheet.replaceSync('.nb-root { font-size: 19px; }');
root.adoptedStyleSheets = [hostSheet];

const customElement = document.createElement('nobita-editor');
document.body.append(customElement);
const editor = createEditor(host);
registerTableOfContents(editor);
editor.setDoc(createDoc({ blocks: [
  createBlock('custom:table-of-contents'),
  createBlock('heading', { text: 'First heading', props: { level: 1 } }),
] }));

Object.assign(window, { strictStyleFixture: { createEditor, editor, hostSheet, violations } });
