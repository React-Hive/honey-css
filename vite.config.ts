import path from 'node:path';
import { defineConfig } from 'vite';

/**
 * The published bundles, one mode a run: `production` writes `index.mjs` and `index.cjs`, `development`
 * writes `index.dev.cjs` beside them.
 *
 * Nothing here checks types or writes declarations: `tsc` does both, as the last step of `pnpm build`.
 */
export default defineConfig(({ mode }) => {
  const isProduction = mode === 'production';

  return {
    define: {
      // A library build leaves it for the app to replace, while each of these bundles is of one mode
      'process.env.NODE_ENV': JSON.stringify(mode),
    },
    build: {
      target: 'es2022',
      outDir: 'dist',
      // The production run goes first and must not be emptied by the development one
      emptyOutDir: isProduction,
      sourcemap: true,
      minify: isProduction,
      lib: {
        entry: path.resolve(import.meta.dirname, 'src/index.ts'),
        formats: isProduction ? ['es', 'cjs'] : ['cjs'],
        fileName: format =>
          isProduction ? `index.${format === 'es' ? 'mjs' : 'cjs'}` : 'index.dev.cjs',
      },
      rolldownOptions: {
        output: {
          // Left out by default where nothing is exported as `default`
          esModule: true,
        },
      },
    },
  };
});
