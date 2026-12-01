# Kepler beta progress

Start: `ecc617bd` (the launch plan) on `main`, 1 December 2026. Baseline machine: 2020 Intel MacBook Pro, 2.0 GHz i5-1038NG7, 16 GB RAM, no GPU, macOS 26.5.1, Node 24.15.0, pnpm 12.14.0.

Baseline carried from `PROGRESS.md`: 259 test files, 2,273 passing, 4 skipped, with `tests/experiment-preflight.test.ts` load-sensitive and `tests/episode-budget.test.ts` requiring Electron without `ELECTRON_RUN_AS_NODE`. The dmg is 447 MB and unsigned. These numbers are the A/B run's, not a fresh measurement; a fresh one is the first step of K0 and is written in `docs/baseline.json`.

One row per chunk. A chunk is done only when its gate row is checked and its note names the commands and the results.

| Chunk | Steps | Status | Gate | Note |
| --- | --- | --- | --- | --- |
| K0 | 20 | in progress (13 of 20) | [ ] | done: 0.1 baseline, 0.2 landscape, 0.3 duplication, 0.4 beta scope, 0.5 launch gate, 0.6 claims guard, 0.7 baseline script, 0.8 tests README, 0.12 glossary, 0.13 ledger, 0.14 perf budget, 0.15 gate scripts, 0.16 claims; open: 0.9-0.11 probes, 0.17-0.19 licences/issue/ADR, 0.20 gate note |
| K1 | 28 | pending | [ ] | |
| K2 | 26 | pending | [ ] | |
| K3 | 22 | pending | [ ] | |
| K4 | 28 | pending | [ ] | |
| K5 | 24 | pending | [ ] | |
| K6 | 28 | pending | [ ] | |
| K7 | 22 | pending | [ ] | |
| K8 | 27 | pending | [ ] | cut line: if the gate misses, report and continue at K9 |
| K9 | 28 | pending | [ ] | |
| K10 | 26 | pending | [ ] | Kaggle quota may block the real fit |
| K11 | 25 | pending | [ ] | |
| K12 | 27 | pending | [ ] | |
| K13 | 26 | pending | [ ] | |
| K14 | 28 | pending | [ ] | |
| K15 | 26 | pending | [ ] | |
| K16 | 28 | pending | [ ] | |
| K17 | 24 | pending | [ ] | |
| K18 | 26 | pending | [ ] | |
| K19 | 24 | pending | [ ] | |
| K20 | 24 | pending | [ ] | |

## K0 notes

- Owner decisions folded in before K0: cross-simulator comparison is the first cut line; the launch demo is the physics-lie demo and the sealed A/B; reviews are not needed.
- Subagent delegation is available with the inherited model only (the account refuses a named paid model). The app allows two active subagents at once.
- The plan file is committed as `ecc617bd`; the working tree keeps the untracked research and notes from the A/B run.

## Log

- 2026-12-01T12:39Z K0 opened: plan committed, baseline facts collected (head `ecc617bd`, dmg 447 MB, macOS 26.5.1, 16 GB), ledger created.
- 2026-12-01T12:43Z K0.6 claims guard: 2/2, scanning the renderer and the public docs, with the plan and the claims/limitations documents exempt and a line marker for a quoted ban.
- 2026-12-01T12:45Z K0.5 launch gate: 20 rows, `node scripts/launch-gate.mjs` exits 1 while any is open. K0.15 scripts: `test:safe` excludes the two load-sensitive files by name; `gate` chains typecheck, tokens, pages, the safe suite and the claims test. `pnpm typecheck` passes.
- 2026-12-01T12:46Z K0.8 and K0.14: tests/README records why the two files are excluded; docs/perf-budget keeps targets and measurements in separate columns.
- 2026-12-01T12:46Z Subagents: four were dispatched and the app's MCP request timed out after 420 s with no task ids; a follow-up async call was refused because two subagents were still active. K0 continued in-thread.
- 2026-12-01T12:52Z K0.2 and K0.3 landed from the first subagent: `docs/landscape-2026-12.md` (Foxglove, LeRobot, Isaac with links read 1 Dec 2026) and `docs/duplication.md` (integrate/build/ignore per capability). Added `scripts/check-links.mjs` because the landscape doc correctly found the K0.2 test named a script that did not exist.
- 2026-12-01T13:00Z K0.16 `docs/claims.md`: provenance, presence, identity and authorship on one side; physics, sampling, licence and fairness explicitly not proven on the other. The banned-phrase block is now the claims guard's only list, so the document and the check cannot drift. Guards 5/5.
- 2026-12-01T12:58Z The subagent's terminal report arrived after the commit and carried uncommitted edits: the duplication table became 60 rows (29 build, 4 integrate, 27 ignore), the link checker became a fetch-with-fallback tool (13 of 13 resolved), and the scope table now mirrors §5 row for row. Reviewed, amended and guarded: `tests/launch-docs.test.ts` asserts 60 rows in the plan, the scope and the duplication table, the same tags in the same order, a K-chunk on every shipping row and a decision with a reason on every duplication row. Claims guard and launch-docs 4/4.
