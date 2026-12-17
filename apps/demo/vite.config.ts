import {controllerMethods} from '../../packages/element/scripts/controller-methods.mjs';
import { defineConfig } from 'vite';
import { stylePaths, minifiedEditorStyles } from '../../packages/element/scripts/minify-styles.mjs';

export default defineConfig({
  plugins: [{
    name: 'minify-editor-styles',
    apply: 'build',
    load(id) { return stylePaths.includes(id) ? minifiedEditorStyles(id) : null; },
  }],
  resolve: {
    conditions: ['nobita-source'],
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
  build: {
    target: 'es2022',
    modulePreload: { polyfill: false },
    sourcemap: true,
    minify: 'terser',
    terserOptions: {
      compress: { passes: 2, sequences: false },
      mangle: { properties: { regex: new RegExp('^(' + controllerMethods.join('|') + ')$') } },
    },
  },
});
