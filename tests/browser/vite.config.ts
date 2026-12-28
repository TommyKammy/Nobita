import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('./fixture', import.meta.url));
const element = fileURLToPath(
  new URL(process.env.NOBITA_TEST_BUNDLE === '1' ? '../../packages/element/dist/nobita.js' : '../../packages/element/src/index.ts', import.meta.url)
);
const core = fileURLToPath(
  new URL('../../packages/core/src/index.ts', import.meta.url)
);

export default defineConfig({
  root,
  plugins: [{
    name: 'trusted-types-fixture',
    configureServer(server) {
      server.middlewares.use('/strict-style-csp.html', (_req, res, next) => {
        res.setHeader('Content-Security-Policy',
          "default-src 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'");
        next();
      });
      server.middlewares.use('/trusted-types.html', (_req, res, next) => {
        res.setHeader('Content-Security-Policy',
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
          "connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; " +
          "require-trusted-types-for 'script'; trusted-types 'none'");
        next();
      });
    },
  }],
  optimizeDeps:{include:['yjs'],entries:['*.html','peers.ts']},
  resolve: {
    conditions: ['nobita-source'],
    alias: {
      '@nobita-editor/core/collab-runtime': fileURLToPath(new URL('../../packages/core/src/collab-runtime.ts',import.meta.url)),
      '@nobita-editor/core': core,
      '@nobita-editor/element/table-of-contents': fileURLToPath(new URL(
        process.env.NOBITA_TEST_BUNDLE === '1' ? '../../packages/element/dist/table-of-contents.js' : '../../packages/element/src/table-of-contents.ts', import.meta.url
      )),
      '@nobita-editor/element/locales/ja': fileURLToPath(new URL(
        process.env.NOBITA_TEST_BUNDLE === '1' ? '../../packages/element/dist/locales/ja.js' : '../../packages/element/src/locales/ja.ts', import.meta.url
      )),
      '@nobita-editor/element': element,
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4174,
    strictPort: true,
  },
});
