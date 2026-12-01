# Duplication: integrate, build, or ignore

One row per capability in `docs/LAUNCH-PLAN.md` §5, decided on 1 December 2026 as K0.3 asks. `integrate`
means an outside tool or library supplies the operation and Kepler calls it; `build` means the operation is
Kepler's own code because the output has to carry Kepler's provenance, refusals or receipts; `ignore` means
the beta does not do it and says so instead of pretending.

The reason column is the part that matters. Without it a later reader re-argues the decision from memory,
and `tests/launch-docs.test.ts` fails a row that has no decision or no reason. The landscape note
(`docs/landscape-2026-12.md`) is what the `integrate` rows rest on.

| Capability | Decision | Reason |
| --- | --- | --- |
| URDF import into `Embodiment` with source lines | build | The repository already parses URDF with source lines; extending that parser keeps provenance and avoids a converter with its own loss report. |
| MJCF (XML) import into `Embodiment` | build | A second implementation of the same contract would drift from the URDF path; K1 adds MJCF to the existing parser. |
| Xacro expansion behind explicit approval | integrate | Expansion runs the project's own Python toolchain in a supervised subprocess; a second Xacro implementation would disagree with the file it expands. |
| USD and SDF import | ignore | No USD or SDF adapter exists and the beta refuses to guess geometry it cannot inspect; the row stays a reported unknown. |
| MCAP metadata probe; full MCAP read | build | Kepler reads the metadata itself, because a file hash in a report must come from this process; full playback is Foxglove's, per §5. |
| LeRobot v3, rosbag2, RLDS/DROID, UMI, ALOHA intake | build | The format is read by Kepler's own Parquet and MP4 readers so every intake number is traceable to a file, not to a library call. |
| MuJoCo local backend, CPU | integrate | MuJoCo is the pinned physics library, not a thing Kepler rewrites; K2 attaches it behind the existing adapter contract. |
| Deterministic step, snapshot and restore | build | Determinism, snapshot and restore are Kepler's own session semantics and cannot be delegated to a library option. |
| PyBullet second engine over URDF | integrate | PyBullet is the second engine over URDF; the wheel is pinned and probed in K0.9 because ADR-004 makes it a cut line. |
| Genesis, Isaac Lab/Sim, Gazebo backends | ignore | Genesis, Isaac and Gazebo need a GPU or a Linux host this machine does not have; they stay capability entries and refusals. |
| GPU/MJX simulation | ignore | No GPU and no MJX wheel for this platform; the row is a recorded research bet, not backlog. |
| The 11 static invariants | build | The eleven invariants already exist with positive and negative fixtures; K4 extends and surfaces them instead of replacing them. |
| 12 runtime and import checks (gravity/up, mesh scale, actuator saturation, penetration, solver ejection, Nyquist, action units, camera intrinsics, camera frame, NaN, reset determinism, clock domain, dead actuator, self-collision, joint limit in data) | build | These are Kepler's own semantic checks with configurable thresholds; no library reports them with file and line. |
| 12-case bug corpus with zero false positives on healthy models | build | The corpus is a set of fixtures and expectations this project owns; it is the test of the checks, not a dependency. |
| Fix-it actions and overlay writes | build | Overlay writes go through the existing change and undo machinery; a second write path would be a second ledger. |
| Learned anomaly detection | ignore | Learned anomaly detection needs independent labels that do not exist yet; shipping an unlabelled detector would be a guess with a score. |
| Same URDF replayed in MuJoCo and PyBullet, divergence by link and millisecond | build | Both engines are integrated; the divergence report over their traces is Kepler's own and has to name a link and a millisecond. |
| Three-or-more engine matrix | ignore | A three-engine matrix needs a host this machine is not; the beta reports the single second engine or its absence. |
| Sealed suite identity, locked states, interleaved arms, sequential stop | build | Sealing a suite is Kepler's evaluation contract, already started in src/main/evaluation/integrity.ts; no outside tool can refuse a claim. |
| Wilson, Newcombe paired, McNemar exact, cluster-robust intervals | build | The intervals exist in src/shared/stats.ts with tests; the beta wires them to the gate rather than importing a statistics package. |
| Claim eligibility and unsealed comparisons | build | Claim eligibility is a policy over the project graph; it is the product, not a wrapper. |
| Paired real-world evaluation (RoboArena-style) | ignore | No hardware in scope, and a real-world pairing needs a rig and a protocol this beta does not have. |
| Adaptive boundary seed search | ignore | An adaptive search that could touch a sealed suite is a hazard before it is a feature. |
| First divergence in time, with evidence | build | Divergence attribution needs Kepler's own step logs and receipts; the first point of divergence is a join over them. |
| Counterfactual ablations and ranked causes | build | Ablations run through the existing suite and attempt records; nothing to integrate. |
| Interactive fork and state edit at the divergence | ignore | Forking at a divergence depends on policy hidden state the beta does not capture. |
| Learned failure classifier | ignore | A learned classifier needs held-out labels; the row is a research bet with no data behind it yet. |
| Kaggle ACT fine-tune with resume and quota preflight | integrate | Kaggle supplies the compute and the quota; the ACT recipe, checkpointing and resume are Kepler's and stay reviewable. |
| Kaggle SmolVLA fine-tune, best effort with honest OOM | integrate | Same as ACT: Kaggle is the service, SmolVLA is the recipe, and an honest OOM is a result the beta prints. |
| SSH and Slurm compute adapters | ignore | The SSH and Slurm contracts are written but no host exists to test them against this run. |
| Managed cloud | ignore | Not at $0 and not needed to sell the beta. |
| Code and config proposals as reviewable diffs with atomic write and undo | build | The change, diff, accept and undo machinery already exists in src/main/code; K12 adds the gate, not a second editor. |
| Physical diff beside the source diff | build | A physical diff over the project graph is the part no existing tool sells; it has to be built. |
| Smoke test before accept, sealed A/B after | build | The smoke test and sealed A/B reuse the evaluation gate from K6. |
| Autonomous multi-repo refactors | ignore | Autonomous multi-repo refactors need fairness and attribution to be trustworthy first. |
| Agent auto-deploy to hardware | ignore | An agent that deploys to hardware without a human is refused by the brief and by Gemini §8. |
| Registry, virtual slices, normalization stats, leakage checks | build | The registry, slices, stats and leakage checks are joins over the existing dataset readers. |
| Dataset publishing and the team corpus | ignore | Publishing needs consent, privacy and a host; none is in the beta. |
| Export, compatibility report, mock controller, safety envelope, watchdogs, dry run | build | A simulated deployment with a mock controller is Kepler's own safety envelope and cannot be outsourced. |
| ROS 2 and real hardware deployment | ignore | ROS 2 and real hardware need a robot, a supervisor and an E-stop. |
| Fleet monitoring | ignore | Fleet monitoring needs hardware in the field. |
| Shell, Project rail, context bar, command palette, status bar | build | The shell, rail, context bar, palette and status bar are the product's frame and are already partly built. |
| Settings (11 groups), onboarding, empty/error/loading states | build | Settings and every first and worst state are Kepler's own honesty surface. |
| Station surfaces and the inspector | build | Station surfaces reuse the existing seven stations and the design tokens. |
| Polish, motion, accessibility, performance budgets | build | Motion, accessibility and budget work is measured against this machine, not a library default. |
| Navigation consolidation to Project/Data/Worlds/Runs/Machines | ignore | Consolidating the rails is ADR-008's `later`, and a nav rewrite is not a launch blocker. |
| Themes and plugins | ignore | Themes and plugins are not a launch blocker and would add a plugin trust surface. |
| Unsigned dmg with Applications link, checksum, first-run note | build | The unsigned dmg, Applications link, checksum and first-run note are built by scripts/package.mjs, which this project owns. |
| Crash handling and safe mode | build | Crash typing and safe mode depend on the app's own process model. |
| Signed-manifest update check, manual install | build | A signed manifest with a manual install is ADR-006; a silent updater on an unsigned app is a remote-code path. |
| Docs, landing page, feedback bundle | build | Docs, landing page and the feedback bundle are the project's own voice; the claims guard reads them. |
| Apple signing and notarisation | ignore | Apple signing and notarisation cost $99 and are an owner decision. |
| Windows and Linux builds | ignore | Windows and Linux need builds and test machines this beta does not have. |
| Analytics | ignore | ADR-007: no telemetry, ever, in this beta. |
| Natural-language CAD (CadQuery param edit, design-to-policy sensitivity) | ignore | A research bet with no evidence yet; building it would be inventing a claim. |
| World models as scenario generators | ignore | World models as scenario generators are explicitly forbidden a physics badge; the row stays a bet. |
| Sim-to-real calibration scorecards | ignore | Scorecards need real trials, which need hardware. |
| Reasoning-policy service (PEAR-shaped) | ignore | A PEAR-shaped service needs a hosted checkpoint and budget. |
| Self-healing adapters | ignore | Self-healing adapters need the conformance suite and patch runner first. |
| Private team failure memory | ignore | Private team failure memory needs a privacy and retention design. |

## Counts

28 built, 5 integrated, 27 ignored, out of 60 capabilities.

An `ignore` is not a gap: each one names why (no hardware, no GPU, no consent path, a paid service, or a
hazard), so the beta's absence of the capability is a sentence somebody wrote rather than an omission.
