import { configDefaults, defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import { DEFERRED } from './scripts/deferred-tests.mjs';

export default defineConfig({
  // The application compiles JSX with the automatic runtime; the tests must too.
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@renderer': resolve('src/renderer/src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'src/**/*.test.ts'],
    /**
     * The files that measure the machine run on their own, one worker, from `pnpm test` and from
     * `pnpm test:alone`. They are not skipped: the list is read here and by `scripts/test-alone.mjs`,
     * and `pnpm test` runs both in sequence, printing what it deferred and the command that runs it.
     */
    exclude: [...configDefaults.exclude, ...DEFERRED.map((entry) => entry.file)],
    restoreMocks: true,
  },
});
