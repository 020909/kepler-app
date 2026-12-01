# deepAI working context

## Current step
B1 is complete; A9 remains blocked on an external quota. The full suite passed 243 files / 2,214 tests with the two known files excluded. Two seeded SO-101 attempts were refused at `train` by `Kaggle refused the push: Maximum batch GPU session count of 2 reached`, so their 100.0% [98.1, 100.0] is the untrained baseline, not the 99.0% [96.4, 99.7] regression. Unblock with a free Kaggle session or `KEPLER_FIT_PYTHON`/`--fit-python`. The next unchecked step is B2.

Starting commit for the run: `2a9ca9ec`. Inherited main tip: `1cb1b0d2`. Step 0.1: `df68dcdb`. Step 0.2: `3af54b18`. Step 0.3: `de74b9dc`. A1: `61885ca9`. A2: `bd3f71ca`. A3: `c747470c`. A4: `434e63c3`. A5: `16477358`. A6: `c1ef4a70`. A7: `3883dcea`. A8: `4275e232`. Checkpoint fix: `23db9b4e`. A9 blocked record: `99fc6395`. A10: `91e4b1f4`.

## Verified capability map
Inspected in the checkout at `2a9ca9ec`; reports skimmed at `docs/research/`. `built` means the code path exists and is referenced by a test or the context record; `partial` means the code works for one domain or one operation and says so; `documented only` means a report or brief describes it and no implementation exists; `unverified` means nobody measured it.

- Desktop shell and seven stations — `src/renderer/src/design/shell.ts:5-13`, `src/renderer/src/App.tsx:154-220` · built. Seven rails render; there is no Deploy station.
- Shared iteration object — `src/shared/iteration.ts:22-77,233-270` · built, partial join. A claim attaches only with a pinned root and checkpoint; a run attaches only when its argv names the digest.
- Evidence identity — `src/shared/identity.ts:10-52` BLAKE3 Merkle root; `src/main/envelope/index.ts:85` Ed25519; `bin/kepler-verify.mjs` · built. The signature proves which key signed, not who the signer is; the envelope is not notarized.
- Statistics — `src/shared/stats.ts:98` Wilson; `src/main/pairing/index.ts:214-219` Newcombe and exact McNemar; `src/shared/cluster.ts` cluster interval · built.
- Physics audit — `src/shared/physics-audit.ts:7`, `src/main/audit/physics.ts:75,140,168` · built. Three checks; only a failed episode is blamed, and one recorded fault is a demonstration.
- Experiment loop — `src/main/experiment/index.ts:176` run, `:943` sign; `src/main/experiment/parse.ts:61` · built for the SO-101/desk task; partial as a universal loop.
- English sentence and scene — `src/main/experiment/parse.ts:50`, `src/shared/scene.ts:399`, `src/shared/embodiment/desk-v1.ts` · built for a vocabulary, partial for universal language. `planFromSentence` and `parseSentence` take a `SceneVocabulary` (default `DESK_V1`), and a made-up shelf/bottle vocabulary resolves without a desk noun.
- Boundary: main imports renderer code — none. A3 removed the SO-101 imports and A4 moved forward kinematics to `src/shared/embodiment/kinematics.ts`; `tests/main-renderer-boundary.test.ts` scans every module specifier under `src/main/` and fails on a relative or `@renderer` import · built.
- Shared embodiment contract — `types.ts` (A1), `so101.ts` (A2), `kinematics.ts` (A4) and `registry.ts` (A6) · built. The SO-101 is an `Embodiment` with 7 joints, 8 links, a parallel jaw and a six-channel action/observation space; the registry names it as the default and returns null for an unknown id. `src/shared/adapters/` still does not exist and is A10.
- Local simulation — `src/main/sim/index.ts:16`, `sim/rollout.py`, `sim/physics.py` · built for MuJoCo/PushT; partial across engines (no Genesis, Isaac or Gazebo adapter).
- Remote fit — `src/main/remote/kaggle.ts:225` KaggleDriver; `sim/train.py` · built. A fit has run from the application but a person has not pressed the button (KNOWN-DEFECTS); SSH and Slurm are absent.
- Data intake — `src/shared/intake.ts:28`, `src/main/intake/index.ts:60`, `src/main/intake/detect.ts:128-134` · built for LeRobot, rosbag2 (sqlite3), DROID, UMI and ALOHA; MCAP is refused by name.
- LeRobot reader — `src/shared/lerobot.ts:149`, `src/main/lerobot/` · built. Camera files were pruned on this machine, so a pin past the first chunk refuses (KNOWN-DEFECTS).
- Project tree/read/write — `src/shared/project.ts:9-43`, `src/main/project/index.ts:116,164,181,293` · built. A rename moves the definition and configs, not imports (KNOWN-DEFECTS).
- Adoption scan — `src/shared/adoption.ts:66`, `src/main/adoption/index.ts:335` · built and bounded. This machine's datasets live under a dot directory, so the honest scan finds none; the arrived frames come from a built home.
- Agent code tools — `src/main/code/tools.ts:38-147` read/list/search/propose/run; `src/main/code/sandbox.ts` · built. The command sandbox has one known macOS Electron-GPU exception.
- Egress gate and provenance — `src/main/operation/gate.ts:26,46`, `src/main/operation/provenance.ts:172` · built. No-key is a first-class state, not a degraded mode.
- Claim filing — `src/main/claim/index.ts`, `src/main/claim/file.ts` · built. Most lab folders cannot prove five of seven pins, and the writer records an incomplete claim rather than a finished-looking one.
- Rig and hardware — `src/main/rig/*`, `sim/rig.py` · partial. The rig record and probe are simulator-backed; no end-to-end physical robot run and no ROS 2/ros2_control connector.
- `keplerd` and the CRWG — absent from `src/` and `sidecar/`; described in `docs/research/architecture-gemini.md` sections 1.1-1.3 · documented only.
- Deployment surface — absent from `STATION_IDS`; described in `docs/research/master-brief-gpt.md` Screen 7 · documented only.
- Latency and first launch — 1.62 s first paint, 1.72 s adoption, 1.94 s table at load 67 (KNOWN-DEFECTS) · partial. Never measured on an idle machine; the 0.3 baseline is still owed.
- Full-suite baseline — measured at 0.3. Default parallel run exits 1 on `episode-budget` (the shell exports `ELECTRON_RUN_AS_NODE=1`) and `experiment-preflight` (120 s timeout under load). With Electron enabled and preflight excluded: 236 files / 2,192 tests pass, 4 skipped. Both files pass alone (1/1 at 63.5 s; 5/5 at 117.7 s) · built, with the two known load/environment failures named.

## Baseline (0.3)
- Typecheck: pass.
- Full suite: default run exits 1 on the two known files; the clean accounting is 237 files passed and one skipped, 2,197 tests passed and four skipped, when `episode-budget` has Electron enabled and `experiment-preflight` is run alone.
- Seeded SO-101: `make the SO-101 pick up the red cup and put it in the drawer`, seed 7, 200 held-out, kinematic. Result: **99.0% [96.4, 99.7]** over 200 held-out episodes (198/200), Wilson 95, 84.5 s at load 9.31, marked not judged. The fit ran on a Kaggle T4 (`sha256:0f3332184f611…`); the claim was written and the bundle refused because no person was present. Trial: `/tmp/kepler-so101-baseline-0.3/trial.json`.
- A9's seeded regression is blocked by an external quota, not by code: two attempts both failed with `Maximum batch GPU session count of 2 reached`, so the evaluation is the untrained baseline. Do not compare that 100.0% [98.1, 100.0] to the 99.0% [96.4, 99.7] baseline. A9's suite half passed 243 files / 2,214 tests, 4 skipped, with `experiment-preflight` and `episode-budget` excluded. Unblock: free a Kaggle session or set a torch interpreter.
- A10's nine contracts are in `src/shared/adapters/types.ts`; `SO101_ROBOT` and `SO101_SIMULATOR` are in `so101.ts`. The simulator is deliberately a typed refusal (`SIM_BINARY_MISSING`) until a backend is attached; do not read that as a working simulator. `PolicyMetadata` is the one place action representation, observation cadence and control boundary are declared.
- B1's report type is in `src/shared/workspace.ts`; the published JSON is `docs/schemas/workspace.v0.1.json` (2020-12). Every `WorkspaceField` has `value`, `status`, `evidence` and `reason`; every entity also has status/evidence/reason; `bounds` records skipped/cancelled. B2 fills this shape from static manifests.

## Code map
- `src/shared/`: contracts and pure arithmetic — `identity`, `iteration`, `stats`, `paired`, `cluster`, `physics-audit`, `intake`, `lerobot`, `scene`, `adoption`, `project`, `operation`, `workspace`, `embodiment/{types,urdf,so101,kinematics,registry,desk-v1}.ts` (A1/A2/A4/A6/A7), and `adapters/{types,so101,index}.ts` (A10). Main and renderer both import from here.
- `src/main/`: the record and the processes — `fossil` (read a folder), `experiment` (the nine-step loop), `remote/kaggle` (fit), `sim` (Python entry points), `intake` (foreign data), `code` (agent tools and sandbox), `operation` (model, egress, provenance), `envelope`/`attestation`/`verifier` (claims), `rig` (hardware record). `generate/physics.ts` owns the JSON-line physics transport and sends `tool_link` from the embodiment.
- `src/renderer/src/`: `design/shell.ts` (stations and tokens), `state/` (Zustand store, selection), `stations/` (seven bodies), `components/` (rail, strip, agent, settings).
- `sim/`: Python processes — `rollout.py` (MuJoCo/kinematic), `physics.py`, `train.py`, `rig.py`.
- `sidecar/src/`: Rust statistics binary for Wilson, Newcombe and the sequential stop.

## Gotchas
- Do not revert `fc593647` or `2a9ca9ec`; the UI direction is current.
- The seven main-to-renderer imports are the exact A2/A3 target: `experiment/index.ts`, `experiment/failures.ts`, `experiment/policy.ts`, `generate/index.ts`, `generate/ik.ts`, `generate/physics.ts`, `spatial/index.ts`.
- The shell exports `ELECTRON_RUN_AS_NODE=1`; run Electron-driven tests (and the full suite) with `env -u ELECTRON_RUN_AS_NODE` when `episode-budget` needs a real Electron.
- `tests/experiment-preflight.test.ts` takes about 117.7 s alone and times out at 120 s under parallel load. Exclude it for a parallel baseline, run it alone for its own result, and never edit it.
- `main` is ahead of `origin/main`; never push. Do not commit `.claude/`, the CAPY notes or `design-mockups/`.
- `KEPLER_CONTEXT.md` and `KNOWN-DEFECTS.md` use `merge=union`; `pnpm pages:check` guards duplicate keys and dropped names.
- The parser/scene one-domain limit is a fact, not a bug to hide: the Stage A vocabulary work must keep the explicit assumptions and the refusal sentences.
- A1's contract is canonical SI/right-handed/`xyzw` with named quaternion components; source conventions live in `Convention` objects, never in a bare transform. `Provenance` is discriminated so `inferred` and `executable-load` can name a note instead of a line.
- A1 keeps `mimic` and `passive` in `JointKind` and also carries `JointSpec.passive`; A2 must map the SO-101 without losing either fact. The compile sample is `tests/embodiment-types.test.ts`.
- A2 keeps `SO101_JOINTS` and `SO101_TOOL_CHAIN` unchanged and builds `SO101_EMBODIMENT` from them. The contract's transforms are canonical `xyzw`; the URDF's published `rpy` is converted, not stored. `src/shared/embodiment/urdf.ts` holds the parser types so the shared table never imports the renderer.
- A3 removed every `src/main/` import of `renderer/src/stations/spatial/so101.ts`; `grep` is empty. `src/main/generate/index.ts` and `src/main/experiment/policy.ts` read the jaw limit from `SO101_EMBODIMENT`, while the kinematic solvers keep the shared `UrdfJoint` table.
- A4 moved `kinematics.ts` to `src/shared/embodiment/kinematics.ts`; the renderer file is a re-export, and the four main importers read the shared module. `tests/main-renderer-boundary.test.ts` is the guard: it scans module specifiers only, so `src/main/index.ts`'s `loadFile('../renderer/index.html')` path and `code/tools.ts`'s example are not imports and are not flagged.
- A5 gave `ToolSpec` a `link` body beside its `frame`. The SO-101's frame is `gripper_frame_link`; its body is `moving_jaw_so101_v1_link`. `sim/physics.py` accepts `tool_link` on `load`, defaults to the jaw, and refuses an unknown body by name. `PhysicsSession.load` sends the embodiment's `link` through `loadCommand`; `tests/physics-tool-link.test.ts` runs the Python process against a fake `mujoco` module so the test needs no simulator.
- A6's registry returns null for an unknown id and applies `DEFAULT_EMBODIMENT_ID` only when the id is omitted. The list is frozen. Do not make an unknown id fall back to the arm; later surfaces need to render the absence.
- A7's `SceneVocabulary` is in `scene.ts`; `DESK_V1` is in `embodiment/desk-v1.ts`. Builders are a string-keyed map receiving `SceneBuildContext`, not five fixed methods, so A8's shelf/bottle vocabulary does not need a union change. A8 moved `label`, default radius/height, `assumptions` and `robotAssumptions` into the vocabulary and removed the `mentions*` branches; the unknown-noun sentence is `knownNouns(vocabulary)`. `tests/scene-vocabulary-custom.test.ts` is the proof.
- Checkpoint after A7: typecheck pass; 242 files / 2,210 tests pass with `experiment-preflight` and `episode-budget` excluded, 4 skipped; `episode-budget` 1/1 alone in 64.3 s; `experiment-preflight` 4/5 with the 120 s test timing out, and that test 1/1 alone in 11.8 s. Do not call the default full suite green.
- A4 exposed a stale test: `tests/agent-code-change.test.ts` copied the renderer `kinematics.ts`, now a re-export, so its deliberate error changed nothing. It now copies `src/shared/embodiment/kinematics.ts` and passes 5/5.
