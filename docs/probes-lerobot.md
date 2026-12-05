# What LeRobot 0.7.0 does on a free Kaggle T4 (K31 Task 1.0)

Probe run on 5 Dec 2026, 00:05 UTC: `scripts/probes/lerobot_probe_kernel.py`, pushed by `scripts/probes/lerobot-probe.mjs`. Total job time was 48 min on one T4. The real outputs are in `fixtures/lerobot-eval/` (both `eval_info.json` files, one video each, the step report, and the key package versions).

## Machine and install

| | Measured |
|---|---|
| GPU / driver CUDA | Tesla T4 / 13.0 |
| Image Python | 3.13 (a uv 3.12 venv was made anyway) |
| torch | 2.15.0+cu132 from PyPI's default index (CUDA 13 driver), `cuda.is_available()` true |
| Install with uv | uv 5 s, venv 0.3 s, torch 43 s, `lerobot[evaluation,diffusion,pusht,smolvla,libero]==0.7.0` 25 s |
| EGL | already in the image (`libEGL.so` found); MuJoCo 3.8.1 rendered LIBERO headless with `MUJOCO_GL=egl` |
| Kaggle start | about 1.5 min from push to "running" |

So `KAGGLE_SETUP_MINUTES_ESTIMATE` is now 4 (it was a guess of 8).

## The two runs

| Run | Command | Result | Interval (LeRobot's) | Time |
|---|---|---|---|---|
| `lerobot/diffusion_pusht` on PushT | 10 episodes, batch 10, seed 1000 | 4 of 10 (40%) | 17–69% | 114 s eval, **11.4 s per episode** |
| `lerobot/smolvla_libero` on LIBERO Spatial | 5 per task × 10 tasks, batch 5, rename `image→camera1`, `image2→camera2` | 40 of 50 (80%) | 67–89% | 2546 s eval, **51 s per episode** |

Per task (SmolVLA): tasks 0–9 each ran 5 episodes; the `per_task[].metrics.successes` arrays are in the fixture.

## What it settles

- **The output shape.** `eval_info.json` is `{per_task, per_group, overall}`. `overall` carries `n_success`, `n_episodes`, `pc_success`, `pc_success_ci95`, `eval_s` and `eval_ep_s`. `per_task[].metrics` carries `successes`, `sum_rewards`, `max_rewards` and `video_paths`. There are no seeds, which is why Kepler's driver writes its own rows. Videos land in `videos/<task_group>_<task_id>/eval_episode_<n>.mp4`, one per episode. `tests/lerobot-eval-real.test.ts` reads the real files.
- **Rates.** PushT is 11.5 s per episode and LIBERO Spatial is 51 s. The other LIBERO suites (Object, Goal, Long) have longer horizons and stay unmeasured, so Kepler shows no GPU estimate for them rather than a guess.
- **Verified pairs.**
  - **diffusion_pusht on PushT is verified** (commit `046fc28`). Kepler's own job (`scripts/model-test-run.mjs`, 5 Dec 01:04 UTC, 50 episodes, 598 s of eval, about 12 min of GPU) scored 27 of 50, 54% with a Wilson interval of 40.4–67.0%. The card's 65.4% is inside that interval, and a success video shows the T pushed onto its target. The run ships as `examples/model-tests/diffusion-pusht-50`.
  - smolvla_libero's card publishes no success rate, so there is nothing to match it against. It stays *Unverified setup*.
- **The comparison, on real LeRobot.** diffusion_pusht against vqbet_pusht, 5 rounds of 10 per model on the same seeds, checked after every round: 30 of 50 against 26 of 50, VQ-BeT −8 points (paired 95% interval −27 to +11, McNemar p = 0.54). It is not decided, so it ran all 50. The simulator audit flagged 4 resets that placed the agent inside the T (seeds 1020, 1033, 1038, 1040), the same seeds for both models. It ships as `examples/model-tests/diffusion-vs-vqbet-pusht`, labelled *Unverified setup* because vqbet_pusht is not verified. diffusion_pusht scored 27 then 30 of 50 on the same seeds in the two jobs: the policy samples noise, so a rerun is not bit-for-bit.
- **The first real job found a second bug.** PushT's simulator audit recorded nothing, because LeRobot 0.7.0 steps the envs in worker processes (`use_async_envs=True`) that the driver's patch never reached. The job now installs the audit from `sitecustomize.py` in every interpreter, and `tests/model-test-sim-faults.test.ts` spawns a real worker to prove it.

## A bug the probe found

Kepler's launcher called a job a stall after 20 identical "running" answers. Kaggle shows nothing while a kernel runs, so the probe was marked lost after 32 minutes of honest progress. Kaggle's driver now declares `silentWhileRunning`, and the stall rule leaves such jobs to the caller's deadline (commit 5ba2b78c8). The outputs were then fetched with `lerobot-probe.mjs --collect`. Kepler's own GPU count recorded 0.5 h for the probe; the real use was about 0.8 h.

## openpi: a real policy server (5 Dec 2026)

`PROBE=openpi scripts/probes/lerobot-probe.mjs --go <out>` pushed `scripts/probes/openpi_probe_kernel.py` to a free Kaggle T4. It waited 5 h 2 min in Kaggle's GPU queue (a one-line CPU kernel pushed meanwhile ran in 15 s, so the wait was GPU-side), then ran in 25 min:

| Step | Result | Seconds |
|---|---|---|
| openpi clone + `uv sync` | ok | 54 |
| openpi server, `serve_policy.py --env ALOHA_SIM` (pi0, `gs://openpi-assets/checkpoints/pi0_aloha_sim`, 11.2 GiB) | port 8000 open | 136 |
| Kepler's driver env (gym-aloha, msgpack, websockets, pillow) | ok | 6 |
| Kepler's served-model client, 10 episodes of `gym_aloha/AlohaTransferCube-v0`, image resize-with-pad 224 uint8 CHW, re-plan every 10 | **2 of 10** (95% 6%–51%) | 1318 |

Most failures reached reward 2 of 4 (cube grasped, not transferred). openpi publishes no success rate for this exact setup, so the pairing stays unverified. GPU time: about 0.42 h. The run ships as `examples/model-tests/pi0-openpi-aloha-transfer` (`scripts/make-openpi-example.py`); the one partial file was `log.txt`, appended after the manifest was written.
