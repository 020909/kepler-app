# Private beta: handoff (5 Dec 2026)

## Goal

A private beta for 5–10 invited users: university labs and solo researchers first. It is free and runs locally. Users bring their own data, models and GPUs (their own Kaggle account, SSH box or Slurm). It must hold up well enough that testers send bug reports, not public complaints.

Owner's decisions:
- No Linux build yet.
- No $99 Apple account: unsigned app, or run from source.
- No money spent; free Kaggle is fine.
- Home is 10/10 (S-tier) and is the bar for every other screen.

## Where Kepler stands (honest)

- **Strongest at:** the decision layer, "which checkpoint ships", across frameworks:
  - paired same-start comparisons with sequential stopping;
  - clustered intervals;
  - sim-to-real (PPI, agreement);
  - regression watch with TensorBoard/W&B loss;
  - real-robot trials;
  - CI gate (`bin/kepler-gate.mjs`);
  - Markdown reports;
  - MCP server.
- **Reads:**
  - LeRobot v3 (v2.x via the recording path, with videos);
  - ROS 2 MCAP (with CompressedImage camera);
  - HDF5 (robomimic, ALOHA, DROID);
  - RLDS;
  - Zarr v2/v3 (Diffusion Policy, UMI);
  - Isaac Lab-Arena and Inspect Robots results;
  - any eval's `kepler_rows.jsonl` (`sim/kepler_rows.py`, `docs/your-eval.md`).
- **Runs on:** Kaggle T4, this Mac, SSH, Slurm; served models (openpi WebSocket, GR00T ZMQ) on gymnasium sims.
- **Real checks:** LeRobot on Kaggle (diffusion_pusht verified, 27/50); a real openpi server with pi0, 2/10 on gym-aloha (unverified). GR00T is checked against a stand-in only.
- **Not proven:** no outside user has run it; never run on real customer-size data (GB-scale bags); UI outside Home not reviewed to Home's bar.
- Every feature and commit is in `docs/plans/2026-12-05-overnight-queue.md` (items 4–32 with commits).

## What the private beta needs (work list)

1. **UI to Home's bar on every screen.** Screens in order of first-use traffic:
   - Data (table, quality, Compare with, Import from Hub);
   - Visualise (joint plot, camera, episode table);
   - Evaluate (result, sheets: Test a model, Real robot, Import, Compare with, report, share);
   - Train (Fine-tune, Watch a run);
   - Settings (Compute, Profile, Team results);
   - First launch;
   - Agent pane;
   - Code, Project, Record, Replay.

   Use the method the owner confirmed: capture the reference apps on this Mac (Antigravity first, Cursor second), read their live computed values, rebuild to them, capture Kepler with `scripts/capture-surface.mjs`, compare, fix, recapture. Remove leftovers from the earlier demo that confuse non-LeRobot teams:
   - "so101 / Local · MuJoCo" context shown on a ROS 2 dataset;
   - project chips;
   - "No runs yet".
2. **Hardening on real public data** (free downloads). Measure load time and memory for each, and fix what breaks or is slow:
   - a real LeRobot v3 and v2.1 dataset from the Hub;
   - DROID or Bridge RLDS shards;
   - a robomimic HDF5;
   - ALOHA episodes;
   - the UMI or Diffusion Policy Zarr;
   - a real multi-GB ROS 2 MCAP bag (with camera).
3. **Fresh-install path.** Clean clone, then `pnpm install`, `pnpm dev`, the stats sidecar build, first launch, and the unsigned-app instructions. One short `docs/beta/README.md` for testers: install, the three things to try, how to report a bug.
4. **Feedback loop.** An in-app "Report a problem" that writes a local bundle (logs, versions, no data) the tester can attach to an email. Nothing is sent anywhere.
5. **Beta checklist.** Every screen captured at 1280×800 and 1440×900, light and dark, empty and full states, no console errors, `pnpm gate` and `pnpm test` green.

## Rules (standing)

- Short, plain answers (2–3 lines); no flattery; pick the recommended option instead of asking. Still ask before spending money.
- Prefix commands: `export PATH=$HOME/.nvm/versions/node/v24.15.0/bin:$PATH`.
- `pnpm gate` before every commit; chain the commit with `&&`; never weaken tests.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push only with `git push origin HEAD:backup/main`.
- One line on screen, the full sentence on hover; no generic icons; never record secrets or personal details (scrub fixtures).
- Fixtures from real libraries go through scratch venvs (`scripts/fixtures/*.py`).
- Kepler is for all of physical AI, not a LeRobot tool.
