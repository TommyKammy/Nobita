import { parseDoc } from './serialize.js';
import type { Block, BlockType, InlineRun } from './types.js';
import { safeHref, safeImageSrc } from './url.js';

export interface ValidateDocOptions {
  allowedBlockTypes?: readonly BlockType[];
  /** Root blocks have depth one. */
  maxDepth?: number;
  /** UTF-8 bytes of the input string or compact JSON value. */
  maxBytes?: number;
}

export type ValidateDocResult = { ok: true } | { ok: false; path: string; reason: string };

class Invalid extends Error {
  constructor(readonly path: string, reason: string) {
    super(reason);
  }
}

function field(path: string, key: string): string {
  return /^[A-Za-z_]\w*$/u.test(key) ? path + '.' + key : path + '[' + JSON.stringify(key) + ']';
}

// Bound recursion before calling any recursive document or JSON serializer.
// Count shared values per occurrence, just as they would appear on the wire.
function checkJson(value: unknown, limit: number): void {
  const encoder = new TextEncoder();
  const parents = new Set<object>();
  function charge(n: number, path: string) {
    limit -= n;
    if (limit < 0) throw new Invalid(path, 'Maximum bytes exceeded');
  }
  function visit(v: unknown, path: string, depth: number): void {
    if (depth > 256) throw new Invalid(path, 'Maximum JSON nesting exceeded');
    if (!v || typeof v !== 'object') {
      if (v !== null && typeof v !== 'string' && typeof v !== 'boolean' && !Number.isFinite(v)) {
        throw new Invalid(path, 'Expected JSON value');
      }
      charge(encoder.encode(JSON.stringify(v)).length, path);
      return;
    }
    if (parents.has(v)) throw new Invalid(path, 'Circular reference');
    parents.add(v);
    charge(2, path);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        if (i) charge(1, path);
        visit(v[i], path + '[' + i + ']', depth + 1);
      }
    } else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== null && proto !== Object.prototype) throw new Invalid(path, 'Expected JSON object');
      let first = true;
      for (const key of Object.keys(v)) {
        charge(encoder.encode(JSON.stringify(key)).length + (first ? 1 : 2), path);
        first = false;
        visit((v as Record<string, unknown>)[key], field(path, key), depth + 1);
      }
    }
    parents.delete(v);
  }
  visit(value, '$', 0);
}

// The loader is the source of truth for canonical v1 fields and defaults.
// Compare structurally so object key order does not affect acceptance.
function compare(value: unknown, canonical: unknown, path: string): void {
  if (value === canonical) return;
  if (!value || !canonical || typeof value !== 'object' || typeof canonical !== 'object' ||
      Array.isArray(value) !== Array.isArray(canonical)) {
    throw new Invalid(path, 'Invalid or noncanonical value');
  }
  const at = (key: string) => Array.isArray(value) ? path + '[' + key + ']' : field(path, key);
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(canonical, key)) throw new Invalid(at(key), 'Unknown or discarded field or item');
    compare((value as Record<string, unknown>)[key], (canonical as Record<string, unknown>)[key], at(key));
  }
  for (const key of Object.keys(canonical)) {
    if (!Object.hasOwn(value, key)) throw new Invalid(at(key), 'Missing field or item');
  }
}

function checkRuns(runs: InlineRun[] | undefined, path: string): void {
  runs?.forEach(({ marks }, i) => {
    if (marks?.link !== undefined && !safeHref(marks.link)) throw new Invalid(path + '[' + i + '].marks.link', 'Unsafe link');
  });
}

function checkBlock(block: Block, path: string, depth: number, options: ValidateDocOptions): void {
  if (depth > (options.maxDepth ?? Infinity)) throw new Invalid(path, 'Maximum block depth exceeded');
  if (options.allowedBlockTypes && !options.allowedBlockTypes.includes(block.type)) {
    throw new Invalid(path + '.type', 'Block type not allowed');
  }
  const { src, table, database } = block.props;
  if (src !== undefined && !safeImageSrc(src)) throw new Invalid(path + '.props.src', 'Unsafe image');
  checkRuns(block.text, path + '.text');
  table?.rows.forEach((row, i) => {
    for (const [key, cell] of Object.entries(row.cells)) {
      checkRuns(cell.runs, field(path + '.props.table.rows[' + i + '].cells', key) + '.runs');
    }
  });
  if (database) {
    const types = new Map(database.columns.map(c => [c.id, c.type]));
    database.rows.forEach((row, i) => {
      const base = path + '.props.database.rows[' + i + ']';
      checkRuns(row.page?.content, base + '.page.content');
      for (const [key, cell] of Object.entries(row.cells)) {
        const p = field(base + '.cells', key);
        checkRuns(cell.runs, p + '.runs');
        if (types.get(key) === 'url' && cell.text && !safeHref(cell.text)) throw new Invalid(p + '.text', 'Unsafe link');
        if (types.get(key) === 'image' && cell.text && !safeImageSrc(cell.text)) throw new Invalid(p + '.text', 'Unsafe image');
        cell.files?.forEach((file, j) => {
          if (!safeHref(file.url)) throw new Invalid(p + '.files[' + j + '].url', 'Unsafe link');
        });
        cell.people?.forEach((person, j) => {
          if (person.avatarUrl && !safeImageSrc(person.avatarUrl)) throw new Invalid(p + '.people[' + j + '].avatarUrl', 'Unsafe image');
        });
      }
    });
  }
  block.children.forEach((child, i) => checkBlock(child, path + '.children[' + i + ']', depth + 1, options));
}

/** Check canonical v1 JSON for storage without repairing or returning a replacement document. */
export function validateDoc(input: unknown, options: ValidateDocOptions = {}): ValidateDocResult {
  try {
    for (const n of [options.maxDepth, options.maxBytes]) {
      if (n !== undefined && (!Number.isSafeInteger(n) || n < 0)) throw new Invalid('$', 'Invalid limit');
    }
    const limit = options.maxBytes ?? Infinity;
    let value = input;
    if (typeof input === 'string') {
      if (input.length > limit || new TextEncoder().encode(input).length > limit) throw new Invalid('$', 'Maximum bytes exceeded');
      try { value = JSON.parse(input); } catch { throw new Invalid('$', 'Malformed JSON'); }
    }
    checkJson(value, typeof input === 'string' ? Infinity : limit);
    if (!value || typeof value !== 'object' || (value as { version?: unknown }).version !== 1) {
      throw new Invalid('$.version', 'Expected document version 1');
    }
    const doc = parseDoc(value);
    compare(value, doc, '$');
    doc.blocks.forEach((block, i) => checkBlock(block, '$.blocks[' + i + ']', 1, options));
    return { ok: true };
  } catch (error) {
    return error instanceof Invalid
      ? { ok: false, path: error.path, reason: error.message }
      : { ok: false, path: '$', reason: 'Invalid document' };
  }
}
