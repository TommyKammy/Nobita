import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseDoc } from '../src/serialize.js';

it('reads legacy documents but rejects future versions', () => {
  expect(parseDoc({ blocks: [] }).version).toBe(1);
  expect(() => parseDoc({ version: 2, blocks: [] })).toThrow(/version/i);
});

it('retains documented database widths and statistics on JSON round trips', () => {
  const source = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
  const [doc, database] = [...source.matchAll(/^```json\n([\s\S]*?)\n```/gm)].map(m => JSON.parse(m[1]!));
  for (const example of [doc, { blocks: [database] }]) {
    const parsed = parseDoc(example);
    expect(parseDoc(JSON.stringify(parsed))).toEqual(parsed);
    expect(parsed.blocks[0]?.type).toBe(example.blocks[0].type);
  }
  const parsed = parseDoc({ blocks: [database] });
  expect(parsed.blocks[0]?.props.database?.views?.[0]?.columns).toMatchObject(database.props.database.views[0].columns);
});
