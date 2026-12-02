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
