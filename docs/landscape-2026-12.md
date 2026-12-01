# Landscape, read 1 December 2026

K0.2 asks one question before code moves: what do the three tools an engineer would reach for already ship? This file records the answer from the vendors' own public documentation, so the beta can say plainly what it adds and what it will not rebuild. The matching decisions are in `docs/duplication.md`.

Every row was read on **1 December 2026**. Nothing here is measured, benchmarked or inferred from third parties: a row states what the vendor's page says it ships, no more. Where the page does not say something, the row does not claim it.

**How the links were checked.** Each URL below was fetched on 1 December 2026 and returned HTTP 200, and `node scripts/check-links.mjs` resolves every link in this file. Some Isaac Lab pages had moved; the rows cite the pages that resolve today.

## Foxglove

| Capability | What the documentation says it ships | Source | Read |
| --- | --- | --- | --- |
| 3D panel | Renders markers, meshes, camera images, point clouds and URDF models in one 3D scene, with frame transforms and image render modes including plane projection and depth map. | [3D panel](https://docs.foxglove.dev/docs/visualization/panels/3d) | 1 Dec 2026 |
| Foxglove Bridge | Connects a ROS 1 or ROS 2 stack to Foxglove over Foxglove WebSocket or remote access. | [Foxglove Bridge](https://docs.foxglove.dev/docs/fleet/bridge) | 1 Dec 2026 |
| Comparison mode | Opens two or more data sources on one shared playback timeline, overlaid or side-by-side. The page is marked Pro, Enterprise and Academic. | [Comparison mode](https://docs.foxglove.dev/docs/visualization/comparison-mode) | 1 Dec 2026 |
| Data Platform import | Imports ROS 1 `.bag` and MCAP `.mcap` files into the platform for later visualisation, indexes attachments, and lists pending imports while a file is processed. | [Importing data](https://docs.foxglove.dev/docs/importing-data) | 1 Dec 2026 |
| MCAP format | An open source container format for multimodal log data: multiple channels of timestamped pre-serialised data, chunked and indexed reads for low-bandwidth access, LZ4 or Zstandard compression, and reader and writer libraries in C++, Go, Python, Rust, Swift and TypeScript. | [MCAP](https://mcap.dev/) | 1 Dec 2026 |

## LeRobot

| Capability | What the documentation says it ships | Source | Read |
| --- | --- | --- | --- |
| LeRobotDataset | A standardised dataset format (Parquet plus MP4 or images) hosted on the Hugging Face Hub, built for storage, streaming and visualisation; the docs carry a v3.0 format page. | [README](https://github.com/huggingface/lerobot) and [LeRobotDataset v3.0](https://huggingface.co/docs/lerobot/lerobot-dataset-v3) | 1 Dec 2026 |
| Policy implementations | Implements a single PyTorch codebase with ACT, SmolVLA, pi0, pi0.5 and other policies, each with its own documentation page. | [ACT](https://huggingface.co/docs/lerobot/act), [SmolVLA](https://huggingface.co/docs/lerobot/smolvla) and the policy list in the README | 1 Dec 2026 |
| Hardware-agnostic control interface | A Python-native interface that standardises control across platforms, from low-cost arms such as SO-100 to humanoids. | [README](https://github.com/huggingface/lerobot) | 1 Dec 2026 |
| Real-robot imitation learning workflow | Documents imitation learning on real robots across data collection, training and policy setup. | [Imitation learning on real robots](https://huggingface.co/docs/lerobot/il_robots) | 1 Dec 2026 |

Note: two pages answered with a redirect notice naming v0.7.0 as the version the site serves, and pointing at the main version instead. The rows above cite what each page says today, not what a release note promises.

## Isaac Lab and Isaac Sim

| Capability | What the documentation says it ships | Source | Read |
| --- | --- | --- | --- |
| GPU-accelerated learning framework | An open-source, GPU-accelerated framework for reinforcement learning, imitation learning and post-training, able to run locally or distributed across a cluster. | [Isaac Lab README](https://github.com/isaac-sim/IsaacLab) | 1 Dec 2026 |
| RTX sensor simulation | RTX-based cameras, LIDAR and contact sensors for sensor simulation inside the framework. | [Isaac Lab README](https://github.com/isaac-sim/IsaacLab) | 1 Dec 2026 |
| Environment APIs | Manager-based and direct environments (`ManagerBasedEnv`, `ManagerBasedRLEnv`, `DirectRLEnv`) with `num_envs`, `physics_dt` and `step_dt`, plus the Mimic classes `ManagerBasedRLMimicEnv` and `SubTaskConfig`. | [isaaclab.envs](https://isaac-sim.github.io/IsaacLab/main/source/api/lab/isaaclab.envs.html) | 1 Dec 2026 |
| Multi-backend physics and rendering | Physics and rendering through Newton, OVRTX, OVPhysX and Isaac Sim; Kit-less Newton workflows do not require Isaac Sim. | [Isaac Lab README](https://github.com/isaac-sim/IsaacLab) | 1 Dec 2026 |
| Isaac Sim application | PhysX physics and sensors, RTX sensors, a Replicator domain randomisation extension, a robot wizard and motion generation; the documentation site lists Isaac Sim 6.1 in its navigation. | [Isaac Sim documentation](https://docs.isaacsim.omniverse.nvidia.com/latest/index.html) | 1 Dec 2026 |

Note: the Isaac Lab README asks for Isaac Sim 6.2 to follow its installation instructions. The docs navigation lists Isaac Lab `release/3.1.0` alongside `main`.

## What this means for the beta

- Playback, log inspection and fleet telemetry are Foxglove's. Kepler probes MCAP metadata and hands playback off; it does not build a viewer.
- Dataset format, policy implementations and robot hardware support are LeRobot's. Kepler reads the format and never reimplements a trainer.
- GPU simulation is Isaac's. It is GPU-accelerated, this machine is an Intel Mac with no GPU, so the beta names the refusal instead of shipping a backend that cannot run.
- What none of the three ships is the part the beta is for: source-line evidence for every claim about a robot, physics lie checks, and a sealed paired comparison with a receipt behind each number.
