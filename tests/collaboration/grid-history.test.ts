import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { YjsCollaborationAdapter } from '../../packages/collab-yjs/src/index';
import type { Doc } from '../../packages/core/src/index';
import { edit, pair, seed } from './peers';

function grid(doc: Doc) {
  const props = doc.blocks[0]!.props;
  return (props.table ?? props.database)!;
}

for (const engine of ['yjs', 'automerge']) {
  for (const kind of ['table', 'database'] as const) {
    it.each([false, true])(`${engine} isolates a new ${kind} after undo (previously retired=%s)`, retired => {
      const { a, b, send, observe } = pair(engine, seed);
      const create = (text: string) => edit(a, doc => {
        const block = doc.blocks[0]!;
        block.type = kind;
        block.props = { [kind]: {
          columns: [{ id: 'c', type: 'text', name: 'Title' }],
          rows: [{ id: 'r', cells: { c: { text } } }],
        } };
      });
      if (retired) {
        create('original');
        edit(a, doc => {
          doc.blocks[0]!.type = 'paragraph';
          doc.blocks[0]!.props = {};
        });
      }
      create('first');
      send();
      expect(a.undo()).toBe(true);
      edit(b, doc => { grid(doc).rows[0]!.cells.c = { text: 'offline' }; });
      create('new');
      send(retired);
      for (const doc of [a.getDoc(), b.getDoc(), observe(false), observe(true)]) {
        expect(grid(doc).rows[0]!.cells.c?.text).toBe('new');
      }
      expect(a.undo()).toBe(true);
      expect(a.redo()).toBe(true);
      send();
      expect(grid(b.getDoc()).rows[0]!.cells.c?.text).toBe('new');
    });
  }
  it(`${engine} preserves cells with opaque IDs after synchronization and reload`, () => {
    const { a, b, send, observe } = pair(engine, seed);
    const ids = ['__proto__', 'toString', 'constructor'];
    edit(a, doc => {
      const block = doc.blocks[0]!;
      block.type = 'table';
      block.props = { table: {
        columns: ids.map(id => ({ id })),
        rows: [{ id: 'r', cells: Object.fromEntries(ids.map(id => [id, { text: id }])) }],
      } };
    });
    send();
    edit(b, doc => { grid(doc).rows[0]!.cells['__proto__']!.text = 'changed'; });
    send();
    for (const doc of [a.getDoc(), b.getDoc(), observe(true)]) {
      const cells = grid(doc).rows[0]!.cells;
      expect(ids.map(id => cells[id]?.text)).toEqual(['changed', 'toString', 'constructor']);
    }
  });

  it(`${engine} can delete axes named after inherited keys`, () => {
    const doc = structuredClone(seed);
    const block = doc.blocks[0]!;
    block.type = 'table';
    block.props = { table: {
      columns: [{ id: 'constructor' }, { id: 'c' }],
      rows: [{ id: 'toString', cells: {} }, { id: 'r', cells: {} }],
    } };
    const { a, b, send } = pair(engine, doc);
    edit(a, next => {
      grid(next).columns.shift();
      grid(next).rows.shift();
    });
    send();
    expect(grid(b.getDoc()).columns.map(c => c.id)).toEqual(['c']);
    expect(grid(b.getDoc()).rows.map(r => r.id)).toEqual(['r']);
  });
}

it('reads and edits legacy Yjs tables addressed by block ID before generations existed', () => {
  const y = new Y.Doc();
  const first = new YjsCollaborationAdapter(y, seed);
  first.destroy();
  y.getMap('nobita:m:types').set('a', 'table');
  y.getMap('nobita:m:["a","grids"]').set('table', true);
  for (const [axis, id] of [['columns', 'c'], ['rows', 'r']] as const) {
    const path = ['a', 'table', axis];
    y.getArray('nobita:a:' + JSON.stringify(path)).push([JSON.stringify([id, 1, 'old'])]);
    y.getMap('nobita:m:' + JSON.stringify([...path, 'active'])).set(id, true);
  }
  y.getText('nobita:t:["a","table","r","c"]').insert(0, 'legacy');
  const { a, b, send } = pair('yjs', Y.encodeStateAsUpdate(y));
  expect(grid(a.getDoc()).rows[0]!.cells.c?.text).toBe('legacy');
  edit(a, d => { grid(d).rows[0]!.cells.c!.text = 'updated'; });
  send();
  expect(grid(b.getDoc()).rows[0]!.cells.c?.text).toBe('updated');
});

it('keeps the Yjs actor clock monotonic across undo, redo and the next change', () => {
  const y = new Y.Doc();
  const adapter = new YjsCollaborationAdapter(y, seed);
  const clock = () => Number(y.getMap('nobita:m:clocks').get(String(y.clientID)));
  edit(adapter, doc => { doc.title = 'first'; });
  const high = clock();
  expect(adapter.undo()).toBe(true);
  expect(clock()).toBe(high);
  expect(adapter.redo()).toBe(true);
  expect(clock()).toBeGreaterThanOrEqual(high);
  expect(adapter.undo()).toBe(true);
  edit(adapter, doc => { doc.title = 'second'; });
  expect(clock()).toBeGreaterThan(high);
});
