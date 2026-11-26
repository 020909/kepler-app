import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import { DEFERRED } from './scripts/deferred-tests.mjs';

/**
 * The two files that measure the machine, and nothing else.
 *
 * The suite's own config excludes them, because a test file named on the command line is still
 * filtered by its exclude list — so running them beside 186 other files is a configuration, not a
 * flag. This is that configuration: the same environment and the same aliases as the suite, with the
 * include list read from the one place the list lives, and `--maxWorkers=1` supplied by the runner.
 */
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@renderer': resolve('src/renderer/src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: DEFERRED.map((entry) => entry.file),
    restoreMocks: true,
  },
});
