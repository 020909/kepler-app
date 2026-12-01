# Tests

`npx vitest run --reporter=dot --testTimeout=20000` is the full suite. Two files are load-sensitive on this laptop and are excluded by name from `pnpm test:safe`; both are listed here so the exclusion is a fact rather than a habit. `vitest.config.ts` sets a 20 s test timeout and four workers: the CPU simulator tests were starving unrelated timing tests when eight files ran at once. Those are machine-resource settings, not weaker assertions.

| File | Why it is excluded | When it passes |
| --- | --- | --- |
| `tests/experiment-preflight.test.ts` | One 120 s test times out under parallel load; the timeout moves between tests, so it is load-sensitive rather than code-failing. | Alone, about 118 s, 5/5. |
| `tests/episode-budget.test.ts` | Launches real Electron and measures episodes; it needs `ELECTRON_RUN_AS_NODE` unset, which this shell exports. | Alone with Electron enabled, 1/1 in about 64 s. |

A quarantined file that starts failing is a release blocker, not a footnote. The release note prints the exclusion and the counts, and never calls the suite green when it was run with files removed.

The full suite's honest record from the A/B run: 259 files, 2,273 passing, 4 skipped, with `experiment-preflight` excluded.
