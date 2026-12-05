# Kepler for robotics teams

Kepler is the place a robot-learning team decides which model ships. It reads the data you already record, tests the models you already serve, and tells you whether a change made the robot better: with an honest range, on the same episodes, and with a record anyone can check.

## It reads your data as it is

| You record | Kepler opens it |
|---|---|
| ROS 2 bags in MCAP (the ROS 2 and Isaac ROS default) | one episode per recording; joint states and commands found by topic; the camera (CompressedImage) shown as recorded beside the joints |
| HDF5: robomimic, LIBERO, ALOHA / ACT, DROID | demos or one file per episode; actions and joint state found by name; camera arrays shown frame by frame |
| RLDS / Open X-Embodiment | TFDS shards read directly, no TensorFlow; each step's camera image shown as stored |
| Zarr: Diffusion Policy, UMI (format 2 and zarr-python 3's format 3) | a `.zarr` folder or `.zarr.zip`; episodes from `meta/episode_ends`, read by offset; raw uint8 camera arrays shown frame by frame |
| LeRobot datasets | v3 natively; v2.0 / v2.1 (most of the Hub) with episodes, ranking, joint plots and each episode's camera videos |

Every dataset is ranked worst first for idle time, frozen joints, jerky or shaky motion, dropped frames and clipped commands. You can then leave episodes out of a new version and compare two versions.

## It tests your model where it runs

- **A model you serve:** openpi's WebSocket server (pi0, pi05, anything wrapped with `policy-websocket`) or NVIDIA GR00T's ZeroMQ server. Kepler connects as a client and runs it on any gymnasium simulator: MuJoCo, ManiSkill, gym-aloha, or your own package.
- **A checkpoint on disk:** a LeRobot checkpoint folder, pinned by a hash of its files.
- **A model on the Hugging Face Hub:** pinned to the exact commit.
- **Your own eval script:** any framework and any simulator. It writes one line per episode (`task, episode, seed, success`) to `kepler_rows.jsonl` (a ten-line writer and Isaac Lab / ManiSkill examples: [your-eval.md](your-eval.md)); Kepler runs it for you, or imports rows it already wrote (Import results…, or the `import_results` agent tool).
- **Results from Inspect Robots or NVIDIA Isaac Lab-Arena:** import an Inspect log or an Arena experiment folder (its per-episode results), then compare checkpoints episode by episode.

Jobs run where you choose: this machine, your GPU box over SSH (keys only), a Slurm cluster through its login node (partition, GPUs and time limit; `squeue` and `sacct` followed, a time-out named as one), or a free Kaggle T4. Kaggle use is counted against the week's quota.

## It tells you what changed

- **An honest range:** success rate with a 95% interval, clustered by task, so 10 tasks × 5 episodes is not treated as 50 independent tries.
- **Same-episode comparisons:** two models on the same starts, compared pair by pair, stopping as soon as the answer is clear so you spend less GPU time.
- **Simulator faults kept apart:** a reset that started the robot inside the object is reported separately, not blamed on the model.
- **A checkpoint regression watch:** each new checkpoint is tested against the last on the same episodes. "Regression" appears only when the interval says so, never from one noisy number. It knows where LeRobot, Isaac Lab (rsl_rl), Diffusion Policy, openpi and robomimic write checkpoints, or takes your own pattern. The run's own TensorBoard or W&B loss sits beside each checkpoint, and Kepler says so when loss kept falling while the robot got worse.
- **Real-robot trials:** an operator scores each start (S, F or skip), and real results get the same interval and the same comparisons.
- **Simulation that earns its place:** on a real-robot result, With simulation… picks a simulated run on the same starts and gives a narrower real interval that stays valid however wrong the simulator is (prediction-powered inference). Above the list, Kepler says whether simulation ranks your checkpoints the way the robot does, once two have both.
- **Why it failed:** on the robot, one key after a fail records the mode (grasp missed, dropped, collision, timed out); the report shows which modes a new checkpoint fixed.
- **A report to paste:** Copy report puts the verdict, both models' intervals, per-task counts and how to check it on the clipboard as Markdown, ready for a pull request or Slack.
- **Signed results:** a bundle anyone can verify offline with `node bin/kepler-verify.mjs`.

## It fits how teams work

- **An agent:** asks before it spends GPU time.
- **An MCP server:** for Claude Code, Cursor and other agents: data quality in every format, model tests, imports, reports and training curves.
- **A CI gate:** `bin/kepler-gate.mjs baseline candidate` fails a build only when a checkpoint is shown to be worse, or not within a margin you set (docs/ci-gate.md).
- **An organisation policy file:** which models, which providers, whether jobs may leave the machine, and who may arm hardware.
- **Team results:** share a finished test into a folder your team already syncs (a drive or a git repository); teammates see it in Evaluate and compare their checkpoint against it on the same starts.
- **Local-first:** nothing leaves the machine unless you send it.

## Where it is honest about its limits

- **Unverified setups:** a pairing Kepler has not run end to end and matched against a published number is labelled *Unverified setup* and can't be signed.
- **Real-world checks so far:** LeRobot models on Kaggle, and the served-model path against a real openpi server: pi0 (ALOHA sim checkpoint) served by openpi on a Kaggle T4 and driven by Kepler on gym-aloha TransferCube, 2 of 10 (it ships as an example; openpi publishes no number for this setup, so it is unverified). GR00T is checked against a stand-in only.
- **Not built yet:** training over SSH or Slurm (tests and evals run there today).
