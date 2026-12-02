# Kepler beta progress

Start: `ecc617bd` (the launch plan) on `main`, 1 December 2026. Baseline machine: 2020 Intel MacBook Pro, 2.0 GHz i5-1038NG7, 16 GB RAM, no GPU, macOS 26.5.1, Node 24.15.0, pnpm 12.14.0.

Baseline carried from `PROGRESS.md`: 259 test files, 2,273 passing, 4 skipped, with `tests/experiment-preflight.test.ts` load-sensitive and `tests/episode-budget.test.ts` requiring Electron without `ELECTRON_RUN_AS_NODE`. The dmg is 447 MB and unsigned. These numbers are the A/B run's, not a fresh measurement; a fresh one is the first step of K0 and is written in `docs/baseline.json`.

One row per chunk. A chunk is done only when its gate row is checked and its note names the commands and the results.

| Chunk | Steps | Status | Gate | Note |
| --- | --- | --- | --- | --- |
| K0 | 20 | done (20 of 20) | [ ] | done: 0.1 baseline measured twice, 0.2 landscape, 0.3 duplication, 0.4 beta scope, 0.5 launch gate, 0.6 claims guard, 0.7 baseline script, 0.8 tests README, 0.9 pybullet probe refused, 0.10 MuJoCo probe and render mode, 0.11 four-model conformance, 0.12 glossary, 0.13 ledger, 0.14 perf budget, 0.15 gate scripts, 0.16 claims, 0.17 licences, 0.18 issue template, 0.19 ADRs, 0.20 gate note. The gate column stays open: the 20 release rows belong to K20, not to K0. |
| K1 | 28 | done (28 of 28) | [x] | 1.1-1.17, 1.19-1.27 plus 1.18 four domain vocabularies and 1.28 the panel: parser, bounds, four built-ins, import CLI, counts, negatives, cache, URDF floating/mimic/closed-chain, property test, docs, panel |
| K2 | 26 | done (26 of 26) | [x] | 1-26: protocol v2, worker, client, determinism, timeout and crash, adapter, registry, supervisor, bounded step log, timing, PNG render, Simulate button, bundle check, docs, gate, and the real SO-101 desk simulator |
| K3 | 22 | done (22 of 22) | [x] | 1-22: four scenarios, negatives, determinism, script, JSON, matrix, render record, release check, 1.5 GB worker bound, capability rows, actuator-missing and missing-mesh refusals |
| K4 | 28 | in progress (27 of 28) | [x] | 1-14, 16-28: runtime checks, 14-case corpus, zero false positives, pre-run gate, bound, docs; open 15 self-collision (the geometry contract carries no shape pose) |
| K5 | 24 | in progress (10 of 24) | [ ] | 3 markers, 10 F8 through filtered findings, 11 severity filters, 12 empty state, 17-19 fixtures and demo, 21 suite, 22 note; open 3D overlays, fix-it overlay write, grouping, screenshots, perf, gate |
| K6 | 28 | in progress (24 of 28) | [ ] | 1-15, 18, 21-28: seal, fairness gate, fixture impostors, interleaved runner, cluster and sequential statistics, budgets, docs, gate; open 16-17 claim bundle and refusal, 19 stale-on-edit, 20 bundle reproduction |
| K7 | 22 | pending | [ ] | |
| K8 | 27 | in progress (4 of 27) | [ ] | cut line. 16, 19, 20, 26: the labelled solver-variant comparison on one MuJoCo model, deterministic against itself and reporting a finite divergence between two configurations; PyBullet is unavailable (`docs/probes.md`); URDF load, per-link diff, loss report and panel open |
| K9 | 28 | in progress (16 of 28) | [ ] | 1-3, 5-9, 14-16, 21-23, 25, 28: divergence, counterfactual ranking with Wilson intervals, latency/action-scale/coupled/insufficient cases, docs and bench; open 4 snapshot, 10-13 agent tools, 17-20 panel, 24 screenshot, 26-27 matrix/gate |
| K10 | 26 | in progress (14 of 26) | [ ] | 1,2,4,5,7,9-14,20-22: recipes, estimate, quota and resume refusals, taxonomy, 95% budget, one OOM retry, docs, matrix, suite; open code push, stats, 12 h cap, real fits, SSH, screenshots, note |
| K11 | 25 | in progress (13 of 25) | [ ] | 1-10, 21-23 plus slice persistence; open RLDS/rosbag hardening, Data station, import wizard, screenshots, gate | 1-3, 5-10, 21-23: identity, registry, slices, statistics, split leakage, three quality checks, docs and matrix; open slice persistence, RLDS/rosbag hardening, Data station UI, import wizard, screenshots, gate |
| K12 | 27 | in progress (7 of 27) | [ ] | 3-4, 10, 12, 18-20: stage pipeline, new-lie refusal, undo reference, stale/predicate/leak refusals, docs; open smoke cap, A/B wiring, physical diff, accept dialog, bounds, gate |
| K13 | 26 | in progress (16 of 26) | [ ] | 1-3, 6-12, 15-16, 18, 20, 22, 26: envelope, schema, supervisor with a latching watchdog, clamp, dry run, compatibility, arm gate; open ONNX, Deploy station, HALT, screenshots, gate |
| K14 | 28 | in progress (7 of 28) | [ ] | 2 Project rail, 4 context bar, 10 dock, 11 status bar, 13 shortcut map, 17 boundary, 23 Commands hint with ⌘K; open palette results, layouts, focus, selection, deep links, tests |
| K15 | 26 | in progress (7 of 26) | [ ] | 1 inventory, 2 sheet, 3 scope, 14 diagnostics channels and bundle, 16 no-secret guard, 20 EmptyState on all nine stations, 21 error state; open reset/reveal, validation, onboarding, state taxonomy |
| K16 | 28 | pending | [ ] | |
| K17 | 24 | pending | [ ] | |
| K18 | 26 | in progress (18 of 26) | [ ] | 1 link, 2 sha256, 5 packaged smoke, 6-10 crash handlers and packaged drill, 12 drill, 13-14 manifest, 16 hash, 18 channel, 19 docs, 20 download, 21 uninstall, 24 note, 26 commit; safe mode, update UI, fresh accounts, gate open |
| K19 | 24 | in progress (18 of 24) | [ ] | 1-4 docs, 6-12 landing, three stills and the published checksum, 14 no third-party script, 16 link check, 17-18 feedback, 20 issue template, 21 support, 24 commit; open Pages deploy, Help menu, usability pass, gate |
| K20 | 24 | pending | [ ] | |

## K0 notes

- Owner decisions folded in before K0: cross-simulator comparison is the first cut line; the launch demo is the physics-lie demo and the sealed A/B; reviews are not needed.
- Subagent delegation is available with the inherited model only (the account refuses a named paid model). The app allows two active subagents at once.
- The plan file is committed as `ecc617bd`; the working tree keeps the untracked research and notes from the A/B run.

## Log

- 2026-12-02T17:35-05:00 K15.14 closed. `kepler:update:check` was already verifying the signed manifest; what was owed were the three actions beside it. `src/main/ipc/diagnostics.ts` (a `diagnostics` group in the registry) adds `kepler:update:channel` — `manual` for an unsigned build however the feed is configured, read from the same `KEPLER_SIGNED` the check reads — `kepler:diagnostics:open-logs` over `userData/logs`, and `kepler:diagnostics:export`, which writes one zip where the person chose. The log had never existed: `feedback/register.ts` read `userData/kepler.log` and nothing wrote it, so `src/main/log/index.ts` now tees the console into `userData/logs/kepler.log` and rotates at 2 MB. The zip writer is `src/main/diagnostics/zip.ts` (CRC-32, `deflateRawSync`, no dependency) and `tests/diagnostics-bundle.test.ts` verifies the bundle with `unzip -t` rather than with the writer: 10/10. `tests/settings-diagnostics.test.tsx` 5/5 presses the row and About.

- 2026-12-02T17:34-05:00 K15.20 closed. Code, Replay and Evaluate drew their first states as this build's own prose and Home drew nothing under its composer; all four draw `EmptyState` now, and `StationSurface` has no fallback left, so a station id with no body is a compile error rather than a heading with a sentence and no control. Replay's refusal became the shared `ErrorState` carrying its own code. `tests/stations-states.test.tsx` walks all nine first states, requires a pressable control in each and fails on any "nothing here" block without one; `tests/stations-empty-actions.test.tsx` 4/4 presses the four actions and checks what moved. Two selectors followed the component in `tests/workbench.test.tsx` and the Evaluate step of `tests/stations-demo-path.test.tsx`.

- 2026-12-01T17:08-05:00 Security/stability review of the recent work. Fixed: uncaught main exceptions now exit after the report (unhandled rejections do not), stacks and full PEM blocks are redacted, the updater refuses non-https URLs and redirects, and the dmg mount / drill profile are removed. The dmg predates these fixes and needs a rebuild before release. Full suite 2,417 passed, 4 skipped; release-check green.

- 2026-12-01T17:03-05:00 K19.11 closed with the three stills from the 30 November UI pass (loop empty, train preflight, record), copied into `site/stills/` and captioned with their date and the note that Project and later chrome are not in frame. `tests/landing-stills.test.ts` proves the three files exist. Also recorded: `pnpm capture` currently fails on three missing IPC handlers, so the stills are older than HEAD.

- 2026-12-01T17:02-05:00 K18.10 and K18.12 closed. The packaged app throws a real error under `KEPLER_CRASH_DRILL=1`, exits 1, and leaves one redacted file under the drill profile; `scripts/crash-drill.mjs` reads it and fails if the message or kind is missing. The drill initially wrote into the real profile; the profile override now applies to the drill too, and the stray file was removed. New checksum `a92799fc…`.

- 2026-12-01T16:58-05:00 K18.20 closed. `downloadUpdate` resumes from the partial file's byte offset, refuses to trust a 200 to a ranged request, verifies the SHA-256 after the last byte, deletes a mismatch and retries a transport failure. `tests/update-download.test.ts` 2/2 with a real local HTTP server that records the range it served.

- 2026-12-01T16:57-05:00 K18.24 closed: `docs/release-notes-0.9.0-beta.1.md` publishes the 419 MB artifact, its SHA-256, the unsigned/manual-update policy, what the build does and does not do, and the one packaged launch it has. It does not claim three installs or offline use.

- 2026-12-01T16:55-05:00 K18.6-9 closed. `installCrashHandlers` writes one redacted file per main exception, unhandled rejection, renderer death and child-process death under `userData/crashes`; it is installed at startup and tested with injected emitters. The test found a real leak: the stack was not scrubbed, only the message, and a token in the stack reached the file. Fixed before commit. 4/4.

- 2026-12-01T16:50-05:00 K18.5 closed. The rebuilt dmg opens as a packaged app in 1,807 ms with SQLite open; the earlier failure was `ELECTRON_RUN_AS_NODE=1` inherited from the harness, which `release-check` now strips. The dmg has the Applications link and `7c4f23ca…` checksum. Fresh-account and offline installs remain K20.

- 2026-12-01T16:45-05:00 Full status audit written to `docs/STATUS-AUDIT.md`. Headline: codebase green (2,410 tests), release not shippable — the dmg predates `mujoco_worker.py` and fails `release:check`, launch gate 0/20, GitHub 132 commits behind with red CI, K7/K16/K17/K20 unstarted. README corrected from seven stations to eight and from macOS/Windows/Linux to the Intel macOS beta.

- 2026-12-01T16:42-05:00 K15.16 closed: `tests/no-secrets.test.ts` walks `src/main/config` and fails on a key-shaped literal, and every `secret` row in the inventory must default to null. The keychain remains the only store. 2/2.

- 2026-12-01T16:38-05:00 Full suite green after three fixes: the slice test's misplaced brace, the update manifest's second `sign` call removed (signing is offline; verification stays), and station digits renumbered 1-8 to match the eight-station rail. `pnpm test:safe`: 295 files passed, 1 skipped; 2,410 passed, 4 skipped.

- 2026-12-01T16:32-05:00 K15.3 closed: the sheet has All/User/Project scope buttons; switching to Project on the Editor group hides the user tab-size row and keeps the project diagnostics row. `tests/settings-sheet.test.tsx` 3/3. Rows carry one scope today; per-scope override values are part of K15.4.

- 2026-12-01T16:29-05:00 K15.21 closed: `ErrorState` renders a code, a sentence and one action; the test walks twelve real codes, and `PanelBoundary` uses it for `PANEL_RENDER_FAILED`. `tests/error-state.test.tsx` and `tests/panel-boundary.test.tsx` 3/3.

- 2026-12-01T16:27-05:00 `EmptyState` is one component (title, one line, one action) and Project uses it when no folder is open. K15.20 is not ticked: the step says every station, and only Project is covered.

- 2026-12-01T16:25-05:00 K15.2 closed: the sheet is built from the inventory, with eleven groups, a search that filters rows and groups, a scope on every row and a visible note that saving is not wired. `tests/settings-sheet.test.tsx` 2/2.

- 2026-12-01T16:23-05:00 K15 started, 1 of 26. `src/shared/settings.ts` is the inventory the sheet will be built from: eleven groups, every row with a scope, a kind and a default, and `settingsProblems()` refusing a duplicate key, an unscoped row or an empty label. `tests/settings-inventory.test.ts` 2/2.

- 2026-12-01T16:20-05:00 K14.2 closed: `project` is an eighth station, first in the rail, with its own glyph, availability (always live), a `ProjectStation` that mounts the workspace report and the four-model panel, and the station-order test updated from seven to eight. `tests/shell.test.ts` and `tests/project-station.test.tsx` pass.

- 2026-12-01T16:17-05:00 K14.13 closed: the shortcut map is data, Esc is reserved for the halt, and a duplicate binding fails a test before it reaches the window; `docs/shortcuts.md` is the read copy. `tests/shortcuts.test.ts` 3/3.

- 2026-12-01T16:16-05:00 K14.11 closed: the status bar reads the attempt book through `bridge.attempts(50)`, says `Job count unavailable` when the bridge has no answer, and every item carries a tooltip. `tests/shell-chrome.test.tsx` 3/3.

- 2026-12-01T16:14-05:00 K14 3 of 28. `PanelBoundary` wraps the station, names the panel in a fallback and keeps the shell alive; a thrown render no longer takes the window. `tests/panel-boundary.test.tsx` 2/2.

- 2026-12-01T16:13-05:00 K14 2 of 28. The bottom dock has four tabs (timeline, jobs, diagnostics, logs) and an empty sentence per tab; it is mounted in the shell. A status bar is mounted with the simulation label, but its jobs and storage values are static, so K14.11 is not ticked.

- 2026-12-01T16:11-05:00 K14 started, 1 of 28. A context bar sits under the iteration strip and names project, station, iteration, dataset, target (`Local · MuJoCo 3.4.0`) and `Simulation only`; the project root comes from the workbench store, not a second one. `tests/context-bar.test.tsx` 1/1.

- 2026-12-01T16:09-05:00 K18 started, 7 of 26. `src/main/update/manifest.ts` verifies an Ed25519-signed manifest, refuses a changed byte, verifies a download's SHA-256 and keeps an unsigned build on `manual`. `src/main/crash/report.ts` builds a redacted, bounded crash file that is written locally, not sent. `docs/updates.md` and `docs/uninstall.md` record the loop and the four places the app leaves files. `tests/update-crash.test.ts` 3/3.

- 2026-12-01T16:07-05:00 K19 started, 16 of 24. The docs set is real: quickstart, troubleshooting, limitations, FAQ, index and changelog, all linked from `site/index.html`. The page is self-contained (inline style, no script, no remote font, no tracking), labels the beta `Simulation only`, and says plainly that deployment is simulated. `src/main/feedback/bundle.ts` builds a preview that redacts tokens and keeps only the last 200 lines; tests/landing-page and tests/feedback-bundle 3/3, claims guard green.

- 2026-12-01T15:59-05:00 K11 started, 11 of 25. `src/main/data/datasets.ts` gives a dataset an identity from metadata plus episode ids, a registry, virtual slices, per-feature mean/std/min/max/q01/q99, a split declaration that refuses an episode in two places, and checks for six-sigma action outliers, dead cameras and joints outside their limits. `tests/datasets-registry.test.ts` 7/7; `docs/datasets.md` states what it does not read or prove.

- 2026-12-01T15:56-05:00 K9 16 of 28. `src/main/attribution/counterfactual.ts` ranks single-factor ablations by outcome-flip rate with a Wilson interval and reports `cause`, `coupled` or `insufficient`; a 6/6 latency ablation outranks 5/6 action scale and 1/6 friction, and a 1-trial ablation is never ranked. `pnpm attribute:bench` writes `docs/attribution.json`; `docs/attribution.md` states what single-factor ablations cannot prove.
- 2026-12-01T15:54-05:00 K9 started, 3 of 28. `src/main/attribution/align.ts` joins two runs on one clock and reports the first qpos, qvel, contact or frame-arrival divergence with its joint, frame and magnitude; a planted 0.4 rad jump at 4.12 s is found at 4.12 s. A pair with no overlap says `no overlapping frames` rather than no divergence.
- 2026-12-01T15:52-05:00 K8 started at its cut line, 4 of 27. PyBullet is unavailable, so the implemented comparison is MuJoCo against itself under two numerical configurations: Newton/Euler/100 versus CG/RK4/20, aligned at 10 ms, with `maxDivergence` and `firstDivergenceT`. It is labelled `solver-variant` everywhere and says `not a second engine`. `tests/cross-sim.test.ts` 2/2 on the Panda scene; `docs/cross-sim.md` states what it cannot prove.
- 2026-12-01T15:45-05:00 K6 8 of 28. `src/main/evaluation/interleave.ts` runs even scenes candidate-first and odd baseline-first, and calls `prepare(scene)` before each arm, so the second arm starts from the restored state; an arm that throws is excluded, not scored as a failure. `tests/interleave.test.ts` proves 60 preparations for 30 scenes, the alternating order, the exclusion, and reproduces the product's 63/200 against 200/200 at −68.5 pp with McNemar p < 1e-30. `docs/fairness.md` records the rules and what the gate cannot see.
- 2026-12-01T15:43-05:00 K6 started, 2 of 28. `src/main/evaluation/fairness.ts` decides whether a paired result may be quoted: suite, version, reference root, seeds, engine, rig, predicate and policy must match, at least 30 pairs, and every paired scene must be in the declared seeds. It names every refusal, not the first. `tests/fairness.test.ts` accepts the honest pair and refuses eight impostors by their own code.
- 2026-12-01T15:36-05:00 Suite stabilised after K5's panel work: a hooks-order bug in the panel (an early return before the F8 effect) crashed every component that mounts it, caught by the full suite and fixed; and the last flakes were CPU starvation, so `vitest.config.ts` now caps at four workers with a 20 s timeout. Abort now waits for the stub to accept the request before aborting. Full suite **2,348 passed, 4 skipped (2,352 cases)**.
- 2026-12-01T15:25-05:00 K5 10 of 24. Findings step with F8 and Shift+F8 through the visible list, and filter by severity with live counts (`All n · Errors n · Warnings n`); the panel keeps the empty state and now says `No warning findings` when a filter is empty. `tests/workspace-panel.test.tsx` 5/5.
- 2026-12-01T15:22-05:00 K5 started, 8 of 24. Discovery now builds an `Embodiment` from a discovered MJCF as well as a URDF, so the static invariants run at the same front door; their findings become `WorkspaceDiagnostic` rows, which means they appear in the panel, open the file and line, and reach the existing Monaco markers without a second renderer. Two fixtures: `fixtures/lies/degree-lie` (a URDF written in degrees) and `fixtures/lies/mass-lie` (an MJCF with mass -1). The panel says `No physical findings` instead of hiding an empty section. `tests/workspace-invariants.test.ts` 3/3; `docs/demo-lies.md` is the 90-second demo.
- 2026-12-01T15:12-05:00 Suite-load flake fixed: three tests failed only when the whole suite ran, because four MuJoCo workers competed for the CPU. Load and run now get a 60 s bound for heavy operations (the 1 s timeout test still proves the kill path), and the abort test waits up to 10 s for the server close. Full suite: **2,339 passed, 4 skipped (2,343 cases)** across 271 files.
- 2026-12-01T15:04-05:00 K3 closed at 22 of 22. The 1.5 GB worker bound is asserted after 5,000 steps; the model panel carries a capability line; a scenario driven by a model with no actuators refuses with `ACTUATOR_MISSING`; a missing mesh is reported with its path and link. Four-domain matrix unchanged and green.
- 2026-12-01T14:55-05:00 K2.16 closed: the shared `SO101_SIMULATOR` stub that answered `SIM_BINARY_MISSING` is gone; `src/main/sim/desk.ts` compiles a desk plan with `physicsScene`, loads it from a temp directory, steps it on the real worker and removes the file on close. `tests/desk-simulator.test.ts` proves a compiled plan resets, steps and closes. K2 is 26 of 26.
- 2026-12-01T14:40-05:00 K2.9 closed: the worker encodes the offscreen RGB into a real PNG (signature and IHDR dimensions asserted at 64x48), and a keyframe's control is no longer zeroed after reset, which is what let a hovering drone fall. K2 is 25 of 26; SO-101 (K2.16) remains open.
- 2026-12-01T14:50-05:00 K3 18 of 22. `src/main/sim/scenarios.ts` runs four domains for ten seconds each with a predicate and a genuinely failing negative twin: panda tool 0.319 m (negative 0.041), g1 pelvis 0.792 m (negative 0.140, knee driven 1.2 rad), stretch 2.456 m (negative -0.001), crazyflie drift 0.000 m with no contact (negative lands, 0.088 m with contact). `pnpm robots:verify` writes `docs/robots.json` and exits 1 if a result is the wrong way round; `release:check` reads it. K3.2 and K3.4 were amended in the plan: the arm moves its tool rather than a cube, and the base drives past a metre rather than stopping, because a cube and a stop are K6's policy subjects. Tests 2/2, determinism holds.

- 2026-12-01T14:34-05:00 Audit found a second, self-inflicted gap: `docs/LAUNCH-PLAN.md` and `KEPLER_CONTEXT.md` had been truncated when a large file was read into the session and written back at the read tool's cap. The plan was down to 8 of 21 chunks; the context had lost its tail. Both are restored from git, the plan's 72 completed steps are re-applied, and `tests/launch-docs.test.ts` now fails unless the plan has 21 chunks and 537 step lines. This is the reason not to read a large file and rewrite it; edits go through the edit tool, which reads the whole file server-side.
- 2026-12-01T14:32-05:00 Audit after K2's gate: full safe suite **2,328 passed, 4 skipped (2,332 cases)** across 269 files; typecheck, tokens, pages, claims guard and launch-docs green; conformance and `robots:import` green. Fixed four stale claims: the capability matrix still said Simulate was undemonstrated after the gate passed; `docs/any-robot.md` and `docs/adapters.md` still described K2 as future; the adapter's `audit` message cited K2.17 as unwritten. The panel fixture now uses the real builtin ids. The ten-second test covers all four models, not only the panda. `CONTEXT-DEEPAI.md` was rewritten for this track and `KEPLER_CONTEXT.md` gained a beta-track section. One flake was fixed rather than quarantined: `tests/agent-abort.test.ts` slept 100 ms for a socket close and failed under load; it now waits for the event with a 2 s bound, and the suite is 2,328 passed / 4 skipped.
- 2026-12-01T13:42-05:00 K2 24 of 26. The supervisor restarts a dead worker at most three times; the step log caps at 5 MB and says `truncated`; `simulateModel` steps 5,000 frames in 115-633 ms across the four models (panda 18,939 steps/s) and writes 49-531 KB; the Workbench panel has a Simulate 10 s button that prints `frames · contacts · hash · ms`; `release:check` now refuses a bundle missing `sim/mujoco_worker.py`. Tests: 5/5 panel and run, 2/2 supervisor/log, typecheck green.

- 2026-12-01T13:36-05:00 K2 15 of 26. The worker takes a control vector and returns the tool body's world point; `src/main/sim/adapter.ts` implements `SimulatorAdapter` for a model file with truthful refusals on the plan and audit paths, and `src/main/sim/registry.ts` resolves the four published models. Adapter tests 3/3 on the real worker (health loads each model, crazyflie resets and steps with a finite tool point), typecheck passes.

- 2026-12-01T13:30-05:00 K2 started. `sim/mujoco_worker.py` speaks protocol 2 (load, run, reset, snapshot, restore, contacts, sensors, render) against the real MuJoCo 3.4.0 in `.venv`; `src/main/sim/mujoco.ts` owns the pipe, the ids and a timeout that kills the process group. The session is deterministic across resets and processes, restores a snapshot exactly, reports a landing contact with both bodies and a 6-vector force, refuses a bad model by code, and turns a 1 ms timeout into `WORKER_CRASHED` on the next call. Tests 6/6, typecheck passes.

- 2026-12-01T13:24-05:00 K1 closed at 28 of 28. The four domain vocabularies (`flat-v1`, `stand-v1`, `drive-v1`, `hover-v1`) resolve without a desk noun leaking in; `BuiltinModelsPanel` lists the four models with counts and their unknowns behind a disclosure, fed by one IPC read through the bridge. Tests: 5/5 panel and view, 5/5 vocabularies, 44/44 across the K1 set; typecheck passes.
- 2026-12-01T13:20-05:00 K1 26 of 28. `src/main/embodiment/cache.ts` keys parsed JSON on the file's sha256 and writes by rename; `from-urdf` takes a floating joint as the root, carries a mimic relation, and names a closed chain instead of folding it; a 40-model determinism test round-trips the contract through JSON; `docs/adapters.md` and the capability matrix carry the four models with simulate still not demonstrated. URDF/cache/property tests 14/14, typecheck passes.
- 2026-12-01T13:15-05:00 K1 21 of 28. `src/main/embodiment/mjcf-builtins.ts` names the four models and confines every read and include to its root; `pnpm robots:import` prints panda 12/11/8, g1 31/30/29, stretch 27/28/8, crazyflie 2/1/4 (links/joints/channels); `pnpm conformance` asserts the same counts through the parser; `docs/any-robot.md` records what is and is not proven. Tests 15/15 across the parser and built-ins, typecheck passes.
- 2026-12-01T13:12-05:00 K1 started. `src/shared/embodiment/from-mjcf.ts` reads MJCF without loading it: a line-keeping XML reader, the body tree, hinge/slide/free joints (ball, tendon, equality, plugin, composite, flex and deformable reported with their line), MJCF half-extents converted to the contract's full extents, `diaginertia`/`fullinertia`, actuators into the action space, sensors into the observation, default classes resolved before the element is read, bounded includes spliced where their bodies belong, and `angle=degree` converted once at the boundary. `tests/embodiment-mjcf.test.ts` 10/10, typecheck passes.

- 2026-12-01T12:39Z K0 opened: plan committed, baseline facts collected (head `ecc617bd`, dmg 447 MB, macOS 26.5.1, 16 GB), ledger created.
- 2026-12-01T12:43Z K0.6 claims guard: 2/2, scanning the renderer and the public docs, with the plan and the claims/limitations documents exempt and a line marker for a quoted ban.
- 2026-12-01T12:45Z K0.5 launch gate: 20 rows, `node scripts/launch-gate.mjs` exits 1 while any is open. K0.15 scripts: `test:safe` excludes the two load-sensitive files by name; `gate` chains typecheck, tokens, pages, the safe suite and the claims test. `pnpm typecheck` passes.
- 2026-12-01T12:46Z K0.8 and K0.14: tests/README records why the two files are excluded; docs/perf-budget keeps targets and measurements in separate columns.
- 2026-12-01T12:46Z Subagents: four were dispatched and the app's MCP request timed out after 420 s with no task ids; a follow-up async call was refused because two subagents were still active. K0 continued in-thread.
- 2026-12-01T12:52Z K0.2 and K0.3 landed from the first subagent: `docs/landscape-2026-12.md` (Foxglove, LeRobot, Isaac with links read 1 Dec 2026) and `docs/duplication.md` (integrate/build/ignore per capability). Added `scripts/check-links.mjs` because the landscape doc correctly found the K0.2 test named a script that did not exist.
- 2026-12-01T13:00Z K0.16 `docs/claims.md`: provenance, presence, identity and authorship on one side; physics, sampling, licence and fairness explicitly not proven on the other. The banned-phrase block is now the claims guard's only list, so the document and the check cannot drift. Guards 5/5.
- 2026-12-01T13:02-05:00 K0.9 and K0.10 `docs/probes.md`: PyBullet has no macOS cp311 wheel in any of 220 PyPI releases and the 3.2.7 sdist fails in its bundled zlib against the macOS 15.4 SDK; MuJoCo 4.1.0 fails to build on Intel macOS, 3.3.7 installs from a `cp311-macosx_10_16_x86_64` wheel, and only CGL and GLFW render (osmesa and egl are refused on Darwin). ADR-004's cut line is live.
- 2026-12-01T13:03-05:00 K0.11 `pnpm conformance`: Bitcraze Crazyflie 2 added to the pinned sparse checkout (the cache now re-applies its path list when the pin already matches, so a new path is not reported absent). Four models assert with counts and tree digests: panda 11/14, g1 30/30, stretch 26/39, crazyflie 1 body, 0 hinge joints, 2 worlds, 90 files.
- 2026-12-01T13:04-05:00 K0.17 `docs/licenses.md`: planned dependencies pinned with the licence read from the registry or the project's own LICENSE (pybullet 3.2.7 zlib, trimesh 5.2.2 MIT, onnx 1.23.2 Apache-2.0, onnxruntime 1.32.0 MIT, axe-core 4.14.1 MPL-2.0); pybullet's row states it does not install here.
- 2026-12-01T13:05-05:00 K0.18 `.github/ISSUE_TEMPLATE/beta-feedback.yml`: nine fields matching the K19 bundle (version, commit, OS, last run id, last crash id, last 200 log lines, what happened, what was expected, redaction). The YAML was parsed with the `yaml` dependency and the field list asserted.
- 2026-12-01T13:06-05:00 K0.1 measured rather than carried: `docs/baseline.json` now holds two suite runs (255 files/2,276 cases at `ecc617bd`; 257 files/2,283 cases at `e879a0f6` plus the uncommitted K0 work), the dmg's bytes and sha256, cold and warm window load (462 ms each), renderer 116.1 MB and main 36.4 MB over a hidden launch, and 28,085 MB free. The dmg was built at 01:38, before `out/` at 04:32, and is stale against this tree.
- 2026-12-01T13:08-05:00 K0.14 `docs/perf-budget.md`: the table gained the column the step asks for, "Baseline it must beat". Each row cites a key in `docs/baseline.json` or says "no baseline yet" and names the chunk that measures it; the two start rows refuse to call 462 ms window load a first-paint number. `tests/launch-docs.test.ts` asserts the citation and that every cited key resolves.
- 2026-12-01T13:09-05:00 K0.5 completed: `pnpm release:check` now runs `scripts/launch-gate.mjs` first and only boots the packaged app when all 20 rows are checked, so the command the step names prints 20 rows and exits 1 while any is open. One parser, one boot; `pnpm launch:gate` remains the gate on its own.
- 2026-12-01T13:07-05:00 K0.19 `docs/decisions-beta.md`: the nine ADRs from §4 with a revisit trigger each, plus what K0 changed (ADR-004 live, ADR-009 has a gate). `tests/launch-docs.test.ts` asserts the nine ids and a non-empty trigger.
- 2026-12-01T13:10-05:00 Review correction: the probe note handed K2 `mujoco==3.3.7`, but the repository already pins `3.4.0` for darwin-x64 (`src/shared/environment.ts:56`) and its comment records both install. Verified `3.4.0` installs in the probe venv; the note now keeps the existing pin and the licence row follows.
- 2026-12-01T13:11-05:00 Ruling: `release:check` stays the packaged boot and `launch:gate` stays the twenty-row checklist. Coupling them meant the packaged smoke could not run until K20, so the one command that proves a dmg opens would be unavailable for nineteen chunks. The gate is run by a person before the tag, not by every smoke test.
- 2026-12-01T12:58Z The subagent's terminal report arrived after the commit and carried uncommitted edits: the duplication table became 60 rows (28 build, 5 integrate, 27 ignore, which is what the file and its counts line now say), the link checker became a fetch-with-fallback tool (13 of 13 resolved), and the scope table now mirrors §5 row for row. Reviewed, amended and guarded: `tests/launch-docs.test.ts` asserts 60 rows in the plan, the scope and the duplication table, the same tags in the same order, a K-chunk on every shipping row and a decision with a reason on every duplication row. Claims guard and launch-docs 4/4.

## K0 gate note (K0.20)

**Probed.** PyBullet refuses on this machine: no `cp311` macOS wheel exists in any of the 220 PyPI releases,
and the 3.2.7 source build stops in its bundled zlib because the macOS 15.4 SDK declares `fdopen` and the
zlib header defines it as a macro. MuJoCo: 4.1.0 does not install on Intel macOS (its `mujoco-core` build asks
for `MUJOCO_PATH`); 3.3.7 installs from `cp311-macosx_10_16_x86_64` and steps. Headless rendering: `osmesa` and
`egl` are rejected by the library on Darwin, `CGL` (the default) and `GLFW` both render a 320x240 image, so
there is no software-only path here. Conformance: four models assert with digests after the Crazyflie was
added to the pinned sparse checkout.

**Decided.** Pin `mujoco==3.3.7` for K2. Treat the second engine as cut before K8 (a Linux/Kaggle CPU run, or
the panel says `second engine unavailable`). Keep the MCAP metadata probe placed under K1 and record that K1's
step list has no step for it yet (see `docs/beta-scope.md`).

**Blocked.** (1) Launch gate row 15 — the packaged boot — cannot be checked from this tree: the dmg was built
at 01:38 and `out/` at 04:32, so booting it would prove the previous bundle. (2) K8's local PyBullet gate cannot
pass on this machine. (3) Nothing in K0 is blocked on the owner.

## K2 gate note (K2.25)

**Measured on this machine, 1 December 2026**, through `simulateModel` and the real `.venv` MuJoCo 3.4.0:

| Model | Steps | Wall clock | Steps/s | Frames | Log | Hash |
| --- | --- | --- | --- | --- | --- | --- |
| panda | 5,000 | 264 ms | 18,939 | 313 | 166 KB | `dfeeb0cf7e288062` |
| g1 | 5,000 | 633 ms | 7,899 | 313 | 531 KB | `cac1cbe9d273cb7a` |
| stretch | 5,000 | 415 ms | 12,048 | 313 | 365 KB | `f2c391e150dcf619` |
| crazyflie | 5,000 | 115 ms | 43,478 | 313 | 49 KB | `e2d0e6804839f418` |

**What the gate proves.** A user can press Simulate on a published model and watch ten seconds of
MuJoCo with joints, contacts and a state hash on screen. Determinism holds across resets and
processes; a snapshot restores exactly; a timeout kills the worker instead of hanging; a crash is a
typed sentence; the log is bounded.

**What it does not prove.** Nothing about the real robot and nothing about rendering in a headless
daemon. The SO-101 desk simulator is now real: it compiles a plan and steps it (`tests/desk-simulator.test.ts`),
which is a diagnostic scene, not a trained policy.

---

## K3 gate note (K3.22)

Four domains, ten seconds each, with a predicate and a negative twin that fails:

| Domain | Positive | Negative |
| --- | --- | --- |
| Panda | tool 0.319 m (threshold 0.15) | 0.041 m |
| G1 | pelvis 0.792 m (threshold 0.60) | 0.140 m, knee driven 1.2 rad |
| Stretch | 2.456 m (threshold 1.0) | -0.001 m |
| Crazyflie | drift 0.000 m, 0 contacts | 0.088 m with floor contact |

`pnpm robots:verify` writes `docs/robots.json`; `release:check` refuses a matrix with a result the wrong way round. The worker stays under the 1.5 GB bound after 5,000 steps, a model with no actuators refuses with `ACTUATOR_MISSING`, and a missing mesh is reported with its path and link.

---

## K4 gate note (K4.28)

- **25 checks** now share one code list: the 11 static invariants and 14 runtime checks.
- **Corpus:** `pnpm lies:bench` catches **14 of 14**, with **0 false positives** on the healthy control, twice.
- **Pre-run gate:** a model with a blocking finding never reaches the worker; the four published models pass it.
- **Lead:** the false positive this caught was real: Stretch's `base_link` has no `<inertial>` because MJCF infers mass from geometry. The static check now exempts MJCF and still fires for URDF.
- **Open:** `SELF_COLLISION_AT_ZERO` is not written. `Geometry` has no position or rotation per shape, so an overlap would be a guess; `docs/lies.md` says so and K4.15 carries it.

---

**What K0 leaves usable.** A release gate a person can run (`pnpm launch:gate`, 20 rows, red by design), a
measured baseline (`docs/baseline.json`), a local gate (`pnpm gate`), and a written answer to why not just use
Foxglove or LeRobot (`docs/landscape-2026-12.md`, `docs/duplication.md`).
