# The physics lie catalogue

These are the checks that catch a model or a run that is wrong without throwing. The static eleven
live in `src/shared/invariants/index.ts`; the runtime thirteen live in `runtime.ts` and read a step
trace. `pnpm lies:bench` runs one crafted case per runtime check plus a healthy control and writes
`docs/lies.json`; a miss or a false positive exits 1.

| Code | Severity | What it catches | Threshold |
| --- | --- | --- | --- |
| `INERTIA_NOT_PHYSICAL` | error | a tensor that is not positive definite or breaks the triangle inequality | — |
| `MASS_MISSING_DYNAMIC` | error | a free dynamic body with no inertial or mass <= 0 | — |
| `JOINT_LIMITS_INVERTED` | error | lower above upper | — |
| `UNITS_SUSPECT_DEGREES` | warning | a radian limit above 2π | 2π |
| `QUAT_ORDER_UNDECLARED` | warning | a quaternion with no declared order | — |
| `QUAT_NOT_UNIT` | error | norm away from one | 1e-6 |
| `TIMESTAMPS_NOT_MONOTONIC` | error | a stream that goes backwards | — |
| `STREAM_SKEW_EXCEEDS_POLICY` | warning | a measured skew above policy | 16.6 ms |
| `FRAME_GAP` | error | a joint, sensor or tool naming no link | — |
| `COLLISION_GEOMETRY_MISSING` | warning | a visual mesh with no collision shape | — |
| `TRIALS_BELOW_POLICY` | warning | a result under the paired-trial policy, with its interval | 30 |
| `GRAVITY_UP_AXIS_INCONSISTENT` | error | gravity not opposite the declared up axis | cosine -0.9 |
| `MESH_SCALE_OFF_BY_1000` | warning | a mesh scale more than 100x from 1, the mm-in-a-metre signature | 100x |
| `ACTUATOR_SATURATION` | warning | a control pinned at its limit for more than 5% of frames | 5% |
| `CONTACT_PENETRATION_EXCEEDS` | error | a body inside another by more than 1 mm | 1 mm |
| `CONTROL_RATE_ABOVE_SENSOR_NYQUIST` | warning | control faster than half the observation rate | sensor/2 |
| `ACTION_UNITS_MISMATCH` | error | data 10x past a joint limit, the degree/radian signature | 10x |
| `CAMERA_INTRINSICS_OUT_OF_RANGE` | error | a focal length or principal point outside the image | — |
| `CAMERA_FRAME_NOT_IN_TF` | error | a camera mounted on a frame no link provides | — |
| `NAN_DIVERGENCE` | error | a non-finite state, with its frame | — |
| `RESET_NONDETERMINISTIC` | error | two resets with different state hashes | — |
| `CLOCK_DOMAIN_UNMAPPED` | warning | a stream clock with no mapping to the run clock | — |
| `DEAD_ACTUATOR` | warning | a control channel constant for the whole run | 1e-9 spread |
| `JOINT_LIMIT_VIOLATED_IN_DATA` | error | a recorded joint outside its model limit | 1e-3 |
| `SOLVER_EJECTION` | error | a flag from the existing per-substep audit, reported in this registry | — |

## What this catalogue cannot see

- **Solver ejection.** The existing audit in `src/main/audit/physics.ts` reads a different log format
  (per-substep body movement). Its flags are accepted into this registry as `SOLVER_EJECTION`; the
  substep arithmetic is not duplicated.
- **Self-collision at zero.** The `Geometry` contract has no position or rotation per shape, so a
  link's shapes cannot be placed in its frame. Reporting an overlap from local extents would be a
  guess; the check is not written and K4.15 carries the gap.
- **A wrong success predicate.** A predicate that scores the wrong thing looks healthy to every
  check here. The sealed suite's predicate hash is the guard for that, not this catalogue.
- **Calibration drift over time.** A camera with plausible intrinsics that are stale is not visible
  without a measurement date and a tolerance; `SensorCalibration.measuredAt` is carried but not judged.

## False-positive policy

A warning is a fact with a threshold, not a failure. The corpus requires zero findings on the
healthy control. A new check lands with a case in `lies.ts`, its positive and the healthy negative,
or it does not land.