import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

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
    // The CPU simulator tests make the whole suite slower; 5 s is a machine-speed assertion, not
    // a test of the code. Twenty seconds matches the documented full-suite command.
    testTimeout: 20_000,
    // The simulator tests spawn MuJoCo processes; eight parallel workers starve each other and
    // produce timing failures in unrelated network tests. Four is measured stable on this machine.
    maxWorkers: 4,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'src/**/*.test.ts'],
    restoreMocks: true,
  },
});
