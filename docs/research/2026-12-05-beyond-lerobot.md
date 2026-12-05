# Kepler beyond LeRobot: the market, the tools, the wedge (5 Dec 2026)

## The market

- Robotics startups raised about **$18.8B in 2026 so far**, against $15B in all of 2025 ([Crunchbase](https://news.crunchbase.com/robotics/startup-venture-funding-surges-2026-data/)). PitchBook counts $27.6B across 1,009 deals in 2025 ([Robot Report](https://www.therobotreport.com/5-physical-ai-infrastructure-platforms-shaping-robotics-in-2026/)).
- The money is going into robot foundation models and the teams that fine-tune them:
  - foundation-model makers: Generalist ($400M), FieldAI ($405M), Skild ($1.4B), Dyna ($120M), Genesis AI ($105M);
  - humanoid makers: Apptronik, 1X, Figure;
  - tooling: the YC robotics batches and Bessemer's list of 50 physical-AI startups ([BVP](https://www.bvp.com/atlas/50-startups-transforming-industries-with-physical-ai), [YC](https://www.ycombinator.com/companies/industry/robotics)).
- **Who Kepler is for: the ML engineer at one of these thousands of teams.** They take a model (pi0, GR00T, OpenVLA, their own), fine-tune it on their robot's data, and must decide which checkpoint ships. LeRobot users are a small slice of them.

## What those engineers use today, and what each leaves open

| Job | Tools they use | What is still missing |
|---|---|---|
| See robot data | Foxglove (MCAP; now an "agentic data platform"), Rerun ($17M seed), Roboto | They show logs. None says whether a model is better. |
| Store and log data | MCAP: the default for ROS 2 and Isaac ROS ([Foxglove](https://foxglove.dev/blog/introducing-the-mcap-file-format)); HDF5 (ALOHA, robomimic); RLDS / Open-X; LeRobot | Formats don't talk to each other, and engineers juggle "dozens" of them |
| Serve a model | openpi WebSocket + msgpack-numpy (pi0/pi05, RoboCasa, BEHAVIOR, Isaac Lab-Arena); GR00T over ZeroMQ; LeRobot async; OpenVLA over FastAPI ([summary](https://arxiv.org/html/2601.11250)) | No single standard, but openpi's WebSocket is the common one |
| Simulate | MuJoCo and Isaac Lab lead; ManiSkill; Genesis is behind ([HF overview](https://huggingface.co/blog/nvidia/state-of-simulation-for-physical-ai)) | Setup takes days |
| Run evaluations | **Inspect Robots** (Robocurve, YC S26, MIT, ~100k downloads): any policy on any robot or Isaac Lab, JSON logs, HTML reports, Rerun. **Isaac Lab-Arena** (NVIDIA). Runtime SI (YC F26). RoboArena, RoboLab. | **No statistics.** Inspect Robots reports per-run metrics only: no intervals, no paired comparisons, no regression calls, no GUI. NVIDIA's own guide says one success rate "tells you almost nothing" and that a ±2-point answer takes ~1,000 rollouts ([NVIDIA](https://developer.nvidia.com/blog/how-to-evaluate-general-purpose-robot-policies-for-real-world-deployment/)). |
| Track training | W&B, MLflow | Loss curves, not "did this checkpoint get better at the task" |

## The wedge: the decision layer

Every tool above produces evidence. None of them makes the call: **is checkpoint B really better than A, on which tasks, why did it fail, and is it safe to ship?** That call is Kepler's job, and it is already the part Kepler does best:
- intervals honest about task clustering;
- same-episode paired comparisons;
- stopping early once a comparison is decided, which saves GPU time;
- separating simulator glitches from model failures;
- a regression watch on every checkpoint;
- results anyone can check offline;
- an agent and an MCP server over all of it.

**So Kepler doesn't compete with Inspect Robots, Isaac Lab-Arena, Foxglove or Rerun. It sits on top of them.** It reads their outputs, runs their jobs, and gives the verdict. That makes it framework-neutral by design, and it means a team adopts Kepler without changing its stack.

S-tier means a robotics ML engineer opens Kepler the way a web engineer opens Cursor:
- one place for data → train → evaluate → decide → ship;
- any model, any simulator, any data format;
- answers they can trust and show their lead.

## Build order (framework-neutral seams; LeRobot becomes one adapter)

1. **Any model:** an openpi WebSocket policy client, which also covers any custom model wrapped with `policy-websocket`, plus GR00T over ZeroMQ. Kepler's evaluation loop then talks to whatever the team serves.
2. **Any evaluation engine:**
   - import Inspect Robots' JSON logs and Isaac Lab-Arena results, then apply Kepler's statistics, regression watch and signing;
   - run Inspect Robots from Kepler.
   This is the fastest way to the teams already evaluating.
3. **Any simulator:** a generic gymnasium runner for MuJoCo, ManiSkill and any registered env, alongside EnvHub and Isaac Lab through Arena.
4. **Any data:** an MCAP / ROS 2 bag reader (topics to episodes), HDF5 and RLDS, all behind the quality ranking and the episode diff.
5. **Any training run:** the regression watch takes any checkpoint layout plus an eval command, not only LeRobot's `checkpoints/<step>/pretrained_model`.
6. **Teams (later):** shared results in a folder or git repo, export to W&B, and an organisation policy (already built).

## Honest risks

- **Inspect Robots is moving fast and is free.** If it adds statistics and a GUI, the wedge narrows. Interoperating with it, rather than rebuilding it, keeps Kepler on top.
- **Foxglove is moving toward "agentic" data.** Kepler stays on decisions about models, not log viewing.
- **Nothing here has met a real team yet.** The order above is reasoned from public sources, not from user interviews, and the first users will reorder it.
