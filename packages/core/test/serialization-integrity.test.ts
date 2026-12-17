import { expect, it } from 'vitest';
import { blocksToHtml, cloneDoc, docToHtml, parseDoc } from '../src/serialize.js';
import { databaseViewColumnStates } from '../src/database.js';
import { setTableCellText } from '../src/table.js';

it.each([
  'paragraph', 'heading', 'bulleted', 'numbered', 'todo', 'quote', 'code',
  'divider', 'callout', 'image', 'database', 'table', 'page', 'custom:card',
])('escapes the %s ID once and keeps its child exactly once', type => {
  const doc = parseDoc({ blocks: [{
    type, id: 'a"&<>', children: [{ id: 'child', type: 'paragraph', text: [{ text: 'Nested' }] }],
  }] });
  for (const html of [blocksToHtml(doc.blocks), docToHtml(doc)]) {
    expect(html).toContain('data-block-id="a&quot;&amp;&lt;&gt;"');
    expect(html.match(/data-block-id="child"/g)).toHaveLength(1);
    expect(html).toContain('Nested');
  }
});

it('emits one color per table cell, preserving the palette and rejecting extra declarations', () => {
  const doc = parseDoc({ blocks: [{ type: 'table', props: { table: {
    columns: [{ id: 'a', backgroundColor: '#bada55' }, { id: 'b' }],
    rows: [{ id: 'r', cells: {}, backgroundColor: 'blue;display:none' }],
  } } }] });
  const html = docToHtml(doc);
  expect(html).toContain('background-color:#bada55');
  expect(html).not.toContain('display');
});

it('retains opaque column IDs through edit, clone and JSON without inheriting statistics', () => {
  const ids = ['__proto__', 'toString', 'constructor'];
  const grid = {
    columns: ids.map(id => ({ id, name: id, type: 'text' })),
    rows: [{ id: 'row', cells: Object.fromEntries(ids.map(id => [id, { text: id }])) }],
  };
  const doc = parseDoc({ blocks: [
    { type: 'table', props: { table: grid } },
    { type: 'database', props: { database: grid } },
  ] });
  const props = doc.blocks[0]!.props;
  props.table = setTableCellText(props.table!, 'row', '__proto__', 'changed');
  const [table, db] = parseDoc(JSON.stringify(cloneDoc(doc))).blocks;
  expect(table!.props.table!.rows[0]!.cells['__proto__']?.text).toBe('changed');
  const database = db!.props.database!;
  expect(database.rows[0]!.cells).toEqual(grid.rows[0]!.cells);
  expect(databaseViewColumnStates(database).map(c => c.stat)).toEqual([undefined, undefined, undefined]);
});
