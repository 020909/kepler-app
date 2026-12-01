# Duplication: integrate, build or ignore

One row per capability in §5 of `docs/LAUNCH-PLAN.md`, in the plan's order and with the plan's wording, so the beta never rebuilds what a shipped tool already does and never claims a gap it has not named. The evidence behind the vendor claims, with links and the date read, is in `docs/landscape-2026-12.md`.

Three decisions, used strictly:

- **integrate** — Kepler calls or reads the shipped tool and does not reimplement it.
- **build** — Kepler implements it, because no shipped tool produces the evidence the beta has to show.
- **ignore** — no work in this beta, for the stated reason. Ignore is not a claim that the capability is worthless; usually it is the plan's `later`, `research bet` or `never` tag.

| Group | Capability | Decision | Reason |
| --- | --- | --- | --- |
| Import | URDF import into `Embodiment` with source lines | build | No shipped tool keeps a file and line for every field; the evidence is the product. |
| Import | MJCF (XML) import into `Embodiment` | build | Static XML only, per brief §4.2; MuJoCo and Isaac load a model executably, which the default path must not do. |
| Import | Xacro expansion behind explicit approval | build | Already exists in `sim/load.py`; the work is surfacing the existing approved path, not new parsing. |
| Import | USD and SDF import | ignore | Isaac Sim already reads USD; the beta reports `unknown: needs executable load` and names the gap instead of writing a second loader. |
| Import | MCAP metadata probe; full MCAP read | build | The probe is Kepler's; playback belongs to Foxglove and is not rebuilt. |
| Import | LeRobot v3, rosbag2, RLDS/DROID, UMI, ALOHA intake | build | Kepler's intake is TypeScript and reads Parquet metadata without running project Python; handing this to LeRobot's library would cross that boundary. |
| Simulation | MuJoCo local backend, CPU | integrate | MuJoCo is the engine; Kepler wraps it in a bounded worker and adds no physics of its own. |
| Simulation | Deterministic step, snapshot and restore | build | The determinism contract and state hashing are Kepler's; the engine supplies only stepping. |
| Simulation | PyBullet second engine over URDF | integrate | A second wheel, used only to disagree with the first; writing our own engine is out of scope at $0. |
| Simulation | Genesis, Isaac Lab/Sim, Gazebo backends | ignore | Later tag; Isaac is GPU-accelerated and this machine has no GPU, so a capability entry and a refusal are the honest output. |
| Simulation | GPU/MJX simulation | ignore | Research bet, and there is no GPU on this machine. |
| Physics lie checks | The 11 static invariants | build | These are the reason the product exists; Foxglove renders a broken model faithfully and Isaac simulates it faithfully. |
| Physics lie checks | 12 runtime and import checks (gravity/up, mesh scale, actuator saturation, penetration, solver ejection, Nyquist, action units, camera intrinsics, camera frame, NaN, reset determinism, clock domain, dead actuator, self-collision, joint limit in data) | build | Checks read Kepler's own typed contract; no vendor exposes equivalent findings with file, joint and fix. |
| Physics lie checks | 12-case bug corpus with zero false positives on healthy models | build | The corpus is the proof the checks are not noise, so it cannot be bought in. |
| Physics lie checks | Fix-it actions and overlay writes | build | Writes go through Kepler's review and undo machinery, per brief §4.4. |
| Physics lie checks | Learned anomaly detection | ignore | Research bet; needs independent labels that do not exist yet, so any score would be invented. |
| Cross-simulator comparison | Same URDF replayed in MuJoCo and PyBullet, divergence by link and millisecond | build | Foxglove comparison mode aligns two recordings on one timeline; it cannot attribute divergence to an engine or a contact. |
| Cross-simulator comparison | Three-or-more engine matrix | ignore | Later tag; needs a GPU or Linux host the beta does not have. |
| Fair A/B evaluation | Sealed suite identity, locked states, interleaved arms, sequential stop | build | No vendor ships a sealed experiment identity; the receipt is the differentiator. |
| Fair A/B evaluation | Wilson, Newcombe paired, McNemar exact, cluster-robust intervals | build | Already implemented in `src/shared/stats.ts`; a Python statistics dependency would add a runtime for four formulas. |
| Fair A/B evaluation | Claim eligibility and unsealed comparisons | build | Refusals are written into Kepler's own claim model, not delegated. |
| Fair A/B evaluation | Paired real-world evaluation (RoboArena-style) | ignore | Later tag; there is no hardware in scope. |
| Fair A/B evaluation | Adaptive boundary seed search | ignore | Later tag, and it must never touch a sealed suite; building it now risks the one guarantee the beta sells. |
| Failure attribution | First divergence in time, with evidence | build | Requires per-step logs Kepler already produces alongside its own receipt. |
| Failure attribution | Counterfactual ablations and ranked causes | build | Sits on the sealed A/B machinery that no vendor provides. |
| Failure attribution | Interactive fork and state edit at the divergence | ignore | Later tag; depends on policy hidden state the beta does not capture. |
| Failure attribution | Learned failure classifier | ignore | Research bet; needs held-out labels. |
| Remote training | Kaggle ACT fine-tune with resume and quota preflight | integrate | ACT training comes from LeRobot; Kepler adds quota preflight, resume bookkeeping and an honest OOM. |
| Remote training | Kaggle SmolVLA fine-tune, best effort with honest OOM | integrate | SmolVLA is LeRobot's policy; reimplementing it here would fork the model. |
| Remote training | SSH and Slurm compute adapters | ignore | Later tag; contract and probe only. |
| Remote training | Managed cloud | ignore | Later tag; the budget is $0. |
| Agent edits | Code and config proposals as reviewable diffs with atomic write and undo | build | Exists in `src/main/code/*`; the beta extends it into a gate. |
| Agent edits | Physical diff beside the source diff | build | Kepler-specific: it needs the embodiment and the checks to say what a diff does to physics. |
| Agent edits | Smoke test before accept, sealed A/B after | build | Both steps reuse Kepler's own gates and suite identity. |
| Agent edits | Autonomous multi-repo refactors | ignore | Later tag; the fairness and attribution paths must land first. |
| Agent edits | Agent auto-deploy to hardware | ignore | Rejected outright by the brief and Gemini §8; the row exists so the refusal is on record. |
| Datasets | Registry, virtual slices, normalization stats, leakage checks | build | Leakage checks need Kepler's experiment identity, which sits outside any dataset format. |
| Datasets | Dataset publishing and the team corpus | ignore | Later tag; privacy and consent design come first. |
| Deployment | Export, compatibility report, mock controller, safety envelope, watchdogs, dry run | build | Labelled simulated deployment; no vendor ships a controller dry run against Kepler's own checks. |
| Deployment | ROS 2 and real hardware deployment | ignore | Later tag; needs a robot, a supervisor and an E-stop. |
| Deployment | Fleet monitoring | ignore | Later tag, and Foxglove Fleet already covers live fleet telemetry and remote access. |
| UI | Shell, Project rail, context bar, command palette, status bar | build | The product surface is the bet; nothing available looks like an IDE for physical AI. |
| UI | Settings (11 groups), onboarding, empty/error/loading states | build | Bound to Kepler's own capability model and refusals. |
| UI | Station surfaces and the inspector | build | The stations are where the evidence is read. |
| UI | Polish, motion, accessibility, performance budgets | build | A budget needs the app's own measured baseline. |
| UI | Navigation consolidation to Project/Data/Worlds/Runs/Machines | ignore | Later tag, ADR-008; the beta keeps the surfaces it can staff. |
| UI | Themes and plugins | ignore | Later tag; not a launch blocker, and Foxglove already has an extension ecosystem to point at. |
| Launch readiness | Unsigned dmg with Applications link, checksum, first-run note | build | Distribution of this app, by this owner. |
| Launch readiness | Crash handling and safe mode | build | Needs the app's own failure modes, not a generic wrapper. |
| Launch readiness | Signed-manifest update check, manual install | build | Update policy is an owner decision the beta must encode. |
| Launch readiness | Docs, landing page, feedback bundle | build | Copy has to match what the app actually does; that text is ours. |
| Launch readiness | Apple signing and notarisation | ignore | Later tag; an owner decision costing $99. |
| Launch readiness | Windows and Linux builds | ignore | Later tag; Linux matters for robots, but not this beta. |
| Launch readiness | Analytics | ignore | Never, ADR-007. |
| Research bets | Natural-language CAD (CadQuery param edit, design-to-policy sensitivity) | ignore | Recorded, not built; needs evidence before it earns code. |
| Research bets | World models as scenario generators | ignore | Recorded, not built; never allowed to become a physics badge. |
| Research bets | Sim-to-real calibration scorecards | ignore | Recorded, not built; needs real trials. |
| Research bets | Reasoning-policy service (PEAR-shaped) | ignore | Recorded, not built; needs a hosted checkpoint. |
| Research bets | Self-healing adapters | ignore | Recorded, not built; the conformance suite and patch runner come first. |
| Research bets | Private team failure memory | ignore | Later tag; privacy and retention design first. |

60 rows: 29 build, 4 integrate, 27 ignore. Every `build` row is a place where the vendor tools leave a gap in evidence, refusals or receipts; every `integrate` row is an engine, a trainer or a file format that would be worse if rewritten here.
