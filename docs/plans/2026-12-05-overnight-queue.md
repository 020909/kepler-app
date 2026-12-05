# Overnight queue, 5 Dec 2026, 00:00 to 10:00 EST

The owner is asleep. Every 30 minutes the loop wakes this session; if work is already running, it continues; if not, it takes the next unchecked item. One item at a time, `pnpm gate` before every commit, push to `backup/main`, and check the item off here with its commit.

Goal: make Kepler the tool every physical-AI and robotics team switches to without thinking twice, not a LeRobot tool (see docs/research/2026-12-05-beyond-lerobot.md). Rules: no money; free Kaggle only, with the GPU hours stated in the log; never weaken tests; never record secrets; one line on screen, the sentence on hover; Home is the design bar.

## Queue

1. [x] **HDF5 datasets** (f1952483d): robomimic / ALOHA / DROID-style `.hdf5` (episodes as `data/demo_N` or one file per episode; `obs/qpos` or `observations/qpos`, `action`). Open in Data, quality ranking, joint plot. Tests with generated files.
2. [x] **RLDS / Open X-Embodiment** (b7e86ff11): read the TFRecord shards without TensorFlow (tfrecord framing plus protobuf `tf.train.Example`), map `steps/observation/state` and `steps/action`. Tests with generated shards.
3. [x] **Regression watch for any layout** (21b552b4d): a glob pattern for checkpoints (such as `outputs/**/step_*`) and a served-model or command template, not only LeRobot's `checkpoints/<step>/pretrained_model`.
4. [x] **Real openpi server on Kaggle** (8b950179a): pi0/pi05 policy server on a free T4 (fits? if not, record why), tested through Kepler's served-model path. About 1 GPU hour; log it.
5. [x] **Design pass on Evaluate and Data** (9a20111d0, with 4db60a9cf) to Home's bar: capture, compare against docs/design/sota-frames/antigravity, fix, recapture.
6. [x] **Onboarding for robotics teams** (8b950179a, ROS 2 card earlier): Home's examples include "Open a ROS 2 recording" and "Test your model server", each one click to a real result with the shipped fixtures.
7. [x] **docs** (e18fa6e90): a one-page "Kepler for robotics teams" (what it reads, what it runs, what it decides), in plain words.
8. [x] **Research refresh** if time is left: what robotics teams complain about in evaluation and data tooling this month; adjust the queue.

9. [x] **Real-robot trials in Kepler** (cd95c61b6): an operator records success per (task, seed) for a checkpoint on the real robot (keyboard: S / F / skip), saved as rows; the same interval, comparison and watch apply to real results.
10. [x] **Sim vs real agreement** (3927d410f): for checkpoints tested in both, report whether simulation ranks them as the real robot does (Kendall's tau and how often sim would have picked the same checkpoint), so a team knows how far to trust its simulator.
11. [x] **Real intervals tightened by simulation** (0c1e60be2): prediction-powered inference, many sim trials plus a few real ones on the same seeds give a narrower, still valid real success interval (after arXiv 2510.04354); implemented in the stats sidecar with tests.
12. [x] **Slurm clusters** (b1d08ceda): run a model test or a team's eval command as a Slurm job over SSH (sbatch, then squeue and sacct, outputs read back over SSH), with the partition, GPUs and time limit on the sheet. Tests with a fake ssh that plays Slurm.
13. [x] **Team results folder** (0c68a15c4): share a finished test into a folder the team already syncs (drive or git repo); every teammate's Evaluate lists it, scores it and compares against it on the same starts; videos stay home.
14. [x] **Isaac Lab-Arena results** (be1bd3aab): import Arena's evaluation output (research its format first), scored with Kepler's statistics like Inspect Robots logs.

15. [x] **A report to paste** (d693914ed): Copy report gives a result (or two compared) as Markdown for a PR or Slack: verdict, intervals, per task, how to check it; also an agent tool.

16. [x] **Compare with a finished run** (ebb78cc85): Compare with… lists finished runs on the same benchmark (imports, real-robot runs, teammates' results) and compares on the same starts without running anything.

17. [x] **CI gate** (67e01a449): `bin/kepler-gate.mjs baseline candidate` over Kepler folders, Arena folders, kepler_rows.jsonl or Inspect logs; fails on a shown regression or a non-inferiority margin; report to GITHUB_STEP_SUMMARY.

18. [x] **Live real-robot reading** (8f27dd4d7): the Real robot sheet shows the interval after every trial and, against an earlier real run on the same starts, says when the sequential rule has decided so the operator can stop.

19. [x] **Import any results** (ce44ad162): Import results… and an `import_results` agent tool take kepler_rows.jsonl (any eval), an Arena experiment or an Inspect log, routed by what is there; test_model's description covers served models, gym envs and SSH/Slurm.

20. [x] **Why it failed, on the robot** (95390446b): after F, keys 1 to 5 record the failure mode (grasp missed, dropped, collision, timed out, other); the result shows the counts and the report compares modes by checkpoint.

21. [x] **Sim-to-real in the app** (e6419ae8b): With simulation… on a real result (PPI), the agreement line above Model tests, and a sim_to_real agent tool; they were only reachable from code.

22. [x] **A long Kaggle queue explains itself** (feae8b43f): the wait on the line; after 30 min, the likely causes and the other runners.

23. [x] **Zarr datasets** (f6b0acd61): Diffusion Policy's ReplayBuffer (.zarr) and UMI's ZipStore (.zarr.zip) open in Data with quality ranking and joint plot; Blosc lz4/zstd/zlib with byte shuffle, zlib, none; tested against files real zarr wrote.

24. [x] **Training loss beside task success** (7f15a5df9): the checkpoint watch reads the run's TensorBoard or W&B log (no TF, no wandb), shows each checkpoint's loss, and flags loss falling while success fell.

25. [x] **Framework presets in the watch** (59d9fe7e4): LeRobot, Isaac Lab (rsl_rl), Diffusion Policy, openpi and robomimic checkpoint layouts, one pick each, tested on each framework's file names.

26. [x] **First launch finds every format** (3dbb58178): the adoption scan lists ROS 2 bags, Zarr, HDF5 and RLDS datasets (each opens in Data) and training runs with TensorBoard or W&B logs, not only LeRobot; stale "MCAP refused" sentences corrected.

27. [x] **MCP server level with the app** (08d4d95b1): kepler_data_quality reads every format (one shared router with Data), plus kepler_import_results, kepler_report and kepler_training_log; smoke-tested over stdio.

28. [x] **ROS 2 camera in Data** (183ca638f): a recording's CompressedImage topic shown as recorded beside its joint plot, scrubbed by time; the LeRobot-only sync line no longer misreports other formats.

29. [x] **Camera frames for HDF5 and Zarr** (73f855e39): robomimic, ALOHA and Diffusion Policy camera arrays encoded to PNG one frame at a time beside the joint plot; fixtures from real h5py and zarr.

30. [x] **RLDS camera frames** (553ba17fe): each step's encoded image (JPEG/PNG) under steps/observation shown as stored; every format Data opens now has a camera view.

31. [x] **Zarr format 3** (cb3fe0340): zarr.json metadata, c/0/0 chunk keys, bytes + zstd / Blosc chains (zarr-python 3's default), joints and cameras; fixtures from real zarr 3.1.

32. [x] **LeRobot v2.x datasets** (5cdf81630): v2.0/v2.1 (most of the Hub) open through the recording path with episodes, ranking and joint plots instead of a refusal; videos named as not shown.

## Log

(each iteration appends one line: time, item, result, commit)

- 00:13 EST · 1 HDF5 · robomimic/LIBERO, ALOHA and DROID layouts open, rank and plot in Data; frame rate from attributes or an assumed layout rate, said · f1952483d
- 00:20 EST · 2 RLDS · TFDS shards read without TensorFlow (CRC-checked framing, hand-decoded Examples), split actions joined, ranked and opened in Data · b7e86ff11
- 00:34 EST · 3 Watch any layout · checkpoint patterns ({step}, *), scanned over SSH; the team's own eval command with Kepler's row contract; regression called across result folders · 21b552b4d
- 01:05 EST · 6 Onboarding (part) · Home's second example opens shipped ROS 2 recordings in Data; four examples two by two · 57399eee5. Note: that commit went in after a gate run whose only failure was the 60 fps timing test under load (23% slow frames vs 20%); it passed alone and the full gate passed on rerun.
- 01:05 EST · 4 openpi on Kaggle · launched, about 1 free GPU hour; queued for a T4 for 17+ min so far.
- 01:11 EST · 7 Docs · docs/kepler-for-robotics-teams.md · e18fa6e90
- 01:18 EST · 5 Design (part) · Data drops the empty Outcome column and its filters when nothing records outcomes · 4db60a9cf
- 01:18 EST · 8 Research refresh · Foxglove added an agent/MCP and recording comparison (Aug 2026), Rerun 0.32 a multithreaded MCAP decoder; research's open problem is sim-to-real agreement. Added items 9-11 (real trials, sim-real agreement, prediction-powered intervals).
- 01:31 EST · 11 PPI · real success rate tightened by simulation on the same seeds, PPI++ in the Rust sidecar; a faithful simulator narrows the interval about 1.5×, a misleading one is ignored · 0c1e60be2
- 01:31 EST · 10 Sim-real agreement · Kendall's tau-b across checkpoints and whether sim picks the robot's best · 3927d410f
- 01:40 item 9 done (cd95c61b6): Evaluate's Real robot… sheet, recordReal, real runs pair on shared starts; gate 3253 passed. openpi probe still queued for a T4 (53 min).
- 01:48 item 5 done (9a20111d0): Evaluate verdict one line, ten episodes then All N, per-task hidden in comparisons; Data's outcome column earlier (4db60a9cf).
- 02:02 item 12 done (b1d08ceda): Slurm via sbatch/squeue/sacct over SSH, sheet and MCP; gate 3257 passed. openpi probe still queued (~80 min), no other kernel holding a GPU.
- 02:13 item 13 done (0c68a15c4): team folder share/list/compare, Settings row; gate 3261 passed.
- 02:23 item 14 done (be1bd3aab): Arena episode_results*.jsonl import (format read from isaac-sim/IsaacLab-Arena source), per-task label fix; gate 3264 passed.
- 02:32 item 15 done (d693914ed): Copy report + model_test_report; gate 3267 passed. openpi probe still queued (~110 min).
- 02:40 item 16 done (ebb78cc85): compare picker over finished runs; gate 3268 passed.
- 02:48 item 17 done (67e01a449): kepler-gate CLI + docs/ci-gate.md; gate 3272 passed.
- 02:56 item 18 done (8f27dd4d7): live interval + sequential decision in Real robot sheet; gate 3273 passed.
- 04:22 item 19 done (ce44ad162): import routing + import_results tool; gate 3276 passed. Also 7c4814ce8: capture scenes for the Real robot sheet and Compare with, seed field widened. openpi probe still queued (3.5 h), no GPU time spent.
- 04:29 item 20 done (95390446b): failure modes on real trials, counts and report table; gate 3277 passed.
- 04:36 item 21 done (e6419ae8b): With simulation… (PPI), agreement line, sim_to_real tool; gate 3278 passed.
- 04:42 item 4 still open: the openpi T4 job has been queued since 00:41 (4 h). A one-line CPU kernel pushed now ran at once, so Kaggle is up and the wait is GPU-side (T4 capacity, or the account's weekly GPU quota spent outside Kepler, which Kepler cannot see). GPU hours spent tonight: 0.
- 04:50 item 22 done (feae8b43f): queued-for wording from tonight's 4 h wait; gate 3279 passed.
- 04:59 item 23 done (f6b0acd61): Zarr reader, fixtures from real zarr; gate 3286 passed.
- 05:08 item 24 done (7f15a5df9): TensorBoard + W&B readers, loss on watch rows, divergence call-out; gate 3290 passed.
- 05:14 item 25 done (59d9fe7e4): checkpoint layout presets; gate passed.
- 05:20 design fix (e231ca565): the Watch sheet was half off screen (opened right-aligned under a left button); fixed and captured.
- 05:28 item 26 done (3dbb58178): adoption scan finds MCAP/Zarr/HDF5/RLDS and training logs; gate 3296 passed.
- 05:45 item 27 done (08d4d95b1): MCP data quality any format + import/report/training-log tools; gate passed. Also 6e538c1c6: Data's empty state names every format.
- 05:53 item 28 done (183ca638f): MCAP CompressedImage frames beside the joint plot; gate 3303 passed. openpi probe got a T4 at 05:44 after a 5 h wait and is running.
- 06:01 item 29 done (73f855e39): HDF5/Zarr camera frames; gate passed.
- 06:07 item 30 done (553ba17fe): RLDS frames; gate passed.
- 06:14 items 4 and 6 done (8b950179a): real openpi server run, pi0 2 of 10 on gym-aloha TransferCube, shipped as an example; Home's Test a model card points to it (Home layout unchanged). GPU hours: 0.42 (week: 1.3 of 30).
- 06:15-06:45 review fixes: S/F keys ignored in lists (ab1e529fb); results say Real robot / Imported, not 'this machine' (e2b8c6701); training logs read mid-write and cached (6cc77b599); an unclosed ROS 2 bag, an unopenable HDF5 and a damaged RLDS shard no longer fail their folders (277dc2953 and the two before it).
- 07:18 item 31 done (cb3fe0340): Zarr v3; gate 3321 passed. Also since 06:50: recordings hide the scripted arm (cad0def03), ROS 2 example takes carry a drawn camera (e226d5340), camera scrub moves the plot playhead (f847454d3), Cameras column dash for recordings (08db0ac22).
- 07:25 item 32 done (5cdf81630): LeRobot v2.x via recording path; gate 3323 passed.
- 07:32-09:12 also: LeRobot v2 videos (b70f74359), Hub note for v2 (a2ac4abe0), real/imported results say how they were scored (90f229823), kepler_rows.py writer + docs/your-eval.md (d098f6263), cross-format dataset diff (1375e6180). Full suite (pnpm test, not only the safe gate) passed at 07:45: 3353 tests.
- 09:15 summary: items 4-32 done; GPU hours tonight 0.42 (week 1.3 of 30); no money spent. Open: GR00T only checked against a stand-in; openpi pairing unverified (no published number); the shipped diffusion_pusht example is unsigned until the owner signs it.
