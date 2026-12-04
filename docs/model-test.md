# Test a model (K31, M1)

Pick a LeRobot policy from the Hugging Face Hub, run it on a simulated benchmark, and get a success rate with a 95% interval, every episode's video, and simulator faults counted apart from model failures.

## Three ways in

| From | How |
|---|---|
| Evaluate | **Test a model** pill: search the Hub, pick a benchmark, episodes, Kaggle or this Mac, Run |
| Home (the agent) | "test lerobot/diffusion_pusht on pusht". The agent asks first, with the GPU time (Settings › Agent › Before a job or download) |
| Any MCP client | `kepler_check_model`, `kepler_test_model`, `kepler_test_status`, `kepler_score`, `kepler_compare`, `kepler_verify` (see [mcp.md](mcp.md)) |

A running test is a row in the sidebar's Tasks with its stage.

## What runs where

- **Kaggle** (default): one notebook on a free T4 that installs LeRobot 0.7.0 (pinned), runs the episodes in rounds of 10, and writes `run.json`, `kepler_episodes.json`, every round's `eval_info.json`, videos for the failures plus 3 successes, and an `artefact.json` with each file's SHA-256. Kepler checks that manifest when it downloads. The quota is about 30 GPU hours a week and resets Saturday 00:00 UTC. Kepler counts only its own jobs.
- **This Mac**: Apple Silicon and Linux run the same job locally. Intel Macs can't, because LeRobot needs PyTorch 2.7+.

Results land in `outputs/eval/<date>/<time>_kepler-<id>/` in the open project, or in Kepler's profile when no project is open.

## Benchmarks

`pusht` (diffusion policies, 50 episodes by default), `libero-spatial`, `libero-object`, `libero-goal` and `libero-10` (SmolVLA, Pi0 and similar, 5 episodes per task by default). Kepler checks the model's config against the benchmark's cameras, state and action sizes before anything runs, and refuses with one sentence when they don't fit.

## Reading the number

- **Rate [low, high]** is a Wilson interval. Across LIBERO's 10 tasks it is clustered by task, so 10 tasks × 5 episodes isn't treated as 50 independent tries.
- **Simulator faults**: on PushT, a reset that spawns the block inside the agent, or a block that jumps more than 20 px with no contact. These are counted apart and left out of the rate, and the screen says how many.
- **Compare with…** runs both models on the same (task, seed) episodes in one job and stops early once the paired sequential rule decides. The headline names the winner and how many episodes it took.

## Verified pairs and signing

A model and benchmark pair is **verified** once Kepler has run it and matched its published number. Only verified pairs can be signed. An unverified pair still runs, labelled *Unverified setup*, because its score may come from a setup mismatch (action format, camera order) rather than the model.

**Sign** writes a claim and a bundle under `claims/` and `bundle/`. Anyone can check it offline:

```bash
node bin/kepler-verify.mjs <folder>/bundle/a
```

It proves the files and the record weren't changed after signing, and that the signer held this machine's key. It doesn't prove the job ran the model. Running the same job again does.

## Fine-tune, then test

Train › **Fine-tune** (or the agent's `fine_tune_and_test`): a Hub base model, a few demonstrations from a Hub dataset, and a step count. LeRobot's own trainer runs on the T4. The base and fine-tuned models are then compared on the same episodes, as above.
