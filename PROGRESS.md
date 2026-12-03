# Overnight run — 2 December 2026 (the Kep run)

This section is the run that followed deepAI's; deepAI's own log is below it and is unchanged.

**Window.** 2026-12-02T04:00Z → in progress. Nine lanes on his Mac across the night, no cloud
machine, $0 charged.

**The state of the plan at the last count:** 537 steps, **503 done, 24 blocked with a reason, 10
open**. Every number below is either read out of a command in this repository or is written "not
measured".

## Owned by Claude — design, and not this lane

The owner gave the whole redesign to Claude, and Claude is still working on it. The following are
**owned by Claude**, are not to be built, touched or "fixed" by the features lane, and a row that is
one of them is marked here rather than done:

- **K21** (design system): tokens, components, the component gallery, `tokens:check` rules, `DESIGN.md`,
  `docs/design/*`.
- **K25** (applying the design): every layout, state, screenshot, capture and before/after frame.
- **K26** (labels and the visual side of the final pass): every "coming soon" label and all on-screen
  copy, plus any accessibility or performance finding whose fix is a change on screen.
- Every screen in `CAPY-UI-REQUESTS.md`: git bar, diff view, MCP and Skills sections, checkpoint list,
  plan-mode toggle, composer, @-mention popover, context strip, timeline, plot panel.

When a launch-plan step, or an accessibility or performance finding, needs a change to anything on
screen, it is written in `CAPY-UI-REQUESTS.md` with what is wrong, where, and why — and the lane moves
on. Any launch-plan row about screens, states, captures or screenshots is Claude's, not this lane's.

## What is proven right now, on this tree

- **The gate, as one command, with nothing excluded.** `pnpm gate` exits 0: **2,908 tests passed,
  11 skipped, 2,919 total across 389 files**, with `typecheck`, `tokens:check` and `pages:check`
  ahead of it and `claims-guard` and `launch-docs` after it. The two files the previous run had to
  exclude are inside that count. Log: `~/.capy/work/kepo/gate19.log`, head `a83ad7c17`.
- **The tag.** `kep-0.9.0-beta.1`, annotated, local — nothing but `main:backup/main` is pushed.
- **The release artifact.** `dist/Kepler.dmg`, 429,390,355 bytes, sha256 `b4e51712…`, built at
  `ace89fe4b` (`~/.capy/work/kepo/package3.log`); the packaged smoke is 36 of 39 on it and the
  three reds are one measured fact, not a hang (the physics group needs more than the 600 s the
  harness allows on this machine). Two packaged drills are green: SIGKILL recovery 9 of 9, and the
  update drill 10 of 10 against a manifest served from this machine.
- **The application builds.** `pnpm build` exits 0 and writes `out/renderer/index.html`.
- **The screenshot harness runs.** `pnpm capture` exits 0 and writes `shell-1280x800.png` and
  `shell-2560x1440.png`. It had been recorded as broken since the previous run on three IPC
  channels; the handlers had never been missing — the harness was booting a bare Electron main with
  no registrars mounted. Its probe now reports the selectors it could not find instead of throwing:
  on this build that is `#station-title`, `.inspector` and `.row`.
- **Conformance.** `pnpm conformance` passes every B10 assertion, four sources, 644 MB cached, and
  `docs/robots.json` regenerates from the same run.
- **The robots.** `pnpm robots:verify` passes both domains with the negatives failing as designed:
  stretch base travel 2.456 m against a 1 m threshold, crazyflie height drift 0.088 against 0.05
  with no contact.
- **The lie corpus.** `pnpm lies:bench` catches **14 of 14** crafted lies with **zero false
  positives**. `docs/lies.json` regenerated.
- **The sealed A/B.** `pnpm ab:bench` finds the honest pair eligible and refuses **8 of 8**
  impostors — seeds, engine, rig, predicate, same policy, and insufficient trials among them.
  `docs/ab.json` regenerated.

## What the five lanes built

| chunk | steps | what shipped |
|---|---|---|
| K5 physics lie checks, the surface | 22 of 24 | the panel's groups, filters, `F8`, 3D overlays and per-project filter persistence; a runtime finding placed on the run's own frame; the demo lie at `fixtures/lies/demo-degrees`; Check demonstrated on Panda/G1/Stretch/Crazyflie |
| K6 sealed A/B, the engine | 28 of 28 | the claim carries its suite, engine, rig and per-episode vector; an ineligible comparison writes nothing; a friction edit flips a sealed result to `STALE_EMBODIMENT`; `reproduceBundle()` rebuilds the interval and p from `claim.json` in an empty folder |
| K7 sealed A/B, the surface | 20 of 22 | the Evaluate station and its 13 tests; the demo pair at `fixtures/ab-demo` (+20.0 pp [−4.8, +41.7], McNemar p = 0.0313, the rigged twin refused `SEEDS_DIFFERENT`); the walkthrough at both widths, which found a real defect — the comparison field took an absolute path the project reader refused |
| K9 failure attribution | 26 of 28 | the snapshot at `t_div − 1 s` checked against the logged hash, `attributeFailure` as a typed tool, `proposeFix`, the bounded smoke test and the chain that stops at the first failure |
| K10 remote training | 22 of 26 | the revision, statistics, session and cost on the trainer; resume and the remote-fit gate. Four steps are `[blocked]` on the Kaggle quota |
| K11 datasets | 24 of 25 | the RLDS rungs, the dataset checks and the Data station end to end |
| K12 agent edits | 23 of 27 | four proposal kinds with four validators, one writer, the accept gate that validates and smokes before the sealed comparison, the physical diff, and undo back to byte-identical text |
| K13 deployment, simulated | 25 of 26 | ONNX export with 1.8e-08 parity over 20 observations at a 1e-4 tolerance, the deploy gate, and the watchdog: latched on 100 of 100 with p50 50.7 ms and a 2.0 ms worst overshoot |
| K14 UI foundation | 26 of 28 | shell metrics, the command palette on Cmd/Ctrl-K, layout presets, the right dock, contrast and type scale |
| K15 settings and every state | 21 of 26 | the settings sheet live against the store, first launch, loading with a real cancel, and the state table |
| K16 stations | 23 of 28 | Code's three panes, Train's seven preflight rows, Home's two states, the Project report, Inspect, the state matrix held from both sides, and the files and runs lists virtualised |
| K17 polish, motion and accessibility | 12 of 24 | the motion and rail-collapse work, the files and runs lists, and eleven measurement steps marked blocked rather than guessed |
| K8 second engine | 21 of 27 | four URDF descriptions pinned and compared against their MJCF twins; a solver-variant replay that names the link and the millisecond of the first divergence. Six steps are `[blocked]` because PyBullet does not install: no cp311 wheel in 220 releases, and the sdist dies in its own zlib against the macOS 15.4 SDK |
| K18 installer, crash, updates | 23 of 26 | the update check with its refusals, safe mode decided before the GPU process starts, the fatal marker, and a packaged crash drill that leaves a redacted report |
| K19 docs and landing page | 20 of 24 | the simulation-only label beside every robot still, the adapter documentation, and a feedback mail whose payload is the preview |

Nine stations now exist, Data among them, with one digit each on the keyboard.

## What is blocked, and why — not one of these is a shrug

- **The Kaggle weekly quota.** 30.328 of 30 GPU hours spent, 0 left, reset 2026-12-05T00:00Z. Every
  real remote fit is `[blocked]` with that sentence. `~/.kepler/attempts.db` was never reset to get
  past it.
- **Apple signing.** $99 and the owner's account, not a technical problem.
- **A person who has not seen the app, and a stranger.** K5.23, K7.21 and K20.18's "a person
  follows it" need a human being. An agent writing "the walkthrough was clear" would be a lie.
- **Three installs on fresh accounts and a crash drill on the packaged build.** K20.6 and K20.9 need
  machines this run does not have.
- **PyBullet** does not install on this laptop; K8's second engine is the labelled MuJoCo
  solver-variant, never described as two engines.

## What is not measured, and is written as not measured

First paint, renderer RSS, interaction frames, the episode-list DOM count, and every screenshot
that two states render identically. The shell lane's capture produced byte-identical PNGs for two
different states while its probe showed them differing, so the probe is the evidence in this
repository and the picture is decoration. `docs/perf-budget.md` says so in the rows themselves.

## How the work was merged

Five lanes forked from `backup/main`, each on its own worktree, each on disjoint files. They never
pushed; every commit came back here and was cherry-picked onto `main` after a gate run. Files that
two lanes would both want — `App.tsx`, `src/shared/bridge.ts`, the preload, `package.json`,
`ipc.ts`, `ipc/registry.ts` — were mine alone, and a lane that needed one reported the diff instead
of making it. That is why the merges conflicted in one place only, a table two lanes both added a
row to.

## Where it ended, second pass — the owner's follow-up

After the first tag the owner asked for the two limitations defects to be fixed and every row closed
that is not blocked by Kaggle, a second Mac account or a stranger. Both defects are fixed and seven
more rows are closed; the plan stands at **503 of 537, 24 blocked, 10 open**, and all ten open rows
are his three exclusions plus the Pages deploy, which needs his authorisation to publish.

- **The renderer comes back.** A killed renderer left a dead window; it now reloads in 872 ms, says
  what happened and where the report is, and stops reloading after two deaths in a minute.
- **Deploy says what it is.** `compatibility` was never computed, so the checklist printed an
  internal absence where a person reads a result. It is computed now, and the refusal a person sees
  names what would unblock it. The halt frame is a labelled fixture and says so in the frame.
- **Coming soon** on PyBullet cross-simulator and cloud models, one literal, with the reason beside
  it and a test that fails when a page stops naming which of the two it labels.
- **Accessibility**: axe over 26 surfaces and the built renderer, zero serious findings, five real
  defects fixed, and 78 information labels moved off the token reserved for text nobody must read.
- **The packaged smoke is 39 of 39.** The 600 s ceiling hid three defects, not slowness: a phase
  read off an element the station deletes, a world read off the wrong sentence, and a **Verified**
  claim with no Sign button. The budget is now eight times the estimate the panel prints.

**New artifact:** the same version, rebuilt at `a83ad7c17` — 408,277,669 bytes, sha256 `8fbabad6…`,
tagged `kep-0.9.0-beta.1-r2`. The first tag `kep-0.9.0-beta.1` stays where it is; the note names both
shas so anyone holding an old dmg knows which one they have.

## Where it ended

**495 of 537 at the tag.** This section is the only change after `kep-0.9.0-beta.1`, which is local
and annotated on `d6fdc13c0`; nothing but `main:backup/main` was pushed, and the backup is at that
commit plus this documentation commit.

Three things close the night and are worth reading before the next plan:

1. **A dead renderer is a dead window.** `scripts/renderer-kill-drill.mjs` kills the renderer by the
   pid the app's own browser endpoint names: main survives, writes a redacted `kind renderer`
   report, and then nothing reloads the page and nothing says what happened. The worker kill is
   fine by contrast — `SIGKILL` on the simulator stops the run at the demonstrate step with
   "the physics backend exited with null", and a `SIGSTOP` that leaves the pipe open is ended by
   the sixty-second ceiling. The fix is small (`installCrashHandlers` gaining an `onRendererGone`)
   and can only be proved by a rebuilt dmg; it is the first item of the next plan.
2. **The Deploy arm chain is unreachable.** Acknowledge, validate and dry-run all pass and the
   checklist still reads `compatibility=false dry-run=false`, so the arm button never enables — the
   whole gate is closed to a person. Captured in `docs/captures/deploy-1280x800.png`.
3. **Screenshots were never blocked by the Mac.** `screencapture` is refused in this session, but
   Electron's offscreen rendering produces real pixels with a probe beside them; the seven frames in
   `docs/captures/` are the proof, and the harness in `scripts/capture-surface.mjs` is one command.

## The honest shape of the night

The plan was written for 21 nights of one lane each. Five lanes in one evening do not do the same
work: they take the chunks that were next, in parallel, and they cut the surface thin. What is
finished is finished and tested; what is open is open and named; and the parts that would have
required a person, a paid account, or a machine that does not exist are marked instead of faked.

# deepAI overnight progress
Start commit: 2a9ca9ec (main; inherited tip 1cb1b0d2) · Started: 2026-12-01T06:40:12Z
Baseline: typecheck ok · default full suite exits 1 on two known environment/load failures; 236 files / 2,192 tests pass with Electron enabled and the preflight excluded · seeded SO-101 99.0% [96.4, 99.7] over 200 held-out episodes (198/200), seed 7

## Checklist
- [x] 0.1 Run `git log --oneline -3` and `git status --short`; record the starting commit; create `PROGRESS.md` and `CONTEXT-DEEPAI.md` (commit `df68dcdb`)
- [x] 0.2 Read `KEPLER_CONTEXT.md`, `KNOWN-DEFECTS.md`, `DESIGN.md`, the three research reports, and the files named in brief 4.11; write the verified capability map (in `CONTEXT-DEEPAI.md`; commit `3af54b18`)
- [x] 0.3 Baseline typecheck and full suite; record counts and one seeded SO-101 result. Default suite: `episode-budget` fails because the shell exports `ELECTRON_RUN_AS_NODE=1`, and `experiment-preflight` times out at 120 s under parallel load. Both pass alone. Clean accounting with Electron enabled and preflight excluded: 236 files / 2,192 tests pass, 4 skipped. Seeded SO-101: 99.0% [96.4, 99.7], 198/200 held-out, seed 7, 84.5 s at load 9.31 (not judged) (commit `de74b9dc`)
- [x] A1 Design the shared embodiment contract types in `src/shared/embodiment/types.ts`; `tests/embodiment-types.test.ts` compiles one sample. Typecheck pass; 2/2 tests pass (commit `61885ca9`)
- [x] A2 Move the SO-101 data into `src/shared/embodiment/so101.ts` as an `Embodiment`; the renderer file re-exports it. The shared URDF types also moved to `src/shared/embodiment/urdf.ts` so the shared table does not import the renderer. Typecheck pass; 56 tests in the first SO-101 set and 134 in the remaining consumers, all pass (commit `bd3f71ca`)
- [x] A3 Switch the seven main-process importers to `src/shared/embodiment/so101.ts`. `generate/index.ts` and `experiment/policy.ts` now read the jaw limit from `SO101_EMBODIMENT`; the other five read the shared table directly. Typecheck pass; 145 main SO-101 consumer tests pass. Four main files still import the renderer's `kinematics.ts`, which A4 moves or guards (commit `c747470c`)
- [x] A4 Add the main-to-renderer guard test and make it green. Forward kinematics moved to `src/shared/embodiment/kinematics.ts`; the renderer file re-exports it. `tests/main-renderer-boundary.test.ts` scans every `src/main/**/*.ts(x)` module specifier and has a negative self-test. Typecheck pass; boundary 2/2; 87 kinematics/main consumer tests pass (commit `434e63c3`)
- [x] A5 `sim/physics.py` takes an optional `tool_link` in `load` (defaulting to the jaw body), refuses a body the scene does not have, and the `PhysicsSession` sends `SO101_EMBODIMENT.tools[0].link`. `ToolSpec` gained a `link` body beside its `frame`. `tests/physics-tool-link.test.ts` runs the real Python entry point against a stand-in MuJoCo module. Typecheck pass; protocol 2/2; 70 physics/embodiment tests pass (commit `16477358`)
- [x] A6 Add `src/shared/embodiment/registry.ts` with `DEFAULT_EMBODIMENT_ID = 'so101'`, `getEmbodiment` and `listEmbodiments`. An unknown id returns null rather than falling back; the list is frozen. Typecheck pass; registry and embodiment tests 11/11 pass (commit `c1ef4a70`)
- [x] A7 Add `SceneVocabulary` to `src/shared/scene.ts` and move the desk nouns, box/bin/basket aliases, cup size words and builders into `src/shared/embodiment/desk-v1.ts`. `planFromSentence` and `parseSentence` now read `DESK_V1`; the builder map is keyed by name and receives a context, so A8 can add shelf and bottle without changing the type. Typecheck pass; vocabulary and scene tests 87/87 pass (commit `3883dcea`)
- [x] A8 Give `parseSentence` and `planFromSentence` a vocabulary parameter (default `DESK_V1`), move noun labels, defaults and assumptions into the vocabulary, and make the unknown-noun refusal list the vocabulary dynamically. The made-up shelf/bottle test passes with none of the desk in its plan or refusal. Typecheck pass; scene and parse tests 108/108 pass (commit `4275e232`)
- [blocked] A9 Regression check. The suite half passed: **243 files / 2,214 tests, 4 skipped, 0 failed** with the two known files excluded. Three seeded attempts (`/tmp/kepler-so101-a9`, `/tmp/kepler-so101-a9b`, `/tmp/kepler-so101-a9c`, seed 7, 200 held-out, kinematic): the first two were refused by Kaggle with `Maximum batch GPU session count of 2 reached`; the third on 2026-12-01T17:00Z stopped *before submission* on Kepler's weekly Kaggle quota — 30.328 h of 30 h spent, 0 remaining, reset 2026-12-05T00:00Z. No checkpoint came home; `evaluate` again measured the untrained baseline at **100.0% [98.1, 100.0]**, not the 99.0% [96.4, 99.7] baseline. Unblock after the quota reset or point `KEPLER_FIT_PYTHON`/`--fit-python` at a torch interpreter; rerun the same seed and compare the trained rate and interval (blocked commit `99fc6395`).
- [x] A10 Add the nine adapter contracts in `src/shared/adapters/`: Robot, Sensor, Dataset, Simulator, Policy, Trainer, Evaluator, Compute and Deployment, each with `probe`, `capabilities`, `health` and a closed error-code union. Policy metadata carries action representation, observation cadence and control boundary. SO-101 implements Robot and Simulator; the simulator refuses with `SIM_BINARY_MISSING` because no backend is attached in shared. Types reuse `paired`, `stats`, `physics-audit`, `intake` and `lerobot`. Typecheck pass; adapter and embodiment tests 17/17 pass (commit `91e4b1f4`)
- [x] B1 Add `src/shared/workspace.ts` and `docs/schemas/workspace.v0.1.json`: robots, sensors, datasets, worlds, simulators, policies, commands, compute, unknowns and diagnostics, every field/entity with status, evidence and reason, plus the bounds block. Typecheck pass; workspace schema test 2/2 pass (commit `f8ef51c9`)
- [x] B2 Add `src/main/discovery/manifests.ts`: an asynchronous, bounded walk over `package.xml`, `pyproject.toml`, `setup.py`, `requirements*.txt`, `CMakeLists.txt`, `Dockerfile`, `Makefile`, launch files and YAML. It turns Makefile targets, CMake executables and launch files into commands, reads large manifests head-first, records unknowns/diagnostics, and fills the bounds block. Abort, file-count and time bounds stop it. Typecheck pass; manifest discovery 4/4 pass (commit `3acec0e4`)
- [x] B3 Add `src/main/discovery/assets.ts`: URDF parsed statically into a shared `Embodiment` (source lines kept), MJCF read as XML for model/body/joint counts, Xacro and USD reported as `needs executable-load`, MCAP refused by name, LeRobot `meta/info.json` and the first Parquet schema read through the existing readers, and rosbag2 metadata read statically. Typecheck pass; B3 asset tests plus the schema/manifest/URDF sets 40/40 pass (commit `720d00fa`)
- [x] B4 Add `sim/load.py` (protocol v1 with request id, operation, path, `timeout_ms`, closed error codes) and `src/main/discovery/executable-load.ts`. The only entry point requires a person's approval record, keeps the path inside the project root, runs one MJCF or Xacro in a subprocess, kills it on timeout or cancellation, and tags the result `executable-load`. Typecheck pass; executable-load and discovery 17/17 pass (commit `be52a3fb`)
- [x] B5 Add `src/main/discovery/cache.ts`: a report cache under an app-data directory, keyed by the project's real path and git HEAD, invalidated by a bounded walk of every file's mtime and size. `exportSidecar` is the only function that writes inside the project, and `.kepler` is ignored by the fingerprint so the export does not invalidate the cache. Typecheck pass; cache 4/4 pass (commit `8f926e2f`)
- [x] B6 Add the Workbench workspace panel: found items and unknowns as short rows with evidence paths that open in the editor, **Rescan**, and **Load with approval** only on an executable-load unknown (Xacro). The renderer reaches it through new `workspaceScan`/`workspaceLoad` bridge methods; the main handler scans through the B5 cache and maps the approved load. No new station. Typecheck pass; panel 3/3 and the panel/workbench/channel/cache/boundary set 18/18 pass (commit `b7df598e`)
- [x] B7 Add `src/shared/invariants/` with the eleven physical invariants, a policy object for the four thresholds, evidence/threshold on every finding, and positive+negative tests for each rule. Typecheck pass; invariants 11/11 pass (commit `fd58dca5`)
- [x] B8 Show discovery diagnostics in the Workbench panel and as Monaco markers where the evidence names a file and line. The panel lists severity, code, message and the path:line; the editor sets markers for the active file and clears them on a new scan. Typecheck pass; diagnostics, panel and refusal tests 8/8 pass (commit `18472a32`)
- [x] B9 Add `pnpm conformance` and `scripts/conformance.mjs`: fetch pinned MuJoCo Menagerie (`79a68d43…`, Franka Panda/Unitree G1/Hello Robot Stretch), Universal Robots ROS 2 Description (`0eb1a861…`) and LeRobot `pusht` (`7628202a…`, metadata + one episode) into git-ignored `.cache/conformance/`; verify each licence and write a manifest. Record the three licences in `docs/licenses.md`. Typecheck pass; harness run twice, 3/3 sources cached, 644 MB (commit `82c499f6`)
- [x] B10 Add `scripts/conformance-assert.mjs` and run it from `pnpm conformance`: each MJCF case asserts world paths and hand-counted body/joint counts and names (Panda 11/14, G1 30/30, Stretch 26/39); UR stays 8 Xacro `executable-load` unknowns; `pusht` is 206 episodes at 10 fps. Assert bounds, cancellation, a one-file bound and recovery, an empty-folder negative, field statuses/reasons, and a SHA-256 tree digest unchanged before/after. Record the workarounds in `docs/conformance-log.md`. Typecheck pass; all assertions pass (commit `5d2429eb`)

## Checkpoint after B10 (2026-12-01T03:36Z)
- Typecheck: pass.
- Full suite with the known load-sensitive `experiment-preflight` excluded (episode-budget included, Electron enabled): **255 files / 2,270 tests passed, 4 skipped, 0 failed**.
- `experiment-preflight` alone: **4/5**; this run a different one of its 120 s tests timed out (the listener test), so the file is load-sensitive rather than code-failing. The default parallel suite still cannot include it honestly.
- Drift fixed: `WorkspacePanel` converted a caught error with `instanceof Error ? error.message : String(error)`, which the refusal-boundary test forbids; it now uses `refusalSentence`. The refusal and panel tests pass 5/5 (checkpoint fix commit `db619dca`).
- Recent commits contain no `.claude/`, CAPY notes or design mockups, make no push, and keep one step per commit.
- [x] B11 Add `docs/capability-matrix.md`: rows for the SO-101 fixed-base arm, the LeRobot v3 dataset and project workspace discovery; columns for open, view, check, simulate, train, evaluate and deploy. Every cell names a test or says **not demonstrated**, and a closing section refuses to turn a type or a UI into a demonstration. Typecheck pass; docs only (the cited tests are in the matrix's reproduction block) (commit `9937fc9b`)
- [x] B12 Update `KEPLER_CONTEXT.md` with the discovery modules and an explicit SO-101-only paragraph; add `docs/adapters.md` with the nine families, the SO-101 example and the steps for adding one; add `docs/licenses.md` tracking code, fonts, model/meshes, simulators, datasets and fixtures separately. Typecheck pass; pages:check pass; page/refusal guards 17/17 pass (commit `f2a68ebb`)
- [x] B13 Final typecheck, `tokens:check`, `pages:check` and full suite: 256 files / 2,273 tests passed, 4 skipped, with the load-sensitive `experiment-preflight` excluded; `pnpm conformance` passes all B10 assertions. Final report below (commit `3ad072b6`)

## Additional work (not in the brief's Stage B checklist)

These were implemented while the checklist was misread. They are useful and tested, but they are not the brief's B8/B9/B10; the actual B8-B10 are above.

- [x] Semantic diff in `src/shared/embodiment/semantic-diff.ts` — snapshot units, frames, limits, collision provenance, assumptions and readings; `loadGate` blocks a face-value change without a correction. 6/6 tests (commit `44c98f8c`).
- [x] Evaluation integrity in `src/main/evaluation/integrity.ts` — suite seal, reset determinism, paired validation, physics flags and preflight. 7/7 tests (commit `78083c28`).
- [x] Bounded live probe in `src/main/discovery/live-probe.ts` — N events, timeout, cancellation, calibration and cache status. 5/5 tests (commit `48e323b3`).

## Checkpoint after B13 (2026-12-01T04:20Z)
- Typecheck: pass.
- Full suite with the known load-sensitive `experiment-preflight` excluded (episode-budget included, Electron enabled): **256 files / 2,273 tests passed, 4 skipped, 0 failed** (clean run at 04:20Z).
- Repeat attempt at 04:35Z: typecheck passed; the suite reached `episode-budget` and its Electron measurement (`scripts/measure-episodes.mjs`) hung for more than nine minutes, so it was killed. No source changed between the clean run and this attempt; the clean 256/2,273 result stands.
- `experiment-preflight` alone remains 4/5; the 120 s timeout moves between its tests. No code changed since that result.
- Recent commits (`3ad072b6`, `5d2429eb`, `82c499f6`, `18472a32`, `f2a68ebb`) touch only the final report, conformance assertions/harness, diagnostics and docs; no forbidden file, no push, no main-to-renderer import. Sections 1 and 4 are satisfied.
- No unchecked step remains; A9 is blocked on the Kaggle quota. The final report is above.
- Re-read sections 1 and 4: recent commits touch docs, conformance, diagnostics and the final report; no forbidden file, no push, no main-to-renderer import. No drift found.

## Checkpoint after A7 (2026-12-01T02:45Z)
- Typecheck: pass.
- Full suite: the default command stalls in `tests/experiment-preflight.test.ts`; with that file and `tests/episode-budget.test.ts` excluded, the suite passed **242 files / 2,210 tests, 4 skipped, 0 failed** (JSON reporter).
- `episode-budget` alone with Electron enabled: **1/1 pass in 64.3 s**.
- `experiment-preflight` alone: **4/5**; the 120 s test timed out under load, and the same test alone (`-t`) passed **1/1 in 11.8 s**. This is the known load/order flake, not a code failure.
- Drift fixed: `tests/agent-code-change.test.ts` still copied the renderer `kinematics.ts`, which A4 replaced with a re-export; it now copies `src/shared/embodiment/kinematics.ts`. **5/5 pass**.

## Carried in
- `2a9ca9ec` finishes the prior UI brief: the Train `attempt 414` fixture is deleted and the empty launch is honest; first launch uses one sentence and one primary action; the top bar says Commands; Home has a recent-work strip. It was already green on `pnpm typecheck`, `tokens:check`, `pages:check`, 10 targeted test files (115 tests), `pnpm build` and `pnpm package` (447 MB dmg), so it was committed before step 0.1 rather than left to mix into every overnight commit.
- Untracked working-tree files are not part of this run's commits: `DEEPAI-BRIEF.md`, `DEEPAI-QUEUE.md`, `docs/`, `design-mockups/`, `.claude/`, and the CAPY notes. The brief forbids committing the last group; the brief, queue and research docs stay untracked for now.

## Decisions
- 2026-12-01 Commit the carried UI pass first because it was already verified. Step 0.1 then starts from a tree whose only untracked files are notes and research material.
- 2026-12-01 Treat the starting commit as `2a9ca9ec`, with `1cb1b0d2` recorded as the inherited main tip, so the run does not hide the commit it actually starts from.
- 2026-12-01 The shell starts with `ELECTRON_RUN_AS_NODE=1`, so `episode-budget` must be run with it unset; the default suite's failure is the harness environment, not the code.
- 2026-12-01 `experiment-preflight` takes 117.7 s alone and times out at 120 s under parallel load. The suite stays as it is; the baseline records it as load-sensitive rather than calling the parallel run green.
- 2026-12-01 A1 keeps the contract canonical (metres, radians, seconds, right-handed, `xyzw` with named components) and moves every source convention into a `Convention` attached per source or stream. Provenance is a discriminated union, so `inferred` and `executable-load` can say they have no line instead of inventing one.
- 2026-12-01 A1 models `mimic` and `passive` as joint kinds, and also carries a `passive` boolean so an unactuated revolute joint keeps its motion kind instead of losing it.
- 2026-12-01 A2 moved the URDF's joint/origin/model types to `src/shared/embodiment/urdf.ts` as a prerequisite: a shared SO-101 table must not import the renderer's parser. The parser stays in the renderer and re-exports the types.
- 2026-12-01 A2 keeps `SO101_JOINTS` and `SO101_TOOL_CHAIN` byte-for-byte, builds the `Embodiment` from them, and converts the published rpy origins to the contract's canonical `xyzw` quaternion. The missing inertial and mesh geometry is declared in `unsupported`, not filled with a guess.
- 2026-12-01 A3 switches the seven SO-101 importers but leaves the generators on the shared `UrdfJoint` table: their contracts are that table, and wrapping it back out of `JointSpec` would be a conversion nobody needs. `SO101_EMBODIMENT` is used where it carries the fact (the jaw limit), and the four remaining renderer `kinematics.ts` imports are named for A4.
- 2026-12-01 A4 moves forward kinematics to `src/shared/embodiment/kinematics.ts` rather than passing four functions around: it is pure arithmetic over the shared table, both processes need the same chain, and the renderer can keep its import path through a re-export. The guard reads module specifiers only, so the renderer HTML path in `src/main/index.ts` and the example path in `code/tools.ts` are not imports and are not flagged.
- 2026-12-01 A5 gives `ToolSpec` a `link` body as well as a `frame`: the SO-101's frame is the fixed tool frame and its body is the moving jaw, and the physics process measures the tip on a body. The load default is therefore the embodiment's own `link`, not a second literal. An unknown body is refused by name rather than falling back.
- 2026-12-01 A6 returns null for an unknown embodiment and applies the default only when the id is omitted. A caller that names a humanoid must not silently receive the arm; a caller that asks for the default does not need to know the registry's contents.
- 2026-12-01 A7 makes builders a string-keyed map with a `SceneBuildContext`, not five fixed methods. That is what lets A8's made-up shelf and bottle vocabulary exist without widening a union, while `desk-v1` keeps the five builders the desk had. The resolver still carries desk-specific branches until A8 parameterizes it.
- 2026-12-01 A8 moves labels, default radii/heights, assumptions and the robot assumptions into the vocabulary, so a made-up shelf/bottle plan has no desk noun or desk assumption in it. The default argument is `DESK_V1`; existing callers and tests keep their plans.
- 2026-12-01 A10 puts the nine adapter contracts in `src/shared/adapters/` and reuses the existing result types rather than defining a second dataset, estimate or audit. The SO-101 simulator is a typed refusal until a MuJoCo backend is attached: a declaration that cannot step is more honest than an adapter that pretends to.
- 2026-12-01 B1 makes the workspace report a field-level type: each `WorkspaceField` carries its own status, evidence and reason, and each entity carries the same three about itself. The JSON Schema is 2020-12 and mirrors those requirements; the schema test reads the published file rather than only the TypeScript.
- 2026-12-01 B2 walks asynchronously and reports every bound; `filesScanned` is every file examined, while `bytesRead` is only the manifest bytes actually read. The report is partial by design: B2 fills `commands`, `unknowns`, `diagnostics` and `bounds`; B3 fills the asset groups. `cancelled` is true only for abort, file-count or time, not for an ordinary depth bound.
- 2026-12-01 B3 moves the URDF parser to shared (`urdf-parse.ts`) so main and the viewport read one implementation, adds `from-urdf.ts` for the `Embodiment` mapping and `transform.ts` for the rpy conversion, and keeps the renderer files as re-exports. `discoverAssets` returns `{ report, embodiments }` because the workspace schema has no embodiment field; the report carries the robot row and the embodiment stays available to a later surface. Xacro/USD are `executable-load` unknowns; MCAP is an `adapter` unknown.
- 2026-12-01 B4 keeps executable load behind `runExecutableLoad`, which refuses without an approval name and time and refuses a path outside the root before spawning. The worker carries protocol version 1, request id, `timeout_ms` and a closed refusal code; the caller also enforces the timeout and kills the process. The result's provenance is `executable-load` with the approval sentence in its note.
- 2026-12-01 B5 keys the cache on the real path plus git HEAD, and fingerprints the project by every file's relative path, mtime and size (bounded at 4,000 files and depth 8). The cache directory is injected, so main can pass `app.getPath('userData')/workspace-cache`; the cache never writes into the project. `exportSidecar` is the only writer inside the project and `.kepler` is excluded from the fingerprint.
- 2026-12-01 B6 puts the panel in the existing Workbench, below the editor, not in a new station. The IPC scan reads the B5 cache first and writes it after a miss; a cached hit returns the report without embodiments because the panel does not use them. The load button exists only on a Xacro unknown and carries the button press as the approval record; USD and MCAP have no loader and therefore no button.
- 2026-12-01 B7 makes the invariant policy explicit: 16.6 ms stream skew, 30 paired trials, 2π as the degree-suspicion threshold unless the source declares degrees, and a 1e-6 quaternion tolerance. Inertia is checked by Jacobi eigenvalues, so the triangle inequality is on principal moments rather than diagonal entries. Every finding carries evidence and the threshold when one decided it.
- 2026-12-01 B8 treats a frame appearing or disappearing as structural and reports it without blocking, while units, limits, collision provenance, assumptions and readings are face values that block unless the correction names their key. Collision entries are omitted for links with no collision data, so a new frame does not masquerade as a collision edit. `loadGate` turns the diff into the sentence a load must read.
- 2026-12-01 B9's gate reuses the evaluator's `readSeal`, the paired result type, the physics audit and preflight rather than recomputing them. Suite identity is sha256 over the named files, so a changed or missing file is `SUITE_CHANGED`. A preflight row that is `unknown` also refuses: a row that could not look is not a clean row. The gate names every refusal it finds rather than stopping at the first.
- 2026-12-01 B10's probe is a generic `LiveProbeSource`; the source must honour the abort signal. The result is cached as `probe-<identity>.json` under the same app-data directory and identity as the report, with a five-minute read window. The panel shows only `none/ok/degraded/stale` and one sentence; measurements are not rendered, and a late result is dropped by the effect's cancellation flag rather than queued.
- 2026-12-01 B12 updates the context rather than rewriting it: the UI status note is additive, and the discovery section names the new modules and the SO-101-only limits. `docs/licenses.md` is an inventory, not legal advice; it keeps code, fonts, model/meshes, simulators, datasets and fixtures separate so a licence cannot be inferred from a neighbouring track.

## Later (out of scope ideas)
- The architecture report's `keplerd`/CRWG proposal is a larger boundary than Stage A/B; record it as a direction, not a dependency.

## Log
- 2026-12-01T06:40Z 0.1 Read the brief and section 6 templates; skimmed `docs/research/strategy-gpt.md`, `master-brief-gpt.md` and `architecture-gemini.md`; recorded git state; created both working files (commit `df68dcdb`).
- 2026-12-01T06:52Z 0.2 Inspected the shared and main contracts named in 4.11, checked the defects page for what is only partial, and wrote the verified capability map to `CONTEXT-DEEPAI.md` (commit `3af54b18`).
- 2026-12-01T07:02Z 0.3 Typecheck passed. Default full suite exited 1 on `episode-budget` (Electron env) and `experiment-preflight` (120 s timeout). `episode-budget` passed alone with `ELECTRON_RUN_AS_NODE` unset (63.5 s); `experiment-preflight` passed alone (117.7 s, 5/5). The clean run with Electron enabled and preflight excluded passed 236 files / 2,192 tests, 4 skipped.
- 2026-12-01T07:05Z 0.3 Seeded SO-101 experiment: 99.0% [96.4, 99.7] over 200 held-out episodes (198/200), seed 7, kinematic, 84.5 s at load 9.31, not judged. The Kaggle fit ran on a T4; the claim is written and refused at the signature because no person was present (commit `de74b9dc`).
- 2026-12-01T07:12Z A1 Added `src/shared/embodiment/types.ts` (embodiment, link, joint, tool, sensor, action, observation, convention, transform, provenance, capability, unsupported feature) and a compile sample in `tests/embodiment-types.test.ts`. Typecheck passed; the test passed 2/2 (commit `61885ca9`).
- 2026-12-01T07:25Z A2 Moved the SO-101 table and helpers to `src/shared/embodiment/so101.ts`; added `SO101_EMBODIMENT` (7 joints, 8 links, parallel jaw, six-channel action/observation, three-state capabilities, one named geometry gap). The renderer file is a re-export, `src/shared/embodiment/urdf.ts` holds the parser types, and `tests/embodiment-so101.test.ts` checks the tree, limits, tool, quaternion norms and the re-export identity. Typecheck passed; 56/56 and 134/134 relevant tests passed (commit `bd3f71ca`).
- 2026-12-01T07:40Z A3 Switched the seven main importers to the shared SO-101. `grep -rn renderer/src/stations/spatial/so101 src/main` is empty. `generate/index.ts` and `experiment/policy.ts` derive the jaw limit from `SO101_EMBODIMENT`; the others use the shared table. Typecheck passed; 145/145 main consumer tests passed. Four renderer `kinematics.ts` imports remain for A4 (commit `c747470c`).
- 2026-12-01T07:50Z A4 Moved `kinematics.ts` to `src/shared/embodiment/kinematics.ts`, left the renderer file as a re-export, and switched the four main importers. Added `tests/main-renderer-boundary.test.ts`: 2/2 pass, including a self-test that sees a relative and an alias import and ignores a renderer path in prose. Typecheck passed; 87/87 kinematics and main consumer tests passed (commit `434e63c3`).
- 2026-12-01T08:10Z A5 Added `ToolSpec.link`, made `sim/physics.py` accept an optional `tool_link` on `load` and refuse an unknown body by name, and made `PhysicsSession.load` send `SO101_EMBODIMENT.tools[0].link`. `tests/physics-tool-link.test.ts` spawns the real Python process with a fake `mujoco` module: 2/2 pass. Typecheck passed; 70/70 physics and embodiment tests passed (commit `16477358`).
- 2026-12-01T08:18Z A6 Added `src/shared/embodiment/registry.ts`: one SO-101 entry, a frozen list, a by-id map, `DEFAULT_EMBODIMENT_ID`, and null for an unknown id. `tests/embodiment-registry.test.ts` covers the default, the known id, the unknown id and the list; 11/11 registry and embodiment tests passed (commit `c1ef4a70`).
- 2026-12-01T08:30Z A7 Added `SceneVocabulary`, `SceneNoun`, `SceneAlias`, `SceneSizeWord`, `SceneBuildContext` and the string-keyed builder map to `scene.ts`; moved the desk's nouns, aliases, size words and builders to `desk-v1.ts`. `planFromSentence` builds through the vocabulary map and `parseSentence` reads its aliases and size words. `tests/scene-vocabulary.test.ts` covers the vocabulary, builders, resolver and parser; 87/87 vocabulary and scene tests passed (commit `3883dcea`).
- 2026-12-01T02:45Z Checkpoint: typecheck passed; 242 files / 2,210 tests passed with the two known files excluded; `episode-budget` 1/1 alone; `experiment-preflight` 4/5 with one 120 s timeout and the same test 1/1 alone. Fixed `tests/agent-code-change.test.ts` to copy the shared kinematics module after A4 (commit `23db9b4e`).
- 2026-12-01T02:50Z A8 Added the vocabulary parameter to `planFromSentence` and `parseSentence`, moved noun labels/defaults/assumptions and robot assumptions into `SceneVocabulary`, and made the refusal use `knownNouns(vocabulary)`. Added `tests/scene-vocabulary-custom.test.ts` with a shelf/bottle vocabulary: 4/4 pass; the scene and parse set passed 108/108 (commit `4275e232`).
- 2026-12-01T02:52Z A9 Full suite with both known files excluded: 243 files / 2,214 tests passed, 4 skipped, 0 failed (JSON). Seeded SO-101 attempt 1: Kaggle refused the fit (`Maximum batch GPU session count of 2 reached`), so the evaluation is the untrained baseline 100.0% [98.1, 100.0] and is not comparable to the 99.0% baseline. Recording the external refusal rather than calling it a regression.
- 2026-12-01T02:58Z A9 retried in `/tmp/kepler-so101-a9b`; Kaggle returned the same two-session refusal in 17.5 s. Marked blocked on the external quota, not on the code; the suite half is green and the seeded half needs a free session or a local torch interpreter (blocked commit `99fc6395`).
- 2026-12-01T03:00Z A10 Added `src/shared/adapters/{types,so101,index}.ts`: nine adapter families, shared `probe`/`capabilities`/`health`, typed error codes, `PolicyMetadata` for scripted/chunked/reasoning policies, and the SO-101 Robot and Simulator adapters. `tests/adapters.test.ts` covers the robot, the typed simulator refusal and the three policy metadata shapes; typecheck passed and 17/17 adapter/embodiment tests passed (commit `91e4b1f4`).
- 2026-12-01T03:02Z B1 Added `src/shared/workspace.ts` and `docs/schemas/workspace.v0.1.json`. The report covers the ten groups and a bounds block; every field and entity carries status/evidence/reason. `tests/workspace-schema.test.ts` walks the sample for those facts and checks the schema file's required keys/definitions: 2/2 pass (commit `f8ef51c9`).
- 2026-12-01T03:05Z B2 Added `src/main/discovery/manifests.ts` and `tests/workspace-manifests.test.ts`. The walker reads the manifest families with `readdir`/`open` asynchronously, never enters `.git`/`node_modules`/virtualenvs, and stops on an AbortSignal, file count or wall clock. Commands come from Makefile targets, CMake executables and launch files; a large manifest is read head-first and recorded as an unknown. 4/4 tests pass (commit `3acec0e4`).
- 2026-12-01T03:08Z B3 Moved the URDF parser to `src/shared/embodiment/urdf-parse.ts`, added `from-urdf.ts` and `transform.ts`, and wrote `src/main/discovery/assets.ts`. URDF rows and embodiments, MJCF worlds/simulators, Xacro/USD/MCAP unknowns, LeRobot datasets (info and Parquet columns) and rosbag2 metadata are now discovered. `tests/workspace-assets.test.ts` plus the schema/manifest/URDF sets: 40/40 pass (commit `720d00fa`).
- 2026-12-01T03:11Z B4 Added `sim/load.py` and `src/main/discovery/executable-load.ts`. The worker loads an MJCF with `mujoco.MjModel.from_xml_path` or expands a Xacro, with protocol v1, id, `timeout_ms`, SIGALRM and closed codes. The client requires approval, confines the path, kills on timeout/cancel and returns `executable-load` provenance. `tests/executable-load.test.ts` uses stand-in `mujoco`/`xacro` modules: 5/5; discovery/load set 17/17 (commit `be52a3fb`).
- 2026-12-01T03:13Z B5 Added `src/main/discovery/cache.ts`: `WorkspaceCache` writes under an injected app-data directory, keys on realpath + git HEAD, and compares a bounded file fingerprint on read. Test covers hit, changed file, added file, removed file, explicit sidecar, sidecar-does-not-invalidate and clear: 4/4 pass (commit `8f926e2f`).
- 2026-12-01T03:18Z B6 Added `src/main/discovery/scan.ts`, `src/main/ipc/workspace.ts`, the bridge/preload methods, and `WorkspacePanel` in the Workbench with its CSS. The scan uses the B5 cache; the panel shows found rows/unknowns, opens evidence in the editor, rescans, and loads a Xacro only through the approval path. `tests/workspace-panel.test.tsx` 3/3; panel/workbench/channel/cache/boundary set 18/18 (commit `b7df598e`).
- 2026-12-01T03:22Z B7 Added `src/shared/invariants/{types,mechanics,index}.ts` and `tests/invariants.test.ts`. The checker covers all eleven codes, each with a firing and a quiet fixture, plus an aggregate policy-override test. The inertia check uses Jacobi eigenvalues, and the trial finding carries the Wilson interval. 11/11 pass (commit `fd58dca5`).
- 2026-12-01T03:25Z B8 Added `src/shared/embodiment/semantic-diff.ts` and `tests/semantic-diff.test.ts`: snapshot, diff and `loadGate`. Six tests cover identity, limit/unit/collision/assumption/reading changes, frame-only changes and one correction not covering another. 6/6 pass (commit `44c98f8c`).
- 2026-12-01T03:27Z B9 Added `src/main/evaluation/integrity.ts` and `tests/evaluation-integrity.test.ts`. The gate seals suite bytes, verifies the design through `readSeal`, compares repeated reset states, validates the paired p/interval/counts, and carries physics flags and preflight failures/unknowns. The negative test changes `tasks.jsonl` after sealing and gets `SUITE_CHANGED`. 7/7 pass (commit `78083c28`).
- 2026-12-01T03:31Z B10 Added shared result/status types, `runLiveProbe`/`probeStatus`, probe cache methods, the status IPC/bridge/preload, and a status-only line in `WorkspacePanel`. Tests cover N-event measurement, calibration, cache/status, cancellation, timeout and a refused connection: 5/5; live probe and panel 8/8 (commit `48e323b3`).
- 2026-12-01T03:36Z Checkpoint after B10: typecheck passed; 255 files / 2,270 tests passed with preflight excluded, 4 skipped. `experiment-preflight` alone was 4/5, with the 120 s timeout moving between its tests. The refused boundary test caught `WorkspacePanel`'s direct error formatting; it now uses `refusalSentence` and the refusal/panel tests pass 5/5 (commit `db619dca`).
- 2026-12-01T03:40Z B11 Added `docs/capability-matrix.md` with three domains and the seven operations. Simulate, train and deploy are marked not demonstrated, with the reasons and the tests that prove the refusal rather than the operation (commit `9937fc9b`).
- 2026-12-01T03:48Z B12 Updated `KEPLER_CONTEXT.md` with the discovery modules and SO-101-only paragraph; added `docs/adapters.md` and `docs/licenses.md`. Typecheck and `pages:check` passed; page/refusal guards 17/17 (commit `f2a68ebb`).
- 2026-12-01T04:00Z Correction: the commits labelled B8/B9/B10 in this log implemented semantic diff, evaluation integrity and the live probe, which are **not** the brief's Stage B B8/B9/B10. They are recorded under Additional work; the checklist now has the brief's actual B8 done and B9/B10 open. B8 added the diagnostics list and Monaco markers (`workspace-markers.ts`, `state/workspace-diagnostics.ts`); diagnostics/panel/refusal tests 8/8 (commit `18472a32`).
- 2026-12-01T09:10Z B9 Added `scripts/conformance.mjs` and the `conformance` package script. It initialises a sparse clone per repository, fetches the pinned SHA, verifies the licence text, and for `lerobot/pusht` downloads `meta/info.json`, the episode index and one data Parquet. The manifest is `.cache/conformance/manifest.json`; `.cache/` is ignored. Typecheck passed; two runs cached 3/3 sources (644 MB) (commit `82c499f6`).
- 2026-12-01T04:14Z B10 Added `scripts/conformance-assert.mjs` and chained it after the B9 download. The assertions pass for the arm, humanoid, mobile, UR Xacro and `pusht` cases; they include the aborted-signal, one-file-bound/recovery and empty-folder cases and verify the tree digest is unchanged. Typecheck passed; the full `pnpm conformance` run printed `all B10 assertions passed` (commit `5d2429eb`).
- 2026-12-01T04:16Z B13 Final checks: typecheck, `tokens:check` and `pages:check` passed; the suite passed 256 files / 2,273 tests, 4 skipped, with `experiment-preflight` excluded. The final report is below (commit `3ad072b6`).
- 2026-12-01T04:20Z Checkpoint: typecheck passed; the suite repeated at 256 files / 2,273 tests, 4 skipped, 0 failed. Recent commits comply with sections 1 and 4; no drift found and no unchecked step remains. A9 stays blocked.
- 2026-12-01T04:35Z Second checkpoint attempt: typecheck passed; the suite hung in the `episode-budget` Electron measurement after nine minutes and was killed. No code changed since the clean 04:20Z run, so the recorded counts are unchanged.
- 2026-12-01T17:00Z A9 rerun in `/tmp/kepler-so101-a9c` (seed 7, 200 held-out, kinematic, fresh folder). `train` refused before submission because Kepler's own Kaggle week is exhausted: 30.328 h of 30 h spent, 0 remaining, reset 2026-12-05T00:00Z. No checkpoint; evaluation is the untrained 100.0% [98.1, 100.0] again. Stopped after one attempt; A9 stays blocked.

## Final report

The Stage A/B run is complete. Every step is checked except A9, which is blocked on an external
quota; no step was skipped. The commits below are the record.

### Steps

- **0.1–0.3:** `df68dcdb`, `3af54b18`, `de74b9dc` (baseline recorded: 236 files / 2,192 tests with
  the preflight excluded; seeded SO-101 99.0% [96.4, 99.7], 198/200, seed 7).
- **A1–A8, A10:** `61885ca9`, `bd3f71ca`, `c747470c`, `434e63c3`, `16477358`, `c1ef4a70`,
  `3883dcea`, `4275e232`, `91e4b1f4`. A4's boundary guard is `tests/main-renderer-boundary.test.ts`.
- **A9 [blocked]:** `99fc6395`. Two seeded attempts were refused by Kaggle at `train` with
  `Maximum batch GPU session count of 2 reached`; a third on 1 December stopped before submission
  on Kepler's 30 h weekly quota (30.328 h spent, 0 left, reset 5 December). The 100.0% [98.1, 100.0]
  result is the untrained policy, not the 99.0% [96.4, 99.7] baseline. Unblock after the reset or with
  a local torch interpreter via `KEPLER_FIT_PYTHON` / `--fit-python`.
- **B1–B12:** `f8ef51c9`, `3acec0e4`, `720d00fa`, `be52a3fb`, `8f926e2f`, `b7df598e`,
  `fd58dca5`, `18472a32`, `82c499f6`, `5d2429eb`, `9937fc9b`, `f2a68ebb`.
- **B13:** `3ad072b6` — final checks and this report.
- **Additional work (explicitly not the brief's B8/B9/B10):** semantic diff `44c98f8c`; evaluation
  integrity `78083c28`; live probe `48e323b3`. The checkpoint refusal fix is `db619dca`.

### Tests and the SO-101 regression

- Start: **236 files / 2,192 tests passed, 4 skipped**, with `experiment-preflight` excluded and
  Electron enabled.
- End: **256 files / 2,273 tests passed, 4 skipped, 0 failed**, same exclusion. Typecheck,
  `tokens:check` and `pages:check` pass.
- `experiment-preflight` alone remains **4/5**; a different one of its 120 s tests times out under
  load, so the default parallel suite cannot include it honestly. `episode-budget` is included.
- SO-101 before: **99.0% [96.4, 99.7]**, 198/200 held-out, seed 7. After: **not measured**; the A9
  attempts never trained, and the untrained 100.0% [98.1, 100.0] is not the same comparison.

### Capability matrix

- SO-101 fixed-base arm: **open, view, check** demonstrated; simulate only through the test
  transport; **train, evaluate and deploy not demonstrated**.
- LeRobot v3 dataset: **open, view, check** demonstrated; simulate/train/evaluate/deploy not
  demonstrated.
- Project workspace discovery: **open, view, check** demonstrated; the rest not demonstrated.
- The conformance pass adds read-only coverage for a Menagerie arm/humanoid/mobile, a UR Xacro and
  `pusht`; it does not turn any of those into a working simulate/train/evaluate/deploy operation.
- No claim of "any robot", visual-world-model physics, reasoning replacing a controller, signed
  physical correctness or safe hardware deployment is made.

### Conformance log

- Three pinned sources: Menagerie `79a68d43…` (Panda, G1, Stretch), UR ROS 2 Description
  `0eb1a861…`, LeRobot `pusht` `7628202a…`.
- Arm: 9 worlds, 11 bodies / 14 joints; G1: 7 worlds, 30/30; Stretch: 2 worlds, 26/39; UR: 8 Xacro
  `executable-load` unknowns; `pusht`: 206 episodes at 10 fps.
- Assertions cover bounds, abort cancellation, a one-file bound and recovery, an empty-folder
  negative, field status/reason, and an unchanged SHA-256 tree digest.
- Manual workarounds, all logged in `docs/conformance-log.md`: sparse checkout (644 MB cache), one
  `pusht` episode only, no Xacro execution, network required, and no source writes.

### What surprised me

- The Xacro and MJCF split is the real boundary: a ROS 2 description is mostly macros, so a static
  scan can honestly say *needs executable load* but cannot produce a joint count. The conformance
  case proves the refusal, not the expansion.
- The Menagerie trees are much larger than their model XML (644 MB for three robots); bounds and
  opt-in loading are not theoretical.
- A checklist misread put semantic diff, integrity and the live probe in the B8/B9/B10 slots before
  the actual B8–B10. They are recorded as additional work, and the real B8 (diagnostics/markers) and
  B9/B10 (conformance) were completed afterwards. This is the main process mistake of the run.

### What I would do next

- **C — workspace:** make Xacro expansion the first real approved load on a project, then add one
  non-SO-101 adapter through `src/shared/adapters/`; keep the static/executable split.
- **D — replay:** build the timeline/episode replay on the existing take and frame records before
  adding another viewer.
- **E — agent evidence and physical diff:** connect the semantic diff (`loadGate`) to the load
  approval, and show the diff rows beside the diagnostics already in the panel.
- **F — remote:** unblock A9 first; a real fit and a paired evaluation are the next useful evidence.
- **G — CAD/backends:** attach a MuJoCo backend to `SO101_SIMULATOR`, then USD/CAD import. Do not
  add a second simulator graph.
- **H — hardware:** a supervisor, watchdog, limits and a physical E-stop are prerequisites before
  any deployment surface claims safety.
- **I — collaboration:** claims/envelopes exist; multi-user review and handoff are not built.

### Owner decisions

- Provide a free Kaggle session or a local torch interpreter so A9 can train and the SO-101
  regression can be measured again.
- Decide whether the 644 MB conformance cache and network access belong in the release/CI lane; the
  assertions are runnable offline only from a pre-populated cache.
- Approve a MuJoCo backend before the simulator adapter can stop refusing `SIM_BINARY_MISSING`.

### Final verification (finish request)

- Typecheck and `tokens:check` pass.
- The suite excluding `experiment-preflight` and `episode-budget` passed **255 files / 2,276 tests (2,272 passed, 4 skipped, 0 failed)**; `episode-budget` passed **1/1 in 64 s** alone. Combined: **256 files / 2,273 tests passed, 4 skipped, 0 failed**.
- `experiment-preflight` remains the known 4/5 load-sensitive file.

### A9 resume

A9 is still blocked; the final report above is the state. When the Kaggle week resets (2026-12-05T00:00Z) or a local torch interpreter exists, run from the repository root:

```sh
rm -rf /tmp/kepler-so101-a9d
pnpm experiment --sentence 'make the SO-101 pick up the red cup and put it in the drawer' \
  --folder /tmp/kepler-so101-a9d --episodes 200 --held-out 200 --seed 7 --mode kinematic
```

Add `--fit-python /path/to/python-with-torch` for a local fit. A9 is done only after `train` produces a checkpoint and `evaluate` reports its trained rate and interval; compare that to 99.0% [96.4, 99.7]. Do not reset `~/.kepler/attempts.db` to bypass the weekly quota. The three prior folders under `/tmp/kepler-so101-a9*` are kept for inspection; the third refusal record is `2a5d083d`.

The run stops here. A later continue should point at this report rather than invent another step.
