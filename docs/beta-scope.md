# Beta scope

Frozen 1 December 2026 from `docs/LAUNCH-PLAN.md` §5. The beta ships core only. A core item that slips is cut, not shipped half-built. This file is the single page a person reads to know what is in and what is not.

## Core

- **Import.** URDF, MJCF, Xacro behind approval, four public models (Panda, G1, Stretch, Crazyflie 2), LeRobot/rosbag/RLDS intake.
- **Simulation.** MuJoCo local on CPU, deterministic step, snapshot and restore.
- **Physics lie checks.** 23 checks, 12-case corpus, zero false positives on healthy models, diagnostics with fix-its.
- **Fair A/B.** Sealed suite identity, locked states, interleaved arms, sequential stop, claim eligibility and named refusals.
- **Failure attribution.** First divergence, six counterfactuals, ranked causes, coupled-failure case.
- **Remote training.** Kaggle ACT, SmolVLA best effort, resume, quota preflight, artifact manifest.
- **Datasets.** Identity, registry, virtual slices, normalization stats, leakage checks.
- **Agent edits.** Diff review, physical diff, smoke test, sealed A/B, undo.
- **Deployment.** Export, compatibility report, mock controller, safety envelope, 50 ms watchdog, dry run, HALT. Labelled simulated.
- **UI.** Shell, Project rail, context bar, settings (11 groups), onboarding, nine states, stations, polish.
- **Launch.** Unsigned dmg, crash handling, safe mode, signed-manifest update check, docs, landing page, feedback bundle.

## Cut lines

- **K8, cross-simulator comparison.** The first cut. If the gate misses, the panel reports `second engine unavailable` and the release note names it. The beta launches on the two demos.
- **SmolVLA inside K10.** One honest OOM and the ACT number carries the beta.

## Later

USD and SDF import, full MCAP read, Genesis/Isaac/Gazebo, SSH and Slurm, real hardware and ROS 2, Windows and Linux builds, navigation consolidation, adaptive boundary seeding, dataset publishing, team memory, Apple signing.

## Research bets

Natural-language CAD, world models as scenario generators, sim-to-real calibration scorecards, a reasoning-policy service, self-healing adapters, learned failure attribution.

## Never

Analytics, silent auto-update on an unsigned build, an agent that deploys to hardware, or a claim of any-robot support outside the capability matrix.
