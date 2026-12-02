# Cross-simulator comparison: what is real here

K8's intended second engine was PyBullet over URDF. **It cannot install on this machine**, so the
comparison that ships is one MuJoCo model under two physics configurations — a *solver variant*, not
a second engine. The same sentence is the label on the screen, in the report and in this document:
**solver variant, not a second engine**. Under it, on the same screen in the same glance, the panel
says **second engine: coming soon**, with the probe result that stops it: PyBullet publishes no macOS
wheel for the Python 3.11 this build pins, and its source build dies in its own zlib (`docs/probes.md`,
K0.9). Everything below is written to that distinction, and every number in it is either measured by a
named test or a named record, or it is not here.

## The cut line, with the error

PyPI publishes 220 `pybullet` releases and no `cp311` macOS wheel, so the interpreter falls through
to the 3.2.7 source build, which dies in its bundled zlib against the macOS 15.4 SDK
(`docs/probes.md`, K0.9):

```
examples/ThirdPartyLibs/zlib/zutil.h:128:26: note: expanded from macro 'fdopen'
  #define fdopen(fd, mode) NULL /* No fdopen() */
/Library/Developer/CommandLineTools/SDKs/MacOSX15.sdk/usr/include/_stdio.h:318:7: error: expected identifier or '('
```

`import pybullet` raises `ModuleNotFoundError`. K8.3 to K8.7 — the worker, `load`, `step`,
`reset`/`snapshot`/`restore` and the adapter with `no_mjcf` — are marked `[blocked]` in
`docs/LAUNCH-PLAN.md` for exactly that reason. They are not stubbed, not written against a mock, and
not counted as work. The two honest routes out are named in ADR-004: a Linux CPU run (where the
manylinux wheel exists) or the panel saying `second engine: coming soon` and the release note saying
it too. This chunk takes the second route and builds the labelled fallback properly.

## What the comparison measures

`src/main/sim/cross-sim.ts` replays **one joint command stream** through two configurations of the
same model, aligned on the same timestep and sampled every 10 ms, and reports:

| Field | Meaning |
| --- | --- |
| `kind` | always `solver-variant`; never anything that reads as a second engine |
| `links[]` | per link: largest position error in metres, largest rotation in radians, the first frame past either tolerance, and the contact count in each run at that frame |
| `worst` | the link that moved furthest — the one the heatmap highlights |
| `firstDivergenceT` | the earliest crossing on any link, so "where did they part" is one number |
| `engine.left` / `engine.right` | contacts, solver iterations, timestep and energy drift per side |
| `budget` | the bound the run obeyed: 60 s per engine, 2 minutes in total, cancellable |

The tolerance policy is explicit: **1 mm of position and 1e-3 rad of rotation**. A link past either
one has diverged. A crossing is reported with the contact count at that frame in both runs, because
"the trajectories separated at t=0.17 s, with a contact" is a claim someone can check and
"the simulations disagree" is not.

The same URDF and the same MJCF are also compared as *models* by `src/main/sim/model-loss.ts`: mass,
principal inertia and geom count per link, two `model` calls and no stepping. That report exists so
that a divergence between two files is never sold as an engine difference.

## The numbers

**One model, two solver regimes, 2 s.** Panda scene (`franka_emika_panda/scene.xml`), Newton/Euler
with 100 iterations against CG/RK4 with 20, both at a 2 ms step, 200 samples at 10 ms. Measured with
`compareSolvers` — the same call `tests/cross-sim-replay.test.ts` makes on the same model:

| Reading | Value |
| --- | --- |
| First crossing on any link | t = 0.010 s, on `link1`'s orientation |
| Worst link after 2 s | `left_finger`, 22.84 mm and 0.0409 rad |
| Largest position error of the run | 0.02284 m |
| Contacts during the run | 0 in both runs, so this divergence is numeric, not contact |
| Energy drift over 2 s | −0.358 J (Newton/Euler) against −0.326 J (CG/RK4) |
| Wall clock for both runs | 4.87 s |

The same comparison against itself is zero on every link, which is the control that makes the number
above mean something: `tests/cross-sim-replay.test.ts`, "keeps an identical model under 1 mm for two
seconds, per link".

**A contact-driven difference.** A ball dropped 0.15 m onto a floor, with only the contact stiffness
changed between the two sides, agrees exactly through free fall and first separates at **t = 0.170 s**
— the frame the ball lands, with a contact in both runs — and not one frame earlier. The analytic
landing time is 0.1749 s, so the measurement is the frame the arithmetic predicts: same file, "fires
a planted contact-stiffness difference on the frame the ball lands, not before".

**The two descriptions of the Panda are not the same model.** URDF against MJCF, from
`tests/cross-sim-model-loss.test.ts`:

| Field | URDF | MJCF | Difference |
| --- | --- | --- | --- |
| Total mass | 16.734 kg | 17.452 kg | 4.11% |
| Matched links | 9 | 9 | per-link mass differs by −40.1% to +364.4% |
| Largest named difference | — | — | `link2` mass, 3.0043 kg against 0.6469 kg, 364.4% apart |
| Geoms | 11 | 81 | the contact surfaces are not the same surface |
| Links only one file has | none | `link0`, `hand` | the URDF folds them into `link1` and `link7` |

Twenty-seven differences are named across the nine matched links (three fields each), so the report
is not a summary of a smell: it is a list of fields with both numbers and the file each came from.
That is the whole argument for the loss report: a divergence measured across these two files is a
difference between two descriptions, and calling it an engine difference would be a lie about the
file.

**Step rates**, from `docs/simulators-rate.json` (500 steps per configuration, one process per run):

| Model | Newton/Euler, 100 iterations | CG/RK4, 20 iterations |
| --- | --- | --- |
| Panda | 13,514 steps/s | 4,310 steps/s |
| G1 | 5,435 steps/s | 1,684 steps/s |
| Stretch | 2,732 steps/s | 1,818 steps/s |
| Crazyflie 2 | 71,429 steps/s | 16,129 steps/s |

Measured at load average 9.01 on 8 cores, and the record says so: a step rate on a shared laptop is a
property of the machine as much as of the solver. Nothing in the gate asserts against these numbers.

## What the URDFs are, and which of them compile

`docs/simulators-urdf.json` records each description with its upstream repository, its commit pin, its
licence and the sha256 of the file as installed. `sim/fetch_urdf.py` installs them into
`.cache/conformance/urdf/<id>/`, flattened, because MuJoCo's URDF importer resolves a mesh by basename
beside the model file and ignores the directory part of the URI.

| Model | Source, pin, licence | Compiles here |
| --- | --- | --- |
| Panda | `moveit/moveit_resources` `e1657c1`, Apache-2.0 | yes, `nq` 9, 9 joints — the same joint count as the Menagerie MJCF |
| G1 | `unitreerobotics/unitree_ros` `de7f712`, BSD-3-Clause | not attempted: the published mesh set is 116 MB and is not installed |
| Stretch | `hello-robot/stretch_urdf` `c8c6e27`, BSD-3-Clause-Clear | not attempted: the published mesh set is 32 MB and is not installed |
| Crazyflie 2 | `utiasDSL/gym-pybullet-drones` `781e434`, MIT | yes, as a single body: a URDF has no floating base, so the drone compiles static |

The record says "not attempted" rather than "passes" for the two whose meshes are not installed.
`tests/second-engine-urdf.test.ts` recomputes the digest of each installed file and checks that every
mesh the Panda description names is present by name; it skips, with the reason, on a checkout without
the cache.

## What this does not prove

- **That two engines agree.** The engine is the same on both sides. A solver-variant comparison
  measures numerical sensitivity, and the sentence it prints begins `solver variant, not a second
  engine` for that reason.
- **That either configuration is the physical truth.** A smaller timestep is not a calibration, and a
  converged solver is not a measurement of a real robot.
- **That a policy transfers.** Nothing here runs a policy.
- **That this is a cross-simulator panel.** It is a cross-regime panel; the second engine is a named
  gap, and `docs/capability-matrix.md` says so in the row K8 added.

## The panel and the demo

`src/renderer/src/stations/compare/CrossSimPanel.tsx` renders the report: a link selector, a
divergence series per link, a first-divergence marker, the two engine cards and the model-loss card.
The heatmap walks the model's own parent chain from the root to the selected link, so the node count
changes with the selection rather than only its colours (`heatmapChain` in
`src/shared/simulator-cross-sim.ts`, tested in `tests/cross-sim-panel.test.tsx`). It is a strip over
the model's tree, not a texture on a 3D mesh set: the mesh overlay belongs to the 3D viewer, and this
panel does not mount there yet.

The demo script is `docs/demo-cross-sim.md` and `tests/demo-cross-sim.test.ts` walks it headless. It
is a solver-variant demo. The label is on the screen, in the report and in the demonstration.

## Tests

| File | What it holds |
| --- | --- |
| `tests/second-engine-urdf.test.ts` | the URDF pin record, the installed digests, and that the Panda URDF compiles with the MJCF's joint count |
| `tests/second-engine-urdf-load.test.ts` | the worker loads a URDF, says which reader compiled it, samples a named body and refuses an unknown one |
| `tests/cross-sim.test.ts` | the comparison is deterministic against itself and can disagree (K8.19, K8.20) |
| `tests/cross-sim-replay.test.ts` | 600 frames each, an identical model inside 1 mm for 2 s, a planted contact difference firing on the landing frame, and the engine row |
| `tests/cross-sim-model-loss.test.ts` | the URDF-to-MJCF differences are named, and the same file against itself finds none |
| `tests/cross-sim-budget.test.ts` | the 60 s / 2 minute bound, a cancellation that leaves no worker, and a pre-cancelled run that starts none |
| `tests/cross-sim-rate.test.ts` | the rate record's shape and its own arithmetic |
| `tests/cross-sim-panel.test.tsx` | the panel: link selection, the marker, the engine cards, the heatmap node count |
| `tests/demo-cross-sim.test.ts` | the demo, headless and repeatable |
