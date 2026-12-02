# Kepler capability matrix

Last updated: 2 December 2026. This is progress reported as demonstrated operations, never as a
percentage. A cell either names the test that would fail if the operation stopped working, or says
**not demonstrated**. A fixture that exists only to make a screenshot is not a demonstration.

Legend:
- **Demonstrated** — the named test exercises the operation on the described input.
- **Not demonstrated** — there is no test that exercises it, whatever the type or UI says.

| Robot or domain | Open | View | Check | Simulate | Train | Evaluate | Deploy |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **SO-101 fixed-base arm** | `tests/embodiment-so101.test.ts`, `tests/so101-urdf.test.ts` — the published URDF tree, limits, jaw and quaternion conversion | `tests/spatial-view.test.tsx` — the arm and its proxies in the viewport | `tests/invariants.test.ts`, `tests/semantic-diff.test.ts` — physical invariants and the expansion diff | `tests/desk-simulator.test.ts` — a compiled desk scene stepped by MuJoCo 3.4.0 through the real worker | Not demonstrated — the ACT/SmolVLA recipes and preflight arithmetic are tested (`tests/remote-recipes.test.ts`), but no fit has run since the quota reset | `tests/run-experiment.test.ts` — the nine-step trial and rate in the test transport; `tests/evaluation-integrity.test.ts` — the seal/reset/paired gate; `tests/fairness.test.ts` and `tests/interleave.test.ts` — eligibility and the paired table; `tests/evaluate-station.test.tsx` and `tests/demo-ab.test.ts` — the Evaluate view over a pair whose outcomes are declared, with the sidecar's interval and p and the gate's refusal | Not demonstrated — the adapter declares `SIM_BINARY_MISSING`/no deployment path |
| **LeRobot v3 dataset** | `tests/lerobot.test.ts` — `meta/info.json`, features, episode index | `tests/episode-table.test.tsx` — episodes in the table | `tests/audit.test.ts`, `tests/audit-row.test.tsx` — the frame audit and its rows; `tests/datasets-registry.test.ts` — identity, splits and quality checks | Not demonstrated | Not demonstrated | Not demonstrated | Not demonstrated |
| **Franka Emika Panda (MJCF, pinned)** | `tests/embodiment-mjcf-builtins.test.ts` — 12 links, 11 joints, 8 channels from the pinned file | Not demonstrated | `tests/lie-panel-models.test.ts` — the static invariants over the pinned file, no error, and a planted degree lie caught and marked | `tests/robot-scenarios.test.ts` — ten seconds, a predicate and a failing negative twin; diagnostic only | Not demonstrated | Not demonstrated | Not demonstrated |
| **Unitree G1 (MJCF, pinned)** | the same test — 31 links, 30 joints, 29 channels | Not demonstrated | the same test — no error, two links named as having no collision geometry | Not demonstrated — K2 | Not demonstrated | Not demonstrated | Not demonstrated |
| **Hello Robot Stretch (MJCF, pinned)** | the same test — 27 links, 28 joints, 8 channels | Not demonstrated | the same test — no error, one link named as having no collision geometry | Not demonstrated — K2 | Not demonstrated | Not demonstrated | Not demonstrated |
| **Bitcraze Crazyflie 2 (MJCF, pinned)** | the same test — 2 links, 1 joint, 4 channels | Not demonstrated | the same test — no error and no warning | Not demonstrated — K2 | Not demonstrated | Not demonstrated | Not demonstrated |
| **Project workspace (discovery)** | `tests/workspace-manifests.test.ts`, `tests/workspace-assets.test.ts` — Stage 1 and Stage 2 over a real folder tree | `tests/workspace-panel.test.tsx` — found rows, evidence paths and unknowns | `tests/workspace-schema.test.ts`, `tests/workspace-cache.test.ts` — schema facts and cache invalidation | Not demonstrated | Not demonstrated | Not demonstrated | Not demonstrated |

## What the cells deliberately do not claim

- **Simulate** is a working MuJoCo diagnostic for the four published models: ten seconds, finite
  state, a state hash and a bounded log (`tests/simulate-run.test.ts`). K3 adds a predicate and a
  negative twin per domain (`tests/robot-scenarios.test.ts`). It is not a policy run: the action
  contract and a learned policy arrive later.
- **Train** is not a real remote fit. The only seeded run is recorded in `PROGRESS.md` §0.3, and A9
  repeated it only as an untrained baseline because Kaggle refused the push.
- **Deploy** has only contracts and a simulator-backed rig. No physical robot run, ROS 2 bridge or
  deployment adapter is demonstrated.
- **Check** is the static invariants plus the runtime checks over a trace. For the four published
  models it is demonstrated as *no false positive and one planted lie caught* (`tests/lie-panel-models.test.ts`,
  which skips on a checkout without the conformance cache, as the built-in reader does). The surface
  half — the finding in the panel, a marker on the line, a fix and its undo — is
  `tests/lie-panel.test.tsx`, `tests/lie-panel-runtime.test.tsx` and `tests/demo-lies.test.ts`. The
  panel does not yet consult the overlay, so a declared fix is recorded and shown without clearing
  the row; that gap is named in `docs/demo-lies.md`.
- **Evaluate view** is demonstrated against a pair whose *outcomes are declared*: the delta, the
  interval and the p value are computed by the sidecar and the eligibility verdict comes from K6's
  fairness gate, but no trained checkpoint exists on this machine, so no recorded scripted-versus-ACT
  measurement does. The station is built and tested and is not yet mounted in the shell; that line is
  in `src/renderer/src/components/StationSurface.tsx` and belongs to another owner.
- Multi-robot, floating-base, closed-chain, mimic/passive and cross-simulator support are represented in
  the `Embodiment`/adapter types. The URDF reader now reports a floating base, a mimic relation and a
  closed chain by name (`tests/embodiment-urdf.test.ts`), which is import coverage, not a working
  operation on those models.

## Cross-simulate (K8)

**Not demonstrated as a cross-simulator.** What is demonstrated is a solver-variant comparison, and the
two are different claims: PyBullet does not install on this machine, so K8.3 to K8.7 are `[blocked]`
with the compiler error in `docs/probes.md` and the row below says so.

| Operation | Demonstrated on the Panda | Evidence |
| --- | --- | --- |
| Replay one command stream through two solver regimes and report where they part | yes | `tests/cross-sim-replay.test.ts` — an identical configuration is zero on every link, Newton/Euler/100 against CG/RK4/20 finds a first divergence with its link, frame and contact count, and a planted contact-stiffness difference stays silent until the frame the ball lands |
| Compare the URDF and the MJCF of the same robot as models | yes | `tests/cross-sim-model-loss.test.ts` — per-link mass and inertia named with both numbers; the same file against itself finds nothing |
| Draw it | yes, as a component | `tests/cross-sim-panel.test.tsx` — the link selector, the marker, the two regime cards and a heatmap whose node count follows the selection |
| Cross-simulate a second engine | **not demonstrated** | K8.3–K8.7 `[blocked]`: `import pybullet` raises `ModuleNotFoundError`; the sdist dies in its bundled zlib (`docs/probes.md`, K0.9) |

The label is `solver variant, not a second engine`, held on the module, the panel and the document by
`tests/claims-guard.test.ts`, and the numbers behind the rows are in `docs/cross-sim.md`.

## Reproduce the demonstrations

```sh
npx vitest run tests/embodiment-so101.test.ts tests/so101-urdf.test.ts tests/spatial-view.test.tsx \
  tests/invariants.test.ts tests/semantic-diff.test.ts tests/physics-mode.test.ts \
  tests/run-experiment.test.ts tests/evaluation-integrity.test.ts
npx vitest run tests/lerobot.test.ts tests/episode-table.test.tsx tests/audit.test.ts tests/audit-row.test.tsx
npx vitest run tests/workspace-manifests.test.ts tests/workspace-assets.test.ts \
  tests/workspace-panel.test.tsx tests/workspace-schema.test.ts tests/workspace-cache.test.ts
npx vitest run tests/embodiment-mjcf.test.ts tests/embodiment-mjcf-builtins.test.ts \
  tests/embodiment-urdf.test.ts tests/embodiment-cache.test.ts tests/embodiment-mjcf-property.test.ts
npx vitest run tests/simulate-run.test.ts tests/mujoco-worker.test.ts tests/simulator-adapter.test.ts \
  tests/sim-supervisor.test.ts tests/builtin-models-panel.test.tsx
# The cross-simulate row: the replay, the model-loss report, the rates, the panel.
KEPLER_MENAGERIE=.cache/conformance/mujoco-menagerie npx vitest run \
  tests/second-engine-urdf.test.ts tests/second-engine-urdf-load.test.ts \
  tests/cross-sim-replay.test.ts tests/cross-sim-model-loss.test.ts \
  tests/cross-sim-budget.test.ts tests/cross-sim-rate.test.ts tests/cross-sim-panel.test.tsx
# The Check column's surface: the four models, the panel's three surfaces, a run's frame, the demo.
KEPLER_MENAGERIE=.cache/conformance/mujoco-menagerie npx vitest run \
  tests/lie-panel-models.test.ts tests/lie-panel.test.tsx tests/lie-panel-runtime.test.tsx \
  tests/demo-lies.test.ts tests/physical-overlay.test.ts tests/physical-overlays.test.ts
```