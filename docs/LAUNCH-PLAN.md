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
| ADR-004 | The second engine is PyBullet over URDF, probed in K0, and it is a cut line. If the wheel does not install on this Intel Mac, or K8 misses its gate, the panel says `second engine unavailable` and the beta launches on the first two demos. | A same-file, two-engine comparison is the only honest cross-simulator demo at $0 on this machine, but it is not needed to sell the beta. | A pinned Python dependency (zlib licence) and a loss report. | PyBullet stops building, or Genesis becomes cheap. |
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

**If K8 lands, the third demo follows.** The same URDF in PyBullet, the same trajectory, the first link and millisecond where the engines disagree, with the contact difference that caused it. If it does not land, the panel says `second engine unavailable` and the release note says so.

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
- [ ] K2.9 Add optional offscreen render behind a flag, using the mode K0.10 proved. · test: a 320x240 frame is a valid PNG or the call refuses by name
- [x] K2.10 Honour cancellation and timeout by killing the worker group and returning `CANCELLED` or `TIMEOUT`. · test: a 10 s step with a 1 s timeout returns in under 1.2 s
- [x] K2.11 Close the error set: `SIM_BINARY_MISSING`, `MODEL_INVALID`, `PHYSICS_NAN`, `WORKER_CRASHED`, `TIMEOUT`, `CANCELLED`, `UNSUPPORTED`. · test: one fixture per code
- [x] K2.12 Add the TypeScript client `src/main/sim/mujoco.ts` speaking protocol v2. · test: the client against the real worker
- [ ] K2.13 Add a supervisor: at most three restarts, no orphan PID after exit, stderr kept for the crash file. · test: SIGKILL the worker and watch it restart twice then refuse
- [x] K2.14 Implement `SimulatorAdapter` for MuJoCo with truthful capabilities. · test: `probe`, `capabilities`, `health` and one step
- [x] K2.15 Wire the adapter into the embodiment registry so each of the four models resolves to it. · test: four ids, four adapters, no nulls
- [ ] K2.16 Make `SO101_SIMULATOR` real; delete its `SIM_BINARY_MISSING` refusal. · test: the old adapter test now asserts a step
- [ ] K2.17 Write the per-episode step log as JSONL, one line per written frame, bounded at 5 MB. · test: a 10 s run writes 300 lines at 30 Hz
- [ ] K2.18 Measure steps per second for the four models and record it in `docs/perf-budget.md`. · test: the number is within 20% on a second run
- [x] K2.19 Determinism test: two separate worker processes, same seed, same hash. · test: `tests/mujoco-determinism.test.ts`
- [x] K2.20 Crash test: kill -9 mid-run; the UI shows the crash code, the last frame and the log path. · test: `tests/mujoco-crash.test.ts`
- [ ] K2.21 Add a thin surface: a Simulate action in the Workbench that runs 10 s and shows joints, contacts and the hash. · test: `tests/simulate-surface.test.tsx`
- [ ] K2.22 Add the runner to the packaged bundle check so a dmg without `sim/` refuses at launch. · test: `tests/package-sim.test.ts`
- [ ] K2.23 Update `docs/adapters.md` with the MuJoCo adapter as the second worked example. · test: the doc's commands run
- [ ] K2.24 Run typecheck, the targeted suite and the safe suite. · test: green
- [ ] K2.25 Write the K2 gate note with the measured step rates. · test: the note links `docs/baseline.json`
- [ ] K2.26 Gate: a user can load a model, press Simulate and watch ten seconds with no NaN.

**Done when.** The four models load and step; determinism holds across processes; a crash is a sentence, not a hang; the packaged bundle carries the worker.

**Leaves usable.** A real simulation you can start from the window.

---

### K3. Any-robot proof (22 steps, night 4)

**Goal.** Four domains, four published models, four honest scenes, one test script. This is the evidence behind the words arm, humanoid, mobile base and drone, and it is simulation-only by construction.

**Builds on.** K1, K2.

**Steps.**

- [ ] K3.1 Write `docs/any-robot.md` defining one scenario per domain and the predicate each one claims. · test: every scenario names its model, its hash, its duration and its predicate
- [ ] K3.2 Arm scenario: Panda moves a cube 0.15 m to a target within 10 s under position control. · test: predicate passes on the pinned seed
- [ ] K3.3 Humanoid scenario: G1 holds a standing pose for 10 s without falling below 0.6 m pelvis height. · test: predicate passes, and a pushed start fails it
- [ ] K3.4 Mobile scenario: Stretch drives 1.0 m forward and stops within 5 cm. · test: predicate passes; a blocked path fails it
- [ ] K3.5 Drone scenario: Crazyflie hovers within 0.15 m of its start for 10 s. · test: predicate passes; gravity disabled fails it
- [ ] K3.6 Give each scenario a declared seed and a declared initial state hash. · test: two runs print the same hash
- [ ] K3.7 Add `scripts/robots-verify.mjs`: import, check, simulate, print one JSON row per domain. · test: the script writes `docs/robots.json`
- [ ] K3.8 Assert 4/4 models import with zero silent drops. · test: every unsupported feature is named
- [ ] K3.9 Assert 4/4 simulate 10 s with no NaN and no timeout. · test: the run finishes under 90 s total on this laptop
- [ ] K3.10 Assert 4/4 determinism: same hash twice. · test: the script compares
- [ ] K3.11 Assert each predicate passes and each negative twin fails. · test: eight cases
- [ ] K3.12 Bound memory: no run above 1.5 GB RSS. · test: the script samples the peak
- [ ] K3.13 Record whether the offscreen render works per model and fall back to the kinematic view when it does not. · test: the fallback is visible in the result, not silent
- [ ] K3.14 Update the capability matrix: four rows, Simulate demonstrated with the K3 test names. · test: every cell names a test or says not demonstrated
- [ ] K3.15 Add the four rows to the Project rail's capability view. · test: `tests/capability-view.test.tsx`
- [ ] K3.16 Add `docs/robots.json` to the release check so a regression is a release blocker. · test: `pnpm release:check` reads it
- [ ] K3.17 Failure injection: remove one actuator from a copy of the G1 and confirm the scenario refuses by name. · test: `ACTUATOR_MISSING`
- [ ] K3.18 Failure injection: corrupt one mesh path and confirm the import refuses with the path. · test: the refusal names the file
- [ ] K3.19 Record the wall clock per domain and the machine load beside it. · test: the result file carries both
- [ ] K3.20 Write the honest sentence for each domain in `docs/any-robot.md`: what was imported, what was simulated, what was not demonstrated. · test: claims-guard
- [ ] K3.21 Run the gate note and the full safe suite. · test: green
- [ ] K3.22 Gate: the four-domain matrix is green on this machine and every cell cites a test.

**Done when.** Arm, humanoid, mobile base and drone each import and simulate from a published model, with a negative twin proving the predicate can fail.

**Leaves usable.** A capability page that says, per domain and per operation, exactly what works.

---

### K4. Physics lie checks, the engine (28 steps, night 5)

**Goal.** The type checker for physics. Eleven static checks exist; this chunk adds the runtime and import checks, a bug corpus that proves detection, and a false-positive budget.

**Builds on.** `src/shared/invariants/`, `src/main/audit/physics.ts`, K1, K2.

**Steps.**

- [ ] K4.1 Add `src/shared/invariants/runtime.ts` with the runtime finding shape, evidence and threshold policy. · test: a compile sample in `tests/invariants-runtime-types.test.ts`
- [ ] K4.2 Add `GRAVITY_UP_AXIS_INCONSISTENT`: model gravity versus declared up axis. · test: a Y-up model with negative Z gravity fires
- [ ] K4.3 Add `MESH_SCALE_OFF_BY_1000`: bounding box against the unit hint. · test: a millimetre mesh fires with the ratio
- [ ] K4.4 Add `ACTUATOR_SATURATION`: commanded effort at the limit for more than 5% of steps. · test: a 100-step log with 20 saturated steps fires
- [ ] K4.5 Add `CONTACT_PENETRATION_EXCEEDS`: depth above 1 mm in contact. · test: a synthetic log fires at frame 40
- [ ] K4.6 Unify `SOLVER_EJECTION` from `src/main/audit/physics.ts` into the invariant registry. · test: the old test still passes through the new id
- [ ] K4.7 Add `CONTROL_RATE_ABOVE_SENSOR_NYQUIST`: control Hz above half the slowest observation rate. · test: 50 Hz control with a 20 Hz camera fires
- [ ] K4.8 Add `ACTION_UNITS_MISMATCH`: dataset action statistics outside the embodiment limits by 10x. · test: a radian dataset against a degree model fires
- [ ] K4.9 Add `CAMERA_INTRINSICS_OUT_OF_RANGE`: focal length or principal point outside the image. · test: a negative focal length fires
- [ ] K4.10 Add `CAMERA_FRAME_NOT_IN_TF`: an optical frame with no path to the base. · test: a missing frame fires with the two names
- [ ] K4.11 Add `NAN_DIVERGENCE`: any non-finite state in a step log. · test: a planted NaN fires at its frame
- [ ] K4.12 Add `RESET_NONDETERMINISTIC`: two resets differ by more than 1e-6. · test: a reset that leaves a random object position fires
- [ ] K4.13 Add `CLOCK_DOMAIN_UNMAPPED`: a stream whose clock has no mapping to the run clock. · test: a bag with two clocks fires
- [ ] K4.14 Add `DEAD_ACTUATOR`: an actuator declared but never commanded in the data. · test: six channels with one flat fire
- [ ] K4.15 Add `SELF_COLLISION_AT_ZERO`: the model intersects itself at the zero pose. · test: a deliberately overlapping gripper fires
- [ ] K4.16 Add `JOINT_LIMIT_VIOLATED_IN_DATA`: a recorded position outside the model limit by more than 1 degree. · test: one episode fires
- [ ] K4.17 Build `fixtures/lies/`: 12 planted lies across the four models, one per new code. · test: every fixture has the expected code
- [ ] K4.18 Build healthy controls: the same four models with the lies removed. · test: zero findings above `info`
- [ ] K4.19 Add `pnpm lies:bench`: run the corpus and print caught, missed, false positives. · test: the script writes `docs/lies.json`
- [ ] K4.20 Write a positive and a negative test per new check, using the corpus fixtures. · test: 26 tests, all green
- [ ] K4.21 Assert the corpus result: 12/12 caught, 0 false positives, 0 crashes. · test: the release gate reads `docs/lies.json`
- [ ] K4.22 Give every finding a stable id, a severity, a threshold and the evidence keys it used. · test: a schema test over all 23 codes
- [ ] K4.23 Bound the checker: 2 s per model, 10 s per 60 s log, cancellable. · test: a 10-minute log stops at the bound with `BOUND_REACHED`
- [ ] K4.24 Write `docs/lies.md`: the catalogue, what each check cannot see, and the false-positive policy. · test: every code has a row
- [ ] K4.25 Add the checker to the pre-run gate so a simulation with a blocking lie does not start. · test: a blocked model never reaches the worker
- [ ] K4.26 Run the safe suite and the lies bench twice. · test: identical results
- [ ] K4.27 Write the K4 note with the caught and false-positive counts. · test: the numbers match `docs/lies.json`
- [ ] K4.28 Gate: 23 checks, 12/12 corpus, zero false positives on healthy controls.

**Done when.** Every check has a positive and a negative fixture, the corpus is caught end to end, and a healthy model produces nothing above `info`.

**Leaves usable.** A project can be checked before anything runs, and the result is a list of files, lines and reasons.

---

### K5. Physics lie checks, the surface (24 steps, night 6)

**Goal.** A person sees the lie where it lives: in the file, on the joint, in the 3D model, with one action that fixes it and an undo.

**Builds on.** K4, `src/renderer/src/editor/`, `WorkspacePanel.tsx`, the token layer.

**Steps.**

- [ ] K5.1 Add a diagnostics model shared by the panel, the editor and the 3D view. · test: one finding renders in all three from one fixture
- [ ] K5.2 Group the panel by severity and file, with a count per group. · test: `tests/lie-panel.test.tsx`
- [ ] K5.3 Set Monaco markers for every finding with a line. · test: the marker count equals the finding count
- [ ] K5.4 Add a 3D overlay switch: inertia ellipsoids, frame axes, collision meshes, contact points. · test: each toggle changes the scene graph by the expected nodes
- [ ] K5.5 Draw the inertia ellipsoid from the principal moments. · test: a known sphere draws equal axes
- [ ] K5.6 Label the mass and the units beside the selected link, using tabular figures. · test: a 1.2 kg link reads 1.2 kg
- [ ] K5.7 On `UNITS_SUSPECT_DEGREES`, offer `Declare degrees` and write the convention to the overlay, not the repo. · test: the overlay diff and the undo
- [ ] K5.8 On `MESH_SCALE_OFF_BY_1000`, offer `Fix scale` as an overlay entry. · test: the diff, the apply and the undo
- [ ] K5.9 On a runtime finding, open the frame in the timeline at the exact tick. · test: the playhead lands on the frame
- [ ] K5.10 `F8` and `Shift+F8` step between findings in the active file. · test: keyboard test
- [ ] K5.11 Filter by code and by severity, with the filter saved per project. · test: reload keeps the filter
- [ ] K5.12 Empty state: no findings reads `No physical findings`, not a zero. · test: copy test
- [ ] K5.13 Error state: a check that could not run says which input it lacked. · test: a missing step log renders the sentence
- [ ] K5.14 Copy audit against `DESIGN.md` rule 1: labels at two or three words. · test: a snapshot of strings
- [ ] K5.15 Screenshot the panel at 1280x800 and 1440x900. · test: the capture script writes both
- [ ] K5.16 Measure the marker update on a 2,000-finding project under 100 ms. · test: the perf row in `docs/perf-budget.md`
- [ ] K5.17 Add the demo lie to `fixtures/lies/demo-degrees/` with a one-command reset. · test: the demo is repeatable
- [ ] K5.18 Write the 90-second demo script in `docs/demo-lies.md`. · test: a person follows it without a question
- [ ] K5.19 Add `tests/demo-lies.test.ts` driving the same path headlessly. · test: the test is the script
- [ ] K5.20 Update the capability matrix: Check demonstrated for the four models. · test: each cell cites K4 and K5 tests
- [ ] K5.21 Run the safe suite and a manual pass at both widths. · test: green
- [ ] K5.22 Write the K5 note with the before/after screenshots. · test: the note links the captures
- [ ] K5.23 Gate: a person who has never seen the app can find the planted lie and apply the fix unaided.
- [ ] K5.24 Commit and update `PROGRESS.md`.

**Done when.** The lie is visible in three places, the fix is one action with an undo, and the demo runs from a clean folder.

**Leaves usable.** The first two minutes of the sales demo.

---
### K6. Sealed A/B, the engine (28 steps, night 7)

**Goal.** Make a comparison claim-eligible or refuse it. The existing integrity gate checks a result; this chunk makes the comparison itself fair before a run starts.

**Builds on.** `src/main/evaluation/integrity.ts`, `src/shared/{suite,paired,stats}.ts`, `sidecar/src/seq.rs`, K4.

**Steps.**

- [ ] K6.1 Extend `Suite` with world hash, engine version, seed list, initial-state fingerprints and predicate hash. · test: a suite round-trips through JSON without losing a field
- [ ] K6.2 Generate the seed list from a declared range and freeze it at creation. · test: two creations from one range are identical
- [ ] K6.3 Fingerprint every initial state by hashing the reset state vector and the object poses. · test: one moved object changes one fingerprint
- [ ] K6.4 Hash the success predicate source and refuse a suite whose predicate changed after sealing. · test: `PREDICATE_CHANGED`
- [ ] K6.5 Pin the engine name and version into the suite. · test: a MuJoCo 3.4 suite cannot run on 4.0 without a refusal
- [ ] K6.6 Add `src/main/evaluation/fairness.ts` with the five eligibility rules from ADR-005. · test: one fixture per rule
- [ ] K6.7 Close the refusal code set: `SUITE_DIFFERENT`, `SEEDS_DIFFERENT`, `ENGINE_DIFFERENT`, `RIG_DIFFERENT`, `PREDICATE_CHANGED`, `UNSEALED`, `INSUFFICIENT_TRIALS`, `SAME_POLICY`. · test: one fixture per code
- [ ] K6.8 Plan the interleaving: even states run the candidate first, odd the baseline. · test: a 30-state plan alternates 15/15
- [ ] K6.9 Run both arms through the same runner with the same state restored before each. · test: the state hash before each arm matches the fingerprint
- [ ] K6.10 Wire Wilson, Newcombe paired and exact McNemar from the existing modules. · test: a known 63/200 versus 200/200 reproduces −68.5 pp
- [ ] K6.11 Wire the cluster-robust interval over scenes. · test: a nested fixture widens the interval
- [ ] K6.12 Wire the anytime-valid stop from `sidecar/src/seq.rs` and label a stopped run as stopped. · test: a null stream stops at a valid boundary
- [ ] K6.13 Enforce a minimum pair count policy (default 30) and report the count beside the interval. · test: 8 pairs renders `inconclusive`
- [ ] K6.14 Build five rigged fixtures: different seed sets, cherry-picked episodes, changed predicate, unpinned engine, both arms the same checkpoint. · test: each is refused by its own code
- [ ] K6.15 Build the honest twin of each rigged fixture: the same experiment with the difference removed. · test: each is eligible
- [ ] K6.16 Add the claim bundle fields for suite, engine, rig and per-episode vectors. · test: the bundle verifies with `bin/kepler-verify.mjs`
- [ ] K6.17 Make the claim writer refuse an ineligible comparison. · test: no claim row is written
- [ ] K6.18 Stamp the eligible comparison in the evaluation record with the eligibility proof. · test: a later edit flips it to stale
- [ ] K6.19 Test that editing one friction value in the overlay flips a sealed result to stale. · test: `STALE_EMBODIMENT`
- [ ] K6.20 Reproduce a sealed result from its exported bundle on a clean folder. · test: identical interval and p
- [ ] K6.21 Bound the run: 30 states at 10 s each under 12 minutes on this laptop. · test: the perf row
- [ ] K6.22 Add `pnpm ab:bench` over the honest and rigged fixtures. · test: the script writes `docs/ab.json`
- [ ] K6.23 Write `docs/fairness.md`: each rule, each refusal, and what it cannot detect. · test: every code has a row
- [ ] K6.24 Run the safe suite twice. · test: green and identical
- [ ] K6.25 Write the K6 note with the reproduced −68.5 pp and the five refusals. · test: the numbers match `docs/ab.json`
- [ ] K6.26 Gate: the honest comparison is eligible, all five rigged ones are refused by name.
- [ ] K6.27 Update the capability matrix: Evaluate demonstrated on the four models (simulation).
- [ ] K6.28 Commit and update `PROGRESS.md`.

**Done when.** Eligibility is a gate with named refusals, the statistics are the existing proven ones, and an exported bundle reproduces the result elsewhere.

**Leaves usable.** A command and a record that can say why a comparison is not claim-eligible.

---

### K7. Sealed A/B, the surface (22 steps, night 8)

**Goal.** The Compare screen a skeptical engineer believes: the matrix, the interval, the refusal, and a click into the exact paired episode.

**Builds on.** K6, `src/renderer/src/stations/compare/`, the token layer.

**Steps.**

- [ ] K7.1 Lay out Evaluate: suite on the left, verdict strip on top, matrix in the middle, failures below. · test: `tests/evaluate-station.test.tsx`
- [ ] K7.2 Build the suite form from the existing world and dataset, with the seed count and the predicate shown. · test: the created suite has all five identity fields
- [ ] K7.3 Show the preflight: suite, engine, rig, pair count and estimated minutes before the run. · test: a missing engine refuses before the run
- [ ] K7.4 Stream the matrix cell by cell as each pair finishes. · test: a 30-pair fixture reaches 30 cells