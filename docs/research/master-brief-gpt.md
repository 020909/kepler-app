# Kepler: path to a universal physical AI IDE

Research and implementation audit for Aly Maknojiya, 30 November 2026. The product vision remains unchanged: a daily IDE for physical AI engineers across robot arms, humanoids, drones, vehicles, and other embodied systems. This report is independent of the current UI makeover. No app, training job, or test was run, and no repository file was edited.

## Executive judgment

Kepler has a serious desktop and evidence foundation, but its headline sentence-to-claim experiment is still a *particular SO-101 example*. The difference between that and the universal IDE is a reusable project/robot/policy/simulator interface, external project adoption, large-scale data, real hardware, remote compute, and an agent that improves unfamiliar engineering work. A more beautiful window cannot close those gaps.

Kepler must let an engineer open an existing repository, discover its robot, code, dataset, simulator, policies and machines, then inspect a failure, approve a proposed change, run a controlled comparison and move a validated result toward hardware. The user's project is the center, not a Kepler-generated demo.

## What I checked, and what I did not

I read `README.md`, `package.json`, `KEPLER_CONTEXT.md`, the existing research reports, the older spec audit, the current worktree status, the source inventory, and representative main, renderer, agent, intake, simulation and experiment files. I browsed primary project pages, documentation and research abstracts. I **did not read every line of the hundreds of source files**, reproduce the paper experiments, or compile 30 outside projects. Project links below are candidates with integration tests, not approved vendoring instructions. The worktree has many uncommitted UI edits by another agent; I have not judged its unfinished visual result.

## Code and product audit

| Layer | Evidence in Kepler | Limit and next proof |
| --- | --- | --- |
| App | Electron, React, Monaco, Zustand, seven stations; `src/renderer/src/App.tsx` | Real desktop shell. Test an outside engineer's first hour after UI edits settle. |
| Agent | `src/main/operation/runtime.ts`, `tools.ts`, `src/main/code/*`: tool catalog, limits, cancel, egress gate, transcript, reviewable changes | Significant groundwork. Still must demonstrate repeated autonomous diagnosis and improvement on an unfamiliar repo. |
| English task | `src/main/experiment/parse.ts` hardcodes SO-101 and cup/cube/tray/drawer/table vocabulary and fixed size words | A transparent parser for one example, not general robot task understanding. Preserve explicit assumptions; replace the hardcoded domain. |
| Experiment | `src/main/experiment/index.ts` imports SO-101 geometry from a *renderer* module; invokes bundled scene/generation/training/evaluation components | Main-to-renderer coupling and specific task assumptions should move behind shared typed adapters. |
| Simulator | `src/main/sim/index.ts` locates `rollout.py`, `train.py`, `rig.py`; MuJoCo physics in `sim/` | Working vertical path, not demonstrated Genesis/Isaac/Gazebo interoperability. Each engine needs independent conformance and score provenance. |
| Data | `src/main/intake/*` recognizes LeRobot, ROS bag, MCAP, DROID, UMI, ALOHA; LeRobot writer and Hub client | Format recognition does not establish arbitrary sensor decoding, clock/frame alignment, large remote streaming, or lossless round trip. |
| Evaluation | Context reports sealed test, paired baseline, physics audits, signature and offline verifier; trained 63/200 versus script 200/200 on one physics task | A valuable honest result. Validate initial-state identity, predicate quality, artifact labels, and sim/real agreement before marketing physical truth. |
| Hardware | Rig/recording surfaces partly simulated; context says broad ROS/hardware connectors absent | No proven end-to-end physical robot run. Needs Linux edge runner, limits, stop, logs, approval and rollback. |
| Compute | Kaggle submission and local training fallback | Helpful free development path, unsuitable as the only training infrastructure for professional teams. SSH, Slurm and user-owned clusters needed. |

The older `handoffs/GAP-spec-v3-3.md` counted 44 built, 16 partial and 2 absent out of *its own 62 spec items*, at an older commit. That 71% is **not** Kepler's completion toward a universal IDE. Recheck each row against the current commit before repeating it. Signed provenance proves that bytes and declared methods match a claim; it does not prove simulator fidelity, unbiased tasks, meaningful success rules or valid causal attribution.

## Final product architecture

1. **Project graph.** Open any repo read-only first. Discover code, build/run commands, robot descriptions, sensors and frames, policies, datasets, simulators, compute and deployment targets. Show evidence and unknowns, not guesses.
2. **Typed adapter SDK.** Independent contracts for robot, dataset, simulator, policy, trainer, evaluator, telemetry and deployment. Each declares units, frames, clocks, action frequency, reset behavior, limits, capabilities and versions. Publish a template and conformance suite so outside engineers can add adapters.
3. **Worker boundary.** The laptop hosts the editor and lightweight preview. A versioned, resumable Linux worker runs beside GPUs or robots via SSH/on-prem endpoint; artifacts and logs stream back. This avoids pretending the user's Intel Mac can train or render every model.
4. **One experiment object.** Link source revision, robot/part versions, calibration, dataset, model/checkpoint, world, physics engine, initial states, cost, per-step traces, success predicate, human review and real-robot result. Compare only compatible outcomes and show incompatibilities.
5. **Research agent.** Inspect failure, cite frames and telemetry, state a hypothesis, propose a diff, estimate cost, run a cheap test, then a sealed test, compare to baseline, and stop when evidence conflicts. Human approval gates actuation.
6. **Synchronized UI.** Editor/project tree, switchable 3D scene and multimodal timeline, experiment comparison, and agent plan/diff/evidence in one workspace. A single time cursor ties camera frame, joint values, collision, action, reward and code version. Keep the existing stations as useful views, without siloing the same experiment into seven unrelated records.

**CAD/design:** FreeCAD or CadQuery can power parametric gripper/bracket/camera-mount edits. Kepler's agent should suggest a change, show the exact dimensions, compare reach, collision, mass and cost, and rerun behavior. A mesh generated from a prompt is not yet manufacturable or physically valid. Onshape already has text-to-code-to-CAD and simulation-ready export; Kepler's distinct value is connecting design changes to policy and real-robot outcomes. [FreeCAD](https://github.com/FreeCAD/FreeCAD) · [CadQuery](https://github.com/CadQuery/cadquery) · [Onshape](https://www.onshape.com/en/features/featurescript-mcp)

**World models:** Treat Genie/LingBot-like visual generation as proposals and scenario generators. Demand explicit scale, articulation, contact, mass and calibration before calling a world a physics evaluation. SceneCode and WorldPhy explain why visually plausible output is insufficient. [Genie](https://deepmind.google/models/model-cards/genie-4/) · [SceneCode](https://arxiv.org/abs/2605.19587) · [WorldPhy](https://arxiv.org/abs/2611.34130)

**Chips/GPUs:** Allow electronics and firmware artifacts and profiling inside a robot project, using KiCad/Verilator where applicable. A native chip-design suite or foundry-ready GPU generator is an entirely separate engineering stack; do not advertise it without demonstrable implementation. [KiCad](https://docs.kicad.org/10.0/en/introduction/introduction.html) · [Verilator](https://github.com/verilator/verilator)

## Thirty open-source projects with specific Kepler tests

Priority A = foundational interoperability; B = important extension; C = exploratory. License comments describe known core licenses or flag a required check. **Verify pinned versions, weights, assets and transitive licenses before copying any code into a closed-source app.** Free code does not imply free GPU time.

| # | Project | What to use and prove | Priority / license |
| --- | --- | --- | --- |
| 1 | [FreeCAD](https://github.com/FreeCAD/FreeCAD) | Parametric part suggestion; change one dimension and export it back to simulation | B / LGPL, prefer separate process |
| 2 | [CadQuery](https://github.com/CadQuery/cadquery) | Agent generates editable parametric CAD, not opaque mesh | A / Apache 2.0 |
| 3 | [Blender](https://github.com/blender/blender) | Asset/scene creation, verified scale and articulated export | B / GPL, separate process and review |
| 4 | [OpenUSD](https://github.com/PixarAnimationStudios/OpenUSD) | Versioned scene/robot interchange with joint metadata intact | A / verify pinned terms |
| 5 | [MuJoCo](https://github.com/google-deepmind/mujoco) | Existing local fast simulation behind adapter | A / Apache 2.0 |
| 6 | [Genesis](https://github.com/Genesis-Embodied-AI/genesis-world) | GPU physics; same sealed task against MuJoCo | B / Apache 2.0 |
| 7 | [Isaac Lab](https://github.com/isaac-sim/IsaacLab) | Import external tasks, policies, training and evaluation | A / BSD-3 core; check dependencies |
| 8 | [Isaac Sim](https://github.com/isaac-sim/IsaacSim) | USD scenes, sensors and remote rendering | B / mixed distribution terms, check |
| 9 | [Gazebo Sim](https://github.com/gazebosim/gz-sim) | ROS-native simulation and sensor bridge | A / Apache 2.0 |
| 10 | [Newton](https://github.com/newton-physics/newton) | Emerging physics backend after conformance tests | C / verify |
| 11 | [NVIDIA Warp](https://github.com/NVIDIA/warp) | Optional GPU kernels on remote worker | C / Apache code, CUDA terms distinct |
| 12 | [ROS 2](https://github.com/ros2/ros2) | Linux robot runner and discovery | A / per-package licenses |
| 13 | [ros2_control](https://github.com/ros-controls/ros2_control) | Joint/control boundary and physical limits | A / Apache 2.0 core |
| 14 | [MoveIt 2](https://github.com/moveit/moveit2) | Motion planning and collision baseline | B / BSD-3 core |
| 15 | [Intrinsic Core](https://github.com/intrinsic-ai/intrinsic-core) | Industrial runtime adapter; execute its sample task | B / Apache 2.0 per repo |
| 16 | [CYCLO](https://github.com/ROBOTIS-GIT/cyclo) | Data-to-control interoperability, not a blind fork | B / confirm exact license |
| 17 | [LeRobot](https://github.com/huggingface/lerobot) | Data, policies, robot interfaces and remote inference | A / Apache 2.0 |
| 18 | [MCAP](https://github.com/foxglove/mcap) | Indexed multimodal logs, round-trip all timestamps | A / MIT |
| 19 | [Rerun](https://github.com/rerun-io/rerun) | Prototype 3D + video + timeline visualization | B / check embedding terms |
| 20 | [Foxglove SDK](https://github.com/foxglove/foxglove-sdk) | Log interchange and recording compatibility | B / verify SDK license |
| 21 | [OpenVINO](https://github.com/openvinotoolkit/openvino) | Intel edge inference benchmark | B / Apache 2.0 core |
| 22 | [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Inference parity across desktop and robot | A / check execution providers |
| 23 | [PEAR](https://github.com/mit-han-lab/pear) | Remote reasoning-policy action adapter; compare with scripted control | B / verify code and weights separately |
| 24 | [Diffusion Policy](https://github.com/real-stanford/diffusion_policy) | Chunked-action policy adapter | B / verify |
| 25 | [RoboMimic](https://github.com/ARISE-Initiative/robomimic) | Imitation data/policy benchmark import | B / verify |
| 26 | [Isaac Lab Arena](https://github.com/isaac-sim/IsaacLab-Arena) | Diverse composable external task evaluation | A / verify dependencies |
| 27 | [LIBERO](https://github.com/Lifelong-Robot-Learning/LIBERO) | Independent manipulation benchmark, no Kepler special casing | B / check assets |
| 28 | [RoboCasa](https://github.com/robocasa/robocasa) | Household task generalization | B / check assets |
| 29 | [LingBot-World v2](https://github.com/Robbyant/lingbot-world-v2) | Research visual-world adapter; compare predicted dynamics to physics | C / original repo redirects; verify code/weight terms |
| 30 | [nik-55/world-models](https://github.com/nik-55/world-models) | Research discovery **list**, not software to embed | C / CC0 list |

Intrinsic Core is a real open local runtime, not just a blog post. CYCLO is a real broad framework worth interoperability testing. The supplied LingBot URL points onward to v2. The supplied `world-models` repo is a curated reading list. These corrections matter more than adding four names to a slide. [Intrinsic Core](https://github.com/intrinsic-ai/intrinsic-core) · [CYCLO](https://github.com/ROBOTIS-GIT/cyclo) · [LingBot original](https://github.com/Robbyant/lingbot-world)

## Twenty papers: actionable reading map

This is a review of primary abstracts and existing repo research notes, not a claim to have read and reproduced all PDF appendices. A few November pages were not fully retrievable, so those entries make deliberately modest claims. Foundational older work is included because current models build on it.

| # | Paper | Implication for Kepler |
| --- | --- | --- |
| 1 | [PEAR: Training Reasoning Models in Simulation to Natively Use Real Robots](https://arxiv.org/abs/2611.18562) | Add reasoning-agent policy interface with pose actions; host checkpoint remotely. Published 27B training is not free/local. |
| 2 | [SimuGuard: When the Simulator Fails, Not the Policy](https://arxiv.org/abs/2610.41857) | Audit solver ejection and contact artifacts; relabel only after replay/intervention, not an unchecked heuristic. |
| 3 | [X2Real](https://arxiv.org/abs/2609.27449) | Calibration, varied tasks and separated train/test pipelines. |
| 4 | [RoboDojo](https://arxiv.org/abs/2607.04434) | Shared sim/real policy interface and remote robot evaluation. |
| 5 | [RoboArena](https://arxiv.org/abs/2506.18123) | Pairwise real-world evaluation for tasks with ambiguous absolute success. |
| 6 | [SPECOLA](https://arxiv.org/abs/2610.35730) | Temporal requirements, safety margins and persistence beyond pass/fail. |
| 7 | [Test-state identity](https://arxiv.org/abs/2611.00896) | Fingerprint actual initial states in paired runs; detailed methods need further confirmation. |
| 8 | [RoboColiseum](https://arxiv.org/abs/2611.27042) | Explore calibrated, composable sim and multidimensional scores; verify headline numbers before quoting. |
| 9 | [SR-Platform](https://arxiv.org/abs/2605.14700) | Separate prompt-to-world plan, build, validation and repair. |
| 10 | [SceneCode](https://arxiv.org/abs/2605.19587) | Editable executable scenes and articulated objects over opaque meshes. |
| 11 | [Fewer layers for VLA fine-tuning](https://arxiv.org/abs/2606.20246) | Optional compression preflight, validated per model. |
| 12 | [Regularised RL improves sim-to-real transfer](https://arxiv.org/abs/2610.32855) | Controlled RL/real comparison, no universal transfer promise. |
| 13 | [WorldPhy](https://arxiv.org/abs/2611.34130) | Evaluate physical plausibility of generated robotics video. |
| 14 | [Physics-Grounded Benchmark for Multi-Agent Dynamics](https://arxiv.org/abs/2606.28757) | For vehicles/drones, test motion and collisions, not video realism alone. |
| 15 | [Phantom Success, Silent Failure](https://arxiv.org/abs/2611.25179) | Independently audit success checkers; detailed method retrieval limited. |
| 16 | [V-JEPA 2](https://arxiv.org/abs/2506.09985) | Representation/planning adapter, not automatic safe control. |
| 17 | [Diffusion Policy](https://arxiv.org/abs/2303.04137) | Action chunking and temporal alignment in policy contract. |
| 18 | [ACT: Learning Fine-Grained Bimanual Manipulation](https://arxiv.org/abs/2304.13705) | Low-cost demonstrations and action-chunk baseline. |
| 19 | [Open X-Embodiment](https://arxiv.org/abs/2310.08864) | Preserve embodiment, unit, action and camera meaning in cross-robot data. |
| 20 | [RT-2](https://arxiv.org/abs/2307.15818) | Large VLA as external policy service; evaluate independent of model hype. |

The AlphaXiv paper Aly linked is PEAR. Its reported 60% physical success concerns its tested real dual-arm robot, and its open 27B model required major training compute. The feasible Kepler step is a **policy service adapter** to an available checkpoint, then sealed, same-scene comparisons against script and imitation. Check weight availability and license separately from code. [Paper](https://arxiv.org/abs/2611.18562) · [Code](https://github.com/mit-han-lab/pear)

## Competition and 10x proof

| Competitor | Already has | Kepler must demonstrate |
| --- | --- | --- |
| [NVIDIA Isaac/GR00T](https://developer.nvidia.com/blog/develop-humanoid-robot-policies-end-to-end-with-nvidia-isaac-gr00t/) | Data, training, simulation, evaluation, humanoid deployment | Better cross-stack engineering loop including non-NVIDIA hardware and existing projects. |
| [LeRobot](https://huggingface.co/blog/lerobot/lerobot-release-v070) | Large open data, policies, training, remote inference, robot drivers, browser GUI | Professional code/data/robot diagnosis and experimental decisions while speaking LeRobot natively. |
| [Foxglove](https://docs.foxglove.dev/docs/agents) | Agent, data search, comparison, timelines, curation and automations | From failed timestamp to reviewed code/config change, new run and validated robot handoff. |
| [Onshape](https://www.onshape.com/en/features/featurescript-mcp) | Text-to-parametric CAD and sim-ready flow | Link mechanical edits to behavioral outcomes and data lineage. |
| [Intrinsic Core](https://github.com/intrinsic-ai/intrinsic-core) / [CYCLO](https://github.com/ROBOTIS-GIT/cyclo) | Open robot-control/workflow frameworks | Integrate runtimes, improve the developer's iteration across them. |

The older Kepler context says no competitor does verification and labels. Treat that as **unproven**, especially as Foxglove and new evaluation research advance. The 10x bar needs numbers: time to import a foreign repo; time to identify a true failure cause; engineer hours saved; percentage of changes that improve held-out and real tests; reproducibility by an outsider; weekly retention after 90 days.

## Free-first full-vision sequence

| Stage | Acceptance test | Free route and honest constraint |
| --- | --- | --- |
| 1. Adapter SDK | Three unmodified public projects: arm, humanoid, mobile/drone; each opens and identifies actions, frames, data, policy and run commands | Open repos, shared contract; unsupported fields remain explicit unknowns. |
| 2. Timeline/data | MCAP and LeRobot round-trip image/joints/action with timestamps and units intact | Open libraries, indexed reads; large data still costs disk/network. |
| 3. Worlds/design | URDF/MJCF/USD imported, one parametric part edited, two simulators run it, physics assumptions shown | FreeCAD, CadQuery, MuJoCo/Gazebo; Isaac/Genesis may need GPU. |
| 4. Cross-engine experiments | Same task and policy in two engines; discrepancy recorded rather than averaged away | Local CPU first, borrowed/university/free-tier GPU later, with quotas. |
| 5. Policy families | Script, imitation, VLA, reasoning-agent and RL register without modifying core app | LeRobot, RoboMimic, PEAR adapter; large models require external compute. |
| 6. Hardware | Linux runner observes, dry-runs, then acts with human approval, limits, stop and logs; sim/real outcomes linked | ROS 2/ros2_control/Intrinsic/CYCLO; actual hardware and expert time cannot be free. |
| 7. Research agent | On unseen projects, it diagnoses, proposes change, tests, reports paired outcome and uncertainty | Existing Kepler tools plus adapters; capable model inference has a cost unless user-supplied. |
| 8. Team product | Permissions, on-prem option, shared experiment lineage, supportable install | Open components lower cash cost, not maintenance labor. |

This is dependency order, **not a narrower user or product vision**. UI refinement can continue now. Every stage must leave behind a reusable adapter or contract rather than another staged demo.

## Moat, launch and financing

An everlasting monopoly cannot be promised. A plausible durable defense is an open adapter ecosystem plus private team history tying design, code, data, policy, simulator, experiment and real outcome together. A failure dataset becomes proprietary model advantage **only if** its labels are checked against ground truth, diverse across embodiments, legally reusable with user consent, and improve an outside benchmark. A signature alone is provenance, not physical correctness.

The public launch proof: import three unfamiliar, distinct robot projects live; show one genuine failed run in each; trace the first divergence through video/sensors/actions/code; approve an agent patch; rerun; publish gains *and losses*, setup times and an independently checkable result. That is what could get engineers sharing it. A billion-dollar trajectory additionally requires repeated use, paid teams and expansion, none of which follows from a feature count.

## Direct next steps for the current build

1. Freeze SO-101 as the sample adapter. Extract its robot geometry and action/observation contract from the renderer-to-main dependency into shared typed interfaces.
2. Ship a plugin skeleton and conformance test for an external policy, simulator and dataset; include clocks, frames, units, reset and success semantics.
3. Implement read-only project discovery and a report of what the app knows and cannot infer before writing to a user's repo.
4. Pilot an untouched Isaac Lab project and a ROS/Gazebo project beside the current MuJoCo control, logging every manual workaround.
5. Compare the failure triage UX against Foxglove's real agent and compare mode, not against an imagined empty competitor.
6. After the other agent finishes the UI makeover, run a cold-start usability study with an engineer who did not build Kepler.

## Confidence boundaries

This report does not certify the live app, clear redistribution licenses, assert that every paper was read in full, or establish third-party adoption. Some newest paper pages were abstract-only. Verify exact package/asset/weight licenses and repeat key benchmarks before shipping claims. Existing Kepler research contains valuable hypotheses and some older gaps may already have closed; the current source and a fresh run should settle each one.

# December 1 expansion and execution brief for DeepAI

## Read this first

The preceding research provides context. This expansion corrects overstatements and specifies the implementation direction. Kepler remains a universal physical AI IDE for engineers working on arms, humanoids, mobile robots, vehicles, drones and other embodied systems. Build the shared workspace so each domain can add its own capabilities. Implementation order follows dependencies and the available machine budget.

This is a research deliverable. Repository product files were left untouched. The app, training jobs and tests were not executed during this review. Inspection covered the source inventory and selected architecture, UI, data, agent and experiment files, existing reports, and three saved screenshots. It does not constitute a line by line review of all 954 tracked files. Screenshot age varies and the UI is undergoing active work. Verify each finding against the current checkout before changing it.

The inspected checkout was `1cb1b0d2`, 32 commits ahead of its local origin tracking reference. That tracking reference does not establish the live GitHub state. Resolve current branch and worktree state before implementation, preserve other agents' work, and record the revision used for your plan.

Use the existing local `DEEPAI-BRIEF.md`, `DESIGN.md`, `KEPLER_CONTEXT.md`, `KNOWN-DEFECTS.md`, `RESEARCH-FINDINGS-ROUND-2.md`, `README.md`, source and tests. The existing brief scopes its first milestone to generalization and discovery and freezes UI. The owner has now explicitly requested a broader plan including UI, UX and motion. Coordinate UI ownership with the agent already redesigning it. A reviewable design specification can proceed while that work continues.

## Corrections that affect the product

1. The existing research says that essentially all robotics numbers are unreliable. That is an unsupported generalization. Build checks for specific errors and measure their detection accuracy.
2. It claims unique failure labels arise automatically because Kepler controls simulation. Observed failure and causal explanation are different outputs. Produce candidate causes, controlled interventions and explicit uncertainty. Learned classifiers need independent labels and held out evaluation.
3. Changing simulator cannot be estimated as adding five JSON commands in one day. Contact, actuation, sensors, resets, assets, action timing, rendering, constraints and version behavior require backend specific work and conformance tests.
4. Signing a result establishes provenance under stated assumptions. Physical validity additionally depends on sensors, calibration, task definition, environment and experimental procedure.
5. A universal embodiment object needs floating bases, closed chains, mimic joints, transmissions, multiple tools, composite robots, passive joints, deformables and actuator dynamics. The existing fixed joint list and single tool contract will not cover the stated audience.
6. A coordinate convention cannot safely describe the entire project with one up axis and quaternion ordering. Preserve conventions per source and per stream, plus explicit transforms and a canonical internal representation.
7. `mass <= 0` is not universally invalid. World frames, fixed links and abstract model frames need context. A freely moving dynamic rigid body requires appropriate positive mass and inertia. Fixed joint values and continuous joints also need appropriate validation.
8. Angles above 2π can be valid. Degree suspicion should be a warning with evidence and a way to declare units. Bounds and units require semantics, not thresholds alone.
9. Thirty paired trials is a configurable policy, not a universal statistical validity threshold. Show sample count, uncertainty, dependence, test assumptions and stopping procedure. Cluster correlated episodes appropriately.
10. One frame of stream skew is also a policy default. Separate acquisition time, arrival time, clock mapping, exposure interval and action issue/application time. Show uncertainty and missing synchronization metadata.
11. Discovery must avoid executing project code. Xacro expansion, custom Python configs, simulator plugins and model loading can execute code or load native libraries. Distinguish static inspection from a user approved executable load in an isolated worker.
12. Read only discovery and writing `.kepler/workspace.json` are different operations. Prefer a user data cache keyed by project identity by default. Make project sidecars explicit. For conformance, compare original files excluding declared sidecars, or write sidecars outside the original tree.
13. The old prohibition on editing any project file conflicts with an IDE agent's purpose. Discovery stays read only. A proposed code or CAD change uses explicit review, version control, atomic writes and undo through the existing change machinery.
14. Separate processes help isolate dependencies and failures. License compliance still depends on actual terms and distribution. Source licenses, model weights, robot meshes, datasets and runtime dependencies require separate records.
15. Free tools still consume storage, compute, integration effort and maintenance. A free desktop path should work without an account. Optional remote machines and paid models should remain connectable through clear capabilities and budgets.

## The first principles product model

An engineer repeatedly asks what exists, what changed, what happened, why it happened, what to try and whether the change helped. Each question spans files, geometry, time, machine state and measured outcomes. Kepler should carry that context across surfaces.

Use a project graph with typed references to source files, robots, tools, sensors, frames, datasets, worlds, policies, environments, jobs, deployments and runs. Every run captures the exact versions of its inputs. A selected object or time interval carries the same identity into code, viewport, timeline, plots and agent context. Extend existing identity, iteration, selection and ledger modules before adding a second graph implementation.

Capabilities should be negotiated. An adapter can support viewing a robot while lacking simulation, or policy inference while lacking training. Show supported operations, required environment, resource estimate and reasons for unavailable operations. Avoid treating a guessed confidence score as calibrated probability.

Universal support should be demonstrated with a matrix across domains and operations. A humanoid model opening successfully establishes import support. Walking, contact validation, training and deployment need separate demonstrations.

## Recommended full stack

Keep Electron, React, TypeScript, Monaco, Dockview, Three.js, Zustand, SQLite, Python and the existing statistics sidecar. They already appear in the repository. Replacing the shell would spend scarce effort on a migration with no demonstrated user benefit.

| Layer | Implementation direction | Required engineering detail |
| --- | --- | --- |
| Shell | Electron main supervising renderer and workers | Context isolation, sandboxing where supported, typed preload API, validated IPC payloads and sender checks |
| UI | React with existing design tokens and kit | Clear view state, keyboard focus, accessible controls, virtualized lists, error boundaries |
| Editor | Monaco and existing code change review | Symbols, diagnostics, search, definition/reference support and optional language server workers |
| Layout | Existing Dockview for engineering surfaces | Persist layouts per project, restore tabs, reset layout, handle missing panels after upgrades |
| 3D | Existing Three.js renderer | Selection IDs, units, frame overlays, clipping, pick acceleration, explicit mesh budgets and disposal |
| Visualization | Benchmark embedded Rerun against native panels | Choose based on seek latency, memory, embedding APIs and selection synchronization |
| State | Existing Zustand stores and shared selection | Separate project state, view state and live transport state, preserve subscriptions at useful granularity |
| Metadata | Existing SQLite and ledgers | Schema migrations, transaction boundaries, crash recovery, stable IDs and invalidation rules |
| Media | Original logs and indexed video on disk or remote store | Metadata first, range reads, bounded caches, keyframe seeking and cancellation |
| Worker | Existing Python subprocess protocol, extended with versioning | Request IDs, progress, error codes, timeouts, cancellation, resource limits and restart handling |
| Runtime | Reuse existing operation tools and review flow | Context snapshots, evidence references, dry runs, explicit effects and bounded retries |
| Remote | SSH first, with Slurm integration as capability | Reconnect, remote job identity, log offsets, cancel acknowledgement, resume and artifact hashes |
| Robot runtime | External robot or ROS runtime | Watchdogs and control limits run near hardware, with operator approval and status feedback |
| Cloud | Optional service layer after local workflows work | Auth, organization access, artifact sharing and billing only as needed by actual workflows |

Do not send high frequency raw images or telemetry through ordinary JSON IPC. Use indexed files and bounded batches or a streaming transport suited to the worker. Electron main should supervise file I/O and processes without performing large synchronous scans. Workers should report backpressure and dropped samples.

Treat plugin manifests, model checkpoints and imported repositories as untrusted inputs. Use safe serialization and avoid arbitrary pickle loading for inspection. Redact secrets from agent context and diagnostic exports. These are direct requirements for an IDE opening external robotics projects.

## The UI direction

The current warm dark palette, Geist typography, orange accent and sentence case are coherent foundations. Product quality now depends on hierarchy, object continuity, density, responsiveness and completed states.

The `home-claude.png` saved screen gives the entire central space to a learning prompt. This hides other entry paths such as opening a project, inspecting a log, editing a robot or connecting a machine. `agent-docked.png` repeats missing model information across several controls while offering little workspace context. `loop-result.png` is from an older visual style and gives a large 99% score priority over the kinematic test scope and uncertainty about physical transfer. Treat these as concrete review cases, then capture the current equivalent screens before implementation.

### Main shell and navigation

Use a stable left navigation with Project, Data, Worlds, Runs and Machines. Keep Code as a readily accessible workspace surface and retain existing station links through commands or migration during transition. These are proposed labels to test, not an instruction to rename every module.

At the top of the sidebar show project name and branch or revision context. A project switcher opens recent projects. A single New action offers task, world, experiment and recording based on available capabilities. Recent runs appear beneath project objects. Put Connections and Settings near the bottom. Support collapse to labeled tooltips and keyboard navigation.

The top bar shows breadcrumb, selected run and Local/Remote/Hardware target. The target remains visible beside Run. Search opens files, symbols, objects, runs and commands. The bottom status area gives job health, connection state and active background tasks, with details on demand.

Center panels support code, 3D, data tables and comparison views. The right dock switches between Inspector and Agent and can collapse. A bottom dock holds synchronized timeline, plots, terminal and job logs. All panel sizes and scroll positions survive normal navigation. Provide sensible presets for Code, Inspect, Design and Experiments. Presets rearrange shared views and preserve object selection.

At 1280×800, automatically collapse secondary panels before the central editor or viewport becomes unusable. Keep user resizing predictable and provide Reset layout.

### Screen and control specification

| Surface | Information to prioritize | Primary actions and behavior |
| --- | --- | --- |
| First launch | Open project and recent projects | Open folder, Open log, Connect machine, optional explicit sample project |
| Project discovery | Found robots, data, environments and unresolved items | Review findings, Locate missing asset, Set entry point, Re-scan |
| Code | Files, diagnostics and reviewed changes | Edit, Run selection where supported, Explain diagnostic, Review diff |
| Robot inspector | Links, joints, tools, sensors and transforms | Select joint, Show limits, Frame axes, Collision geometry, Inspect source |
| World editor | Scene tree and selected object's properties | Add asset, Transform, Snap, Duplicate, Undo, Validate, Simulate |
| Data browser | Schema, episode list, coverage and quality flags | Filter, Open episode, Inspect sync, Slice, Export manifest |
| Replay | Video, 3D, telemetry and time cursor | Play, Frame step, Seek event, Set range, Bookmark, Ask agent about range |
| Training | Config diff, environment, budget and target | Preflight, Start, Pause only if supported, Cancel, Resume from checkpoint |
| Runs | Running state, outcomes and comparable inputs | Filter, Compare, Open logs, Resume, Archive |
| Comparison | Aligned frames, baseline, candidate and uncertainty | Link cameras, Inspect first divergence, View changed inputs, Export evidence |
| Agent | Selected context, proposed plan and current action | Attach object/range, Review diff, Approve action, Stop, Retry from checkpoint |
| Connections | Available and connected tools | Connect, Test connection, Manage permissions, Reconnect, Disconnect |
| Machines | Resource capabilities and active jobs | Add SSH target, Test environment, Select runner, Inspect queue |
| Deployment | Artifact, robot target and runtime health | Validate inputs, Request operator approval, Deploy, Roll back |
| Settings | Searchable groups with scope | Reset individual preference, Reveal config, Validate connection |

Settings groups should cover Appearance, Editor, Layout and shortcuts, Models, Data and storage, Simulation, Compute, Robots and deployment, Privacy and permissions, Plugins, Updates and Diagnostics. Show user and project scope. Model configuration includes provider, endpoint, credentials, model ID, tool/vision support, timeout and budget. Capability tests should show evidence and failures clearly.

### Detailed interaction rules

Every control needs idle, hover, focus, active, disabled with reason, pending, success, failure and cancellation behavior where relevant. Pending operations must survive switching panels. Prevent duplicate job submissions with stable request identity. Cancel should report requested and acknowledged states separately. A dropped remote connection should preserve the job record and offer reconnect.

A short label should carry the action. Supporting detail belongs near the decision it affects. Pure tooltip explanations are insufficient for critical errors and inaccessible through touch. Prefer a compact visible reason or expandable detail. Include units in numeric fields, distinguish display and physical units, and preview destructive configuration changes.

A viewport click selects the same link in the tree and inspector. A telemetry anomaly selects its corresponding interval in video. A diagnostic opens the source and affected geometry. Ask agent attaches an explicit immutable context snapshot so subsequent navigation cannot silently change the question.

Use a synchronized time cursor with declared clock mapping and alignment confidence. Never visually imply accurate synchronization when it is unknown. Show source time and run-relative time when useful. Missing frames and disconnected intervals remain visible gaps.

### Motion and visual polish

Use existing motion tokens first. CSS is sufficient for hover, focus and simple panel transitions. Add a motion dependency only for a concrete interaction the current stack cannot express cleanly.

Proposed timings are design targets to test. Hover and press feedback should begin immediately with 100–120 ms transitions. Panel disclosure can use 140–180 ms. Dialogs can use 160–200 ms. Avoid animating panel sizes during active drag. Keep timeline scrubbing direct. Reduced motion removes spatial transitions while preserving status feedback. Pause rendering and nonessential animation in hidden panels.

Use a restrained hierarchy of canvas, panel, elevated control and selected object. Increase contrast for important metadata in the current dim screens. Keep monospace for code and identifiers. Use tabular figures for aligned measurements. Preserve consistent row density, spacing, icon geometry and focus rings. Reserve status colors for meaning, with text or shape carrying the same state.

A convincing 3D scene needs correct scale, readable lighting, a floor and grid at suitable scale, a clear selected outline and optional collision/contact/frame overlays. Label generated or inferred physical parameters. Show LOD and simplified rendering when resource limits require it. A task result should place the scope label and caveat adjacent to the score, including simulated/kinematic/hardware, trial count, baseline and uncertainty.

### UI acceptance targets

These are proposed budgets, not measured performance claims. DeepAI must measure a baseline on the Intel laptop and revise budgets with evidence.

- Core text and controls remain usable at 1280×800 and 200% zoom.
- Keyboard users can reach every action, see focus and leave dialogs without traps.
- WCAG AA contrast is the target, including charts, selected rows and key status text.
- First interaction feedback appears within 100 ms during indexing and training status updates.
- Aim for 60 fps viewport interaction, allow an explicit 30 fps resource mode with bounded degradation.
- Benchmark cold and cached seeks separately on a declared 60-second, three-camera episode. Record renderer and total process memory separately.
- A million-row dataset browser uses incremental or virtualized access and cancellable queries.
- Background jobs persist through view switches and reconnect after transient transport loss.
- Visual review covers empty, loading, partial import, missing mesh, invalid config, offline remote, job failure, canceled action and successful completion states.

## Research that changes the roadmap

| Primary source reviewed | Observation | Kepler action and validation |
| --- | --- | --- |
| PEAR, arXiv 2611.18562, November 2026 | Reasoning models trained in simulation generate robot actions through a different interface from standard chunked VLAs | Add policy interface metadata for action representation, observation cadence and control boundary. Test remotely with an existing checkpoint before considering training. |
| V-JEPA 2, arXiv 2506.09985 | Learned visual representations support prediction and planning experiments | Add a remote inference adapter experiment with explicit action and camera assumptions. Compare proposed plans against physical rollouts. |
| SmolVLA, arXiv 2506.01844 | Compact policy and asynchronous execution are practical integration examples | Start with IO shape, normalization and action timing tests. Measure actual inference latency on the intended target. |
| VGGT, arXiv 2503.11651 | Multi-view geometry can seed scene reconstruction | Import estimated geometry with scale uncertainty and editable calibration. Test against a scene with known dimensions. |
| WorldGym, arXiv 2506.00613 | Learned action-conditioned video can proxy evaluation in tested settings | Add a learned evaluation backend with held out real-data calibration and explicit proxy status. |
| RoboWorld, arXiv 2607.01060 | Reports strong ranking alignment in its tested evaluation setup | Reproduce policy ordering on Kepler's independent tasks. The paper's reported correlation is insufficient to establish universal validity. |
| RoboLab, arXiv 2604.09860 | Perturbation-based task testing exposes gaps beyond aggregate success | Add visual, procedural and relational stress dimensions to suite metadata and results. |
| RealCADBench, arXiv 2609.03773 | Executable CAD can still fail design intent and geometry checks | Validate dimensions, topology and assembly placement separately from script success. |
| Parametric CAD Bench v3, arXiv 2611.02659 | Native CAD artifacts and modeling history matter for evaluation | Preserve editable feature history and test follow-up edits after generation. |
| RoboManipBaselines, arXiv 2509.17057 | Reusable dataset, policy and environment interfaces span real and simulated workflows | Study contract boundaries before inventing a new adapter API. |

Review depth varies. PEAR, V-JEPA 2, SmolVLA and VGGT HTML manuscripts were opened, alongside abstracts. CAD benchmark HTML was opened. Other entries were reviewed through primary abstract pages. Their implementations and reported experiments were not reproduced. The earlier twenty-paper map remains a reading backlog wherever details have not been verified. Do not describe this as twenty papers fully read.

World models need distinct capability types for video synthesis, action-conditioned rollout, geometry reconstruction, latent prediction and explicit physics. A model exposing camera navigation cannot automatically simulate robot joint actions. Model catalog entries should state input/output contracts, horizon, supported actions, resolution, measured latency, hardware, license and known failure modes. Keep predictive scores separate from physical engine and hardware outcomes.

The supplied LingBot project now points to v2. Its opened v2 LICENSE.txt states CC BY-NC-SA 4.0, which requires commercial-use review before product integration. Google's current Genie model card should be consulted for access and limitations. An accessible model page does not establish downloadable weights or a supported integration API.

## More useful open source findings

These extend the preceding 30-project map. They are candidates with concrete experiments, not approved dependencies. Check pinned commits, source, weights, assets and dependencies independently. Some GitHub pages were unavailable or returned limited content, so those candidates remain explicitly unverified.

| Candidate | Useful connection to Kepler | Small proof before adoption |
| --- | --- | --- |
| robot_descriptions.py | Discover varied robot descriptions through a consistent Python interface | Load an arm, humanoid and mobile model with asset provenance preserved |
| urdf-loaders | Three.js URDF rendering candidate | Compare visual and joint transforms against the Python model |
| Viser | Browser-based 3D tooling and interactive robotics controls | Prototype selection and frame manipulation, compare memory with current renderer |
| Perfetto | Trace visualization and causal flow patterns | Link action issue, inference completion and application timestamps |
| rosbag2 | ROS recording interoperability | Read a bag with multiple clock domains and preserve schema references |
| urdfdom | Established robot description parsing | Check unsupported semantics explicitly and preserve source location |
| MuJoCo Menagerie | Diverse external robot test assets | Conformance with varied joint types and tools, check each asset license |
| Drake | Planning and dynamics analysis extension | Run an independent collision/IK comparison with stated model assumptions |
| Project Chrono | Vehicle and multibody extension | Import a small vehicle experiment through a separate adapter |
| NASA F Prime | Embedded flight software workflow reference | Import component/telemetry metadata into a project graph, no certification claim |
| OpenUSD | Scene composition and references | Round-trip transforms, units, articulation and external assets |
| CadQuery | Parametric CAD through code | Generate, edit and re-export one bracket with dimensions checked |
| FreeCAD | CAD history and assemblies | Apply a dimensional change, retain native document and compare simulation inputs |
| KiCad | Electronics and board artifacts | Index project files and link board revision to robot configuration |
| Verilator | HDL linting and simulation | Surface compiler diagnostics and artifact provenance in Code |
| OpenROAD and Yosys | Optional hardware design workflows | Run an existing small example on a supported remote environment |
| Hugging Face Hub | Model and dataset catalogs | Metadata-only browsing, pinned revisions, cancelable selective downloads |
| Playwright | Repeated workspace UI checks | Exercise open project, inspect run, review diff and failure recovery |
| Storybook | Component state review | Isolate existing buttons, controls, errors and inspectors across states |
| axe-core | Automated accessibility checks | Audit contrast/focus semantics, complement with keyboard review |

Avoid adding all candidates. Prefer a few interoperable adapters with conformance evidence. Every proposed integration needs an owner, maintenance estimate, environment requirements, user-facing failure behavior and exit path if upstream changes.

## Original feature proposals to validate

These are product hypotheses. Novelty and demand require further testing.

1. **Physical diff.** Compare two revisions in geometry, transforms, inertia, collision margins, sensor timing and action semantics. Show the source diff beside the changed physical object. Prototype with two URDF versions and known changes. Measure whether engineers find seeded mistakes faster.
2. **Fork at failure.** Pause a run, restore state and compare one changed controller or parameter from that instant. The UI exposes which state was restored, including RNG, actuator buffers and policy hidden state. Use exact replay where supported and label approximate reconstruction.
3. **Timing debugger.** Display camera exposure, transport arrival, inference, action queue and actuator application as aligned tracks. Let the engineer test a changed delay in simulation. Validate with injected timestamps and real clock offsets.
4. **Design to behavior comparison.** Ask whether a longer finger improves a grasp, edit the CAD parameter, regenerate collision/inertia inputs and compare paired outcomes. Preserve manufacturing constraints and changed mass properties.
5. **Calibration notebook inside the workspace.** Track which robot and sensor parameters were measured, inferred or assumed. Show downstream runs invalidated by a calibration change. Start with camera extrinsics and control delay.
6. **Physics disagreement view.** Replay matched initial conditions in two engines and inspect divergence. Diagnose differences in contact, actuation and model conversion. Keep each backend's assumptions and outputs visible.
7. **Failure driven suite builder.** Convert a bookmarked failure into a reproducible case, generate bounded variations and add them to a regression suite after review. Use separate exploration and evaluation sets.
8. **Uncertainty-aware world builder.** Generate scene structure, geometry and appearance while highlighting unknown dimensions, materials and physical properties. Require confirmation or measurement for evaluation-sensitive values.
9. **Engineering context attachments.** Let users attach a link, plot interval, image region, CAD feature or log event to an agent request. Agent answers cite object IDs, timestamps and source lines with direct navigation.
10. **Compute planner.** Compare local and connected remote execution using measured throughput and available quota. Show estimates with confidence and permit cancellation before expensive setup.
11. **Deployment compatibility report.** Explain checkpoint IO, sensor mapping, rate limits, inference latency and runtime version compatibility before deployment. Trace a failure back to the exact missing requirement.
12. **Private team engineering memory.** Retrieve similar failures, interventions and results within the team's access boundaries. Keep provenance and expiry when hardware or environment changes. Data sharing is explicit.

Start with Physical diff, timing context and engineering attachments because they reuse source, telemetry and review structures. Fork at failure depends on snapshot fidelity. Automated causal attribution and learned-world scoring require more independent validation.

## DeepAI execution instructions

First inspect the checkout and summarize verified capabilities with file references. List claims that are only documented, partially wired, or unverified. Read the current brief and reports critically. Preserve the universal IDE vision throughout.

Produce a plan before product edits. The plan must include current architecture, schema changes, ownership boundaries, migrations for existing data, screen specifications, interaction states, milestones, test strategy, resource budget and uncertainty. Reuse existing logic. Name every proposed dependency and the experiment that justifies it.

Suggested dependency sequence follows. This is sequencing, with the full domain vision retained in every schema and capability boundary.

| Stage | Concrete deliverable | Evidence required |
| --- | --- | --- |
| A | Shared robot/project contracts and corrected boundaries | Main no longer imports renderer-owned robot geometry, SO-101 behavior preserved, migrations addressed |
| B | Safe external project discovery and capability report | Unmodified outside arm, humanoid, mobile robot and dataset cases, bounded and cancellable scan |
| C | Unified engineering workspace | Persistent layout, object selection across code/viewport/inspector, usable small-screen and keyboard flow |
| D | Synchronized data and replay | Multiple sensor streams, clock mapping, gaps, measured seek and memory behavior |
| E | Agent evidence and physical diff | A seeded external-project issue found, proposed diff reviewed and outcome measured |
| F | Remote training and evaluation | SSH reconnect, job cancellation acknowledgement, checkpoint resume and artifact provenance |
| G | CAD/world and alternate backend adapters | Editable source artifacts, validation and engine-specific conformance |
| H | Hardware workflow | Real operator-supervised deployment, logged limits, watchdog behavior and rollback proof |
| I | Collaboration and extensibility | Plugin compatibility, access control, private history and shareable reproducible artifacts |

Each stage should produce a usable path through normal UI entry points. A type-only interface does not establish working interoperability. Each integration must have positive, negative, cancellation and recovery cases appropriate to its effects. Use existing tests and add focused regression tests where behavior changes.

For frontend work, deliver screen inventories and component states first, then implement one coherent workflow end to end. Coordinate with the current UI agent before touching its active files. Review screenshots after behavior works and measure performance with realistic data. Maintain a visible distinction between target performance and measured results.

Do not promise a universal completion percentage, tenfold superiority, virality, permanent monopoly or a valuation. Report progress by supported operations, independent projects that work and measured user outcomes. Compare competitors through public evidence and actual workflows. The earlier reports' assertions about competitors' missing capabilities require verification.

The release test should ask an outside engineer to open their own project, identify the robot/data/runtime, inspect one failure, approve a change, evaluate it and recover from one failure without founder assistance. Record time, manual steps, blockers and whether they choose to return.

## Primary source links for the expansion

Checked December 1, 2026. Links support project capabilities and research directions, not Kepler implementation claims.

- https://arxiv.org/abs/2611.18562
- https://arxiv.org/html/2611.18562v2
- https://arxiv.org/abs/2506.09985
- https://arxiv.org/abs/2506.01844
- https://arxiv.org/abs/2503.11651
- https://arxiv.org/abs/2506.00613
- https://arxiv.org/abs/2607.01060
- https://arxiv.org/abs/2604.09860
- https://arxiv.org/html/2609.03773v1
- https://arxiv.org/html/2611.02659v1
- https://arxiv.org/abs/2509.17057
- https://github.com/Robbyant/lingbot-world-v2/blob/main/LICENSE.txt
- https://deepmind.google/models/model-cards/genie-4/
- https://www.intrinsic.ai/blog/posts/introducing-intrinsic-core
- https://github.com/robot-descriptions/robot_descriptions.py
- https://github.com/gkjohnson/urdf-loaders
- https://github.com/nerfstudio-project/viser
- https://github.com/google/perfetto
- https://github.com/ros2/rosbag2
- https://github.com/ros/urdfdom
- https://github.com/google-deepmind/mujoco_menagerie
- https://github.com/RobotLocomotion/drake
- https://github.com/projectchrono/chrono
- https://github.com/nasa/fprime
- https://github.com/PixarAnimationStudios/OpenUSD
- https://github.com/CadQuery/cadquery
- https://github.com/FreeCAD/FreeCAD
- https://github.com/KiCad/kicad-source-mirror
- https://github.com/verilator/verilator
- https://github.com/The-OpenROAD-Project/OpenROAD
- https://github.com/YosysHQ/yosys
- https://github.com/huggingface/huggingface_hub
- https://github.com/microsoft/playwright
- https://github.com/storybookjs/storybook
- https://github.com/dequelabs/axe-core
- https://developer.apple.com/design/human-interface-guidelines/layout
- https://developer.apple.com/design/human-interface-guidelines/design-principles
- https://developer.apple.com/documentation/accessibility/testing-system-accessibility-features-in-your-app
