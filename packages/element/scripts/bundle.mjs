import { minify } from 'terser';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { stylePaths, minifiedEditorStyles } from './minify-styles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const styles = new Map();
for (const file of stylePaths) {
  styles.set(file, await minifiedEditorStyles(file));
}
const standalonePlugin = {
  name: 'standalone-editor',
  setup(build) {
    // Keep the TypeScript module for npm consumers and give standalone builds
    // their own sibling chunk, independent of incremental compiler output.
    build.onResolve({ filter: /^\.\/collaboration\.js$/ }, () => ({
      path: './nobita.collaboration.js', external: true,
    }));
    build.onLoad({ filter: /[/\\].*-styles\.ts$/ }, async args => {
      if (!styles.has(args.path)) return null;
      return {
        contents: styles.get(args.path),
        loader: 'ts',
      };
    });
  },
};

import {controllerMethods} from './controller-methods.mjs';

const shared = {
  absWorkingDir: root,
  bundle: true,
  minify: true,
  mangleProps: new RegExp('^(' + controllerMethods.join('|') + ')$'),
  target: 'es2022',
  conditions: ['nobita-source'],
  sourcemap: true,
  legalComments: 'none',
  plugins: [standalonePlugin],
};

// Preserve source mappings through the final compression pass for both standalone builds.
async function bundle(options) {
  const { outputFiles } = await esbuild.build({ ...shared, ...options, write: false });
  const js = outputFiles.find(file => file.path.endsWith('.js'));
  const map = outputFiles.find(file => file.path.endsWith('.js.map'));
  const filename = path.basename(js.path);
  const result = await minify({ [filename]: js.text }, {
    module: options.format === 'esm',
    ecma: 2022,
    compress: { passes: 3, if_return: false, sequences: false, inline: false, reduce_funcs: false },
    sourceMap: { content: map.text, filename, url: filename + '.map' },
  });
  await Promise.all([writeFile(js.path, result.code), writeFile(map.path, result.map)]);
}

// The package exports also serve the compiled modules to ESM consumers.
await mkdir(path.join(root, 'dist'), { recursive: true });
for (const [file, content] of styles)
  await writeFile(path.join(root, 'dist', path.basename(file, '.ts') + '.js'), content);
await Promise.all([
  bundle({entryPoints: ['src/collaboration.ts'], format: 'esm', outfile: 'dist/nobita.collaboration.js'}),
  bundle({
    entryPoints: ['src/index.ts'],
    format: 'esm',
    outfile: 'dist/nobita.js',
  }),
  bundle({
    entryPoints: ['src/global.ts'],
    format: 'iife',
    outfile: 'dist/nobita.global.js',
  }),
]);
