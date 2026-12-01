# deepAI working context

Updated 1 December 2026 at `d0a0f3e6`. This file is the current state, not the A/B run's history; that history is in `PROGRESS.md`. The plan is `docs/LAUNCH-PLAN.md` and the track is `LAUNCH-PROGRESS.md`.

## Current step

K2 26/26, K3 22/22, K4 27/28, K5 10/24, K6 24/28, K8 4/27, K9 16/28, K10 14/26, K11 13/25, K12 7/27, K13 16/26, K14 7/28, K15 5/26, K18 18/26, K19 18/24. A user can open the four published models in the Workbench, press **Simulate 10 s**, and see frames, contacts, the state hash and the wall clock. `pnpm robots:verify` runs one scenario per domain with a predicate and a genuinely failing negative twin, and writes `docs/robots.json`. K4 is 27 of 28: 25 physical checks, a 14-case corpus with zero false positives, and a pre-run gate. The one open step is self-collision at zero, which the geometry contract cannot express because a shape has no pose; it is documented in `docs/lies.md`. K5 has the findings in the panel and the Monaco markers; its open half is the 3D overlays, the fix-it overlay write and the demo gate.

Nothing is blocked. K3 is open on four hardening steps; K4 can start while they are carried, but the plan must say so in `LAUNCH-PROGRESS.md` rather than pretend the chunk closed.

## Track

| Chunk | Steps | State | Evidence |
| --- | --- | --- | --- |
| K0 | 20 | done | `docs/landscape-2026-12.md`, `docs/launch-gate.md`, `docs/probes.md`, `docs/baseline.json` |
| K1 | 28 | done | `src/shared/embodiment/from-mjcf.ts`, four built-ins, `tests/embodiment-*.test.ts`, `docs/any-robot.md` |
| K2 | 26 | done | `sim/mujoco_worker.py`, `src/main/sim/` (including `desk.ts` for SO-101), `docs/protocol-v2.md` |
| K3 | 22 | done | `src/main/sim/scenarios.ts`, `docs/robots.json`, `tests/robot-scenarios.test.ts` |
| K4 | 28 | 27 done | `src/shared/invariants/{runtime,lies}.ts`, `docs/lies.json`, `docs/lies.md`; self-collision open |
| K5 | 24 | 10 done | discovery diagnostics, markers, F8, severity filters, fixtures, `docs/demo-lies.md`; overlays and fix-its open |
| K6 | 28 | 24 done | `src/main/evaluation/{fairness,interleave,fairness-stats}.ts`, `src/shared/suite.ts` seal, `fixtures/fairness/cases.json`, `docs/ab.json`; claim bundle, stale and reproduction open |
| K7 | 22 | pending | Evaluate surface |
| K8 | 27 | 4 done | `src/main/sim/cross-sim.ts`, `tests/cross-sim.test.ts`, `docs/cross-sim.md`; PyBullet cut line |
| K9 | 28 | 16 done | `src/main/attribution/{align,counterfactual}.ts`, `docs/attribution.{md,json}`, tests; agent tools and panel open |
| K10 | 26 | 14 done | `src/main/remote/recipes.ts`, `tests/remote-recipes.test.ts`, `docs/training.md`; real fits blocked by quota |
| K11 | 25 | 13 done | `src/main/data/datasets.ts`, `tests/datasets-registry.test.ts`, `docs/datasets.md`; Data station open |
| K12 | 27 | 7 done | `src/main/code/{validate,gaming}.ts`, `tests/proposal-gate.test.ts`, `docs/agent-edits.md`; physical diff and A/B wiring open |
| K13 | 26 | 16 done | `src/shared/deploy/types.ts`, `src/main/deploy/envelope.ts`, `docs/schemas/safety.v1.json`, `docs/deployment.md`; ONNX and Deploy station open |
| K14 | 28 | 7 done | `src/renderer/src/components/ContextBar.tsx` and its test; rail, palette, layouts, dock, status bar open |
| K15 | 26 | 5 done | `EmptyState` built and used in Project; the rest of the stations open | `src/shared/settings.ts`, `tests/settings-inventory.test.ts`; the sheet and onboarding open |
| K16-K18 | | pending | stations, polish, packaging |
| K18 | 26 | 18 done | `src/main/update/manifest.ts`, `src/main/crash/report.ts`, `docs/updates.md`, `docs/uninstall.md`; crash wiring and dmg layout open |
| K19 | 24 | 18 done | `docs/{index,quickstart,troubleshooting,limitations,faq}.md`, `site/index.html`, `src/main/feedback/bundle.ts`; deploy and Help menu open |
| K20 | 24 | pending | release candidate |

Overall: 275 of 537 steps, 262 left. Review pass fixed fatal-crash swallowing, stack redaction, narrow secrets, http updates and temp-dir leaks; the dmg predates those fixes. Full audit: `docs/STATUS-AUDIT.md` (1 Dec). The dmg is rebuilt (419 MB, worker, Applications link, sha256) and the packaged smoke passes in 1.8 s with SQLite open; GitHub is 132 commits behind; launch gate 0/20. The plan's checkboxes are the step-level truth; the progress table is the chunk-level truth.

## Verified capability map

- **Import, four domains.** `src/shared/embodiment/from-mjcf.ts` parses MJCF statically with line provenance; `src/main/embodiment/mjcf-builtins.ts` loads Panda, G1, Stretch and Crazyflie from the pinned Menagerie cache with path and include confinement. Built. `tests/embodiment-mjcf*.test.ts`.
- **URDF beyond a fixed arm.** `from-urdf.ts` takes a floating joint as the root, carries a mimic relation, and reports a closed chain by name. Built. `tests/embodiment-urdf.test.ts`.
- **Cache.** Parsed embodiments key on the file's sha256 and write by rename. Built. `src/main/embodiment/cache.ts`, `tests/embodiment-cache.test.ts`.
- **MuJoCo session.** Protocol 2 loads, runs, resets, snapshots, restores, reports contacts, sensors and a tool point; a timeout kills the process. Built. `sim/mujoco_worker.py`, `src/main/sim/mujoco.ts`, `docs/protocol-v2.md`.
- **Supervisor.** At most three restarts, a crash tail, no orphan on close. Built. `src/main/sim/supervisor.ts`, `tests/sim-supervisor.test.ts`.
- **Step log.** Bounded 5 MB, one JSON line per kept frame, `truncated` when it stops. Built. `src/main/sim/step-log.ts`.
- **Adapter and registry.** `src/main/sim/adapter.ts` implements the simulator contract for a model file; `load(plan)` and `audit` refuse with a sentence. `src/main/sim/registry.ts` resolves the four ids. Built. `tests/simulator-adapter.test.ts`.
- **Simulate surface.** Workbench panel lists the four with counts and unknowns, and one button per model runs 10 s and prints `frames · contacts · hash · ms`. Built. `src/renderer/src/stations/code/BuiltinModelsPanel.tsx`, `tests/builtin-models-panel.test.tsx`.
- **Capability matrix.** Simulate is demonstrated for the four models by `tests/simulate-run.test.ts`; it is a diagnostic run, not a policy evaluation. `docs/capability-matrix.md`.
- **Packaging.** `scripts/package.mjs` copies `sim/` wholesale, so the worker ships; `scripts/release-check.mjs` refuses a bundle missing `sim/mujoco_worker.py` or `sim/load.py`.
- **Not built yet.** K2.9 render test, K2.16 SO-101, K3 scenarios, K4 lie checks, K6 fairness, K8 cross-sim, K9 attribution, K10 remote, K11 datasets, K12 agent edits, K13 deployment, K14-K17 UI, K18-K19 launch.

## Code map (added by this track)

| Module | What it does |
| --- | --- |
| `src/shared/embodiment/from-mjcf.ts` | static MJCF to `Embodiment`, line-keeping XML reader, defaults, includes, units, unsupported features |
| `src/shared/embodiment/vocabularies.ts` | `flat-v1`, `stand-v1`, `drive-v1`, `hover-v1`; no desk noun leaks across domains |
| `src/main/embodiment/mjcf-builtins.ts` | the four models, confined loader, include reader |
| `src/main/embodiment/cache.ts` | parsed embodiment cache keyed by bytes |
| `src/main/embodiment/builtins-view.ts` | the panel's counts-and-unknowns view |
| `src/main/sim/mujoco.ts` | protocol 2 client: ids, timeout, kill, crash tail |
| `src/main/sim/supervisor.ts` | bounded restarts around the client |
| `src/main/sim/step-log.ts` | bounded JSONL writer |
| `src/main/sim/adapter.ts` | `SimulatorAdapter` over a model file |
| `src/main/sim/registry.ts` | four ids to adapters |
| `src/main/sim/run.ts` | ten-second diagnostic run + log |
| `src/main/sim/desk.ts` | SO-101: compile a plan, step it, remove the temp file |
| `src/main/sim/scenarios.ts` | four domain scenarios, predicates and failing negative twins |
| `src/shared/invariants/runtime.ts` | 14 runtime checks over a run trace |
| `src/shared/invariants/lies.ts` | the 14-case corpus and its healthy control |
| `src/main/ipc/sim.ts` | `kepler:sim:simulate` |
| `src/renderer/src/stations/code/BuiltinModelsPanel.tsx` | the four-model panel and Simulate button |

## Gate state

Measured 1 December 2026 after the security review: `pnpm test:safe` 299 files passed, 1 skipped; **2,417 tests passed, 4 skipped (2,421 cases)**. `pnpm typecheck`, `pnpm tokens:check`, `pnpm pages:check`, `tests/claims-guard.test.ts` and `tests/launch-docs.test.ts` pass. `pnpm conformance` passes with four models and the drone counts; `pnpm robots:import` prints panda 12/11/8, g1 31/30/29, stretch 27/28/8, crazyflie 2/1/4.

Two files are excluded from `test:safe` by name: `tests/experiment-preflight.test.ts` (load-sensitive 120 s test) and `tests/episode-budget.test.ts` (needs Electron without `ELECTRON_RUN_AS_NODE`). `tests/README.md` has the measured reason; the release note must print the exclusion.

## Gotchas

- **MuJoCo pin.** `.venv` has 3.4.0. Do not float to 4.x on Intel macOS; do not downgrade to 3.3.7 (the probe transcript shows 3.3.7, but the repo pin is 3.4.0).
- **PyBullet.** It does not install on this machine (no cp311 wheel; sdist fails in bundled zlib). ADR-004's cut line is live: K8 says `second engine unavailable` unless it moves to a Linux/Kaggle CPU run.
- **Menagerie root.** The app reads `KEPLER_MENAGERIE` or `<simRoot>/.cache/conformance/mujoco-menagerie`. A packaged app has no cache, so the panel shows its empty sentence, which is honest.
- **`release:check` vs `launch:gate`.** They are separate on purpose: the packaged boot must stay runnable while the 20 release rows are open.
- **Link check.** `scripts/check-links.mjs` fetches markdown links and needs network; it is not in `pnpm gate`.
- **Shared adapters cannot own a process.** The SO-101 simulator lives in `src/main/sim/desk.ts`; `src/shared/adapters/so101.ts` is the robot declaration only. Do not add a spawn to shared.
- **Subagents.** The account allows two at once and a timed-out call can leave a writer alive. Do not let a subagent write into this tree; research only, or a separate worktree.
- **Suite concurrency.** `vitest.config.ts` caps at four workers and a 20 s test timeout. Eight workers starved the network and physics tests; the cap is measured, not cosmetic.
- **Large files.** `tools.read` caps what it returns; reading a large file and writing it back truncates it. The plan and `KEPLER_CONTEXT.md` were damaged this way three times on 1 December and restored from git each time. Never read-then-write either file: use `edit`, or a Node script that reads with `fs` and writes the whole file. `tests/launch-docs.test.ts` guards the plan and the context tail.
- **One timing flake fixed.** `tests/agent-abort.test.ts` slept 100 ms for a socket close and failed under full-suite load; it now waits for the close event with a 2 s bound.
- **Kaggle.** Weekly quota exhausted until 2026-12-05T00:00Z; K10's real fit is blocked until then. Never reset the quota database.

## Carried blockers

- Kaggle quota for K10's real fit (external, resets 5 December).
- Apple signing ($99, owner) for K18's frictionless install.
- Real hardware for K13's later half; this beta is simulation only.

## Next command

K3 is closed and committed. Start K4 at `docs/LAUNCH-PLAN.md` step K4.1: the runtime finding shape in `src/shared/invariants/runtime.ts`.

```sh
grep -n 'K4\.' docs/LAUNCH-PLAN.md | head -5
npx vitest run tests/robot-scenarios.test.ts tests/simulate-run.test.ts
```

```sh
# close K2.9 and K2.16, then start K3
npx vitest run tests/simulate-run.test.ts tests/builtin-models-panel.test.tsx
grep -n 'K2\.9\|K2\.16' docs/LAUNCH-PLAN.md
```
