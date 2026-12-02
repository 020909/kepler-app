# Beta scope, frozen

Published from §5 of `docs/LAUNCH-PLAN.md` on 1 December 2026, as K0.4 asks. This file is the frozen
answer to "what does the beta ship": every row of §5, its tag, what the beta does with it, and the chunk
that owns it. `tests/launch-docs.test.ts` parses §5 and fails when a row is missing here or a `core` row has
no chunk.

`core` ships in the beta. `later` is designed for and deliberately not built now. `research bet` needs
evidence before it earns code. `never` is refused. A `core` row that slips is cut from the beta with a
written reason in `LAUNCH-PROGRESS.md`; it is not shipped half-built.

| Feature | Tag | What the beta does | Chunk |
| --- | --- | --- | --- |
| URDF import into `Embodiment` with source lines | core | Exists; extend to floating base, mimic and closed-chain reporting | K1 |
| MJCF (XML) import into `Embodiment` | core | K1 | K1 |
| Xacro expansion behind explicit approval | core | Exists via `sim/load.py`; surface it in the import wizard | K1 |
| USD and SDF import | later | Reported as `unknown: needs executable load` or an adapter gap | not in beta |
| MCAP metadata probe; full MCAP read | core (metadata) / later (read) | The beta names the file, its channels and the gap; Foxglove owns playback | K1 |
| LeRobot v3, rosbag2, RLDS/DROID, UMI, ALOHA intake | core | Exists; harden and add stats | K11 |
| MuJoCo local backend, CPU | core | K2 | K2 |
| Deterministic step, snapshot and restore | core | K2 | K2 |
| PyBullet second engine over URDF | core, first cut line | K8; the beta launches without it if the gate misses | K8 |
| Genesis, Isaac Lab/Sim, Gazebo backends | later | Capability entries and refusals only | not in beta |
| GPU/MJX simulation | research bet | No GPU on this machine | not in beta |
| The 11 static invariants | core | Exist; extended and surfaced | K4 |
| 12 runtime and import checks (gravity/up, mesh scale, actuator saturation, penetration, solver ejection, Nyquist, action units, camera intrinsics, camera frame, NaN, reset determinism, clock domain, dead actuator, self-collision, joint limit in data) | core | K4 | K4 |
| 12-case bug corpus with zero false positives on healthy models | core | K4 | K4 |
| Fix-it actions and overlay writes | core | K5 | K5 |
| Learned anomaly detection | research bet | Needs independent labels; not in the beta | not in beta |
| Same URDF replayed in MuJoCo and PyBullet, divergence by link and millisecond | core, first cut line | K8 | K8 |
| Three-or-more engine matrix | later | Needs a GPU or Linux host | not in beta |
| Sealed suite identity, locked states, interleaved arms, sequential stop | core | K6 | K6 |
| Wilson, Newcombe paired, McNemar exact, cluster-robust intervals | core | Exist; wired to the gate | K6 |
| Claim eligibility and unsealed comparisons | core | K6-K7 | K6 |
| Paired real-world evaluation (RoboArena-style) | later | No hardware in scope | not in beta |
| Adaptive boundary seed search | later | Useful, but it must never touch a sealed suite | not in beta |
| First divergence in time, with evidence | core | K9 | K9 |
| Counterfactual ablations and ranked causes | core | K9 | K9 |
| Interactive fork and state edit at the divergence | later | Depends on policy hidden state | not in beta |
| Learned failure classifier | research bet | Needs held-out labels | not in beta |
| Kaggle ACT fine-tune with resume and quota preflight | core | K10 | K10 |
| Kaggle SmolVLA fine-tune, best effort with honest OOM | core | K10 | K10 |
| SSH and Slurm compute adapters | later | Contract and probe only | not in beta |
| Managed cloud | later | Not at $0 | not in beta |
| Code and config proposals as reviewable diffs with atomic write and undo | core | Exists; extend into a gate | K12 |
| Physical diff beside the source diff | core | K12 | K12 |
| Smoke test before accept, sealed A/B after | core | K12 | K12 |
| Autonomous multi-repo refactors | later | Needs the fairness and attribution paths first | not in beta |
| Agent auto-deploy to hardware | never | Rejected by Gemini §8 and brief §8 | not in beta |
| Registry, virtual slices, normalization stats, leakage checks | core | K11 | K11 |
| Dataset publishing and the team corpus | later | Privacy and consent first | not in beta |
| Export, compatibility report, mock controller, safety envelope, watchdogs, dry run | core | K13, labelled simulated deployment | K13 |
| ROS 2 and real hardware deployment | later | Needs a robot, a supervisor, an E-stop | not in beta |
| Fleet monitoring | later | Needs hardware in the field | not in beta |
| Shell, Project rail, context bar, command palette, status bar | core | K14 | K14 |
| Settings (11 groups), onboarding, empty/error/loading states | core | K15 | K15 |
| Station surfaces and the inspector | core | K16 | K16 |
| Polish, motion, accessibility, performance budgets | core | K17 | K17 |
| Navigation consolidation to Project/Data/Worlds/Runs/Machines | later | ADR-008 | not in beta |
| Themes and plugins | later | Not a launch blocker | not in beta |
| Unsigned dmg with Applications link, checksum, first-run note | core | K18 | K18 |
| Crash handling and safe mode | core | K18 | K18 |
| Signed-manifest update check, manual install | core | K18 | K18 |
| Docs, landing page, feedback bundle | core | K19 | K19 |
| Apple signing and notarisation | later | Owner decision: $99 | not in beta |
| Windows and Linux builds | later | Linux matters for robots; not this beta | not in beta |
| Analytics | never | ADR-007 | not in beta |
| Natural-language CAD (CadQuery param edit, design-to-policy sensitivity) | research bet | Gemini §6.1, GPT feature proposal 4 | not in beta |
| World models as scenario generators | research bet | Never a physics badge; GPT §Research, Gemini §6.3 | not in beta |
| Sim-to-real calibration scorecards | research bet | Needs real trials | not in beta |
| Reasoning-policy service (PEAR-shaped) | research bet | Needs a hosted checkpoint | not in beta |
| Self-healing adapters | research bet | Conformance suite and agent patch runner first | not in beta |
| Private team failure memory | later | Privacy and retention design | not in beta |

## Counts

60 rows in §5: 33 ship as `core` (30 plain, 2 first-cut-line, 1 metadata-only), 17 are `later`, 8 are research bets and 2 are refused.

All 33 `core` rows name the chunk that owns them. The rest of each K-chunk is hardening the rows §3 marks as already built, which is why a chunk number here is a destination and not a promise of new code.

## Two placements K0 had to make

- **MCAP metadata probe.** §5 tags the metadata probe `core` and the full read `later`, but no K-chunk step
  names the probe. It is placed under K1 because import is where a metadata read is consumed, and this note
  records that K1's step list must gain a step for it when K1 starts. The gap is named here rather than
  hidden by a chunk number that implies work that does not exist.
- **Split tags.** Rows tagged `core (metadata) / later (read)` and `core, first cut line` are kept in the
  `core` set because the beta ships the first half. The chunk column names the chunk that owns the half the
  beta ships.

## The cut rule

If K8 misses its gate it is not retried in this beta: the panel says `second engine: coming soon`, the release
note names it, and the plan continues at K9 on K6 alone. The same rule applies to SmolVLA inside K10: one
honest OOM and the ACT number carries the beta. No row in this file is silently dropped; a cut is written
here and in `LAUNCH-PROGRESS.md`.
