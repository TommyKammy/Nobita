import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));

// Resolve through the package exports, like an ESM consumer of the compiled package.
export async function buildExample(lite, { source = false, mixed = false, react = false } = {}) {
  const example = await readFile(resolve(root, 'examples/lite.js'), 'utf8');
  let contents = lite ? example : example.replace('@nobita-editor/element/lite', '@nobita-editor/element');
  // Resolve the React package's own export, leaving the host's peer external.
  if (react) contents = "export { NobitaEditor } from '@nobita-editor/react" + (lite ? '/lite' : '') + "';";
  if (mixed) contents += "\nexport const loadFull = () => import('@nobita-editor/element');";
  const result = await build({
    absWorkingDir: root,
    stdin: { contents, resolveDir: react ? resolve(root, '../react') : root },
    external: react ? ['react'] : [],
    conditions: source ? ['nobita-source'] : [],
    bundle: true, splitting: true, format: 'esm', target: 'es2022', minify: true,
    metafile: true, outdir: 'out', write: false,
  });
  const files = new Map(result.outputFiles.map(file => [basename(file.path), file.contents]));
  const outputs = result.metafile.outputs;
  const entry = Object.keys(outputs).find(path => outputs[path].entryPoint === '<stdin>');
  assert(entry, 'Missing example entry');
  const initial = new Set();
  function visit(path, seen) {
    if (seen.has(path)) return;
    seen.add(path);
    for (const edge of outputs[path].imports) {
      if (!edge.external && edge.kind !== 'dynamic-import') visit(edge.path, seen);
    }
  }
  visit(entry, initial);
  const size = paths => [...paths].reduce((sum, path) =>
    sum + gzipSync(files.get(basename(path)), { level: 9 }).length, 0);
  const sizes = { initial: size(initial) };
  const modules = {};
  for (const name of ['table-view', 'database-view', 'database-query', 'database-popovers', 'grid-dom', 'database-dom', 'database-fields', 'table-styles', 'database-styles']) {
    const path = Object.keys(outputs).find(key => Object.entries(outputs[key].inputs)
      .some(([input, info]) => input.endsWith('/' + name + (source ? '.ts' : '.js')) && info.bytesInOutput));
    assert(path, 'Missing ' + name);
    assert.equal(initial.has(path), !lite, name + ' in wrong loading phase');
    modules[name] = basename(path);
    if (name.endsWith('-view')) {
      const used = new Set(initial);
      visit(path, used);
      sizes[name] = size(used) - sizes.initial;
    }
  }
  sizes.total = size(Object.keys(outputs));
  return { files, entry: basename(entry), modules, sizes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const full = (await buildExample(false)).sizes;
  const lite = (await buildExample(true)).sizes;
  console.log('Gzip bytes, each feature measured separately after initial load');
  console.table({ full, lite });
  const reactFull = (await buildExample(false, { react: true })).sizes;
  const reactLite = (await buildExample(true, { react: true })).sizes;
  console.log('React entry points, excluding the React peer');
  console.table({ reactFull, reactLite });
  assert(reactLite.initial <= reactFull.initial * 0.8, 'React lite should save at least 20% initially');
  assert(reactLite.total <= reactFull.total * 1.05, 'React lite should stay within 5% overall');
  assert(lite.initial <= 77_000, 'Lite initial download exceeds 77 kB gzip');
  assert(lite.initial <= full.initial * 0.8, 'Expected at least 20% smaller initial download');
  assert(lite.total <= full.total * 1.05, 'Expected at most 5% growth across all chunks');
}
