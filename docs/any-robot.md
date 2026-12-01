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

## What is proven

- The four files parse statically: no mesh is loaded, no plugin runs, no MuJoCo call is made.
- Each fact carries a file and a line; each element the contract cannot hold is in `unsupported`
  with the reason (tendons, equality constraints, inertial rotation, ball joints).
- MJCF half-extents become the contract's full extents, `diaginertia` and `fullinertia` both become
  a symmetric tensor, and the compiler's degree unit is converted once at the boundary.
- `pnpm robots:import` prints the same counts, and `pnpm conformance` asserts them again through
  the parser, so a change in either lane is caught.

## What is not proven, and by which chunk

- **Simulation.** Attached: each model steps ten seconds on MuJoCo 3.4.0 with a finite state, a hash and a bounded log (`tests/simulate-run.test.ts`). K3 adds one scenario per domain with a predicate and a negative twin.
- **URDF.** These are MJCF. The floating-base and mimic extensions to the URDF reader are K1's remaining steps.
- **A panel.** The four rows reach a surface in K1.28 and K3.15.
- **Hardware.** Never in this beta. A parsed model is not a robot that moves.

## Reproduce

```sh
pnpm conformance          # fetch the pinned models and assert the workspace scan
pnpm robots:import        # the same four through the embodiment parser
npx vitest run tests/embodiment-mjcf.test.ts tests/embodiment-mjcf-builtins.test.ts
```