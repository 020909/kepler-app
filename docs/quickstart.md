# Quickstart: the first thirty minutes

1. Install `Kepler.dmg` by dragging it to Applications, then right-click **Open** the first time. macOS will warn because the beta is unsigned; `INSTALL.md` has the exact dialog.
2. Open a project folder. Kepler scans it without executing anything and lists the robots, datasets, worlds, unknowns and physical findings with their file and line.
3. Click a finding. The editor opens at the line and the marker is on it. F8 steps through the visible findings; the severity buttons filter them.
4. Press **Simulate 10 s** on a published model. You get frames, contacts, a state hash and the wall clock. Nothing is uploaded.
5. Run `pnpm robots:verify` in a checkout to reproduce the four-domain matrix, and `pnpm lies:bench` for the runtime lie corpus.
6. Open Settings for the model key, storage, simulation paths and compute. Every station works without a key; the agent pane says what to add. Cloud models are coming soon — this beta ships no cloud key — so the model the agent can reach is one on this machine.

## What you can do today

- Import MJCF and URDF, and open the four published models.
- Simulate ten seconds on MuJoCo 3.4.0, deterministically, with a bounded log.
- See 25 physical checks in the panel and the editor; 14 of them run on a step trace.
- Run four domain scenarios with failing negative twins.
- Inspect a paired comparison's eligibility and statistics.

## What you cannot do yet

- Drive a physical robot.
- Train a policy without a Kaggle quota.
- Replay two different engines; the implemented comparison is a labelled solver variant, and the true two-engine comparison is coming soon.
- Chat with a cloud model; cloud models are coming soon, because no cloud key ships with this beta.
- Use the full Evaluate or Deploy surfaces; they are the next UI chunks.
