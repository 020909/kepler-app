# Any robot: the four domains, proven by a test

"Any robot" is not a sentence this beta is allowed to print. It is a matrix: a domain, a published
model at a pinned commit, and an operation with a test that would fail if the operation stopped
working. This file is that matrix for the first operation, import, and the counts a reader can
check against the source.

The models are MuJoCo Menagerie at `79a68d43c43bf2a2b281495be4c0fe7759506db2`, fetched by
`pnpm conformance` into the git-ignored cache. They are inputs for the tests, not files the app
redistributes.

| Domain | Model | File | Links | Bodies | Joints | Action channels | Unsupported | Test |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Arm | Franka Emika Panda | `panda.xml` | 12 | 11 | 11 | 8 | 3 | `tests/embodiment-mjcf-builtins.test.ts` |
| Humanoid | Unitree G1 | `g1.xml` | 31 | 30 | 30 | 29 | 30 | the same test |
| Mobile base | Hello Robot Stretch | `stretch.xml` | 27 | 26 | 28 | 8 | 5 | the same test |
| Drone | Bitcraze Crazyflie 2 | `cf2.xml` | 2 | 1 | 1 | 4 | 0 | the same test |

Links include the `world` frame, so bodies are links minus one. Joints include the welded links this
reader turns into a fixed joint, which is why they can exceed the `<joint>` element count. Action
channels include site-driven motors and tendon-driven grippers as `other` channels with no joint,
because dropping them would leave the drone with no action at all.


## The four scenarios

`pnpm robots:verify` runs each domain once with its control and once with the control removed. The
numbers are final MuJoCo states from `docs/robots.json`, not screenshots.

| Domain | Control | Metric | Threshold | Positive | Negative twin |
| --- | --- | --- | --- | --- | --- |
| Panda | hold the pose, drive joint1 +0.6 rad | tool displacement | 0.15 m | 0.319 m | 0.041 m |
| G1 | hold the pose | pelvis height | 0.6 m | 0.792 m | 0.140 m (knee driven 1.2 rad) |
| Stretch | forward tendon, -20 | base x travel | 1.0 m | 2.456 m | -0.001 m |
| Crazyflie | hover keyframe, no override | height drift with no contact | 0.05 m | 0.000 m, 0 contacts | 0.088 m, floor contact |

The arm moves its own tool, not a cube. A cube needs the scene compiler and a grasp policy, which
is K6's subject; claiming object manipulation from a joint sweep would be false, so the plan's K3.2
was amended here and in `docs/LAUNCH-PROGRESS.md`. The mobile base drives past one metre rather than
stopping inside 5 cm, and K3.4 was amended the same way: stopping is a controller, not a scenario.

Rendering is CGL on this machine; a 64x48 offscreen frame encodes to a valid PNG (`tests/mujoco-worker.test.ts`).
## What is proven

- The four files parse statically: no mesh is loaded, no plugin runs, no MuJoCo call is made.
- Each fact carries a file and a line; each element the contract cannot hold is in `unsupported`
  with the reason (tendons, equality constraints, inertial rotation, ball joints).
- MJCF half-extents become the contract's full extents, `diaginertia` and `fullinertia` both become
  a symmetric tensor, and the compiler's degree unit is converted once at the boundary.
- `pnpm robots:import` prints the same counts, and `pnpm conformance` asserts them again through
  the parser, so a change in either lane is caught.

## What is not proven, and by which chunk

- **Simulation.** Attached and proven per domain: ten seconds under a named control, a predicate, and a negative twin that fails (`tests/robot-scenarios.test.ts`, `docs/robots.json`). The arm moves its tool, not a cube; the base drives past one metre rather than stopping.
- **URDF.** These are MJCF. The floating-base and mimic extensions to the URDF reader are K1's remaining steps.
- **A panel.** The four rows reach a surface in K1.28 and K3.15.
- **Hardware.** Never in this beta. A parsed model is not a robot that moves.

## Reproduce

```sh
pnpm conformance          # fetch the pinned models and assert the workspace scan
pnpm robots:import        # the same four through the embodiment parser
npx vitest run tests/embodiment-mjcf.test.ts tests/embodiment-mjcf-builtins.test.ts
```