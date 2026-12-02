# Tests

`npx vitest run --reporter=dot --testTimeout=20000` is the full suite. `vitest.config.ts` sets a 20 s test timeout and four workers: the CPU simulator tests were starving unrelated timing tests when eight files ran at once. Those are machine-resource settings, not weaker assertions.

## The two files that used to be quarantined

`package.json`'s `test:safe` still excludes two files by name. Both were diagnosed on 2 December 2026 rather than left excluded, and both belong in the whole suite. The `test:safe` line is the only thing still holding them out, and it is one edit: `"test:safe": "vitest run"`.

| File | What was wrong | What it is now |
| --- | --- | --- |
| `tests/experiment-preflight.test.ts` | It was not hermetic. Two tests that run a complete experiment measured 75.2 s and 58.5 s alone, and the cause was `runExperiment`'s default training port: on a machine with a stored Kaggle credential it reads the quota and can upload over https, with no timeout. A run that hung held one established socket and an empty event loop. | The training port is injected and refuses locally, so the run still pushes its nine rows. The whole file takes **1.35 s** and its ceiling is 60 s. Nothing is skipped and no assertion moved. |
| `tests/episode-budget.test.ts` | 175 s alone against a 240 s ceiling, with `pnpm build` inside it; and the harness it drives did a synchronous profile delete at exit that raced Chromium's own writes, so a finished 545 s run reported `ENOTEMPTY` with a directory name where the reason should be. | The file's ceiling is 900 s and each child has its own timeout that names itself. The harness cleanup retries and never decides the verdict, and its readiness wait is 45 s instead of 15 s. It runs inside the full suite in about 105 s. |

Both numbers are wall clock on one machine, so they are printed with the load average in the harness output rather than asserted as constants. A test in this suite that measures the machine prints the load it was measured under; that rule is in `CREW.md` and it is why `episode-budget` declines to judge a percentile on a machine busier than its cores.

The full suite's honest record, 2 December 2026: see the run reported with this change. A suite is only green when every file ran — a total that falls without a reason is a failure, and `package.json` still removing these two is the reason to read the `Test Files` line rather than the `Tests` line.
