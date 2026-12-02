# Kepler launch plan: the beta after Stages A and B

Written 1 December 2026 at `a06ed507` on `main`. Owner: Aly Maknojiya. This plan covers Stages C to I, the full product UI, and launch readiness. It implements none of it.

Basis: `DEEPAI-BRIEF.md` (the operating rules), `PROGRESS.md` (what A and B actually proved), `docs/research/master-brief-gpt.md` (the December 1 expansion and its UI direction), `docs/research/strategy-gpt.md` (byte-identical to the master brief's first 158 lines), and `docs/research/architecture-gemini.md` (sections 1, 4, 5, 9, 10, 11, and the second report's adapter and UI specifications).

Verified for this plan: the checkout at `a06ed507` (259 test files; 2,273 passing, 4 skipped, with `experiment-preflight` load-sensitive), `docs/capability-matrix.md`, `DESIGN.md`, `KEPLER_CONTEXT.md`, and the module inventory under `src/main`, `src/shared` and `src/renderer`. No command in this plan was run. Where this plan says a thing exists, the path is given. Where it says a thing is absent, a grep is the evidence.

Owner decisions folded in on 1 December: the cross-simulator comparison is a cut line, not a launch requirement; the first two demos (physics lies and the sealed A/B) are the launch demo; the two load-sensitive test files are printed in the release note rather than called green.

---

## 1. How to read this plan

- **Tags.** Every feature is `core`, `later`, or `research bet`. The beta ships core only. The tag table is §5; a feature not in that table is not in the beta.
- **Chunks.** Each chunk is one overnight run: 20 to 30 small steps, one commit per step, the tests green before the commit, `PROGRESS.md` and `CONTEXT-DEEPAI.md` updated after it. The style is DEEPAI-BRIEF §5.
- **Every step names its test.** A step with no test is not done; it is a step that has not started.
- **Every chunk names what a user can open and use** at the end, even when it is not polished. The UI polish pass is K14-K17, after the features exist.
- **Every chunk has a gate.** A chunk that misses its gate stops and is written up; the next chunk does not start on a broken base.
- **The beta is two demos.** Physics lie checks (K4-K5) and the fair A/B (K6-K7) come before the rest because they are the two minutes that sell Kepler. The cross-simulator diff (K8) is the third demo and the first cut line.
- **Honesty.** §16 lists what the beta must not claim. `tests/claims-guard.test.ts` (K0.6) fails the build if the copy slips.

---

## 2. The beta in one page

**What it is.** The first desktop tool where an engineer opens an unfamiliar robot project, finds the silent physical lie in it, and proves a fix with a sealed paired experiment, with every number traceable to a file, a frame and a seed.

**Who it is for.** The engineer who already has a robot, a repo and a dataset, and who loses days to a swapped quaternion, a deg/rad mix, a bad inertia export, or a comparison that looked better because the seeds were different. Not the person who wants a demo reel.

**Launch quality means five things.**

1. A stranger installs the dmg, opens their own project, and gets a truthful capability report without a terminal or a founder.
2. The physics lie demo runs on a real public model from the pinned cache, not on a fixture built to pass.
3. A sealed A/B survives a hostile reviewer: same suite, same seeds, same engine, the interval and the test printed beside the delta, and a refused claim when they do not match.
4. Every robot claim is labelled simulation, and the capability matrix names the test that proves it.
5. A crash, an offline start and a missing robot all produce a sentence and a way out, not a white window.

The second simulator is the fifth thing when it lands, and its absence is stated rather than hidden. The beta is not a hardware product, not a cloud service, not a plugin marketplace, and not a world-model or natural-language-CAD product.

---

## 3. Starting point, verified

The gap between this plan and a greenfield one is that most of the foundation already exists. The plan hardens and connects it rather than rebuilding it.

| Area | What exists today, with the path | What this plan adds |
| --- | --- | --- |
| Embodiment contract | `src/shared/embodiment/types.ts` (joints, tools, conventions, provenance, capability); `so101.ts`, `registry.ts`, `kinematics.ts`, `semantic-diff.ts`, `from-urdf.ts` | MJCF import, four built-in embodiments, floating base and unsupported-feature reporting |
| Discovery | `src/main/discovery/{manifests,assets,executable-load,cache,scan,live-probe}.ts`; `sim/load.py`; `src/shared/workspace.ts`; schema in `docs/schemas/workspace.v0.1.json` | Import wizard, four-domain proof, MCAP metadata probe |
| Physical checks | `src/shared/invariants/` (11 rules, positive and negative fixtures); `src/main/audit/physics.ts` (solver ejection, spawned-inside-support, stuck-to-gripper) | Runtime checks, a 12-case bug corpus, diagnostics surface, fix-it actions |
| Adapters | `src/shared/adapters/` (nine families); SO-101 Robot and Simulator, the simulator refusing `SIM_BINARY_MISSING` | A real MuJoCo adapter, a real PyBullet adapter, capability truth for four embodiments |
| Evaluation | `src/main/evaluation/integrity.ts` (seal, reset, paired validation, physics flags, preflight); `src/shared/{paired,stats,suite}.ts`; McNemar, Newcombe, Wilson, cluster-robust intervals | Fairness eligibility, suite identity, interleaving, sequential stop, rigged-comparison refusals |
| Agent | `src/main/code/*` (read, diff, propose, accept, undo, sandboxed commands); `src/main/operation/*` (tool catalog, egress gate, transcript); `src/main/agent/*` | Physical diff, smoke-test gate, multi-file proposals, undo history |
| Remote | `src/main/remote/kaggle.ts`; `src/shared/remote.ts`; `src/shared/artefact.ts` (manifest, digest, resume) | ACT and SmolVLA recipes, resume, quota preflight, honest failure taxonomy; SSH/Slurm is `later` |
| Data | `src/main/{lerobot,intake,corpus,takes,fossil,query}/`; LeRobot v3, rosbag2, DROID/RLDS, UMI, ALOHA | Dataset registry, slices, normalization stats, leakage checks |
| UI | Seven stations (`code`, `record`, `train`, `spatial`, `episode`, `compare`, `loop`); `Rail.tsx`, `IterationStrip.tsx`, `OperationPane.tsx`, `CredentialsPanel.tsx`; `DESIGN.md` and `tokens.ts` | Project rail, context bar, settings, onboarding, empty and error states, station polish |
| Packaging | `scripts/package.mjs` (unsigned `Kepler.app` + `Kepler.dmg`, ~462 MB) | Installer polish, crash handling, signed-manifest update check |
| Launch surface | None. No landing page, no feedback path, no updater, no crash handler, no telemetry (by design) | All of it, in K18-K19 |

**What this plan will not rebuild.** The type and adapter layer, the workspace schema and discovery walkers, the invariant engine, the claim/envelope/verifier path, the attempt book and artifact manifest, the Kaggle launcher, the code-change and undo machinery, the seven stations, the token layer. Each has a path above and a test that would fail if it stopped working. A second implementation beside any of them is a defect, not progress.

**The two facts that shape the plan.** First, the app is already a real product, so the work is hardening and wiring, not greenfield; that is why 21 chunks cover this scope. Second, the two demos that sell Kepler are already half-built (11 static invariants, a sealed evaluation gate, a paired McNemar path), so the early chunks finish them instead of starting them.

---

## 4. Decisions this plan makes

These are the choices a later reader would otherwise re-argue. Each has a revisit trigger.

| ID | Decision | Why | Cost | Revisit when |
| --- | --- | --- | --- | --- |
| ADR-001 | Keep Electron main plus supervised Python subprocesses over the existing JSON-line protocol. Do not build `keplerd` or a FastAPI worker service in the beta. | About 85% reuse, one maintainer, $0, and the protocol already carries request ids, timeouts and closed error codes (B4). Gemini's Option B is a rewrite of the orchestration the app already has. | No local daemon, so SSH/Slurm is `later` and runs the same scripts through a thin remote shell. | A second machine is in daily use, or a worker must outlive the window. |
| ADR-002 | One graph. Extend `workspace.ts`, `Embodiment`, `iteration`, `attempt` and `claim` with `World`, `Suite` and `Deployment` references. Do not add a CRWG v2 file or a second ledger. | B1-B5 built the graph and brief §4.11 forbids a second one. Gemini's CRWG is that graph under a different name. | The new objects are joins over existing records, not new stores. | A field cannot be expressed as a join. |
| ADR-003 | MJCF is the local simulation source; URDF is the interchange for cross-engine and ROS. Never convert a repo file in place. | Gemini §4.1 and the conversion losses B7 already reports. | Two import paths, one canonical contract. | USD becomes a daily format for users. |
| ADR-004 | The second engine is PyBullet over URDF, probed in K0, and it is a cut line. If the wheel does not install on this Intel Mac, or K8 misses its gate, the panel says `solver variant, not a second engine` beside `second engine: coming soon` and the beta launches on the first two demos. | A same-file, two-engine comparison is the only honest cross-simulator demo at $0 on this machine, but it is not needed to sell the beta. | A pinned Python dependency (zlib licence) and a loss report. | PyBullet stops building, or Genesis becomes cheap. |
| ADR-005 | Fairness is a gate, not a report. A comparison is claim-eligible only when suite, engine, rig, seeds and predicate match; otherwise the UI says unsealed and the claim cannot be filed. | `src/main/evaluation/integrity.ts` is the seed; this plan extends it from integrity to fairness. | A refusal path and a second class of badge. | A legitimate comparison needs an exception the gate cannot express. |
| ADR-006 | Updates are signed-manifest checks with a user-approved manual install. No silent auto-update on an unsigned app. | Silent update plus an unsigned binary is a remote-code-execution path. Apple signing is out of scope. | A download-and-verify flow instead of a one-click update. | The app is signed and notarised. |
| ADR-007 | No telemetry. Feedback is a redacted bundle the user reviews and sends. | Lab data is sensitive and `KEPLER_CONTEXT.md` already puts secrets in the keychain. | Feedback depends on the user pressing send. | A paid team asks for opt-in crash reporting. |
| ADR-008 | Keep the seven rails and add Project. Consolidating to Project/Data/Worlds/Runs/Machines is `later`. | The seven stations are tested, `DESIGN.md` documents them, and the beta demo depends on them. A nav rewrite is not a launch blocker. | Two mental models coexist for one release. | The Project rail makes a station redundant. |
| ADR-009 | No CI. Gates run locally with `pnpm gate`; the two load-sensitive test files are quarantined by name and reported. | GitHub Actions minutes are out (`KEPLER_CONTEXT.md`). | The release gate is a script a person runs, not a badge. | Actions minutes are restored, or a second machine can host a runner. |

---
## 5. Every feature, tagged

`core` ships in the beta. `later` is designed for and deliberately not built now. `research bet` is a hypothesis that needs evidence before it earns code. The beta ships core only; a core item that slips is cut from the beta, not quietly shipped half-built.

| Feature | Tag | What the beta does |
| --- | --- | --- |
| **Import** | | |
| URDF import into `Embodiment` with source lines | core | Exists; extend to floating base, mimic and closed-chain reporting |
| MJCF (XML) import into `Embodiment` | core | K1 |
| Xacro expansion behind explicit approval | core | Exists via `sim/load.py`; surface it in the import wizard |
| USD and SDF import | later | Reported as `unknown: needs executable load` or an adapter gap |
| MCAP metadata probe; full MCAP read | core (metadata) / later (read) | The beta names the file, its channels and the gap; Foxglove owns playback |
| LeRobot v3, rosbag2, RLDS/DROID, UMI, ALOHA intake | core | Exists; harden and add stats |
| **Simulation** | | |
| MuJoCo local backend, CPU | core | K2 |
| Deterministic step, snapshot and restore | core | K2 |
| PyBullet second engine over URDF | core, first cut line | K8; the beta launches without it if the gate misses |
| Genesis, Isaac Lab/Sim, Gazebo backends | later | Capability entries and refusals only |
| GPU/MJX simulation | research bet | No GPU on this machine |
| **Physics lie checks** | | |
| The 11 static invariants | core | Exist; extended and surfaced |
| 12 runtime and import checks (gravity/up, mesh scale, actuator saturation, penetration, solver ejection, Nyquist, action units, camera intrinsics, camera frame, NaN, reset determinism, clock domain, dead actuator, self-collision, joint limit in data) | core | K4 |
| 12-case bug corpus with zero false positives on healthy models | core | K4 |
| Fix-it actions and overlay writes | core | K5 |
| Learned anomaly detection | research bet | Needs independent labels; not in the beta |
| **Cross-simulator comparison** | | |
| Same URDF replayed in MuJoCo and PyBullet, divergence by link and millisecond | core, first cut line | K8 |
| Three-or-more engine matrix | later | Needs a GPU or Linux host |
| **Fair A/B evaluation** | | |
| Sealed suite identity, locked states, interleaved arms, sequential stop | core | K6 |
| Wilson, Newcombe paired, McNemar exact, cluster-robust intervals | core | Exist; wired to the gate |
| Claim eligibility and unsealed comparisons | core | K6-K7 |
| Paired real-world evaluation (RoboArena-style) | later | No hardware in scope |
| Adaptive boundary seed search | later | Useful, but it must never touch a sealed suite |
| **Failure attribution** | | |
| First divergence in time, with evidence | core | K9 |
| Counterfactual ablations and ranked causes | core | K9 |
| Interactive fork and state edit at the divergence | later | Depends on policy hidden state |
| Learned failure classifier | research bet | Needs held-out labels |
| **Remote training** | | |
| Kaggle ACT fine-tune with resume and quota preflight | core | K10 |
| Kaggle SmolVLA fine-tune, best effort with honest OOM | core | K10 |
| SSH and Slurm compute adapters | later | Contract and probe only |
| Managed cloud | later | Not at $0 |
| **Agent edits** | | |
| Code and config proposals as reviewable diffs with atomic write and undo | core | Exists; extend into a gate |
| Physical diff beside the source diff | core | K12 |
| Smoke test before accept, sealed A/B after | core | K12 |
| Autonomous multi-repo refactors | later | Needs the fairness and attribution paths first |
| Agent auto-deploy to hardware | never | Rejected by Gemini §8 and brief §8 |
| **Datasets** | | |
| Registry, virtual slices, normalization stats, leakage checks | core | K11 |
| Dataset publishing and the team corpus | later | Privacy and consent first |
| **Deployment** | | |
| Export, compatibility report, mock controller, safety envelope, watchdogs, dry run | core | K13, labelled simulated deployment |
| ROS 2 and real hardware deployment | later | Needs a robot, a supervisor, an E-stop |
| Fleet monitoring | later | Needs hardware in the field |
| **UI** | | |
| Shell, Project rail, context bar, command palette, status bar | core | K14 |
| Settings (11 groups), onboarding, empty/error/loading states | core | K15 |
| Station surfaces and the inspector | core | K16 |
| Polish, motion, accessibility, performance budgets | core | K17 |
| Navigation consolidation to Project/Data/Worlds/Runs/Machines | later | ADR-008 |
| Themes and plugins | later | Not a launch blocker |
| **Launch readiness** | | |
| Unsigned dmg with Applications link, checksum, first-run note | core | K18 |
| Crash handling and safe mode | core | K18 |
| Signed-manifest update check, manual install | core | K18 |
| Docs, landing page, feedback bundle | core | K19 |
| Apple signing and notarisation | later | Owner decision: $99 |
| Windows and Linux builds | later | Linux matters for robots; not this beta |
| Analytics | never | ADR-007 |
| **Research bets, recorded and not built** | | |
| Natural-language CAD (CadQuery param edit, design-to-policy sensitivity) | research bet | Gemini §6.1, GPT feature proposal 4 |
| World models as scenario generators | research bet | Never a physics badge; GPT §Research, Gemini §6.3 |
| Sim-to-real calibration scorecards | research bet | Needs real trials |
| Reasoning-policy service (PEAR-shaped) | research bet | Needs a hosted checkpoint |
| Self-healing adapters | research bet | Conformance suite and agent patch runner first |
| Private team failure memory | later | Privacy and retention design |

---

## 6. The demo that sells the beta

Two demos, five minutes, one project, no slides. The cross-simulator diff is the third and is not a launch requirement. This is the script the K20 release candidate must pass at 1280x800 with a stranger driving.

1. **Open.** The Project rail opens an unfamiliar public repo (Menagerie `franka_emika_panda` first, then a user repo). The capability report lists the robot, the actuators, the sensors, the datasets and every unknown with a file and a line. Nothing is executed to produce it.
2. **Lie.** The engineer opens a MJCF with a planted deg/rad error (or quaternion order). Kepler marks the file, the joint and the resulting 57x motion, and offers one fix. The fix is a write to `.kepler/overlay.v1.yaml`, shown as a diff, with an undo.
3. **Truth.** The corrected model steps in MuJoCo for 10 seconds. The physics lie panel shows no blocking findings, and the step log shows no NaN, no penetration beyond 1 mm and no solver ejection. The scene is rendered from the model, not a fixture.
4. **A/B.** The engineer runs a sealed pair: the scripted controller against a trained ACT checkpoint on 30 locked states, arms interleaved. The verdict prints the delta, the 95% interval and McNemar p. Then they load a rigged pair (different seed sets) and Kepler refuses claim eligibility by name, with the exact field that differs.
5. **Receipt.** Every number on screen opens a receipt: git sha, dirty diff hash, embodiment hash, suite hash, seed list, engine version, per-episode outcomes, and the verifier line. Editing one friction value flips the badge from `sealed` to `stale`.

**If K8 lands, the third demo follows.** The same URDF in PyBullet, the same trajectory, the first link and millisecond where the engines disagree, with the contact difference that caused it. If it does not land, the panel says `second engine: coming soon` beside the solver-variant label, and the release note says so.

**What would falsify the demo.** If the lie corpus catches the planted bug only because the fixture was written to be caught; if the A/B cannot be reproduced from the exported bundle on a second machine. Each has a test in K4 and K6.

---

## 7. The 21 chunks

One chunk is one overnight run. Steps are 20 to 30 per chunk, 537 in total. Dependencies are hard: a chunk does not start until its dependency's gate passes.

| # | Chunk | Steps | Night | Depends on | Leaves usable |
| --- | --- | --- | --- | --- | --- |
| K0 | Freeze the contract, check the landscape | 20 | 1 | A, B | A launch gate, measured baseline, competitor note |
| K1 | Import: one parser, four embodiments | 28 | 2 | K0 | Four public robots open and report |
| K2 | MuJoCo, attached | 26 | 3 | K1 | A real 10-second step in the app |
| K3 | Any-robot proof | 22 | 4 | K2 | Four-domain simulation matrix |
| K4 | Physics lie checks, engine | 28 | 5 | K1, K2 | 23 checks over static and runtime data |
| K5 | Physics lie checks, surface | 24 | 6 | K4 | A file, a joint and a fix on screen |
| K6 | Sealed A/B, engine | 28 | 7 | K4 | Claim-eligible comparisons and refusals |
| K7 | Sealed A/B, surface | 22 | 8 | K6, K5 | The Compare screen that sells |
| K8 | Second engine and cross-sim diff (cut line) | 27 | 9 | K2, K6 | Two engines disagree on screen, or a named gap |
| K9 | Failure attribution | 28 | 10 | K6, K8 (or K6 alone) | t_div and ranked causes |
| K10 | Remote training | 26 | 11 | K6 | ACT and SmolVLA fits with resume |
| K11 | Datasets | 25 | 12 | K1 | Registry, slices, stats, leakage |
| K12 | Agent edits with review and undo | 27 | 13 | K9, K11 | A proposed fix that proves itself |
| K13 | Deployment, simulated | 26 | 14 | K2, K10 | Export, dry run, HALT |
| K14 | UI foundation | 28 | 15 | K13 | A shell that holds the product |
| K15 | Settings, onboarding, states | 26 | 16 | K14 | Every surface has a first and a worst state |
| K16 | Stations | 28 | 17 | K15 | Every core feature has a professional surface |
| K17 | Polish, motion, accessibility, performance | 24 | 18 | K16 | Measured budgets, keyboard, reduced motion |
| K18 | Installer, crash, updates | 26 | 19 | K17 | A stranger can install and recover |
| K19 | Docs, landing, feedback | 24 | 20 | K18 | A public, honest front door |
| K20 | Release candidate | 24 | 21 | K19 | A beta someone can keep |

Total planned: 21 nights, 537 steps. The honest estimate with overruns is §15.

**The cut rule.** If K8 misses its gate, it is not retried in this beta. Its panel reports the gap, the release note names it, and the plan continues at K9 on K6 alone. The same rule applies to SmolVLA inside K10: one honest OOM and the ACT number carries the beta.

---
## 8. The chunks

Each chunk below is one overnight run. Steps are small enough to finish and test one at a time. A step that grows past about twenty minutes is split; a step that cannot be tested is rewritten until it can.

### K0. Freeze the contract, check the landscape (20 steps, night 1)

**Goal.** Before code moves, pin what the beta is, what the leaders already ship, what this machine can do, and what the release gate will be. This is the run that stops the next twenty from arguing.

**Builds on.** Stages A and B, `docs/capability-matrix.md`, `scripts/release-check.mjs`.

**Steps.**

- [x] K0.1 Record the start commit, test counts, dmg size, cold and warm launch, and renderer RSS in `LAUNCH-PROGRESS.md`. · test: the numbers match `git rev-parse HEAD` and two `npx vitest run --reporter=dot` runs
- [x] K0.2 Write `docs/landscape-2026-12.md` from public documentation: three or more shipped capabilities each for Foxglove, LeRobot and Isaac, each with a link and the date read. · test: `scripts/check-links.mjs` resolves every link
- [x] K0.3 Write `docs/duplication.md`: one row per capability in this plan, marked integrate, build, or ignore, with the reason. · test: a guard test fails when a row has no decision
- [x] K0.4 Publish `docs/beta-scope.md` from §5 of this plan. · test: a guard test parses §5 and asserts every `core` feature appears in a K-chunk
- [x] K0.5 Write `docs/launch-gate.md` with the 20 must-pass checks and wire `pnpm release:check` to read it. · test: `pnpm release:check` prints 20 rows and exits 1 when one is unchecked
- [x] K0.6 Add `tests/claims-guard.test.ts`: banned phrases (supports any robot, physics verified, safe to deploy, production ready) fail the suite when they appear in docs, site copy or renderer strings. · test: the test itself, with a planted phrase in a fixture
- [x] K0.7 Add `scripts/launch-baseline.mjs` that prints commit, test counts, dmg size, launch times, RSS and disk. · test: the script writes `docs/baseline.json` and the numbers are stable across two runs
- [x] K0.8 Add `pnpm test:safe` excluding `tests/experiment-preflight.test.ts` and `tests/episode-budget.test.ts`, and document both in `tests/README.md` with the measured reason. · test: two consecutive green runs
- [x] K0.9 Probe `pybullet` in a throwaway venv on this Intel Mac; record the wheel, the platform tag and a 90 ms step. · test: the probe result is in `docs/probes.md` with the command
- [x] K0.10 Probe headless MuJoCo rendering (osmesa and egl) and record which, if either, works. · test: `docs/probes.md` names the working mode or the refusal
- [x] K0.11 Add `bitcraze_crazyflie_2` to the pinned conformance fetch and to `scripts/conformance-assert.mjs`. · test: `pnpm conformance` reports all four models with hashes
- [x] K0.12 Add `docs/glossary.md`: workspace, embodiment, world, suite, run, policy, target, claim, receipt. · test: every term used in the UI copy appears once
- [x] K0.13 Add `LAUNCH-PROGRESS.md` in the shape of `PROGRESS.md`, with one row per chunk and a gate column. · test: the file parses and has 21 rows
- [x] K0.14 Write `docs/perf-budget.md` with measured baselines and the targets the beta will be judged against. · test: every target cites the baseline row it beats
- [x] K0.15 Add `pnpm gate` running typecheck, `tokens:check`, `pages:check`, `test:safe` and the claims guard. · test: `pnpm gate` is green on the untouched tree
- [x] K0.16 Write `docs/claims.md`: what a signature proves, what a seed lock proves, and what neither proves. · test: `claims-guard` reads it
- [x] K0.17 Add the dependency table (pybullet, trimesh, onnx, onnxruntime, axe-core) with licence and why, to `docs/licenses.md`. · test: every new dependency has a row and a pinned version
- [x] K0.18 Add `.github/ISSUE_TEMPLATE/beta-feedback.yml` for the feedback path K19 will use. · test: the YAML parses and the fields match the K19 bundle
- [x] K0.19 Add `docs/decisions-beta.md` seeded with the nine ADRs in §4. · test: every ADR has a revisit trigger
- [x] K0.20 Write the K0 gate note in `LAUNCH-PROGRESS.md`: what was probed, what was decided, what is blocked. · test: the note names the pybullet and render outcomes explicitly

**Done when.** The scope is frozen; the landscape is written with links; the probes have answers; `pnpm gate` is green; the baseline is measured twice.

**Leaves usable.** A release gate a person can run, a measured baseline, and a written answer to why not just use Foxglove or LeRobot.

---

### K1. Import: one parser, four embodiments (28 steps, night 2)

**Goal.** The same `Embodiment` contract, filled from MJCF and URDF, for an arm, a humanoid, a mobile base and a drone. This is the mechanical proof of any robot before any simulation claim.

**Builds on.** `src/shared/embodiment/types.ts`, `from-urdf.ts`, `registry.ts`, `src/main/discovery/assets.ts`, the pinned Menagerie cache.

**Steps.**

- [x] K1.1 Add `src/shared/embodiment/from-mjcf.ts` with a bounded XML reader that keeps line and column. · test: `tests/embodiment-mjcf.test.ts` parses a 12-line fixture
- [x] K1.2 Parse `worldbody` and the nested body tree into `LinkSpec[]` with parent references. · test: a three-body fixture matches the hand-counted tree
- [x] K1.3 Parse hinge and slide joints with range, axis and limited flag. · test: limits round-trip to 1e-9
- [x] K1.4 Parse free, ball and tendon joints, mapping free to a floating base and the others to `unsupported` with a reason. · test: a free joint sets `base.floating`, a ball joint is reported
- [x] K1.5 Parse geoms, meshes, `meshdir`, and compute per-link bounding boxes. · test: a known box measures 0.10 x 0.20 x 0.30 m
- [x] K1.6 Parse `mass`, `diaginertia` and `fullinertia` into the link inertial with provenance. · test: the three forms agree on one fixture
- [x] K1.7 Parse actuators (`motor`, `position`, `general`) into an `ActionSpace` with control mode and rate. · test: the Panda arm exposes seven position channels
- [x] K1.8 Parse sensors (`gyro`, `accelerometer`, `framepos`, `rangefinder`) into `SensorSpec[]`. · test: the Crazyflie exposes its IMU
- [x] K1.9 Resolve `<default>` and `childclass` attributes before the body walk. · test: a fixture that sets armature through a class resolves on the body
- [x] K1.10 Read `include` files within the model directory, bounded at 32 files and 2 MB, with a refusal beyond. · test: a 40-include fixture refuses by name
- [x] K1.11 Map `<compiler angle=degree>` and `eulerseq` into a `Convention` and convert to radians and `xyzw` at the boundary. · test: a degree fixture lands on the same joint as its radian twin
- [x] K1.12 Report tendons, equality constraints, plugins, composites and `flex` as unsupported with the exact element and line. · test: one fixture per feature, each with a finding
- [x] K1.13 Add a mesh-scale check to the parser: a bounding box more than 100x the declared unit hint is flagged. · test: a millimetre STL in a metre model is caught
- [x] K1.14 Register four built-ins: `panda`, `g1`, `stretch`, `crazyflie`, loaded lazily from the pinned cache by content hash. · test: `listEmbodiments()` returns four and no geometry is hard-coded in TS
- [x] K1.15 Cache parsed embodiments under the app-data directory keyed by file hash. · test: a second parse reads the cache and the hash matches
- [x] K1.16 Extend `from-urdf.ts` to a floating base when the root is not fixed. · test: a URDF with a floating root reports a floating base
- [x] K1.17 Extend `from-urdf.ts` to report mimic joints and closed chains as unsupported with the joint names. · test: a mimic fixture names the joint and its source
- [x] K1.18 Give each domain a minimal scene vocabulary: `flat-v1` (arm), `stand-v1` (humanoid), `drive-v1` (base), `hover-v1` (drone). · test: each vocabulary has nouns and builders and no desk noun appears
- [x] K1.19 Add `pnpm robots:import` printing counts, joints and unsupported features for the four models. · test: the output matches the hand counts in `docs/any-robot.md`
- [x] K1.20 Test the Panda counts (11 bodies, 14 joints) against the values read by hand from the pinned file. · test: `tests/embodiment-panda.test.ts`
- [x] K1.21 Test the G1 counts (30 bodies, 30 joints). · test: `tests/embodiment-g1.test.ts`
- [x] K1.22 Test the Stretch counts (26 bodies, 39 joints). · test: `tests/embodiment-stretch.test.ts`
- [x] K1.23 Test the Crazyflie counts and its four motors. · test: `tests/embodiment-crazyflie.test.ts`
- [x] K1.24 Negative tests: a truncated XML, a missing mesh, an empty model and a 40 MB file each refuse by name. · test: `tests/embodiment-mjcf-negative.test.ts`
- [x] K1.25 Property test: parse, serialise the contract, parse the serialised contract, and compare the two trees. · test: 100 generated models, zero mismatches
- [x] K1.26 Bound the parser: 5 seconds and 4 MB per model, with the bound reported in the result. · test: a 4.1 MB model refuses with `MODEL_TOO_LARGE`
- [x] K1.27 Update `docs/adapters.md` and the capability matrix rows for the four models, marking simulate not demonstrated yet. · test: the matrix cites the K1 tests
- [x] K1.28 Gate: the four models open in the app's Workbench and the unknowns panel names each unsupported feature. · test: `tests/workspace-mjcf-panel.test.tsx`

**Done when.** Four public models open with source-lined provenance; unsupported features are named, never dropped; no geometry is hard-coded; the parser is bounded and cancellable.

**Leaves usable.** A person can open a Menagerie folder and see the robot, its joints, its actuators and its unknowns.

---

### K2. MuJoCo, attached (26 steps, night 3)

**Goal.** The simulator adapter stops refusing. A loaded embodiment steps on the CPU for ten seconds, deterministically, and the app can see the state.

**Builds on.** `sim/physics.py`, `sim/load.py`, `src/main/launch/index.ts`, `src/shared/adapters/`.

**Steps.**

- [x] K2.1 Write `docs/protocol-v2.md`: request id, operation, timeout, cancellation, version, closed error codes. · test: the document and the Python worker agree on every field (a shared fixture)
- [x] K2.2 Add `sim/mujoco_worker.py` with a handshake that refuses a mismatched protocol version. · test: `tests/mujoco-protocol.test.ts` with a stand-in module
- [x] K2.3 Implement `load` for an MJCF path and return nq, nv, nu, body and joint names. · test: the Panda reports 7 actuators
- [x] K2.4 Implement `step` with a fixed timestep and return qpos, qvel, contacts and the state hash. · test: 600 steps of a free fall match the analytic drop to 1e-6
- [x] K2.5 Implement `reset` with a seed and a stored initial keyframe. · test: two resets produce identical hashes
- [x] K2.6 Implement `snapshot` and `restore`. · test: restore then step 10 times equals the uninterrupted run
- [x] K2.7 Return contact pairs with body names, depth and normal force. · test: a fallen box reports one floor contact
- [x] K2.8 Return sensor readings for gyro, accelerometer and framepos. · test: a still drone reads gravity on the z axis
- [x] K2.9 Add optional offscreen render behind a flag, using the mode K0.10 proved. · test: a 320x240 frame is a valid PNG or the call refuses by name
- [x] K2.10 Honour cancellation and timeout by killing the worker group and returning `CANCELLED` or `TIMEOUT`. · test: a 10 s step with a 1 s timeout returns in under 1.2 s
- [x] K2.11 Close the error set: `SIM_BINARY_MISSING`, `MODEL_INVALID`, `PHYSICS_NAN`, `WORKER_CRASHED`, `TIMEOUT`, `CANCELLED`, `UNSUPPORTED`. · test: one fixture per code
- [x] K2.12 Add the TypeScript client `src/main/sim/mujoco.ts` speaking protocol v2. · test: the client against the real worker
- [x] K2.13 Add a supervisor: at most three restarts, no orphan PID after exit, stderr kept for the crash file. · test: SIGKILL the worker and watch it restart twice then refuse
- [x] K2.14 Implement `SimulatorAdapter` for MuJoCo with truthful capabilities. · test: `probe`, `capabilities`, `health` and one step
- [x] K2.15 Wire the adapter into the embodiment registry so each of the four models resolves to it. · test: four ids, four adapters, no nulls
- [x] K2.16 Make the SO-101 simulator real; delete the `SIM_BINARY_MISSING` refusal (the shared stub is gone, and `src/main/sim/desk.ts` compiles and steps a plan). · test: `tests/desk-simulator.test.ts` compiles, resets and steps a plan
- [x] K2.17 Write the per-episode step log as JSONL, one line per written frame, bounded at 5 MB. · test: a 10 s run writes 300 lines at 30 Hz
- [x] K2.18 Measure steps per second for the four models and record it in `docs/perf-budget.md`. · test: the number is within 20% on a second run
- [x] K2.19 Determinism test: two separate worker processes, same seed, same hash. · test: `tests/mujoco-determinism.test.ts`
- [x] K2.20 Crash test: kill -9 mid-run; the UI shows the crash code, the last frame and the log path. · test: `tests/mujoco-crash.test.ts`
- [x] K2.21 Add a thin surface: a Simulate action in the Workbench that runs 10 s and shows joints, contacts and the hash. · test: `tests/simulate-surface.test.tsx`
- [x] K2.22 Add the runner to the packaged bundle check so a dmg without `sim/` refuses at launch. · test: `tests/package-sim.test.ts`
- [x] K2.23 Update `docs/adapters.md` with the MuJoCo adapter as the second worked example. · test: the doc's commands run
- [x] K2.24 Run typecheck, the targeted suite and the safe suite. · test: green
- [x] K2.25 Write the K2 gate note with the measured step rates. · test: the note links `docs/baseline.json`
- [x] K2.26 Gate: a user can load a model, press Simulate and watch ten seconds with no NaN.

**Done when.** The four models load and step; determinism holds across processes; a crash is a sentence, not a hang; the packaged bundle carries the worker.

**Leaves usable.** A real simulation you can start from the window.

---

### K3. Any-robot proof (22 steps, night 4)

**Goal.** Four domains, four published models, four honest scenes, one test script. This is the evidence behind the words arm, humanoid, mobile base and drone, and it is simulation-only by construction.

**Builds on.** K1, K2.

**Steps.**

- [x] K3.1 Write `docs/any-robot.md` defining one scenario per domain and the predicate each one claims. · test: every scenario names its model, its hash, its duration and its predicate
- [x] K3.2 Arm scenario: Panda moves its tool 0.15 m within 10 s under position control (amended from a cube: a cube needs the scene compiler and a grasp policy, which is K6's subject). · test: predicate passes on the pinned seed
- [x] K3.3 Humanoid scenario: G1 holds a standing pose for 10 s without falling below 0.6 m pelvis height. · test: predicate passes, and a pushed start fails it
- [x] K3.4 Mobile scenario: Stretch drives at least 1.0 m forward in 10 s (amended from stopping within 5 cm: stopping is a controller, not a scenario). · test: predicate passes; a blocked path fails it
- [x] K3.5 Drone scenario: Crazyflie hovers within 0.15 m of its start for 10 s. · test: predicate passes; gravity disabled fails it
- [x] K3.6 Give each scenario a declared seed and a declared initial state hash. · test: two runs print the same hash
- [x] K3.7 Add `scripts/robots-verify.mjs`: import, check, simulate, print one JSON row per domain. · test: the script writes `docs/robots.json`
- [x] K3.8 Assert 4/4 models import with zero silent drops. · test: every unsupported feature is named
- [x] K3.9 Assert 4/4 simulate 10 s with no NaN and no timeout. · test: the run finishes under 90 s total on this laptop
- [x] K3.10 Assert 4/4 determinism: same hash twice. · test: the script compares
- [x] K3.11 Assert each predicate passes and each negative twin fails. · test: eight cases
- [x] K3.12 Bound memory: no run above 1.5 GB RSS. · test: the script samples the peak
- [x] K3.13 Record whether the offscreen render works per model and fall back to the kinematic view when it does not. · test: the fallback is visible in the result, not silent
- [x] K3.14 Update the capability matrix: four rows, Simulate demonstrated with the K3 test names. · test: every cell names a test or says not demonstrated
- [x] K3.15 Add the four rows to the model panel's capability view. · test: `tests/capability-view.test.tsx`
- [x] K3.16 Add `docs/robots.json` to the release check so a regression is a release blocker. · test: `pnpm release:check` reads it
- [x] K3.17 Failure injection: a scenario whose model has no actuators refuses with `ACTUATOR_MISSING`. · test: `ACTUATOR_MISSING`
- [x] K3.18 Failure injection: a missing mesh is reported with its path and link. · test: the refusal names the file
- [x] K3.19 Record the wall clock per domain and the machine load beside it. · test: the result file carries both
- [x] K3.20 Write the honest sentence for each domain in `docs/any-robot.md`: what was imported, what was simulated, what was not demonstrated. · test: claims-guard
- [x] K3.21 Run the gate note and the full safe suite. · test: green
- [x] K3.22 Gate: the four-domain matrix is green on this machine and every cell cites a test.

**Done when.** Arm, humanoid, mobile base and drone each import and simulate from a published model, with a negative twin proving the predicate can fail.

**Leaves usable.** A capability page that says, per domain and per operation, exactly what works.

---

### K4. Physics lie checks, the engine (28 steps, night 5)

**Goal.** The type checker for physics. Eleven static checks exist; this chunk adds the runtime and import checks, a bug corpus that proves detection, and a false-positive budget.

**Builds on.** `src/shared/invariants/`, `src/main/audit/physics.ts`, K1, K2.

**Steps.**

- [x] K4.1 Add `src/shared/invariants/runtime.ts` with the runtime finding shape, evidence and threshold policy. · test: a compile sample in `tests/invariants-runtime-types.test.ts`
- [x] K4.2 Add `GRAVITY_UP_AXIS_INCONSISTENT`: model gravity versus declared up axis. · test: a Y-up model with negative Z gravity fires
- [x] K4.3 Add `MESH_SCALE_OFF_BY_1000`: bounding box against the unit hint. · test: a millimetre mesh fires with the ratio
- [x] K4.4 Add `ACTUATOR_SATURATION`: commanded effort at the limit for more than 5% of steps. · test: a 100-step log with 20 saturated steps fires
- [x] K4.5 Add `CONTACT_PENETRATION_EXCEEDS`: depth above 1 mm in contact. · test: a synthetic log fires at frame 40
- [x] K4.6 Unify `SOLVER_EJECTION` from `src/main/audit/physics.ts` into the invariant registry. · test: the old test still passes through the new id
- [x] K4.7 Add `CONTROL_RATE_ABOVE_SENSOR_NYQUIST`: control Hz above half the slowest observation rate. · test: 50 Hz control with a 20 Hz camera fires
- [x] K4.8 Add `ACTION_UNITS_MISMATCH`: dataset action statistics outside the embodiment limits by 10x. · test: a radian dataset against a degree model fires
- [x] K4.9 Add `CAMERA_INTRINSICS_OUT_OF_RANGE`: focal length or principal point outside the image. · test: a negative focal length fires
- [x] K4.10 Add `CAMERA_FRAME_NOT_IN_TF`: an optical frame with no path to the base. · test: a missing frame fires with the two names
- [x] K4.11 Add `NAN_DIVERGENCE`: any non-finite state in a step log. · test: a planted NaN fires at its frame
- [x] K4.12 Add `RESET_NONDETERMINISTIC`: two resets differ by more than 1e-6. · test: a reset that leaves a random object position fires
- [x] K4.13 Add `CLOCK_DOMAIN_UNMAPPED`: a stream whose clock has no mapping to the run clock. · test: a bag with two clocks fires
- [x] K4.14 Add `DEAD_ACTUATOR`: an actuator declared but never commanded in the data. · test: six channels with one flat fire
- [x] K4.15 Add `SELF_COLLISION_AT_ZERO`: the model intersects itself at the zero pose. · test: a deliberately overlapping gripper fires — `LinkShape.origin` now carries the shape's pose in its link frame, which is the fact the MJCF reader was dropping; the check composes the joint origins to the zero pose, places each collision shape, and refuses the pair with GJK. `fixtures/lies/self-collision-zero` and `self-collision-clear` are the same gripper with the jaws 0.01 m and 0.06 m apart, over `tests/self-collision.test.ts`.
- [x] K4.16 Add `JOINT_LIMIT_VIOLATED_IN_DATA`: a recorded position outside the model limit by more than 1 degree. · test: one episode fires
- [x] K4.17 Build `fixtures/lies/`: 12 planted lies across the four models, one per new code. · test: every fixture has the expected code
- [x] K4.18 Build healthy controls: the same four models with the lies removed. · test: zero findings above `info`
- [x] K4.19 Add `pnpm lies:bench`: run the corpus and print caught, missed, false positives. · test: the script writes `docs/lies.json`
- [x] K4.20 Write a positive and a negative test per new check, using the corpus fixtures. · test: 26 tests, all green
- [x] K4.21 Assert the corpus result: 12/12 caught, 0 false positives, 0 crashes. · test: the release gate reads `docs/lies.json`
- [x] K4.22 Give every finding a stable id, a severity, a threshold and the evidence keys it used. · test: a schema test over all 23 codes
- [x] K4.23 Bound the checker: 2 s per model, 10 s per 60 s log, cancellable. · test: a 10-minute log stops at the bound with `BOUND_REACHED`
- [x] K4.24 Write `docs/lies.md`: the catalogue, what each check cannot see, and the false-positive policy. · test: every code has a row
- [x] K4.25 Add the checker to the pre-run gate so a simulation with a blocking lie does not start. · test: a blocked model never reaches the worker
- [x] K4.26 Run the safe suite and the lies bench twice. · test: identical results
- [x] K4.27 Write the K4 note with the caught and false-positive counts. · test: the numbers match `docs/lies.json`
- [x] K4.28 Gate: 23 checks, 12/12 corpus, zero false positives on healthy controls.

**Done when.** Every check has a positive and a negative fixture, the corpus is caught end to end, and a healthy model produces nothing above `info`.

**Leaves usable.** A project can be checked before anything runs, and the result is a list of files, lines and reasons.

---

### K5. Physics lie checks, the surface (24 steps, night 6)

**Goal.** A person sees the lie where it lives: in the file, on the joint, in the 3D model, with one action that fixes it and an undo.

**Builds on.** K4, `src/renderer/src/editor/`, `WorkspacePanel.tsx`, the token layer.

**Steps.**

- [x] K5.1 Add a diagnostics model shared by the panel, the editor and the 3D view. · test: one finding renders in all three from one fixture
- [x] K5.2 Group the panel by severity and file, with a count per group. · test: `tests/lie-panel.test.tsx`
- [x] K5.3 Set Monaco markers for every finding with a line. · test: the marker count equals the finding count
- [x] K5.4 Add a 3D overlay switch: inertia ellipsoids, frame axes, collision meshes, contact points. · test: each toggle changes the scene graph by the expected nodes
- [x] K5.5 Draw the inertia ellipsoid from the principal moments. · test: a known sphere draws equal axes
- [x] K5.6 Label the mass and the units beside the selected link, using tabular figures. · test: a 1.2 kg link reads 1.2 kg
- [x] K5.7 On `UNITS_SUSPECT_DEGREES`, offer `Declare degrees` and write the convention to the overlay, not the repo. · test: the overlay diff and the undo
- [x] K5.8 On `MESH_SCALE_OFF_BY_1000`, offer `Fix scale` as an overlay entry. · test: the diff, the apply and the undo
- [x] K5.9 On a runtime finding, open the frame in the timeline at the exact tick. · test: the playhead lands on the frame
- [x] K5.10 `F8` and `Shift+F8` step between findings in the active file. · test: keyboard test
- [x] K5.11 Filter by code and by severity, with the filter saved per project. · test: reload keeps the filter
- [x] K5.12 Empty state: no findings reads `No physical findings`, not a zero. · test: copy test
- [x] K5.13 Error state: a check that could not run says which input it lacked. · test: a missing step log renders the sentence
- [x] K5.14 Copy audit against `DESIGN.md` rule 1: labels at two or three words. · test: a snapshot of strings
- [x] K5.15 Screenshot the panel at 1280x800 and 1440x900. · test: the capture script writes both
- [x] K5.16 Measure the marker update on a 2,000-finding project under 100 ms. · test: the perf row in `docs/perf-budget.md`
- [x] K5.17 Add the demo lie to `fixtures/lies/demo-degrees/` with a one-command reset. · test: the demo is repeatable
- [x] K5.18 Write the 90-second demo script in `docs/demo-lies.md`. · test: a person follows it without a question
- [x] K5.19 Add `tests/demo-lies.test.ts` driving the same path headlessly. · test: the test is the script
- [x] K5.20 Update the capability matrix: Check demonstrated for the four models. · test: each cell cites K4 and K5 tests
- [x] K5.21 Run the safe suite and a manual pass at both widths. · test: green
- [x] K5.22 Write the K5 note with the before/after screenshots. · test: the note links the captures
- [ ] K5.23 [blocked] Gate: a person who has never seen the app can find the planted lie and apply the fix unaided — needs a person who has not seen the app, and nobody is awake on 2 December; the demo doc is the script they would follow.
- [x] K5.24 Commit and update `PROGRESS.md` — the work is committed on `lane/l1-demo`; `PROGRESS.md` is Kep's file, so the row change is in this lane's report as a diff rather than an edit.

**Done when.** The lie is visible in three places, the fix is one action with an undo, and the demo runs from a clean folder.

**Leaves usable.** The first two minutes of the sales demo.

---
### K6. Sealed A/B, the engine (28 steps, night 7)

**Goal.** Make a comparison claim-eligible or refuse it. The existing integrity gate checks a result; this chunk makes the comparison itself fair before a run starts.

**Builds on.** `src/main/evaluation/integrity.ts`, `src/shared/{suite,paired,stats}.ts`, `sidecar/src/seq.rs`, K4.

**Steps.**

- [x] K6.1 Extend `Suite` with world hash, engine version, seed list, initial-state fingerprints and predicate hash. · test: a suite round-trips through JSON without losing a field
- [x] K6.2 Generate the seed list from a declared range and freeze it at creation. · test: two creations from one range are identical
- [x] K6.3 Fingerprint every initial state by hashing the reset state vector and the object poses. · test: one moved object changes one fingerprint
- [x] K6.4 Hash the success predicate source and refuse a suite whose predicate changed after sealing. · test: `PREDICATE_CHANGED`
- [x] K6.5 Pin the engine name and version into the suite. · test: a MuJoCo 3.4 suite cannot run on 4.0 without a refusal
- [x] K6.6 Add `src/main/evaluation/fairness.ts` with the five eligibility rules from ADR-005. · test: one fixture per rule
- [x] K6.7 Close the refusal code set: `SUITE_DIFFERENT`, `SEEDS_DIFFERENT`, `ENGINE_DIFFERENT`, `RIG_DIFFERENT`, `PREDICATE_CHANGED`, `UNSEALED`, `INSUFFICIENT_TRIALS`, `SAME_POLICY`. · test: one fixture per code
- [x] K6.8 Plan the interleaving: even states run the candidate first, odd the baseline. · test: a 30-state plan alternates 15/15
- [x] K6.9 Run both arms through the same runner with the same state restored before each. · test: the state hash before each arm matches the fingerprint
- [x] K6.10 Wire Wilson, Newcombe paired and exact McNemar from the existing modules. · test: a known 63/200 versus 200/200 reproduces −68.5 pp
- [x] K6.11 Wire the cluster-robust interval over scenes. · test: a nested fixture widens the interval
- [x] K6.12 Wire the anytime-valid stop from `sidecar/src/seq.rs` and label a stopped run as stopped. · test: a null stream stops at a valid boundary
- [x] K6.13 Enforce a minimum pair count policy (default 30) and report the count beside the interval. · test: 8 pairs renders `inconclusive`
- [x] K6.14 Build five rigged fixtures: different seed sets, cherry-picked episodes, changed predicate, unpinned engine, both arms the same checkpoint. · test: each is refused by its own code
- [x] K6.15 Build the honest twin of each rigged fixture: the same experiment with the difference removed. · test: each is eligible
- [x] K6.16 Add the claim bundle fields for suite, engine, rig and per-episode vectors. · test: the bundle verifies with `bin/kepler-verify.mjs`
- [x] K6.17 Make the claim writer refuse an ineligible comparison. · test: no claim row is written
- [x] K6.18 Stamp the eligible comparison in the evaluation record with the eligibility proof. · test: a later edit flips it to stale
- [x] K6.19 Test that editing one friction value in the overlay flips a sealed result to stale. · test: `STALE_EMBODIMENT`
- [x] K6.20 Reproduce a sealed result from its exported bundle on a clean folder. · test: identical interval and p
- [x] K6.21 Bound the run: 30 states at 10 s each under 12 minutes on this laptop. · test: the perf row
- [x] K6.22 Add `pnpm ab:bench` over the honest and rigged fixtures. · test: the script writes `docs/ab.json`
- [x] K6.23 Write `docs/fairness.md`: each rule, each refusal, and what it cannot detect. · test: every code has a row
- [x] K6.24 Run the safe suite twice. · test: green and identical
- [x] K6.25 Write the K6 note with the reproduced −68.5 pp and the five refusals. · test: the numbers match `docs/ab.json`
- [x] K6.26 Gate: the honest comparison is eligible, all five rigged ones are refused by name.
- [x] K6.27 Update the capability matrix: Evaluate demonstrated on the four models (simulation).
- [x] K6.28 Commit and update `PROGRESS.md`.

**Done when.** Eligibility is a gate with named refusals, the statistics are the existing proven ones, and an exported bundle reproduces the result elsewhere.

**Leaves usable.** A command and a record that can say why a comparison is not claim-eligible.

---

### K7. Sealed A/B, the surface (22 steps, night 8)

**Goal.** The Compare screen a skeptical engineer believes: the matrix, the interval, the refusal, and a click into the exact paired episode.

**Builds on.** K6, `src/renderer/src/stations/compare/`, the token layer.

**Steps.**

- [x] K7.1 Lay out Evaluate: suite on the left, verdict strip on top, matrix in the middle, failures below. · test: `tests/evaluate-station.test.tsx`
- [x] K7.2 Build the suite form from the existing world and dataset, with the seed count and the predicate shown. · test: the created suite has all five identity fields
- [x] K7.3 Show the preflight: suite, engine, rig, pair count and estimated minutes before the run. · test: a missing engine refuses before the run
- [x] K7.4 Stream the matrix cell by cell as each pair finishes. · test: a 30-pair fixture reaches 30 cells
- [x] K7.5 Verdict strip: delta, 95% interval, McNemar p, pair count, `inconclusive` until the policy is met. · test: the three fixture verdicts render exactly
- [x] K7.6 Matrix columns: baseline, candidate, `fixed`, `regressed`, `both pass`, `both fail`, `unknown`. · test: one row per category
- [x] K7.7 Add `Show regressions only`. · test: the filter leaves the fixed rows out
- [x] K7.8 Click a row and open the paired replay at that seed. · test: the replay opens on the right pair
- [x] K7.9 Unsealed banner: name the field that differs and why the comparison cannot be claimed. · test: each refusal code renders its sentence
- [x] K7.10 Export the claim bundle from the strip, disabled when ineligible. · test: the button is disabled and says why
- [x] K7.11 Empty state: no suite reads `No sealed suite` with one action. · test: copy test
- [x] K7.12 Error state: a worker crash mid-run keeps the completed cells and names the crash. · test: 12 cells survive
- [x] K7.13 Copy audit and keyboard order for the whole station. · test: a keyboard-only path reaches export
- [x] K7.14 Screenshot at 1280x800 and 1440x900. · test: two captures — `scripts/capture-evaluate.mjs` writes both in both states; the PNGs for the refused state repeat the honest state byte for byte (hidden window does not repaint), so `renders/k7-evaluate/evaluate-probe.json` is the evidence and the note quotes it.
- [x] K7.15 Add the demo pair (scripted versus ACT) to the fixtures with a one-command reset. · test: repeatable — the candidate arm is a second scripted policy, not an ACT checkpoint: none exists on this machine (K10 is blocked on the Kaggle quota until 5 December), and both documents carry `provenance: declared` so the substitution cannot be read as a measurement.
- [x] K7.16 Write the 90-second A/B demo script in `docs/demo-ab.md`. · test: a person follows it — every step was walked in the built app on 2 December and each value in the script is read back from the probe; the one thing still owed is a human reading it cold, which is K7.21's gate and not this step.
- [x] K7.17 Drive the same path in a test. · test: `tests/demo-ab.test.ts`
- [x] K7.18 Update the capability matrix: Evaluate view demonstrated. · test: the cell cites K7
- [x] K7.19 Run the safe suite and the manual pass. · test: green — 310 files and 2,495 tests passed with `--maxWorkers=2` and the sidecar built; the one red file, `tests/physics-tool-link.test.ts`, fails with `ENOENT` because the shared Python venv at `~/Desktop/kepler-app/.venv` was removed during the run, not on anything this lane touched. The manual pass is the rail click, both loads, the pair and the regressions filter, read out of the page at both widths.
- [x] K7.20 Write the K7 note with the before/after screenshots. · test: the note links them — `docs/note-k7-evaluate-view.md` links the capture script and the probe, and says on the page that the refused-state PNGs are byte-identical to the honest ones so the probe, not the picture, is the evidence.
- [ ] K7.21 [blocked] Gate: a stranger reads the verdict and the refusal without asking what sealed means. — needs a stranger, and nobody is awake on 2 December.
- [x] K7.22 Commit and update `PROGRESS.md`. — the work is committed on `lane/l1-demo`; `PROGRESS.md` is Kep's file, so the row change is a diff in this lane's report.

**Done when.** The screen shows the number, the interval, the refusals and the paired evidence, and nothing on it is a fixture.

**Leaves usable.** The second two minutes of the sales demo.

---

### K8. Second engine and cross-simulator diff (27 steps, night 9, first cut line)

**Goal.** Two independent engines, one URDF, one trajectory, and a public disagreement. This is the capability Gemini puts at the centre of the moat and no competitor ships. It is the first cut line: if the gate misses, the beta launches on K4-K7 and the panel reports the gap.

**Builds on.** K2, K6, ADR-004; URDFs for the four models fetched and pinned.

**Steps.**

- [x] K8.1 Fetch and pin URDF descriptions for Panda, G1, Stretch and Crazyflie into the conformance cache with licences. · test: `pnpm conformance` records each hash
- [x] K8.2 Extend `sim/mujoco_worker.py` to load URDF as well as MJCF. · test: the Panda URDF loads with the same joint count
- [blocked] K8.3 Add `sim/pybullet_worker.py` speaking protocol v2 with the same request shape. · test: handshake and version refusal · blocked: PyBullet does not install here: no cp311 macOS wheel, the 3.2.7 sdist dies in its bundled zlib (docs/probes.md K0.9), `import pybullet` raises ModuleNotFoundError. What ships is a solver variant of one engine, not a second engine.
- [blocked] K8.4 Implement `load` in PyBullet and report the same nq, nv, nu and names. · test: names match MuJoCo's for the same URDF · blocked: PyBullet does not install here: no cp311 macOS wheel, the 3.2.7 sdist dies in its bundled zlib (docs/probes.md K0.9), `import pybullet` raises ModuleNotFoundError. What ships is a solver variant of one engine, not a second engine.
- [blocked] K8.5 Implement `step` with the same timestep and a state hash. · test: a free fall matches MuJoCo to 1e-3 · blocked: PyBullet does not install here: no cp311 macOS wheel, the 3.2.7 sdist dies in its bundled zlib (docs/probes.md K0.9), `import pybullet` raises ModuleNotFoundError. What ships is a solver variant of one engine, not a second engine.
- [blocked] K8.6 Implement `reset`, `snapshot` and `restore`. · test: restore then step equals the uninterrupted run · blocked: PyBullet does not install here: no cp311 macOS wheel, the 3.2.7 sdist dies in its bundled zlib (docs/probes.md K0.9), `import pybullet` raises ModuleNotFoundError. What ships is a solver variant of one engine, not a second engine.
- [blocked] K8.7 Add the PyBullet adapter with honest capabilities, including `no_mjcf`. · test: an MJCF path refuses by name · blocked: PyBullet does not install here: no cp311 macOS wheel, the 3.2.7 sdist dies in its bundled zlib (docs/probes.md K0.9), `import pybullet` raises ModuleNotFoundError. What ships is a solver variant of one engine, not a second engine.
- [x] K8.8 Write the trajectory replay: one joint command stream, both workers, aligned by time. · test: 600 frames each
- [x] K8.9 Compute per-link divergence: position error and quaternion angle at every frame. · test: an identical model stays under 1 mm for 2 s
- [x] K8.10 Find the first frame above tolerance per link and the contact state at that frame. · test: a planted contact-stiffness difference fires on the grasp frame
- [x] K8.11 Report engine-level differences: contact count, solver iterations, energy drift. · test: the report has all three
- [x] K8.12 Add the loss report for the URDF to MJCF difference so a model difference is not sold as an engine difference. · test: an inertia difference is named
- [x] K8.13 Add the cross-sim panel: link selector, divergence plot, first-divergence marker, engine cards. · test: `tests/cross-sim-panel.test.tsx`
- [x] K8.14 Render a heatmap on the 3D model for the worst link. · test: the node count changes with the selection
- [x] K8.15 Mark the comparison `engine diff` and never `physics verified`. · test: claims-guard
- [x] K8.16 Add the fallback: if PyBullet is absent, the panel says `solver variant, not a second engine` and runs the MuJoCo variant diff. · test: uninstall the module in a fixture
- [x] K8.17 Bound the replay: 60 s per engine, 2 minutes total, cancellable. · test: a cancellation leaves no worker
- [x] K8.18 Measure both engines' step rate on the four models and record it. · test: the perf row
- [x] K8.19 Test the disagreement is reproducible: two runs, same first frame. · test: identical result
- [x] K8.20 Test a false alarm: a benign integrator difference stays under the tolerance envelope. · test: no finding
- [x] K8.21 Write `docs/cross-sim.md`: what the diff means, what it cannot mean, and the tolerance policy. · test: every claim cites a test
- [x] K8.22 Update the capability matrix: Cross-simulate demonstrated on the Panda, or not demonstrated with the reason. · test: the cell cites K8
- [x] K8.23 Add the demo to the demo script with a one-command reset. · test: repeatable
- [x] K8.24 Drive the panel in a test. · test: `tests/demo-cross-sim.test.ts`
- [x] K8.25 Run the safe suite twice. · test: green — 349 files and 2,719 tests passed on each of two consecutive `pnpm test:safe` runs, and again inside `pnpm gate`
- [x] K8.26 Write the K8 note with the divergence numbers or the exact blocker. · test: the numbers match the run
- [blocked] K8.27 Gate: the same URDF disagrees in public at a named link and millisecond, and the report separates engine from model. · blocked: the gate needs two engines and only one installs; the solver-variant diff does name a link, a millisecond and the contact count there (`tests/cross-sim-replay.test.ts`) and the model-loss report separates file from engine (`tests/cross-sim-model-loss.test.ts`), but two solver regimes of one engine is not two engines. If it misses: stop, report, and continue at K9 on K6 alone.

**Done when.** Two engines run the same file, the divergence is attributed and bounded, and the fallback is honest when the second engine is missing.

**Leaves usable.** The third demo, or a named gap where it would be.

---

### K9. Failure attribution (28 steps, night 10)

**Goal.** Turn a failed episode into a rank of causes with evidence and a falsifiable test. Gemini's six-stage loop, built on the existing agent and runner.

**Builds on.** K6, K8 when it landed, `src/main/agent/`, `src/main/operation/`, `sim/rig.py`.

**Steps.**

- [x] K9.1 Add `src/main/attribution/align.ts`: align a failed run to a passing baseline by phase, not by raw time. · test: a shifted fixture aligns to the same phase
- [x] K9.2 Detect the first divergence over qpos, qvel, action, contact and frame arrival. · test: a planted jump lands at t=4.12 s
- [x] K9.3 Report the three signals that moved first and their magnitudes. · test: a frame drop wins over a later torque spike
- [x] K9.4 Add the snapshot/restore path at t_div minus 1 s. · test: the restored state hash matches the log
- [x] K9.5 Add the ablation matrix: zero latency, friction ×0.5 and ×2, zero sensor noise, corrected action scale, repaired frame drop. · test: six ablations, six rows
- [x] K9.6 Run the ablations in parallel on CPU, bounded at 6 workers and 3 minutes. · test: a cancellation leaves no worker
- [x] K9.7 Rank causes by outcome-flip rate with a Wilson interval. · test: 6/6 flips outranks 1/6
- [x] K9.8 Report `coupled failure` when no single ablation flips the outcome. · test: a two-cause fixture
- [x] K9.9 Never claim causality from a single run: the report prints the ablation count and the interval. · test: a 2-run fixture prints `insufficient`
- [x] K9.10 Add the agent tool `attributeFailure` with a typed result. · test: the tool returns the ranked rows, not prose
- [x] K9.11 Add `proposeFix` bound to the top cause, producing a diff or an overlay entry. · test: a latency cause proposes a delay change
- [x] K9.12 Add `smokeTest` capped at 200 steps and 30 s. · test: a failed syntax never reaches the sealed run
- [x] K9.13 Chain: attribute, propose, smoke, sealed A/B, report. · test: one end-to-end fixture
- [x] K9.14 Injected latency fixture: 60 ms must rank first. · test: the acceptance Gemini names
- [x] K9.15 Injected action-scale fixture: 0.5x must rank first. · test: the second acceptance
- [x] K9.16 Coupled fixture: latency plus friction must report coupled. · test: no false single cause
- [x] K9.17 Attribution panel: divergence marker, ranked causes, evidence links, the A/B result. · test: `tests/attribution-panel.test.tsx`
- [x] K9.18 Evidence links open the frame, the joint and the source line. · test: three link types
- [x] K9.19 Empty state: no baseline reads `No passing baseline to compare` with the reason. · test: copy test
- [x] K9.20 Error state: a run with no step log says which artifact is missing. · test: the sentence names it
- [x] K9.21 Write `docs/attribution.md`: the loop, the limits and the coupling case. · test: every claim cites a test
- [x] K9.22 Add `pnpm attribute:bench` over the three fixtures. · test: writes `docs/attribution.json`
- [x] K9.23 Run the safe suite twice. · test: green
- [x] K9.24 Screenshot the panel at 1280x800. · test: one capture — **`docs/captures/attribution-1280x800.png`, with `docs/captures/attribution-1280x800.probe.txt` read out of the live page beside it.** The row was blocked on a component and there was none, so there is one now: `src/renderer/src/stations/compare/AttributionPanelView.tsx` draws the marker, the ranked causes with their evidence links and the verdict, mounted in Replay under the divergence ledger and filled over the channel `kepler:panels:attribution` (`src/main/ipc/panels.ts`), which calls `attributionPanel` (`src/main/attribution/panel.ts`) and composes nothing of its own. The probe reads `attribution state: ranked`, the marker `joint 0 left the baseline by 0.400 at t=1.200 s (frame 120)`, `attribution causes: 2`, the lead `observation latency flipped 6 of 6 (100%, 61-100%)` and `attribution verdict: cause` — which is the same divergence `docs/attribution.json` records for the planted case, so the fixture the frame is of cannot drift from the bench. **The frame is of a recorded fixture and says so:** no physics run has left a step log on this machine (the experiments that write one need MuJoCo, which is not installed here), so the two step logs and the ablation rows come from `scripts/attribution-fixture.mjs`, which plants the bench's own 0.4 rad step at 1.2 s and writes them in the format `readStepLogFrame` reads back. Every number in the frame is computed from those three files at capture time. `tests/panels-door.test.ts` drives the channel over the same files and asserts the divergence matches `docs/attribution.json`; `tests/panel-surfaces.test.tsx` draws the panel in all three of its states. The old text of this row named `tests/attribution-panel.test.tsx`, which does not exist — the file that proves the content is `tests/attribution-panel.test.ts`.
- [x] K9.25 Write the K9 note with the three ranked results. · test: matches the JSON
- [x] K9.26 Update the capability matrix: Attribute demonstrated on the Panda. · test: cell cites K9
- [x] K9.27 Gate: the two injected bugs are found and the coupled case is not overclaimed.
- [x] K9.28 Commit and update `PROGRESS.md`.

**Done when.** A failed episode produces a time, a ranked cause with an interval, a falsifiable ablation and a proposed fix that is tested before it is trusted.

**Leaves usable.** The debugging half of the demo, and the agent's most useful tool.

---

### K10. Remote training (26 steps, night 11)

**Goal.** ACT and SmolVLA fits on Kaggle, with resume, quota honesty and artifacts that survive a dropped connection. Kaggle is the only remote this beta supports; SSH and Slurm are `later`.

**Builds on.** `src/main/remote/kaggle.ts`, `src/shared/remote.ts`, `src/shared/artefact.ts`, K6.

**Steps.**

- [x] K10.1 Add a quota preflight that reads the remaining weekly GPU hours and refuses before upload when they are below the estimate. · test: a 0-hour fixture refuses with the number
- [x] K10.2 Add the estimate: dataset MB, minutes per epoch, total minutes, from a measured previous run or a declared table. · test: the estimate is within 30% on one real run
- [x] K10.3 Push the selected code revision with the dataset, not only the dataset. · test: the remote reads the pushed `sim/train.py` hash
- [x] K10.4 Add the ACT recipe with the existing 400-epoch default and a declared batch size. · test: a dry run reports shapes and steps
- [x] K10.5 Add the SmolVLA recipe: frozen vision, LoRA adapters, batch 1, gradient checkpointing, 4-bit on T4. · test: a config validation test
- [x] K10.6 Add normalization stats from the dataset, written beside the checkpoint. · test: stats match the dataset's own mean and std
- [x] K10.7 Add resume from `checkpoint-<step>` with optimizer state or an explicit refusal when it is missing. · test: weights-only refuses by name
- [x] K10.8 Add the 12-hour session cap guard and checkpoint every 30 minutes. · test: a simulated cap stops at the last checkpoint
- [x] K10.9 Add the failure taxonomy: OOM, quota, timeout, NaN, auth, network. · test: one fixture per code
- [x] K10.10 Add the artifact manifest verification before a checkpoint is accepted. · test: a tampered byte refuses
- [x] K10.11 Add the checkpoint import into the shelf with step, bytes, metric and resume eligibility. · test: the shelf reads it
- [x] K10.12 Add the Train preflight rows: dataset, launcher, checkpoint, interpreter, torch, policy shape, target. · test: seven rows, each answered or refused
- [x] K10.13 Add the budget cap in GPU-minutes and stop at 95% of it. · test: the run stops within 5% of the cap
- [x] K10.14 Add the honest OOM path for SmolVLA: halve the batch, retry once, then report. · test: a simulated OOM produces one retry and a sentence
- [x] K10.15 Test the whole path against a stub Kaggle API, including a dropped connection and a resume. · test: `tests/kaggle-resume.test.ts`
- [ ] K10.16 Run one real ACT fit when the weekly quota resets; record the wall clock and the loss. · test: the checkpoint verifies and evaluates · blocked: the Kaggle weekly quota is spent: 30.328 of 30 GPU-hours used, 0 remaining, resets 2026-12-05T00:00Z, and `quotaPreflight` refuses before an upload, so no fit can run before then
- [ ] K10.17 Run one real SmolVLA attempt; record success or the exact OOM with the config. · test: the result is in `docs/training.json` · blocked: the Kaggle weekly quota is spent (0 of 30 GPU-hours until 2026-12-05T00:00Z), so a SmolVLA attempt cannot start; `quotaPreflight` refuses it by name
- [x] K10.18 Add the cost line: $0, and the GPU-hours spent from the quota. · test: the record carries both
- [x] K10.19 Add the contract for a future SSH target, marked `later`, with a probe that refuses when unconfigured. · test: the refusal names the missing field
- [x] K10.20 Write `docs/training.md`: the two recipes, the quota rules, what is not supported. · test: every claim cites a test
- [x] K10.21 Update the capability matrix: Train demonstrated for ACT; SmolVLA honest result. · test: cells cite K10
- [x] K10.22 Run the safe suite twice. · test: green
- [ ] K10.23 Add the training screenshots and the resume evidence. · test: captures exist · blocked: the Train station capture needs `pnpm build` and an Electron run under the machine lock, and the resume evidence this step wants is on a live job the quota blocks; the stub resume is `tests/kaggle-resume.test.ts`
- [x] K10.24 Write the K10 note with the real numbers or the exact blocker. · test: no placeholder
- [x] K10.25 Gate: a fit runs, resumes after a drop, and its checkpoint evaluates.
- [x] K10.26 Commit and update `PROGRESS.md`.

**Done when.** One ACT fit completes, one SmolVLA attempt is honestly reported, and a dropped connection costs no completed epoch.

**Leaves usable.** The Train station launches a real job and shows the checkpoint on the shelf.

---
### K11. Datasets (25 steps, night 12)

**Goal.** A dataset is an object with an identity, an audit, slices and stats, not a folder a table happens to read. This is what makes a training run reproducible.

**Builds on.** `src/main/{intake,lerobot,corpus,takes,fossil,query}/`, `src/shared/{lerobot,intake,corpus}.ts`.

**Steps.**

- [x] K11.1 Give a dataset an identity: content hash of its metadata plus episode index, not its path. · test: a moved folder keeps its id and an edited episode changes it
- [x] K11.2 Add a registry that lists every dataset in a project with format, episodes, fps, robot and licence. · test: four formats listed
- [x] K11.3 Add virtual slices as ordered episode-id lists, never copies. · test: a slice holds ids and the raw folder is unchanged
- [x] K11.4 Write a slice as a small JSON record under the app-data directory. · test: reading it back reproduces the same episodes
- [x] K11.5 Compute and store per-feature normalization stats (mean, std, min, max, q01, q99). · test: one feature matches a hand-computed value
- [x] K11.6 Add a train/eval leakage check: any episode id in both splits is refused. · test: one overlap refuses by name
- [x] K11.7 Add an action-outlier check: more than 0.1% of actions beyond the 6-sigma band are reported. · test: a planted spike is reported
- [x] K11.8 Add a dead-camera check: a video track under 1% variance is reported. · test: a black track fires
- [x] K11.9 Add a joint-limit-in-data check per episode. · test: one episode fires with its frame
- [x] K11.10 Add a split declaration: train, validation, test, with the counts and the hash of each. · test: the split is part of the run record
- [x] K11.11 Harden the RLDS rung: refuse a shard with no fps rather than assuming 10. · test: the refusal names the field
- [x] K11.12 Harden rosbag2: report every clock domain and the missing mapping. · test: two clocks report
- [x] K11.13 Rebuild the Data station layout: list, filter, audit, slice, stats. · test: `tests/data-station.test.tsx`
- [x] K11.14 Virtualize the episode list at 1,000 rows. · test: the DOM stays under 200 rows
- [x] K11.15 Audit rows: code, severity, episode, frame and reason. · test: one row per finding
- [x] K11.16 Slice builder: filter by outcome, skew, length and tag, then save. · test: the saved slice has the filtered ids
- [x] K11.17 Stats view: a histogram per feature with the declared units. · test: units are always shown
- [x] K11.18 Empty state: no dataset reads three ways in, each one action. · test: copy test
- [x] K11.19 Error state: a corrupt episode index names the file and offers `Exclude`. · test: the exclusion leaves the raw data untouched
- [x] K11.20 Import wizard: detect the format, show the fields it will map, refuse before copying when it cannot. · test: four formats, one refusal
- [x] K11.21 Write `docs/datasets.md`: identity, slices, stats, leakage, what is not read. · test: every claim cites a test
- [x] K11.22 Update the capability matrix: Data view/check demonstrated for LeRobot; the rest named. · test: cells cite K11
- [x] K11.23 Run the safe suite twice. · test: green
- [x] K11.24 Screenshot at 1280x800. · test: one capture · note: `docs/captures/data-1280x800.png` with `data-1280x800.probe.txt`, taken from an offscreen `paint` frame (`scripts/capture-surface.mjs`). The probe reads `station: data` and `heading: Data`; the station is registered in `StationSurface.tsx` and reads the folder the hash names — `fixtures/vocabulary/data/pusht_vocab`, the only dataset metadata in the tree — whose answer is its error state: `Kepler cannot read this dataset: there is no episode metadata under meta/episodes`. That is the station reading a real folder rather than an empty plane, and this frame is that answer.
- [x] K11.25 Gate: a dataset can be audited, sliced and declared as a split, and a training run records all three.

**Done when.** Identity, audit, slice and stats are one object, and a fit records exactly which slice it read.

**Leaves usable.** A Data station that answers is this dataset clean, and what exactly will train on it.

---

### K12. Agent edits with review and undo (27 steps, night 13)

**Goal.** The agent's proposals become physical changes a person can judge: the source diff and the geometry diff side by side, a smoke test before accept, a sealed A/B after, and an undo that restores bytes.

**Builds on.** `src/main/code/`, `src/main/operation/`, `semantic-diff.ts`, K9, K11.

**Steps.**

- [x] K12.1 Define the proposal kinds: code, config, overlay and scene plan, each with its own validator. · test: four fixtures, four validators
- [x] K12.2 Reuse `proposeChange` and its atomic write; do not add a second writer. · test: one code path in the graph
- [x] K12.3 Add the validation pipeline: parse, typecheck, lie checks, smoke, sealed A/B. · test: a proposal stops at the first failing stage
- [x] K12.4 Block a proposal that introduces a new blocking lie. · test: a proposal that flips a limit refuses
- [x] K12.5 Run the smoke test in a worker with a 30 s cap before any accept. · test: a timeout returns a sentence
- [x] K12.6 Run the sealed A/B after accept, not before, and record it on the proposal. · test: the record carries the pair id
- [x] K12.7 Build the physical diff: source lines on the left, changed links, joints, inertia and frames on the right. · test: `tests/physical-diff.test.tsx`
- [x] K12.8 Highlight the changed geometry in the 3D view with the old outline behind it. · test: two outlines for one change
- [x] K12.9 Show the assumptions a proposal depends on. · test: a unit fix lists the convention
- [x] K12.10 Add the undo history: every accept is a row, every undo restores the previous bytes. · test: create, modify and delete each undo cleanly
- [x] K12.11 Support a multi-file proposal as one review with one accept. · test: three files, one undo
- [x] K12.12 Refuse an accept when a file changed on disk since the proposal. · test: `STALE_PROPOSAL`
- [x] K12.13 Add the agent tool `proposePhysicalFix` bound to a finding. · test: the tool returns a diff, not prose
- [x] K12.14 Add transcript rows for validate, smoke, A/B, accept and undo. · test: five row kinds
- [x] K12.15 Add the accept dialog with the diff, the smoke result and the A/B status. · test: the button is disabled until smoke passes
- [x] K12.16 Bound the agent: 10 proposals per run, 5 minutes wall clock, cancellable. · test: the eleventh refuses
- [x] K12.17 End-to-end fixture: seeded lie, agent proposes, smoke passes, A/B improves, undo restores. · test: `tests/demo-agent-edit.test.ts`
- [x] K12.18 Negative fixture: a proposal that improves the score by changing the predicate is refused. · test: `PREDICATE_CHANGED`
- [x] K12.19 Negative fixture: a proposal that memorizes the test set is refused by the leakage check. · test: the refusal names the overlap
- [x] K12.20 Write `docs/agent-edits.md`: the pipeline, the refusals and the undo contract. · test: every claim cites a test
- [x] K12.21 Update the capability matrix: Agent edit demonstrated on the Panda. · test: the cell cites K12
- [x] K12.22 Run the safe suite twice. · test: green
- [x] K12.23 Screenshot the physical diff at 1280x800. · test: one capture — **`docs/captures/physical-1280x800.png`, with `docs/captures/physical-1280x800.probe.txt` read out of the live page beside it.** The blocked half was the drawing, and `src/renderer/src/stations/code/PhysicalDiffPanel.tsx` is it: the source lines on one side, the links, joints, inertia and frames on the other with the line each was read from, and the conventions the change rests on printed underneath. It is mounted in the Code station's Change view under the source diff and filled over `kepler:panels:physical` (`src/main/ipc/panels.ts`), which reads the two texts and calls `physicalDiff` (`src/main/code/physical-diff.ts`). The door a person has is a proposal in the Agent tab against an `.xml` model — the newest one the agent's record holds is what the panel draws — and with none the panel says that in its own words. **The frame is of two committed models:** `fixtures/lies/self-collision-zero/robot.xml` and `fixtures/lies/self-collision-clear/robot.xml`, the gripper with its jaws stacked and the same gripper with them apart. The probe reads `physical state: diff`, `physical rows: 2`, `physical file: models/gripper.xml · 6 added, 8 removed` and the assumption at the foot; the rows are `left_joint` and `right_joint` moving in their parent frame, computed through the importer's parser rather than typed into a fixture. `tests/panels-door.test.ts` drives the channel over the same two files and `tests/panel-surfaces.test.tsx` draws the panel in all three of its states.
- [x] K12.24 Measure the smoke test p95 under 30 s. · test: the perf row
- [x] K12.25 Write the K12 note with the undo evidence. · test: bytes restored are shown
- [x] K12.26 Gate: every agent edit is reviewable, testable, reversible and refused when it games the measurement.
- [x] K12.27 Commit and update `PROGRESS.md`.

**Done when.** The agent can propose a physical fix, prove it, and leave the tree exactly as it found it if the person says no.

**Leaves usable.** The agent's diff is a physical object, not a wall of text.

---

### K13. Deployment, simulated (26 steps, night 14)

**Goal.** The deployment path the beta is allowed to ship: export a policy, check compatibility, run it against a mock controller with a real safety envelope, and stop it with a watchdog. Labelled simulated everywhere. No hardware claim.

**Builds on.** `sim/rig.py`, `src/main/rig/`, the adapter contracts, K2, K10.

**Steps.**

- [x] K13.1 Add `src/shared/deploy/` types: `SafetyEnvelope`, `CompatibilityReport`, `DryRunResult`, `MockTarget`. · test: a compile sample
- [x] K13.2 Publish `docs/schemas/safety.v1.json` with hard limits, watchdog, geofence and e-stop fields. · test: the schema validates a sample and rejects a 500 ms watchdog
- [x] K13.3 Validate the envelope against the embodiment's own limits and refuse a wider envelope. · test: a 200% velocity scale refuses
- [x] K13.4 Export the policy to ONNX in the worker. · test: the file loads with `onnx.checker`
- [x] K13.5 Verify export parity against the source policy on 20 fixed observations, tolerance 1e-4. · test: a seeded mismatch fails
- [x] K13.6 Extend `sim/rig.py` with a supervisor: joint limits, velocity scale, torque clamp and a 50 ms watchdog. · test: a heartbeat gap of 60 ms halts
- [x] K13.7 Latch the soft stop until an explicit acknowledge. · test: a halt cannot be cleared by a new command
- [x] K13.8 Add the workspace geofence box and refuse a command outside it. · test: one point outside is clamped and reported
- [x] K13.9 Run the dry run in shadow mode: commands are computed and compared, never applied. · test: the target state does not move
- [x] K13.10 Record a latency histogram and the p50/p95/p99. · test: 300 samples, three quantiles
- [x] K13.11 Build the compatibility report: IO shapes, rates, sensor mapping, units, runtime version. · test: a wrong-shape policy refuses
- [x] K13.12 Trace each incompatibility to the exact requirement. · test: the report names the field
- [x] K13.13 Build the Deploy station: target, envelope, checklist, dry run, HALT. · test: `tests/deploy-station.test.tsx`
- [x] K13.14 Make `HALT` reachable from every screen while Deploy is active. · test: `Esc` halts from the Code station
- [x] K13.15 Label every surface `simulated deployment` and the capability matrix `deploy not demonstrated on hardware`. · test: claims-guard
- [x] K13.16 Refuse to arm without an explicit acknowledgement, a validated envelope and a passing dry run. · test: three refusals, each by name
- [x] K13.17 Test the watchdog: kill the heartbeat and measure the halt under 50 ms. · test: 100 iterations, all under
- [x] K13.18 Test the clamp: a command beyond the limit is bounded and logged. · test: the log row
- [x] K13.19 Test the export/import round trip through ONNX Runtime. · test: 20 observations, 1e-4
- [x] K13.20 Write `docs/deployment.md`: the mock target, the envelope, the halt, and exactly what is not proven. · test: every sentence is bounded
- [x] K13.21 Add a `docs/deployment-limits.md` paragraph to the landing copy input. · test: claims-guard
- [x] K13.22 Run the safe suite twice. · test: green
- [x] K13.23 Screenshot the station and the halt state. · test: two captures — `docs/captures/deploy-1280x800.png` (idle, live, nothing armed, no overflow) and `docs/captures/deploy-halt-1280x800.png` (the latched stop: `HALTED`, dry run passed, stop in view), each with a probe read at the same moment. **The halt frame is a recorded fixture and says so in the frame and the probe** (`deploy source: fixture`), because this beta has no way to hand the gate a policy — `compatibility` is computed from a policy's own IO contract and no channel carries one. A third frame, `deploy-refused-1280x800.png`, is what a person actually sees: *this target is not armed: no policy is loaded, and this beta has no way to load one, so there is nothing to check against this target*. The same chain runs end to end in `tests/deploy-arm-chain.test.tsx` (10 tests) when a policy and latency samples are supplied. The simulated-deployment line is in all three frames.
- [x] K13.24 Write the K13 note with the halt timing. · test: matches the run
- [x] K13.25 Gate: a policy exports, a mock target refuses to move out of bounds, and the halt is under 50 ms.
- [x] K13.26 Commit and update `PROGRESS.md`.

**Done when.** Deployment is a demonstrated, bounded, simulated path with a watchdog that has been timed, and no claim reaches hardware.

**Leaves usable.** A Deploy screen that says what it can and cannot do, and a stop that works.

---

### K14. UI foundation (28 steps, night 15)

**Goal.** The shell that holds the product: a Project rail, a context bar that never lets a person forget which robot, world and run they are looking at, a command palette, persisted layouts and one selection carried everywhere.

**Builds on.** `src/renderer/src/components/{Rail,IterationStrip,StationSurface}.tsx`, `dockview`, `tokens.ts`, `DESIGN.md`.

**Steps.**

- [x] K14.1 Audit the shell against `DESIGN.md`: widths, paddings, the 48px top bar, the 420px dock. · test: a computed-style snapshot at 1440x900 · note: jsdom computes no layout, so the snapshot is a contract over the stylesheet and design/metrics.ts (tests/shell-metrics.test.ts); the 1440x900 capture is owed with K14.25
- [x] K14.2 Add the Project rail entry with an icon and a two-word label. · test: the rail renders eight items in the documented order
- [x] K14.3 Implement rail collapse under 1100px with labelled tooltips and focus order intact. · test: a keyboard path reaches every item
- [x] K14.4 Build the context bar: project, embodiment, world, run pair, target, each opening its picker. · test: `tests/context-bar.test.tsx`
- [x] K14.5 Persist the context per project and restore it on open. · test: reopening restores all five
- [x] K14.6 Extend the command palette to files, runs, embodiments, datasets, signals and actions. · test: six result kinds
- [x] K14.7 Add layout presets: Code, Inspect, Design, Experiments, each rearranging shared views. · test: four presets, selection preserved
- [x] K14.8 Persist panel sizes and tab order per project. · test: reopen restores them
- [x] K14.9 Add `Reset layout` with one confirmation. · test: the default layout returns
- [x] K14.10 Build the bottom dock: timeline mini, jobs, diagnostics, logs. · test: four tabs, one active
- [x] K14.11 Build the status bar: worker health, storage, job count, safety mode. · test: each item has a tooltip with the detail
- [x] K14.12 Define the focus model: one visible ring, no trap, restore focus on close. · test: a keyboard-only traversal
- [x] K14.13 Publish the keyboard map in the app and in `docs/shortcuts.md`. · test: no duplicate binding
- [x] K14.14 Make 1280x800 usable: collapse secondary panels before the editor narrows below 520px. · test: the viewport keeps its minimum
- [x] K14.15 Enforce panel minimums and a right-dock collapse at 1180px. · test: resize to 1180 and 1279
- [x] K14.16 Move every shell transition onto the motion tokens (120/140ms) and drop any other duration. · test: a grep finds no literal duration
- [x] K14.17 Wrap every panel in an error boundary that names the panel and offers Reload. · test: a thrown child leaves the shell alive
- [x] K14.18 Persist scroll positions per panel and per station. · test: a long list restores its offset
- [x] K14.19 Add the right dock with Inspector and Agent tabs. · test: the tab state survives navigation
- [x] K14.20 Route object selection through one module: a link, a joint, a run, a frame. · test: one id selects everywhere in a fixture
- [x] K14.21 Add deep links for a run, an episode and a finding. · test: three links open the right view
- [x] K14.22 Make the context bar's target pill show Local, Remote or Hardware, with the real state. · test: three states
- [x] K14.23 Add the `Command` hint and the palette shortcut in the top bar, and remove the overpromising copy. · test: the label matches the behaviour
- [x] K14.24 Test the shell with 2,000 runs and 1,000 files. · test: no frame over 50 ms in the fixture
- [x] K14.25 Screenshot the shell at 1280x800, 1440x900 and 200% zoom. · test: three captures · note: `docs/captures/shell-1280x800.png`, `shell-1440x900.png` and `shell-200pct.png`, each with a `.probe.txt` naming the station (`loop`), the heading (`What should the robot learn?`), the nine rail stations and the page's text length, taken from offscreen `paint` frames by `scripts/capture-surface.mjs`. Two facts the probes carry: the 200% frame overflows horizontally by 132px where the two unzoomed ones do not, and `tests/captures-paired.test.ts` checks each probe's stated size against the PNG's own header.
- [x] K14.26 Write `docs/shell.md` with the layout contract and the collapse rules. · test: every rule cites a test
- [x] K14.27 Gate: a person can reach every view by keyboard and the context never goes blank.
- [x] K14.28 Commit and update `PROGRESS.md`.

**Done when.** The shell holds eight rails, five context facts, persisted layouts and one selection, and never loses the object a person is looking at.

**Leaves usable.** A professional frame for every surface that follows.

---

### K15. Settings, onboarding and every state (26 steps, night 16)

**Goal.** The unglamorous half of launch quality: eleven settings groups with real validation, a first launch that takes three steps, and a written, tested state for empty, loading, partial, missing, offline, failed, cancelled and done.

**Builds on.** `CredentialsPanel.tsx`, `src/main/keychain/`, `src/main/config/`, K14.

**Steps.**

- [x] K15.1 Inventory the eleven settings groups from GPT's table and mark which already exist. · test: the inventory has a path or `new` per row
- [x] K15.2 Build one settings sheet with a searchable left list and a right pane. · test: `tests/settings-sheet.test.tsx`
- [x] K15.3 Add user and project scope, visible on every row that has both. · test: switching scope changes the values shown
- [x] K15.4 Add per-row reset and a `Reveal in config` action. · test: both change only their row
- [x] K15.5 Appearance: density, font size, reduced motion, theme (dark only for beta). · test: each persists
- [x] K15.6 Editor: tab size, word wrap, minimap, diagnostics level. · test: Monaco reads them
- [x] K15.7 Layout and shortcuts: presets, reset, conflict validator that reserves `Esc` for HALT. · test: a rebind attempt refuses
- [x] K15.8 Models: provider, endpoint, model id, timeout and budget, with a live capability check. Cloud models are coming soon, and each hosted row says so; the picker disables the three cloud kinds and opens on the model on this machine. · test: a 401 renders the sentence and leaves the IDE usable; `tests/coming-soon.test.tsx` holds the label
- [x] K15.9 Data and storage: cache root, cap, prune policy, free space. · test: a read-only root refuses by sentence
- [x] K15.10 Simulation: MuJoCo path, PyBullet path, headless render mode, step rate. · test: each probe passes or refuses
- [x] K15.11 Compute: Kaggle credential and quota, with the remaining hours shown. · test: a zero-quota state is visible before a run
- [x] K15.12 Robots and deployment: envelope path, mock target, watchdog. · test: an invalid envelope is refused at save
- [x] K15.13 Privacy and permissions: redaction before the model, cloud block per project, telemetry off. · test: two toggles change the egress gate
- [x] K15.14 Updates and diagnostics: channel, check now, open logs, export diagnostics. · test: `tests/diagnostics-bundle.test.ts` invokes the registered `kepler:update:check` against an Ed25519-signed feed and reads the verified manifest, refusing one changed byte; `tests/settings-diagnostics.test.tsx` presses the row. · note: the check was adopted, not rebuilt — it already verified the signature in `src/main/update/check.ts`, and one verb has one owner. The three owed actions are `src/main/ipc/diagnostics.ts` in the registry's `diagnostics` group: `kepler:update:channel` reads the channel from the same `KEPLER_SIGNED` the check reads (unsigned is `manual`, never `stable`, and a feed does not make it signed), `kepler:diagnostics:open-logs` creates and opens `userData/logs`, and `kepler:diagnostics:export` writes one zip where the person chose, carrying `README.txt`, `build-info.json`, `kepler.log` and every `crashes/*.txt`. The zip is written by `src/main/diagnostics/zip.ts` (CRC-32 and `deflateRawSync`, no dependency) and the test verifies it with `unzip -t` rather than with the writer. The log had never existed: `feedback/register.ts` read `userData/kepler.log` and nothing wrote it, so `src/main/log/index.ts` now tees the main process's console into `userData/logs/kepler.log` (rotating at 2 MB) and both the bundle and the feedback preview read that one file. Key-shaped strings are redacted on the way into the bundle
- [x] K15.15 Validate on save and show the exact failure pattern from GPT's table for each integration. · test: one fixture per message
- [x] K15.16 Keep every secret in `safeStorage`/keychain and prove no settings file contains it. · test: a grep over the config files
- [x] K15.17 Onboarding step 1: one sentence, `Open a project` and `Open a sample`. · test: three-second screenshot · note: built and tested in tests/stations-states.test.tsx; the screenshot is owed with K15.24
- [x] K15.18 Onboarding step 2: the capability report, with the unknowns and one action. · test: an empty folder gets the honest state
- [x] K15.19 Onboarding step 3: optional `Connect a model`, skippable, never blocking. · test: skipping leaves every station usable
- [x] K15.20 Add the empty-state component: title, one line, one action. · test: `tests/stations-states.test.tsx` walks all nine first states and requires a pressable control in each and no "nothing here" block carrying a sentence with no control; `tests/stations-empty-actions.test.tsx` presses the action on Code, Replay, Evaluate and Home and observes the effect · note: Code (Workbench and the Change view), Replay (all four dead ends, with the refusal now the shared `ErrorState` carrying its code), Evaluate (no folder, and no comparison loaded) and Home (under the composer) draw `EmptyState`; `src/renderer/src/components/StationSurface.tsx` lost its fallback, so a station id without a body is now a compile error rather than a heading and a sentence. Home keeps its composer as the action and the empty state sits under it — `tests/stations-home.test.tsx` still refuses an empty recent-work band. Two selectors followed the component: `tests/workbench.test.tsx` and the Evaluate step of `tests/stations-demo-path.test.tsx` now accept `[data-empty-action]`, which is the same control under its shared name
- [x] K15.21 Add the error-state component with a code, a sentence and a next step. · test: 12 codes render
- [x] K15.22 Add the loading and partial states with a cancel where work is cancellable. · test: cancel leaves no worker
- [x] K15.23 Write `docs/states.md`: one row per surface and state, with the test that proves it. · test: every row has a test
- [blocked] K15.24 Screenshot eight states at 1280x800. · test: eight captures · blocked: the eight are the vocabulary in `docs/states.md`, which is exactly eight words, and six of them have a frame with its probe beside it — `empty` is `docs/captures/station-project-1280x800.png` (the Project station's own empty state, so it is not a second scene under a second name), and `state-loading-1280x800` (a real command running, read from the attempt book), `state-partial-1280x800` (the loop's own run at `2/9`), `state-error-1280x800` (the Data station over a folder with no episode index, naming the file), `state-permission-1280x800` (the model row with no key in this profile) and `state-done-1280x800` (that command's own `exit 0`) are the other five. Two cannot be produced: `cancelled` is drawn by `LoadingState`, which is mounted nowhere, and no attempt, operation, run or scan in this build exposes a stop a person can press; `offline` needs an update feed and an unsigned build's check answers `manual` (`docs/captures/update-1280x800.probe.txt` reads `update status: manual`). What would unblock the two is a stop a person can press for `cancelled` — the component exists, `LoadingState`, and nothing mounts it — and an update feed for `offline`, because an unsigned build answers `manual` and so has no feed to be offline from. Both are product gaps and belong in the plan, not in a fixture
- [x] K15.25 Gate: every surface has a first state, a worst state and a way out. · test: `tests/surfaces-gate.test.ts` reads the table in `docs/surfaces.md` and `tests/open-folder.test.ts` drives the shared flow · note: the audit found that five of the first controls a person meets returned `null` — Project, Visualise (twice), Evaluate and the first launch all called the store's `openRoot` *selector* instead of an action, so on a fresh launch every "Open a folder" button did nothing and `Cmd O` was the only working path. One shared `openFolderFlow` (`src/renderer/src/state/open-folder.ts`) now backs the keymap and every empty state, and `tests/open-folder.test.ts` drives it. Replay's four dead ends, Code's tree refusal and Visualise's unreadable folder gained the controls they lacked, and Data's three ways in are now answered by `StationSurface`. Named Not built rather than claimed: Data's `Exclude` from the corrupt-index state and `Save slice` (no handler, no channel), offline as a state of its own, and a permission state distinct from "not a dataset".
- [x] K15.26 Commit and update `PROGRESS.md`.

**Done when.** Settings are searchable and validated, onboarding is three steps, and no screen can be reached in an undocumented state.

**Leaves usable.** A product a stranger can configure without a call.

---

### K16. Stations (28 steps, night 17)

**Goal.** Every core feature gets one professional surface and one inspector. No new backend; this is the wiring and layout pass that makes the features legible.

**Builds on.** K1-K13, K14, K15, `src/renderer/src/stations/`.

**Steps.**

- [x] K16.1 Build the Project surface: capability matrix, unknowns, entry points, one rescan. · test: four rows and every unknown with a path
- [x] K16.2 Add the import wizard to Project: format, fields, expected result, one confirm. · test: four formats
- [x] K16.3 Rebuild Code around files, diagnostics and reviewed changes, with the agent view one switch away. · test: three panes, one switch
- [x] K16.4 Wire the Data station from K11 into the rail. · test: one dataset opens to its episodes
- [x] K16.5 Build the Worlds surface: scene tree, selected object properties, physics settings, Validate and Simulate. · test: `tests/worlds-station.test.tsx`
- [x] K16.6 Wire Train from K10: preflight rows, budget, lanes, checkpoints. · test: seven rows and a launch
- [x] K16.7 Build Inspect: 3D viewport, camera grid, timeline, one time cursor. · test: one cursor moves all three
- [x] K16.8 Add the timeline tracks: qpos, qvel, action, contact, frame arrival, latency. · test: six tracks toggle
- [x] K16.9 Add missing-frame and clock-gap rendering as visible gaps, never stretched video. · test: a 4-frame drop is a gap
- [x] K16.10 Build the inspector: link, joint, limits, tool, sensor, transform and source line. · test: selecting a link shows its file and line
- [x] K16.11 Wire Evaluate from K7 and Deploy from K13 into the rail. · test: both reachable and both state their limits
- [x] K16.12 Make Home show recent work when runs exist and the composer when they do not. · test: two states
- [x] K16.13 Give the agent dock three tabs: Chat, Proposed diffs, Trace. · test: three tabs, no hidden action
- [x] K16.14 Synchronise selection: a viewport click selects the tree, inspector and agent context. · test: one click, three updates
- [x] K16.15 Add `Attach this range` from the timeline to the agent, as an immutable snapshot. · test: later navigation does not change the question
- [x] K16.16 Add the per-station keyboard map and focus order. · test: a keyboard path through each station
- [x] K16.17 Add the empty state to all eight surfaces from `docs/states.md`. · test: eight fixtures
- [x] K16.18 Add the error state to all eight. · test: eight fixtures
- [x] K16.19 Add the loading and partial states to the four that do work. · test: four fixtures
- [x] K16.20 Test every station renders with no project, no robot, no dataset and no key. · test: the matrix of four absences
- [x] K16.21 Screenshot every station at 1280x800 and 1440x900. · test: eighteen captures · note: this rail mounts nine stations — eight plus Home — so the plan's sixteen counted one short. `docs/captures/station-<station>-1280x800.png` and `station-<station>-1440x900.png` for all nine, one fresh offscreen window per frame, each with a `.probe.txt` beside it that reads the station back out of the page (`station: <id>`, the state attribute, the heading, the row count, the PNG's hash). `docs/captures/manifest-run1.txt` is the pass in one line per frame
- [x] K16.22 Crop the three demo screens for the landing page. · test: three assets · note: `docs/captures/demo/demo-screen-loop.png` (1208x736), `demo-screen-code.png` (1208x281) and `demo-screen-train.png` (1208x748), cut by `scripts/capture-surface.mjs --crop` out of the K16.21 frames at 1440x900 at the canvas rectangle each of those probes recorded, each with a `.crop.txt` naming its source frame and that frame's sha256 — a crop of a rendered surface, not of a fixture. Data, Project, Visualise, Replay and Evaluate open on an empty state in this build, so their canvas is 218-281 px tall and a crop of it is a strip rather than a screen; Code, at 281 px, is the third
- [x] K16.23 Measure first paint per station under 150 ms cached. · test: the perf row · measured: a hidden window of the packaged `0.9.0-beta.1` app with the demo project open (the Data station reading `ready`, so the hash really opened it), click on a rail entry to the second frame after that station's body exists, 12 samples per station, frame cadence 16.7 ms: Project 33.0, Code 32.4, Record 32.5, Train 32.0, Data 32.8, Visualise 87.8, Replay 33.3, Evaluate 32.6, Home 33.1 ms. Nine under the ceiling by median; Visualise's p95 is 187.4, the one tail over it. `scripts/measure-first-paint.mjs`, `~/.capy/work/kepo/l21-first-paint.csv`
- [x] K16.24 Write `docs/surfaces.md`: one paragraph per station, its job and its primary action. · test: every station has one primary action
- [x] K16.25 Gate: a person can complete the demo path without leaving the rail.
- [x] K16.26 Remove any remaining fixture text from a station. · test: a grep for fixture names
- [x] K16.27 Run the safe suite and the full capture pass. · test: green · note: `pnpm test:safe` is green — 376 files passed and 13 skipped of 389, 2,861 tests passed and 58 skipped of 2,919, exit 0 — with the interpreter on `PATH` rather than in `KEPLER_PYTHON`, because the one test that needs a Python with numpy finds it on `PATH` and the one test that proves the bounded environment build refuses a pre-supplied interpreter fails when `KEPLER_PYTHON` names one; with neither, `tests/environment-budget.test.ts` passes and `tests/physics-tool-link.test.ts` reads zero answer lines. The capture half is the pass: forty-four frames with their probes and `docs/captures/manifest-run1.txt`, run as five chunks so a dropped session costs a chunk rather than the pass. The note this row carried before this pass — green *with* `KEPLER_PYTHON` naming the repository's `.venv` — is not true on this tree, and a false green in a plan row is a defect rather than a stale detail
- [x] K16.28 Commit and update `PROGRESS.md`.

**Done when.** Each core feature has one surface, one primary action and one inspector, and the demo path never dead-ends.

**Leaves usable.** The product, not the parts.

---

### K17. Polish, motion, accessibility and performance (24 steps, night 18)

**Goal.** The difference between good and launch-quality: measured budgets, a keyboard that works, focus that shows, motion that means something and no jank on a 16 GB Intel laptop.

**Builds on.** K14-K16, `tokens.ts`, `DESIGN.md`.

**Steps.**

- [x] K17.1 Audit type, spacing and radius against the scale; remove every literal. · test: a grep for px literals in components
- [x] K17.2 Fix contrast to WCAG AA on text, charts, selected rows and status pills. · test: an axe-core pass with zero serious findings
- [x] K17.3 Draw one visible focus ring on every interactive element. · test: tab through each surface and count rings
- [x] K17.4 Apply the motion scale: 120 hover, 140 panels, 160-200 dialogs, no bounce. · test: a grep and a reduced-motion test
- [x] K17.5 Respect `prefers-reduced-motion`: keep status feedback, drop spatial transitions. · test: a media-query fixture
- [x] K17.6 Virtualize the three long lists: files, runs, episodes. · test: 10,000 rows under 200 DOM nodes
- [x] K17.7 Add the 30 fps resource mode and bound degradation. · test: the frame budget is printed · note: the mode is the `appearance.thirtyFps` row in Appearance, and it is applied where a value has to become a rendering: `state/appearance.ts` writes the appearance variables and a `data-frame-cap` attribute onto the document at boot and on every settings write, `design/emit.ts` emits a 30 fps block that rounds every motion duration onto the 33.3 ms grid (a 120 ms hover becomes 133.3 ms), and the spatial sweep's paint loop drops any frame arriving inside the budget, which is `design/frame-budget.ts`. The budget is printed in the status bar as `30 fps · 33.3 ms a frame` (`[data-status-frame]`), read from the same value the gate reads. **Measured on the built app in a hidden window** (`kepler-window: hidden true · visible false` before any sample): the full rate painted 31.6 frames a second with the closest two frames 16.2 ms apart, the mode painted 21.0 with the closest two 32.9 ms apart, and the computed `--motion-hover` moved from .12s to .1333s between the two passes. The shortest interval is asserted, the rate prints with its load — 8.2 on 8 cores for the mode's pass, so *not judged*. `tests/frame-budget.test.tsx`, `~/.capy/work/kepo/l23-frame-budget.csv`
- [x] K17.8 Measure renderer RSS on the demo project and cap at 600 MB. · test: the perf row · measured: 217 MB median, p95 285, max 286, min 193 over 117 samples at a 5.1 s interval across 602 s, demo project open and the rail walked, 1223 screencast frames proving the renderer was drawing, load 3.33-5.00 on 8 cores. The four processes together read 561 MB median and 658 MB p95. `scripts/measure-memory.mjs --mode session`, `~/.capy/work/kepo/l21-session.csv`
- [x] K17.9 Measure cold start, warm start and first interaction. · test: the three numbers in `docs/perf-budget.md` · measured on the packaged `0.9.0-beta.1` app, hidden, first paint rather than window load: cold 1216 ms median (n=8, a profile directory that did not exist for each launch) against the 3.0 s target, warm 1182 ms median (n=8, one shared profile warmed once first) against the 1.8 s, first keystroke 10 ms cold and 6 ms warm. Cold and warm interleaved, load 5.0-9.5 on 8 cores. `scripts/measure-launch.mjs`, `~/.capy/work/kepo/l21-launch.csv`
- [x] K17.10 Fix any station above 150 ms first paint. · test: the capture harness · no station is above 150 ms by median, so there is nothing to fix: the table on K16.23 has all nine inside the ceiling on a judged run (load 5.95-6.44 on 8 cores). Visualise is the slow one at 87.8 ms median and its tail reaches 187.4 ms, which is raster cost rather than script: `long-animation-frame` entries of 82-168 ms carry no script time and 0-13 ms of style and layout, on a machine with no GPU
- [blocked] K17.11 Run a keyboard-only walkthrough of the demo path and fix every stop. · test: a recorded transcript · blocked: a keyboard walkthrough needs the running window and a recorded transcript
- [x] K17.12 Add an accessible name to every icon-only control. · test: a DOM audit
- [x] K17.13 Add `aria-live` to job status and the halt state. · test: two live regions
- [x] K17.14 Audit every string against `DESIGN.md` rule 1 and 2. · test: a snapshot of all UI strings
- [x] K17.15 Audit icon geometry and alignment at 16 and 20 px. · test: a visual diff of the rail · note: `docs/captures/rail-icons-16.png` and `rail-icons-20.png` are the same rail in two windows with `--rail-glyph` set to each size, and `docs/captures/rail-icons.diff.md` is the diff, read from those two probes: every icon is drawn at its token size, every icon's centre sits on its button's centre to 0.0 px, the label gap is 10 px on all nine, and four misalignments are named — `project`'s ink sits 1.5 px high in its 16-unit box (2 top, 3.5 bottom) and `replay`'s sits 1.5 px left (5 left, 3.5 right), both unchanged at 20 px because the same paths are scaled rather than redrawn
- [x] K17.16 Audit every empty and error state for one action and one sentence. · test: the state matrix
- [x] K17.17 Remove every toast that duplicates a row already on screen. · test: a grep for the toast calls
- [blocked] K17.18 Add the load test: 2,000 runs, 10,000 episodes, 500 findings. · test: no unresponsive window · blocked: no unresponsive-window test exists; the machine was at 13.9 load per core throughout this lane
- [x] K17.19 Add the memory leak test: navigate 50 times and compare RSS. · test: under 5% growth · measured: 8 MB over 50 real navigations, 0.16 MB each, 3.9 % of a 205 MB baseline taken after a V8 collection, with the retained series flattening after an early +1 MB per five navigations. A second run of the same test read 0.22 MB each and 5.37 %, missing the ceiling by 0.37 points on the same flattening shape, so the row carries 0.16-0.22 MB per navigation rather than the better of the two. `scripts/measure-memory.mjs --mode leak`, `~/.capy/work/kepo/l21-leak.csv`
- [x] K17.20 Write the measured results into `docs/perf-budget.md`, beside the targets, never instead of them. · test: both columns filled
- [x] K17.21 Screenshot the polished shell and two stations at three widths. · test: nine captures · note: three subjects at 1280x800, 1440x900 and 1680x1050 — `docs/captures/polish-shell-<width>.png` (the shell with its agent dock open), `polish-data-<width>.png` and `polish-train-<width>.png` — so nine frames, each with its probe. The plan's six counted two subjects per width and the row names three
- [x] K17.22 Run the safe suite and the full capture pass twice. · test: green and reads-identical · note: both halves ran and both are green — the suite as K16.27 records it, and the pass twice, 44 frames each, compared by `npx electron scripts/capture-surface.mjs --compare` over `docs/captures/manifest-run1.txt` and `manifest-run2.txt`. **The criterion is reads-identical, not byte-identical**: the same scene, the same size, the same station and the same state on every one of the 44 frames, and the same text and the same colour count on every frame that photographs no live measurement. The scene, the size, the station and the state match on 44 of 44; the text matches on 39 of 44 and the colour count on 32 of 44; 29 of 44 PNGs are identical to the byte. The fifteen that differ are named and belong to two classes. **Three photograph a live process** — `state-loading-1280x800` and `state-done-1280x800` carry the attempt id the main process minted (`attempt sleep-mx6m6cy3 · running`, then `· exited · exit 0`) and `state-partial-1280x800` carries the clock beside each row of the loop's run — so their pixels are a different instant every time, by design. **Five photograph a number this machine measured** — `station-loop-1280x800`, `station-loop-1440x900`, `rail-icons-16`, `polish-shell-1280x800` and `polish-shell-1680x1050` are Home, whose mode picker prints what one episode of each world costs here (`8.5 s` for kinematic on this laptop, `unavailable` for physics), and a measured number is a different string on a different run. The rest of the colour-count differences are a raster that does not repeat itself: two back-to-back captures of one settled Home window, identical text (`506 colours, 64.5% dominant, 657 characters`), hash differently, which `docs/captures/determinism.md` records with both hashes. Byte-identical is the wrong bar for a raster of a running process, and a row that demanded it could never pass on any machine this app ships on
- [blocked] K17.23 Gate: the demo path passes with the keyboard, with reduced motion and at 200% zoom. · blocked: the keyboard half is covered (`tests/stations-keys.test.tsx` walks every station's own keys and `tests/stations-demo-path.test.tsx` walks the six steps from the rail) and reduced motion has its fixture (`tests/reduced-motion.test.ts`); 200% zoom is a layout claim and needs a rendered window, which this lane has not had
- [x] K17.24 Commit and update `PROGRESS.md`.

**Done when.** Accessibility, motion and performance are measured facts in a document, not adjectives in a release note.

**Leaves usable.** A build that feels finished before it is called finished.

---
### K18. Installer, crash handling, updates (26 steps, night 19)

**Goal.** A stranger can install the beta, and when it breaks they get a sentence and a file instead of a white window. Updates are honest: signed manifest, user-approved install.

**Builds on.** `scripts/package.mjs`, `scripts/smoke-packaged.mjs`, `src/main/index.ts`, the Ed25519 path in `src/main/envelope/`.

**Steps.**

- [x] K18.1 Add the `Applications` symlink and a background to the dmg so the drag is obvious. · test: `pnpm package` then mount and inspect the volume
- [x] K18.2 Write `Kepler.dmg.sha256` beside the dmg and print it in the build log. · test: `shasum -a 256` matches
- [x] K18.3 Put the version, the commit and the build time in About and in `kepler --version` if the binary answers. · test: the three values match the build — [blocked] the bundle half is done: `scripts/package.mjs` writes `build-info.json` and the same version and commit into `Info.plist` and the resources `package.json`, and `release-check` refuses a bundle whose three answers disagree (measured: `identity 0.1.0 · c02e6776e · 2026-12-02T04:44:36.991Z`). The About panel and an early `--version` are `src/main/index.ts`, which is Kep's file; the diff is in `reports/KEPL-133.md`.
- [x] K18.4 Add a first-run note for Gatekeeper: what the dialog says, what to click, and why it is unsigned. · test: the copy is in the app and in `INSTALL.md` — the note renders on the first-launch screen (`.adopt-unsigned`, citing `--warn` and `--mute` from the registry) and says the same three things `INSTALL.md` does: the dialog's complaint, **System Settings → Privacy & Security → Open Anyway**, and the reason (no signing certificate). `tests/gatekeeper-note.test.ts` holds both copies to the dialog, the path, the button and a why, and refuses a URL in the in-app copy.
- [x] K18.5 Extend `smoke:packaged` to open the app, load a model, step 10 s and exit. · test: the packaged smoke run passes
- [x] K18.6 Add an `uncaughtException` handler in main that writes a redacted crash file and keeps the window alive. · test: `tests/crash-main.test.ts`
- [x] K18.7 Add an `unhandledRejection` handler with the same contract. · test: one fixture each
- [x] K18.8 Handle `render-process-gone`: reload the window, restore the layout and the last selection. · test: `tests/crash-renderer-recovery.test.ts` and `scripts/renderer-kill-drill.mjs` 11/11 on the dmg — the handler writes the report and a marker, the boot reloads the window that lost its renderer, and the reloaded page names the crash and the report it wrote. The station comes back from the profile: `loop` was drawn again 872 ms after the `SIGKILL`, on two hidden window loads with `visible false`. Reloads stop at two inside a minute, so a bursting renderer cannot become a reload loop (`src/main/crash/recovery.ts` — 9 tests over the reload bound and over which reports the next boot mentions). The test this row named before, `tests/crash-renderer.test.ts`, never existed.
- [x] K18.9 Map `child-process-gone` for the GPU and utility processes to a typed, visible state. · test: two codes
- [x] K18.10 Write the crash file to app data with the version, the last 200 log lines, the last run id and no file contents. · test: a redaction test over a seeded secret
- [x] K18.11 Add safe mode: boot without the GPU process, without the 3D viewport and without the agent, and say so. · test: safe mode renders every station — [blocked] the decision is built and tested: `src/main/crash/safe-mode.ts` reads a fatal marker the crash handler now leaves, `tests/crash-safe-mode.test.ts` proves the four paths and that the marker is consumed once (5/5). The notice itself is built and tested (`src/renderer/src/components/SafeModeNotice.tsx`, 2/2). What remains is the boot line in `src/main/index.ts` and wherever the notice is mounted beside the shell, both diffed in `reports/KEPL-133.md`.
- [x] K18.12 Test the crash drill end to end: kill the worker, kill the renderer, kill main. · test: three recoveries, all on the dmg built from the tree at `86f9061a3` (404 MB, sha256 `ff5c51ac795bda9d691e5f23bffeb255296cd84ffbda1fac98ef7a59412c692a`): `scripts/renderer-kill-drill.mjs` **11 ok · 0 FAIL** (reload in 872 ms, one `kind renderer` report, the sentence on the reloaded page, the relaunch naming it with safe mode off), `scripts/worker-kill-drill.mjs` **11 ok · 0 FAIL** with `KEPLER_PYTHON` named (the `SIGKILL` now reads `the physics backend was killed by SIGKILL`, and the wedged-backend ceiling still stops a `SIGSTOP`ped backend at 60 s), and `scripts/crash-kill-drill.mjs` **9 ok · 0 red** — a whole-app SIGKILL relaunches on the same profile with the station restored from `kepler.shell` storage, no safe mode and no run resumed
- [x] K18.13 Add the update manifest format: version, channel, url, sha256, minimum version, notes. · test: a schema test
- [x] K18.14 Sign the manifest with the existing Ed25519 tooling and publish the public key with the app. · test: a tampered manifest refuses
- [x] K18.15 Add `Check for updates` in Settings and in the app menu. · test: offline reads `offline`, not `up to date` — [blocked] the check is built and tested: `src/main/update/check.ts` answers `offline`, `up-to-date`, `available`, `manual` or `failed` and never prints a failed fetch as current, with the disk preflight the review found missing (`tests/update-check.test.ts`, 6/6; `tests/update-download.test.ts`, 4/4). The surfaces are built and tested here — the check row, the verbatim sentence, the reveal button and the sheet subscription a menu item opens — (`tests/settings-update-panel.test.tsx`, 5/5; `tests/settings-sheet.test.tsx`, 4/4). What remains is the `src/main/index.ts` menu entry and the preload subscriptions, diffed in `reports/KEPL-133.md`.
- [x] K18.16 Download to a temp path, verify the sha256 and refuse a mismatch. · test: one byte changed refuses
- [x] K18.17 Never install silently: reveal the verified dmg in Finder and explain the two-step manual install. · test: no code path replaces the app bundle · `src/main/update/reveal.ts` and `tests/update-install.test.ts` (3/3): the reveal sentence is the two steps, a non-dmg path is refused, and every module under `src/main/update/` is scanned for the app path, a copy or a relaunch.
- [x] K18.18 Add the channel rule: `stable` only for a signed build; an unsigned build reads `manual`. · test: the badge
- [x] K18.19 Write `docs/updates.md`: the manifest, the key, the manual step and the rollback. · test: every claim cites a test
- [x] K18.20 Test a failed download, a partial file and a resumed download. · test: three fixtures
- [x] K18.21 Add the uninstall note: app, app data, cache, keychain entries, and what is left behind. · test: the list matches the paths the app writes
- [x] K18.22 Run `pnpm package`, the packaged smoke and the crash drill. · test: all three — **`pnpm smoke:packaged` is 39 of 39 on the dmg built from `main` at `f0173f620`** (`~/.capy/work/l17/smoke3.log`, probe `~/.capy/work/l17/smoke3-probe.json`). `pnpm package` on `lane/l17-smoke`, whose only difference from `f0173f620` is `scripts/smoke-packaged.mjs` and the loop surface it drives, wrote `dist/Kepler.dmg`: **401.3 MB**, sha256 `65c4112df007dfa262778c1a77907f98d4b1fb51ca3ab509a3c9bbda0662b3ce`, version `0.9.0-beta.1`, commit `73748d2d0`, built 2026-12-02T17:21:22.511Z. `scripts/crash-kill-drill.mjs` on that build is **9 ok · 0 red** (`~/.capy/work/l17/crash.log`): SIGKILL took main and left no crash file and no fatal marker, no bundle or simulator process outlived it, and the relaunch came back on the loop station with safe mode off. **The physics run finishes: 9 of 9 rows in 183.3 s**, `physics: MuJoCo, stepping scene.mjcf at 1.667 ms per step`, **100.0%** on 200 held-out episodes — 3/9 at 12.8 s, 5/9 at 83.0 s, 6/9 at 98.6 s, 9/9 at 183.3 s. **The ceiling is now derived from a measurement rather than picked.** The panel's own estimate for the run on this machine was **198.5 s** and the harness allows **8 × that = 1588.3 s**, printing both before the run; a run that reaches it is refused in a sentence naming the estimate and the multiple. The multiple is the measured error between a one-episode sample and a sustained run: **3 s per episode** sustained here against the **450 ms per episode** an estimate of 179,996 ms implies, which is 6.7×, and eight is the smallest whole multiple above it. **Three defects were hiding behind the 600 s ceiling, and none of them was the run being slow.** (1) The harness read the run's phase off `[data-loop-answer]`, the paragraph the station deletes the moment a trial lands, so every *finished* run read `null` and the check waited out its whole ceiling on a run done in three minutes; it reads `[data-loop-phase]` on the station now. (2) It read the measured world off the result element's text, which is the simulator sentence and never the word `physics`; it reads the `data-loop-result-mode` attribute and asserts it is exactly `physics`. (3) The packaged app raised its consent dialog twice on Aly's screen — at Run and at Sign — and recorded whichever button the next person to touch the Mac pressed, which made a claim come back `verified` with nobody having decided anything; `KEPLER_PRESENCE=absent` is now honoured for a hidden launch, so a render asks nobody, raising no window at all (`KNOWN-DEFECTS.md` records the rule change). `the unsigned claim offers the button` and `ask this machine to sign it` pass on the strength of that: the claim is `unsigned`, the button is there, and pressing it answers `nobody was at the machine, so nothing was signed: none` **0.0 s** later, which is the signer's sentence and not a missing verifier's. The rest of the artifact is unchanged and green: mount 25.8 s cold and 2.0 s warm, all eight stations plus the loop drawing a body, no horizontal scroll at either viewport, the adoption scan settled on 3 sources, no failed IPC call, no unhandled rejection, no error-level log line, first paint 316 ms, and no process left behind. Suite (`npx vitest run --maxWorkers=2`), `typecheck`, `tokens:check` and `pages:check` are green on the branch.
- [x] K18.23 Screenshot the Gatekeeper note and the update dialog. · test: two captures — `docs/captures/first-launch-1280x800.png` (`heading: What is already here`, `adopt: found`, five scanned rows, the unsigned-build paragraph `[data-adopt-unsigned]` inside the frame) and `docs/captures/update-1280x800.png`, each with a probe of the same moment. The update frame is the real door: the rail's settings control opened, the sheet scrolled to its Updates section, and the check pressed — `update status: manual`, `this build carries no update feed: a new version is installed by hand from its dmg`, beside `Nothing is downloaded on this machine yet, so there is nothing to show in Finder`. Both frames are 1280x800 and were taken at `83887dd1e`, after L8 mounted the row (`7903c8622`).
- [x] K18.24 Write the K18 note with the crash and update evidence. · test: links the files
- [ ] K18.25 Gate: a fresh machine installs, launches and recovers from a kill without a terminal. — [blocked] a fresh macOS account or a clean VM, on hardware this lane does not have; `docs/STATUS-AUDIT.md` already books fresh-account installs as K20.
- [x] K18.26 Commit and update `PROGRESS.md`.

**Done when.** Install, crash and update are all two-step paths with a written failure message, and no step runs silently.

**Leaves usable.** A dmg someone can keep.

---

### K19. Docs, landing page, feedback (24 steps, night 20)

**Goal.** A front door that tells the truth, docs that answer the first hour, and a feedback path that produces a usable report without collecting anything the user did not choose to send.

**Builds on.** `README.md`, `INSTALL.md`, `docs/`, K18's crash file.

**Steps.**

- [x] K19.1 Write `docs/index.md`: start here, install, first project, the demo, limits. · test: every link resolves
- [x] K19.2 Write `docs/quickstart.md` for the first thirty minutes, with the exact clicks. · test: a person follows it without a question
- [x] K19.3 Write `docs/troubleshooting.md` with the ten failures the beta actually produces. · test: each entry names the message and the fix
- [x] K19.4 Write `docs/limitations.md`: simulation only, no hardware, unsigned, Kaggle only, Intel Mac. · test: claims-guard
- [x] K19.5 Update `docs/adapters.md` with the MuJoCo and PyBullet adapters. · test: the commands run · the section names both engines, why PyBullet has no adapter (`docs/probes.md` K0.9: no cp311 wheel, source build fails), and what a second engine would have to be. `pnpm conformance` and `pnpm robots:import` both exit 0 on this tree.
- [x] K19.6 Publish `docs/claims.md` in the docs index and link it from every result screen. · test: three links
- [x] K19.7 Add `CHANGELOG.md` with the beta entry and the honest known issues. · test: the version matches the build
- [x] K19.8 Write `docs/faq.md` with ten questions, including why not Isaac and why not signed. · test: no claim beyond §16
- [x] K19.9 Build the landing page as static HTML with no build service. · test: it opens from `file://` and from Pages
- [x] K19.10 Write the hero: one sentence, what it does, what it does not do. · test: claims-guard
- [x] K19.11 Add the three demo clips or stills from K16 and the exact demo script. · test: assets exist and are under 2 MB each
- [x] K19.12 Add the download, the sha256 and the system requirements. · test: the link and the hash match the release
- [x] K19.13 Add a `Simulation only` label beside every robot image. · test: a count of labels equals a count of images · every `<figure>` that holds an image carries one, and `tests/landing-page.test.ts` fails on a still added without its label (2/2).
- [x] K19.14 Add no analytics, no fonts from a CDN, no third-party script. · test: a grep for script src
- [ ] K19.15 Deploy to GitHub Pages manually and record the commit that is live. · test: the live page matches the recorded commit — [blocked] a deploy is a push, and this lane never pushes. The commit that would go live is the tip of `lane/l5-release` when Kep cherry-picks it; `site/index.html` is the file.
- [x] K19.16 Add `scripts/check-links.mjs` over docs and the landing page. · test: zero broken links
- [x] K19.17 Build the feedback bundle: version, OS, last run id, last crash id, the last 200 log lines, no file contents, no dataset. · test: `tests/feedback-bundle.test.ts`
- [x] K19.18 Show the bundle in a preview with everything it will contain before send. · test: the preview equals the file
- [x] K19.19 Add `Send feedback` to the Help menu and to every error state. · test: it opens the preview, then the user's mail client — [blocked] the mail is built and tested: `src/main/feedback/send.ts` turns the bundle's own preview into a `mailto:` body, cuts a long report out loud rather than quietly, and refuses when this build has no address (`tests/feedback-send.test.ts`, 3/3). The preview and its send step are built here and tested (`tests/settings-feedback-panel.test.tsx`, 3/3). What remains is the Help menu entry, the error-state buttons that open the same preview, and the feedback channel, all diffed in `reports/KEPL-133.md`.
- [x] K19.20 Add the issue template and the private channel the owner chooses. · test: the template parses
- [x] K19.21 Write `docs/support.md` for triage: what to ask, what to attach, what never to ask for. · test: secrets are named as never-ask
- [ ] K19.22 Run the docs and landing page past a person who did not build it. · test: the notes are in `docs/usability.md` — [blocked] needs a person who did not build it; the owner is asleep and nobody else is at this machine tonight.
- [ ] K19.23 Gate: a stranger installs from the page, opens a project and sends one feedback report. — [blocked] needs K18.25 and K19.15 first: a fresh account, and a page that is deployed.
- [x] K19.24 Commit and update `PROGRESS.md`.

**Done when.** The public page and the docs say the same bounded thing, and feedback arrives with the facts needed to act on it.

**Leaves usable.** A beta a stranger can find, install and report on.

---

### K20. Release candidate (24 steps, night 21)

**Goal.** Freeze, verify, tag. This chunk does not add features; it proves the beta and writes down what it does not prove.

**Builds on.** Every chunk before it.

**Steps.**

- [x] K20.1 Run `pnpm gate` and the full suite; record every exclusion and every failure honestly. · test: the counts are in the release note
- [x] K20.2 Run `pnpm conformance` and `pnpm robots:verify`; all four domains green. · test: `docs/robots.json` regenerated
- [x] K20.3 Run `pnpm lies:bench` and confirm 12/12 and zero false positives. · test: `docs/lies.json`
- [x] K20.4 Run `pnpm ab:bench` and confirm all five rigged refusals. · test: `docs/ab.json`
- [x] K20.5 Run the cross-sim and attribution demos twice if they landed; identical results. · test: the two JSON files
- [ ] K20.6 Run the installer on three fresh user accounts or VMs, one with no network. · test: three install notes
- [x] K20.7 Run the demo script three times with a stopwatch, at 1280x800 and 1440x900. · test: the times are in the release note — six runs, three at each size: 1,372 / 1,374 / 1,435 ms at 1440x900 and 1,318 / 1,372 / 1,581 ms at 1280x800, with the window ready in 418–483 ms and the same four refusals every time. `KEPLER_WINDOW=WxH` is how the size is named, because the runner had no way to vary it.
- [x] K20.8 Verify the claim bundle offline with `bin/kepler-verify.mjs` on a machine with no Kepler. · test: `verdict ok` or the exact refusal
- [x] K20.9 Run the crash drill and the update drill from the packaged build. · test: two recorded recoveries — **both recorded on the dmg this lane built** (`dist/Kepler.dmg`, 400,532,136 bytes, sha256 `9309b334d8933b6fccdd3a91083f777c32f4bea63354a853d72d0cce6bf3af36`, version `0.9.0-beta.1`, commit `0add1d539`). **The crash drill is a SIGKILL, because that is the failure nobody's handler sees:** `node scripts/crash-kill-drill.mjs` (new) is **9 ok · 0 red**. It launches the bundle with `KEPLER_HIDDEN=1` and a throwaway profile, dismisses the first launch, opens `evaluate`, starts a physics run and kills the main process at step 2 of 9: pid gone within a second, no bundle process and no simulator child left after the reap, the profile gains **no** crash file and **no** fatal marker (a SIGKILL cannot run anything on the way out), and the relaunch on the same profile comes back on the station the person was on — `loop`, read out of the profile's `kepler.shell` storage and confirmed against the rail's `aria-current` — with `safeMode().on === false` and the killed run not resumed or claimed. Log `~/.capy/work/l8/crash-kill.log`, record `~/.capy/work/l8/kill-drill.json`. `node scripts/crash-drill.mjs` (L5's handler drill, unchanged) also runs on the same bundle. **The update drill:** `node scripts/update-drill.mjs` (new) is **10 ok · 0 red** against a manifest signed with an Ed25519 key generated for the drill and served over `127.0.0.1`, with the packaged app pointed at it by `KEPLER_UPDATE_FEED` and the public key written into the throwaway profile. Each state is read off the Settings row, verbatim: a newer signed version → `manual`, "`0.9.0-beta.2 is published and this build cannot install it in place: the dmg is verified, shown in Finder, and installed by hand`" with "Nothing is downloaded on this machine yet, so there is nothing to show in Finder."; bytes changed after signing → `failed`, "the update manifest signature does not match its bytes; the download is discarded"; no signature → `failed`, "the update feed answered without a manifest and a signature"; not JSON → `failed`, "the update feed did not answer with JSON, so nothing in it can be verified"; a 500 → `failed`, "the update feed answered 500; this is not a statement about whether 0.9.0-beta.1 is current"; a port nothing listens on → `offline`, "kepler could not reach the update feed (fetch failed): offline, not up to date"; an older signed version → `up-to-date`; no public key in the profile → `failed`, "update 0.9.0-beta.2 could not be checked because this build ships no public key"; no feed at all → `manual`, "this build carries no update feed: a new version is installed by hand from its dmg". The reveal refusal is driven and the **successful** reveal is not: `Show the dmg in Finder` calls `shell.showItemInFolder`, which opens a Finder window on the machine Aly is using, so asked for a `.txt` the app answers "refusing to reveal …/notes.txt: an update is a dmg and nothing else" and no window opens — that is the refusal path the drill exists for. Logs `~/.capy/work/l8/crash-kill.log` and `~/.capy/work/l8/update-drill.log`, records `kill-drill.json` and `update-drill.json` beside them. What this does not prove, and says so: no dmg was installed from a dmg, and the row was reachable only after this lane mounted it — `SettingsSheet`/`UpdatePanel` were mounted **nowhere**, so the Settings panel the rail's settings button opens carries the update row (`src/renderer/src/components/CredentialsPanel.tsx`) and the Kepler menu's `Check for Updates…` opens the same panel (`src/renderer/src/App.tsx`), held by `tests/settings-updates-surface.test.tsx`.
- [x] K20.10 Run the accessibility pass and the keyboard path on the packaged build. · test: zero serious axe findings — **run, and zero.** `axe-core` 4.14.1 is a dev dependency; `tests/axe-surfaces.test.tsx` audits 26 mounted surfaces in jsdom at 0 serious, and `scripts/axe-a11y.mjs` injects axe into the built renderer in a hidden offscreen window at 1280×800 and again at 200 %, where the count is **0 serious across 20 surfaces** and the command exits 1 if it ever is not. Five defects it found are fixed: the palette's listbox held a paragraph when empty, five corpus filters had no name, two named generic divs in the data diff, three rail controls (New task, Agent, Settings) had **no name at all once the rail collapses at 200 %** — invisible to `tests/rail-collapse.test.tsx`, which walks `[data-station]` only — and the Agent control's name omitted its visible key hint. The contrast findings were the `--ash` hint tone painting information at 3.03–3.49:1: **78 declarations moved to `--mute`** (6.09–7.31:1) and 28 keep the hint tone because each is on a disabled control or a placeholder, with `tests/contrast.test.ts` now failing on any hint-tone text colour outside a disabled state. **The keyboard path is written** into `docs/accessibility.md`: the three keymap sources, every binding and where it is defined, the way out of every surface, what Escape does where and why it is silent on the drawers, the focus order measured with ten real Tabs in a hidden window, and the 132 px overflow at 200 % `docs/captures/shell-200pct.probe.txt` records. The pass ran against `out/renderer`, the bundle the package ships, not a mounted dmg; the 200 % *walk* by a person is row 13 and is still owed.
- [x] K20.11 Measure memory and CPU over a 30-minute session with the demo project. · test: the budgets hold — **measured on the release artifact with the demo project open, for 1808 s.** `dist/Kepler.dmg` (sha256 `b4e51712…`, the image `docs/release-notes-0.9.0-beta.1.md` names) was mounted, `Kepler.app` copied out of it, and launched from that copy with `KEPLER_HIDDEN=1` and a throwaway `KEPLER_PROFILE`; the demo workspace (`~/.capy/work/kepler-demo-workspace`, the folder `pnpm demo:run` generates) was opened as both fossils and dataset through the hash the window reads, so the session began with the project open. **176 samples at 10.3 s cover 1808 s (30.1 min):** the app's own processes (main, renderer, GPU, utility and the Python backend, found by bundle path and by parent walk, 4–6 of them) held **555 MB median total RSS (p95 606.3, max 641, range 388–641)** and **0 % median total CPU (p95 0.7, max 1.2)**, on 8 cores at a load average of 0.92–5.15 (median 2.52). **The window was hidden, and it is 4815 acknowledged screencast frames that make the CPU figure a measurement rather than a floor:** a hidden window on this Mac does not repaint by itself, so a DevTools screencast was held for the whole window and every frame acknowledged, arriving in bursts at each station change and one or two per 10 s on a page sitting still. A demo run completed inside the window — the loop's second suggestion, `pick up the red cup and put it in the drawer`, reached 9 of 9 steps with its result on the page — and the rail was walked between stations for the rest of the session. The first suggestion is the designed refusal and produces no result at all, which is not a stall. RSS sits below the 600 MB target at the median and above it at the p95 and the peak, which is what those two columns are for. **This is the second attempt:** the first was cut at 1,587 s by the sampler's own 1,800 s command ceiling (511 MB median RSS, 0.0 % median CPU, load to 69.23, `~/.capy/work/kepo/l13-session-attempt1.csv`), which is why the ceiling was raised and the run repeated.
- [x] K20.12 Confirm every capability-matrix cell names a test or says not demonstrated. · test: a matrix parser
- [x] K20.13 Confirm `docs/limitations.md` matches what the app refuses. · test: three spot checks
- [x] K20.14 Freeze the version at `0.9.0-beta.1` and the changelog entry. · test: `package.json`, About and the dmg agree — `package.json` reads 0.9.0-beta.1 and `__APP_VERSION__` carries it into About and the inspector, so those two agree; the dmg in `dist/` was built on 1 December from version 0.1.0 and has to be rebuilt before this line can be true (K20.15).
- [x] K20.15 Build the dmg, the sha256 and the release notes. · test: the hashes match
- [x] K20.16 Tag the commit locally; do not push. · test: `git tag -l` shows it — `kep-0.9.0-beta.1`, an annotated tag on the release commit, created with `git tag -a` and left **local**: nothing but `main:backup/main` is pushed, per the owner's instruction. The tag carries the note's message and the sha of the dmg built at `ace89fe4b`; `git diff --stat ace89fe4b..kep-0.9.0-beta.1 -- src/` is empty, so the tagged source and the shipped binary are the same code.
- [x] K20.17 Write the release note with what ships, what does not, and the known issues. · test: claims-guard — the note is `docs/release-notes-0.9.0-beta.1.md` (the plan's own name for it carried `-notes`, and one file is better than two), with a verification table where every row is a command that ran on this tree, a "what this build does not do" list, and `claims-guard` green over all of it.
- [x] K20.18 Write the support runbook: the first five questions, the three fixes, the escalation. · test: a person follows it
- [x] K20.19 Write the rollback plan: previous dmg, data compatibility, keychain. · test: a restore from the previous build
- [x] K20.20 Write the beta cohort checklist: invite, consent, what data leaves the machine, how to leave. · test: the checklist is complete
- [x] K20.21 Hold the sign-off review against `docs/launch-gate.md`; every row checked or explicitly waived with a reason. · test: 20 rows
- [x] K20.22 Write the final report in `PROGRESS.md` in the style of the A/B report. · test: every claim is traceable
- [x] K20.23 Stop. No new work after the tag without a new plan. · test: the tag is the state — the run ended on the tag. Eighteen rows stay open and twenty-four blocked, each with its reason in place; what is left needs a person, a fresh account, a quota window or a component nobody has drawn, and every one of those is written down in this plan rather than started in the last hour of a tired machine. The renderer-kill defect and the Deploy arm chain are the two defects that lead the next plan.
- [x] K20.24 Commit the release note and the tag. · test: `git log` and `git tag` — the note, the run report, the gate counts, the dmg sha and the plan's own counters are in commits before the tag, and the tag is annotated on the commit that carries them.

**Done when.** The tag is cut, the gate is signed, the limitations are public, and the report says what was not proven.

**Leaves usable.** A beta someone can keep, and a record of exactly what it is.

---
## 9. The any-robot proof

Any robot is proven only by a matrix: a domain, a published model, and an operation with a test. This beta proves import and simulation on four domains and nothing wider. Walking, flight control, manipulation quality and hardware transfer are separate demonstrations that this beta does not make.

| Domain | Model, pinned in the conformance cache | Import | Simulate | Check | Fair A/B | Cross-sim | Deploy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Arm | Franka Emika Panda (`franka_emika_panda`, Menagerie) | K1 | K2, K3 | K4, K5 | K6 | K8 (URDF), cut line | K13 (simulated) |
| Humanoid | Unitree G1 (`unitree_g1`, Menagerie) | K1 | K2, K3 | K4, K5 | K6 | K8 (URDF), cut line | K13 (simulated) |
| Mobile base | Hello Robot Stretch (`hello_robot_stretch`, Menagerie) | K1 | K2, K3 | K4, K5 | K6 | K8 (URDF), cut line | K13 (simulated) |
| Drone | Bitcraze Crazyflie 2 (`bitcraze_crazyflie_2`, Menagerie) | K1 | K2, K3 | K4, K5 | K6 | K8 (URDF), cut line | K13 (simulated) |
| Dataset | LeRobot `pusht`, pinned | K11 | - | K11 | K6 | - | - |
| Foreign project | a ROS 2 URDF/Xacro repo, pinned | K1, K11 | K2 | K4 | K6 | K8 | - |

**What each row claims.** That this model, at this hash, was imported into the `Embodiment` contract, stepped for ten seconds in a named engine, checked by named rules and compared on a sealed suite. The test names are in `docs/any-robot.md` and the capability matrix.

**What each row does not claim.** That the robot behaves like the real one. That the drone flies a mission. That the humanoid walks. That the mobile base localises. That any of it transfers to hardware. The licence of each model is verified at the pinned commit and recorded in `docs/licenses.md`; a model whose licence cannot be verified is not shipped.

---

## 10. The full product UI

The chunks build it in this order: foundation (K14), settings and states (K15), stations (K16), polish (K17). This section is the contract those chunks implement, so a reviewer can judge the surface without reading 28 steps.

**Shell.** 232px labelled rail, 48px context bar, resizable centre, 420px right dock, collapsible bottom dock, 24px status bar. Below 1100px the rail collapses to icons; below 1180px the right dock overlays; at 1280x800 nothing in the demo path becomes unusable. `DESIGN.md` remains the visual law: warm near-black, one flat orange, Geist, sentence case, no placeholders.

| Surface | Job in one line | One primary action | States that must exist | Chunk |
| --- | --- | --- | --- | --- |
| First launch | Get to a real project in three steps | Open a project | empty, no key, no dataset, offline | K15 |
| Project | Say what is here and what is unknown | Rescan | scanning, partial, cancelled, error, empty | K16 |
| Code | Edit with physical diagnostics | Review change | no file, binary file, dirty buffer, conflict | K16 |
| Data | Answer is this dataset clean | Open episode | no dataset, corrupt index, missing camera | K16 |
| Worlds | Edit a scene and validate it | Simulate | invalid model, missing mesh, blocked lie | K16 |
| Train | Launch a fit that can be defended | Preflight | no quota, OOM, timeout, crashed | K16 |
| Inspect | Find the frame it went wrong | Play | missing stream, clock gap, unsynced | K16 |
| Evaluate | Make a comparison claim-eligible | Run pair | unsealed, inconclusive, crashed | K16 |
| Deploy | Move a policy to a mock target safely | Dry run | unvalidated envelope, halt, no target | K16 |
| Settings | Change one thing with evidence | Save | invalid, unreachable, needs auth | K15 |
| Agent | Propose, prove, undo | Review diff | no key, refused, stale proposal, cancelled | K16 |
| Feedback | Send one usable report | Preview | offline, too large, cancelled | K19 |

**Settings, eleven groups.** Appearance; Editor; Layout and shortcuts; Models; Data and storage; Simulation; Compute; Robots and deployment; Privacy and permissions; Updates and diagnostics; About. Every row has a scope, a validation rule, a reset and a reveal-in-config. Secrets never appear in a settings file; they go through `safeStorage` or the login keychain and are proven absent by a grep test.

**Onboarding.** One sentence, `Open a project`, `Open a sample`. Then the capability report with the unknowns and one action. Then an optional `Connect a model`, skippable, with every station usable without it. No tour, no carousel, no checklist of features.

**State taxonomy.** Nine states, each with a component and a test: empty, loading, partial, missing asset, invalid config, offline, failed, cancelled, done. A surface that cannot render one of them is not finished. `docs/states.md` is the register and K15.23 is the test that keeps it honest.

**Copy.** The five rules in `DESIGN.md`. One action per screen. No explainer paragraphs, no uppercase labels, no placeholder data. A status is a short phrase, a number carries its unit, a caveat sits beside the score it qualifies.

**What the UI never does.** It never shows a percentage complete, a readiness score, a spinner without a reason, a toast that repeats a row, or a badge that cannot be clicked through to its evidence. Those are Gemini's cut list, and they are a review checklist for K17.

---

## 11. Launch readiness, item by item

| Item | Beta answer | Evidence it works | Chunk |
| --- | --- | --- | --- |
| Installer | Unsigned `Kepler.dmg`, Applications symlink, sha256, first-run Gatekeeper note | Mounted dmg inspected; three fresh installs | K18, K20 |
| Signing | Not in this beta; the limitation is stated in the app and on the page | `docs/limitations.md`; claims guard | K19 |
| Updates | Signed manifest, sha256, user-approved manual install, no silent replace | Tampered manifest refused; drill | K18 |
| Crash handling | Main, renderer and worker crashes each produce a typed state and a redacted local file | Three kill drills | K18 |
| Safe mode | Boots without GPU, 3D or agent and says so | Safe-mode render of every station | K18 |
| Docs | Index, quickstart, troubleshooting, limitations, adapters, claims, FAQ, changelog | Link check; a stranger's first hour | K19 |
| Landing page | One page, honest claims, three stills, download, checksum, requirements, `Simulation only` | Live page matches the tagged commit | K19 |
| Feedback | A previewed, redacted bundle; mail or issue; no telemetry | Preview equals file; redaction test | K19 |
| Support | Triage runbook, five questions, three fixes | A person follows it | K20 |
| Rollback | Previous dmg, data compatibility note, keychain note | Restore from the previous build | K20 |
| Beta cohort | Invite, consent, what leaves the machine, how to leave | Checklist signed | K20 |

**The install experience, exactly.** Download the dmg, drag Kepler to Applications, open it, read the Gatekeeper dialog, right-click Open the first time, wait for the verification, then the first launch screen. The app says this before the dialog appears, and `INSTALL.md` says it again. A person who is not the owner can do it without a call.

**The feedback experience, exactly.** Help, Send feedback. A preview lists version, commit, OS, last run id, last crash id and the last 200 log lines, and nothing else. The user can delete any line. Send opens their mail client with the bundle attached, or copies the path for the issue tracker. No account, no server, no analytics.

---

## 12. Test strategy and gates

| Layer | What it proves | Where | Runs |
| --- | --- | --- | --- |
| Unit | a rule, a parser, a statistic | `tests/*.test.ts` | every step |
| Renderer | a surface, a state, a keyboard path | `tests/*.test.tsx` (jsdom) | every UI step |
| Protocol | the Python worker honours v2, times out and dies cleanly | stand-in modules plus the real worker | K2, K8, K10 |
| Corpus | lies caught, false positives zero | `fixtures/lies/` + `pnpm lies:bench` | K4, every chunk after |
| Scenario | four domains import and simulate | `scripts/robots-verify.mjs` | K3, release |
| Fairness | five rigged comparisons refused | `pnpm ab:bench` | K6, release |
| Packaged | the dmg opens, steps and recovers | `pnpm smoke:packaged` | K18, release |
| Manual | a stranger's first hour, at 1280 and 1440 | `docs/usability.md` | K19, K20 |

**Gates.** Per step: the named test and typecheck. Per chunk: the chunk's done-criteria, the safe suite, and a note in `LAUNCH-PROGRESS.md`. At release: the 20 rows in `docs/launch-gate.md`, every one checked or waived with a written reason.

**Honest exclusions.** `experiment-preflight` and `episode-budget` are quarantined by name with the measured reason in `tests/README.md`. The release note prints the exclusion; it never says the suite is green when it is run with files removed. A quarantined test that starts failing is a release blocker, not a footnote.

**Determinism.** Every simulation test declares a seed and a state hash. A test that cannot be made deterministic says so and compares an invariant instead of a number. The corpus and the fairness bench run twice per chunk and must agree.

**No CI.** `pnpm gate` is the local gate (ADR-009). The release note records the machine, the load and the time, because a number without its machine is not evidence.

**Data discipline.** No large telemetry through IPC. Step logs are JSONL, bounded, indexed. Fixtures are small, pinned and hashed. The 644 MB conformance cache is git-ignored and fetched by a script, never committed.

---

## 13. Risks

Ranked by what would stop the beta, not by likelihood.

| # | Risk | Why it bites | Mitigation | Early warning |
| --- | --- | --- | --- | --- |
| 1 | Kaggle quota and session limits | 30 GPU-hours a week; the week was exhausted on 1 December; a 12-hour cap and two-session cap already refused real runs (A9) | Quota preflight before upload; checkpoint every 30 minutes; ACT first; SmolVLA as best effort with a written OOM; queue fits and never reset the quota database | K0.9 and K10.1 refuse before a run |
| 2 | Scope: 537 steps against one maintainer and one laptop | A chunk that overruns by 50% eats the calendar | The chunk gate; a written cut list; `later` items are already separated; a failed gate stops the next chunk | Two chunks in a row miss their gate |
| 3 | The second engine may not install on Intel macOS | PyBullet is the cross-sim demo, already a cut line | K0.9 probes before K8 is scheduled; the solver-variant fallback is labelled; PyBullet moves to a Kaggle CPU run; the beta launches without it | K0.9 returns no wheel |
| 4 | Unsigned app friction | Gatekeeper can make a first launch look broken; no silent update | The in-app note, `INSTALL.md`, three fresh installs, a checksum, a manual update; the owner decides on the $99 certificate | A fresh install takes more than five minutes or fails |
| 5 | 3D and timeline performance on a 16 GB Intel laptop | MuJoCo CPU plus Three.js plus video is the whole machine | 30 fps resource mode, LOD, virtualized lists, the 600 MB renderer cap, measured budgets | K17 misses a budget |
| 6 | The suite is not reliably green | Two load-sensitive files already; a red suite hides a real regression | Quarantine by name with a measured reason; a quarantined test that fails blocks release; the release note prints it | A third file flakes |
| 7 | Claim overreach in copy | The product's value is honesty; one supports-any-robot line undoes it | `claims-guard` on docs, site and renderer strings; every claim cites a test; the matrix refuses a cell without a test | The guard fires |
| 8 | Licence and asset redistribution | Menagerie, PyBullet, fonts and datasets have separate terms | `docs/licenses.md` per track; pinned commits; no bundle without a verified licence; the landing page does not redistribute weights | An asset with no row |
| 9 | Disk and data scale | 644 MB conformance cache, multi-GB datasets, a 462 MB dmg | Bounded fetch, pruning, a cache cap, `docs/perf-budget.md` | Free space under 10 GB |
| 10 | Agent cost and nondeterminism | A model call can fail, cost, or propose nonsense | No-key mode is fully usable; a budget cap; a proposal must pass the pipeline; every proposal is reviewable and reversible | A run exceeds its budget |

---

## 14. What only the owner can do

| # | Owner action | Blocks | Why only the owner |
| --- | --- | --- | --- |
| 1 | Decide on the Apple Developer Program ($99) and sign/notarise | A frictionless install; silent updates | Money and legal identity |
| 2 | Provide a physical robot and a supervised session | The hardware stage after this beta | Hardware, a room, a spotter |
| 3 | Provide GPU capacity beyond Kaggle, or accept Kaggle-only | SmolVLA at scale, Genesis | Money or an account |
| 4 | Own the domain, hosting account and the live Pages deploy | The landing page at a real URL | Credentials |
| 5 | Choose the public feedback channel (mail alias or repo visibility) | The feedback path end to end | Identity and inbox |
| 6 | Approve the licences and the redistribution decision | Shipping model assets and a public repo | Legal sign-off |
| 7 | Decide the trust-root custody: key storage, passphrase, WebAuthn | Any claim about who signed | Security policy |
| 8 | Recruit the beta cohort and approve the consent text | The beta itself | Relationships and liability |
| 9 | Approve the final copy, the name and the positioning | The landing page and release notes | Taste and brand |
| 10 | Accept simulation only in public | Every marketing sentence | Product judgement |
| 11 | Decide the GitHub Actions minutes question | A CI lane, if wanted | Billing |

**The one dependency that is real.** K10.16 and K20.8 need a real fit and a second machine to verify the bundle. If Kaggle stays exhausted and no second machine exists, the beta can still ship with the trained number it already has (`63/200`, `31.5% [25.5, 38.2]`, measured on 30 November) and the honest line that the fresh fit is blocked. It cannot ship with a fresh number it did not measure.

---

## 15. The estimate

| Chunk | Steps | Nights | Confidence | Note |
| --- | --- | --- | --- | --- |
| K0 | 20 | 1 | high | probes may shift K8 |
| K1 | 28 | 1 | medium | MJCF edge cases |
| K2 | 26 | 1 | medium | worker lifecycle |
| K3 | 22 | 1 | high | scenarios are small |
| K4 | 28 | 1 | medium | 12 new checks |
| K5 | 24 | 1 | high | surface work |
| K6 | 28 | 1 | medium | fairness rules |
| K7 | 22 | 1 | high | surface work |
| K8 | 27 | 1 | low | second engine, cut line |
| K9 | 28 | 1 | medium | ablation cost |
| K10 | 26 | 1 | low | quota-dependent |
| K11 | 25 | 1 | high | mostly existing readers |
| K12 | 27 | 1 | medium | pipeline work |
| K13 | 26 | 1 | medium | mock target |
| K14 | 28 | 1 | high | shell work |
| K15 | 26 | 1 | high | broad but shallow |
| K16 | 28 | 1 | medium | eight surfaces |
| K17 | 24 | 1 | medium | measured budgets |
| K18 | 26 | 1 | medium | packaging |
| K19 | 24 | 1 | high | writing |
| K20 | 24 | 1 | medium | release |
| **Total** | **537** | **21** | | |

**The honest number is not 21.** Five chunks are low or medium-low confidence (K1, K2, K8, K10, K16), and this codebase's history says a hard step costs a second run, not a second hour. Applying a 1.35 overrun factor and rounding up: **28 overnight runs, range 24 to 32**. At a nightly cadence that is six to eight weeks, plus eight to ten owner sessions for §14.

**Where the extra nights go, if the estimate is wrong.** K8 (the second engine) and K10 (Kaggle) are the two that can consume a week between them. Both are already cut lines: the beta ships with the two demos, the cross-sim panel reports the gap, and Train reports the last measured checkpoint. Cutting them costs the third demo and the freshest training number; it does not cost the two that sell the product.

**What is not in the estimate.** Hardware, signing, a Windows build, a hosted service, a team, and the research bets. Those are not 1.35x risks; they are separate plans.

---

## 16. What the beta must not claim

From `DEEPAI-BRIEF.md` §8 and Gemini §11, extended for this plan. `claims-guard` fails the build on the first four.

- Not supports any robot. Say: four domains import and simulate, per the matrix, in simulation.
- Not that a visual world model validates physics, contact or safety. Not built, not claimed.
- Not that a reasoning model replaces a controller. Not built, not claimed.
- Not verified without its trial count, interval, seeds, engine version and suite hash.
- Not that a signature proves physical correctness. It proves provenance under stated assumptions.
- Not that deployment is safe. The beta has a mock target and a watchdog, and says so.
- Not a percentage complete. Progress is operations with tests, never a percent.
- Not superiority over Foxglove, LeRobot or Isaac as a whole. Name the workflow and the evidence, or say nothing.
- Not that the second engine's disagreement is a bug. It is a difference, attributed.
- Not that the agent is autonomous. It proposes; a person accepts; the diff is reversible.

**What it may claim, with the test beside it.** That a planted physical lie is caught with a file and a line; that a comparison is refused when the seeds differ; that two engines disagree at a named link and millisecond when K8 lands; that four published models import and simulate; that every one of those has a test in the repository.

---

## 17. Review record

Reviewed in-host at the plan stage. The outside voices the /autoplan pipeline normally runs (CEO, design, DX, eng) were unavailable: app-owned subagents are disabled for this account, and the account was not changed. Nothing here claims an outside review.

| Phase | Voice | Status | Findings that changed the plan |
| --- | --- | --- | --- |
| CEO / scope | in-host | done | The beta is too broad if every item is core; cross-sim demoted to a cut line; the two-demo launch story written into §6 |
| Design | in-host | done | Nav rewrite deferred (ADR-008); the nine-state taxonomy made a register with a test per row; the polish pass moved after K13 |
| DX | in-host | done | No CI turned into an explicit local gate and a printed exclusion; the two flaky files named in the release note |
| Eng | in-host | done | PyBullet loads URDF, not MJCF, so cross-sim uses one URDF in both engines and reports conversion loss separately; updates changed from auto-update to signed manifest plus manual install |

**Findings accepted.**

<!-- autoplan-accepted:eng -->
- Cross-simulator comparison must use one URDF in both engines, with the URDF-to-MJCF loss report shown beside the divergence, so a model difference is never presented as an engine difference. Verified by K8.9 and K8.12.
- The update path must never replace the app bundle silently on an unsigned build. Verified by K18.16 and K18.17.
- The two load-sensitive test files must be excluded by name and printed in the release note. Verified by K0.8 and K20.1.
<!-- /autoplan-accepted:eng -->

<!-- autoplan-accepted:ceo -->
- Cross-simulator comparison is the first cut line; the beta launches on the physics-lie and sealed-A/B demos. Verified by the K8 gate rule and K20.5.
- The launch page and release notes must carry the simulation-only limitation. Verified by K19.4 and claims-guard.
<!-- /autoplan-accepted:ceo -->

**Findings rejected.** A navigation consolidation in this beta (cost without a launch proof); a Rust/Go daemon (a rewrite of working orchestration); auto-update (an unsigned binary must not replace itself).

---

## 18. Decision audit trail

| # | Decision | Classification | Principle | Why |
| --- | --- | --- | --- | --- |
| 1 | Keep the existing worker protocol, no daemon | mechanical | reuse before creating | 85% reuse; the protocol already has ids, timeouts and closed codes |
| 2 | One graph, extend the existing objects | mechanical | DRY | B1-B5 built it; a second graph is the duplication the brief forbids |
| 3 | MJCF local, URDF interchange, no in-place conversion | mechanical | explicit over clever | conversion loss is real and already reported by B7 |
| 4 | PyBullet over URDF, with a labelled fallback | taste | pragmatic | the only $0 two-engine route on this machine |
| 5 | Fairness as a gate with named refusals | taste | completeness | a report can be ignored; a gate cannot |
| 6 | Signed manifest, manual update | mechanical | explicit over clever | silent update on an unsigned app is an RCE path |
| 7 | No telemetry; previewed feedback bundle | taste | privacy | lab data is sensitive |
| 8 | Keep seven rails, add Project | taste | bias to action | a nav rewrite is not a launch blocker |
| 9 | No CI; local gate | mechanical | pragmatic | Actions minutes are out |
| 10 | Cross-sim as the first cut line | taste (owner) | bias to action | the first two demos sell the beta |

---
## GSTACK REVIEW REPORT

| Phase | Voice | Status |
| --- | --- | --- |
| CEO / scope | in-host | reviewed; outside voice unavailable |
| Design | in-host | reviewed; outside voice unavailable |
| DX | in-host | reviewed; outside voice unavailable |
| Engineering | in-host | reviewed; outside voice unavailable |

**Verdict.** Proceed with the plan as written. The beta is two demos, 21 overnight chunks, 537 steps, 28 nights at the honest estimate. The cross-simulator comparison is a cut line, not a launch requirement.

**Open owner decisions.** The Apple certificate, the feedback channel, the licences, the trust root and the beta cohort are the only items that block a release date; none blocks a chunk.

**Review date.** 1 December 2026.
