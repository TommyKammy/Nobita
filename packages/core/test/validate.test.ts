import { expect, it } from 'vitest';
import { createBlock, createDoc, parseDoc, validateDoc } from '../src/index.js';

it('accepts canonical objects and strings on a DOM-free host', () => {
  const doc = createDoc({ title: '日本語', blocks: [
    createBlock('paragraph', { text: [{ text: 'site', marks: { link: '/site' } }] }),
    createBlock('table'), createBlock('database'), createBlock('custom:note', { props: { data: { n: 1 } } }),
  ] });
  const json = JSON.stringify(doc);
  const bytes = new TextEncoder().encode(json).length;
  for (const input of [doc, json]) {
    expect(validateDoc(input, { maxBytes: bytes })).toEqual({ ok: true });
    expect(validateDoc(input, { maxBytes: bytes - 1 }).ok).toBe(false);
  }
  expect(validateDoc(' ' + json, { maxBytes: bytes }).ok).toBe(false);
});

it('reports repairs and fields without changing input or tolerant loading', () => {
  const block = createBlock('heading');
  const doc = createDoc({ blocks: [block, block] });
  expect(validateDoc(doc)).toMatchObject({ ok: false, path: '$.blocks[1].id' });
  expect(parseDoc(doc).blocks[1]!.id).not.toBe(block.id);
  expect(doc.blocks[1]!.id).toBe(block.id);
  doc.blocks.pop();
  expect(validateDoc({ ...doc, extra: false })).toMatchObject({ ok: false, path: '$.extra' });
  block.props = {};
  expect(validateDoc(doc)).toMatchObject({ ok: false, path: '$.blocks[0].props.level' });
  block.props = { level: 9 as 1 };
  expect(validateDoc(doc).ok).toBe(false);
  expect(validateDoc('{').ok).toBe(false);
  expect(validateDoc({ ...doc, version: 2 }).ok).toBe(false);
});

it('checks nested policies and URLs', () => {
  const child = createBlock('image', { props: { src: 'javascript:alert(1)' } });
  const doc = createDoc({ blocks: [createBlock('quote', { children: [child] })] });
  expect(validateDoc(doc)).toMatchObject({ ok: false, path: '$.blocks[0].children[0].props.src' });
  child.props.src = '/image';
  expect(validateDoc(doc, { maxDepth: 1 }).ok).toBe(false);
  expect(validateDoc(doc, { maxDepth: 2 }).ok).toBe(true);
  expect(validateDoc(doc, { allowedBlockTypes: ['quote'] })).toMatchObject({ ok: false, path: '$.blocks[0].children[0].type' });
  doc.blocks[0]!.text = [{ text: 'link', marks: { link: 'javascript:alert(1)' } }];
  expect(validateDoc(doc)).toMatchObject({ ok: false, path: '$.blocks[0].text[0].marks.link' });
});

it('rejects non-JSON and extremely deep inputs without throwing', () => {
  const doc = createDoc();
  expect(validateDoc({ ...doc, self: undefined }).ok).toBe(false);
  doc.blocks[0]!.children = doc.blocks;
  expect(validateDoc(doc).ok).toBe(false);
  expect(validateDoc('['.repeat(20000) + ']'.repeat(20000)).ok).toBe(false);
});

it('checks database cell and row-page URLs', () => {
  const block = createBlock('database');
  const db = block.props.database!;
  const column = db.columns[0]!;
  const row = db.rows[0]!;
  column.type = 'url';
  row.cells[column.id] = { text: 'javascript:alert(1)' };
  const doc = createDoc({ blocks: [block] });
  expect(validateDoc(doc)).toMatchObject({ ok: false, reason: 'Unsafe link' });
  row.cells[column.id] = { text: 'https://example.org' };
  expect(validateDoc(doc).ok).toBe(true);
  row.page = { content: [{ text: 'bad', marks: { link: 'javascript:alert(1)' } }] };
  expect(validateDoc(doc)).toMatchObject({ ok: false, reason: 'Unsafe link' });
});
