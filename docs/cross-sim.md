# Cross-simulator comparison: what is real here

K8's intended second engine was PyBullet over URDF. It cannot install on this machine: PyPI has no
`cp311` macOS wheel in any of its 220 releases, and the 3.2.7 source build fails in its bundled zlib
against the macOS 15.4 SDK (`docs/probes.md`). ADR-004 made that the cut line, so the fallback is
what is actually built:

**`src/main/sim/cross-sim.ts` runs one MuJoCo model under two physics configurations** — solver
Newton or CG, integrator Euler or RK4, iteration count and timestep — and reports where the two
trajectories part company. It is labelled `solver-variant` and its sentence begins
`solver variant, not a second engine`. It shows how much a result depends on numerical choices. It
does not prove two engines agree, and it is not a substitute for one.

## What the report says

| Field | Meaning |
| --- | --- |
| `kind` | always `solver-variant` |
| `left`, `right` | the two configurations, by name |
| `frames` | aligned samples at 10 ms |
| `maxDivergence` | the largest per-joint difference, in radians or metres |
| `firstDivergenceT` | the first sample above the tolerance, or null |
| `leftHash`, `rightHash` | the final state hashes, so a re-run can be checked |

## What it does not prove

- That MuJoCo and another engine agree on contact, friction or actuation. The engine is the same.
- That either configuration is the physical truth. A smaller timestep is not a calibration.
- That a policy transfers. It is a diagnostic of numerical sensitivity, not of behaviour.

## Tests

`tests/cross-sim.test.ts` runs the real worker on the Panda scene: a configuration against itself
diverges by zero, and Newton/Euler/100 against CG/RK4/20 reports a finite divergence over more than
ten frames. The panel (K8.13) and the loss report (K8.12) are still open.
