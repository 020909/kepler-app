# Changelog

## 0.9.0-beta.3 — private beta (8 Dec 2026)

0.9.0-beta.2 with two launch fixes, for macOS and Linux.

- Prompts over 32,000 characters are refused in the composer and in the app's own handlers: "Keep prompts under 32,000 characters; attach large files by path instead."
- Settings > Profile: Delete local data / Request account deletion signs you out on this Mac, removes the sign-in from the keychain, and opens a Privacy request to delete the account on our servers (answered within 30 days).

## 0.9.0-beta.2 — private beta (8 Dec 2026)

The 0.9.0-beta.1 app with the 7 Dec redesign and the fixes since; same unsigned macOS build.

- Every screen redesigned to Home's standard: opaque menus, Settings with one page per section, Data, Code, first launch and the tour.
- Local models first: Ollama and LM Studio on this Mac are listed before the cloud providers, and Home's Ask has a quick model picker.
- An optional Kyros Labs account: sign in through kyroslabs.tech in your browser. Projects, datasets and model tests work without one.
- Security: the app window runs with Electron's renderer sandbox on, every permission request is refused except clipboard writes, and embedded webviews are blocked.
- First launch asks you to accept the Terms and Privacy Policy (version 2026-12-08), stored on this Mac; it asks again when they change.
- Send feedback and Report a bug, in the Help menu, Settings > About and the command palette. Both open your browser; Kepler has no telemetry.

## 0.9.0-beta.1 — private beta (5 Dec 2026)

For 5–10 invited testers; free, local, macOS, from source (`docs/beta/README.md`).

- Data reads LeRobot v3 and v2.x, ROS 2 bags (MCAP, compressed and raw cameras), HDF5 (robomimic, ALOHA, DROID), RLDS / Open X-Embodiment and Zarr (Diffusion Policy, UMI; format 2 and 3), measured on real public datasets (`docs/beta/datasets.md`).
- Quality ranking judged against each dataset; episodes ranked worst first; new version without flagged episodes.
- Evaluate: test a Hub model, a local checkpoint or a served model (openpi, GR00T) on a gymnasium simulator, on Kaggle, this Mac, SSH or Slurm; real-robot trials; sim-to-real (PPI); compare on the same starts; Markdown report; CI gate; MCP server.
- Train: fine-tune on a free T4; watch a training run's checkpoints for regressions, with its TensorBoard or W&B loss.
- Report a problem: a zip in ~/Kepler Reports to attach to an email; nothing is sent.
- Pre-launch review: security fixes (external links, navigation, media scheme), patched DOMPurify and yaml, accessibility contrast fixes (axe: 0 serious).


## Unreleased — 0.9.0-beta.1 (in progress)

- Import: MJCF and URDF into one embodiment contract; the four published models.
- Simulate: MuJoCo 3.4.0 on CPU, ten seconds, deterministic, bounded step log.
- Physics lies: 11 static and 14 runtime checks; 14-case corpus with zero false positives.
- Fairness: suite seal, nine refused impostors, interleaved runner, paired statistics.
- Attribution: first divergence and counterfactual ranking with three verdicts.
- Datasets: identity, slices, statistics, split leakage and hygiene checks.
- Deployment: safety envelope, latching mock supervisor, arm gate; simulated only.
- Docs: quickstart, troubleshooting, limitations, FAQ and the reference pages.

Not in that build: hardware, signing, Evaluate/Deploy surfaces, a second engine, SSH/Slurm (all but signing and a second engine arrived later).
