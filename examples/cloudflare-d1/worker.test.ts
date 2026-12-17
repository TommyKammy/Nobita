import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterAll, expect, it } from 'vitest';
import worker from './worker.js';

// Exercise the Worker protocol and the actual RETURNING statements on SQLite.
const db = new DatabaseSync(':memory:');
afterAll(() => db.close());
const env = {
  NOBITA_TOKEN: 'test',
  DB: {
    prepare(query: string) {
      const statement = db.prepare(query);
      let params: SQLInputValue[];
      return {
        bind(...values: SQLInputValue[]) { params = values; return this; },
        async all<T>() { return { success: true, results: statement.all(...params) as T[] }; },
        async run() { return { success: true, meta: { changes: Number(statement.run(...params).changes) } }; },
      };
    },
  },
};

const doc = { id: 'a', version: 1, title: 'Test', blocks: [] };
function send(body?: string, match?: string, id = 'a') {
  return worker.fetch(new Request('https://example.test/docs/' + id, {
    headers: { authorization: 'Bearer test', ...(match ? { 'if-match': match } : {}) },
    ...(body === undefined ? {} : { method: 'PUT', body }),
  }), env);
}

it('supports quoted and legacy versions and detects stale saves', async () => {
  const body = JSON.stringify({ doc });
  expect((await send(body, '0')).headers.get('etag')).toBe('"1"');
  expect((await send(body, '"1"')).headers.get('etag')).toBe('"2"');
  expect((await send(body, '"1"')).status).toBe(409);
  const result = await send();
  expect(result.headers.get('etag')).toBe('"2"');
  expect(await result.json()).toMatchObject({ doc: { title: 'Test' }, version: 2 });
});

it('repairs a legacy null blocks field through D1 bind and RETURNING', async () => {
  const body = JSON.stringify({ doc: { ...doc, id: 'repair' } });
  await send(body, '0', 'repair');
  db.exec("UPDATE nobita_docs SET doc = json_set(doc, '$.blocks', NULL), updated_at = 1 WHERE id = 'repair'");
  expect((await send(body, '1', 'repair')).headers.get('etag')).toBe('"2"');
  expect(db.prepare("SELECT updated_at FROM nobita_docs WHERE id = 'repair'").get()!.updated_at).not.toBe(1);
});

it('rejects invalid ids, versions, unbounded trees and streamed bodies without a size header', async () => {
  expect((await send(undefined, undefined, '%')).status).toBe(400);
  for (const match of ['*', 'W/"2"', '"1', '1"']) {
    expect((await send(JSON.stringify({ doc }), match)).status).toBe(400);
  }
  expect((await send(JSON.stringify({ doc: { ...doc, version: 2 } }))).status).toBe(400);
  let blocks: unknown[] = [];
  for (let i = 0; i < 70; i++) blocks = [{ type: 'paragraph', children: blocks }];
  expect((await send(JSON.stringify({ doc: { ...doc, blocks } }))).status).toBe(400);
  expect((await send('あ'.repeat(610_000))).status).toBe(413);
});
