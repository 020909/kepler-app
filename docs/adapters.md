# Writing an adapter

An adapter is the boundary between Kepler and one thing it drives: a robot, a sensor, a dataset, a
simulator, a policy, a trainer, an evaluator, a compute target or a deployment target. It is not a
second graph and it is not a wrapper around a wrapper. It is a small typed surface with a close list
of refusals, and it lives in `src/shared/adapters/` so main and the window read the same contract.

## The three calls every adapter has

Every interface in `src/shared/adapters/types.ts` extends `Adapter<Code>`:

- `probe(root)` answers whether the adapter recognises what is at a folder, with a confidence, a
  sentence and the files the answer rests on.
- `capabilities()` returns an operation-by-operation `CapabilityManifest`: `supported`, `unsupported`
  with a reason, or `needs` with the requirement that would change the answer.
- `health()` returns `ok`, `degraded` or `unavailable`, a sentence and the time checked.

Calls that can fail return `AdapterResult<T, Code>`, never a bare throw for expected refusals. The
`Code` is a closed union on the interface, so a caller can branch on `code` and print `message`.

## The nine families

| Family | Interface | It owns |
| --- | --- | --- |
| Robot | `RobotAdapter` | the shared `Embodiment`, its tool frames and its link/joint tree |
| Sensor | `SensorAdapter` | one `SensorSpec`, its calibration and one read |
| Dataset | `DatasetAdapter` | `DatasetIndex`, `DatasetVerifyResult` and the intake ladder |
| Simulator | `SimulatorAdapter` | loading a `ScenePlan`, stepping a session and the physics audit |
| Policy | `PolicyAdapter` | metadata, checkpoint loading and one inference |
| Trainer | `TrainerAdapter` | `LaunchPlan`, launch and resume through the attempt record |
| Evaluator | `EvaluatorAdapter` | a `PairedResult` and its `Estimate` |
| Compute | `ComputeAdapter` | targets, submit, poll and cancel |
| Deployment | `DeploymentAdapter` | validate, deploy and roll back |

The domain methods reuse the existing types rather than restating them: `DatasetIndex` and
`DatasetVerifyResult` from `shared/lerobot.ts`, `PairedResult` from `shared/paired.ts`, `Estimate`
from `shared/stats.ts`, `PhysicsAudit` from `shared/physics-audit.ts`, `IntakeReport` from
`shared/intake.ts`, and `LaunchPlan`/`AttemptRecord` from `shared/attempt.ts`.

## SO-101 as the example

`src/shared/adapters/so101.ts` exports two adapters.

`SO101_ROBOT` is the complete case: it carries `SO101_EMBODIMENT`, probes the built-in published
URDF, publishes the embodiment's capability answers, and reports its health from the links and
joints that exist in the table. It does not start a process or read a device.

`SO101_SIMULATOR` is the honest incomplete case. It probes the scene as buildable, says `needs`
with the requirement `a MuJoCo backend attached to the simulator adapter`, reports `unavailable`, and returns
`SIM_BINARY_MISSING` from `load`/`audit`. A simulator that cannot step is a refusal with a code, not
an adapter that pretends to have run.

Policy metadata is where chunked VLAs, reasoning policies and scripted controllers meet:

```ts
const metadata: PolicyMetadata = {
  name: 'act-pusht/9f3c',
  family: 'vla',
  action: { representation: 'joint-delta', dimension: 6, chunkSteps: 16, unit: 'rad' },
  observation: { cadenceHz: 30, keys: ['observation.images.overhead'], shape: null },
  control: { boundary: 'remote', trust: 'agent-approved', latencyBudgetMs: 250 },
};
```

A scripted controller sets `chunkSteps: 1` and `boundary: 'onboard'`; a reasoning policy can set
`representation: 'token'`, a low cadence and a long latency budget. The shape is shared because the
three questions are the same even when the numbers differ.

## Adding one

1. Reuse a shared type for the domain payload. If none exists, add it to `src/shared/`, not beside
   the adapter.
2. Implement the interface, including the closed error union. Do not return `null` for a refusal.
3. Keep static inspection and executable loading separate. Discovery is read-only; a worker that
   loads a file runs only with an approval record and a timeout.
4. Add a test that exercises `probe`, every capability answer and a refusal. `tests/adapters.test.ts`
   is the example; `tests/invariants.test.ts` covers the findings an adapter may produce.
5. If the adapter represents a machine, register it through `src/shared/embodiment/registry.ts`; do
   not hard-code an id in a station.

Adapters must not import renderer code. `tests/main-renderer-boundary.test.ts` is the guard.

## Verify

```sh
npx vitest run tests/adapters.test.ts tests/embodiment-so101.test.ts tests/invariants.test.ts
```

## The MJCF reader

`src/shared/embodiment/from-mjcf.ts` is the static MuJoCo reader, and
`src/main/embodiment/mjcf-builtins.ts` is the confined loader for the four published models. It is
not an adapter in the nine-family sense; it is the import path a Robot adapter calls before a
Simulator adapter sees the model.

- **Static only.** No mesh is loaded, no plugin runs, no `mujoco` call is made. A mesh's bounds are
  unknown, and a mesh scale more than 100x from 1 is reported rather than corrected.
- **One body can carry several joints.** A body with no joint is a weld and gets a fixed joint; a
  body with a free joint gets a floating one. A ball joint is reported with its line, because the
  contract has no quaternion joint.
- **Defaults are resolved first.** `<default>` and `childclass` change what an attribute means, so the
  reader merges them before it reads a body, joint, geom or actuator.
- **Units at the boundary.** `angle="degree"` is converted once; the contract stays radians and
  metres, and the source convention says `wxyz` because that is what MJCF wrote.
- **Confined.** `loadMjcfFile` refuses a path outside its root, and the include reader refuses an
  include outside the model's directory. A refusal is an `unsupported` finding, never a read.
- **Cached by bytes.** `src/main/embodiment/cache.ts` keys the parsed JSON on the sha256 of the file,
  writes by rename and treats a corrupt entry as a miss.

Run it:

```sh
pnpm robots:import                              # the four models, through the parser
npx vitest run tests/embodiment-mjcf.test.ts tests/embodiment-mjcf-builtins.test.ts
npx vitest run tests/embodiment-urdf.test.ts tests/embodiment-cache.test.ts
```

The parser is also asserted in `pnpm conformance`, so a model that changes at the pin is caught
twice: once by the workspace scan and once by this reader.
## The simulator adapter

`src/main/sim/adapter.ts` implements the simulator family over MuJoCo: `probe` checks that the
model file is inside the folder it was given, `capabilities` says simulation is supported, render
needs a window server, and GPU is refused, `health` loads the model and closes the worker, and
`loadModel` returns a session whose `reset` and `step` speak the contract's `SimulatorState`.

For a published model, `load(plan)` refuses because a plan is not a model file, and `audit(folder)`
refuses until the audit reader lands in K4. The SO-101 is the opposite case: `src/main/sim/desk.ts`
compiles a plan and steps it, so its `load(plan)` is real. A refusal with a sentence is the contract's
answer; an empty success would be a lie.

`src/main/sim/registry.ts` resolves the four published models by id. `src/main/sim/desk.ts` is the SO-101: it compiles a desk plan with the existing `physicsScene`, loads the file from a temp directory and removes it on close, which is what replaced the shared `SIM_BINARY_MISSING` refusal. `src/main/sim/supervisor.ts`
restarts a crashed worker at most three times and keeps its stderr tail for a crash file.
`src/main/sim/run.ts` is the ten-second diagnostic the Simulate button calls; it writes a bounded
JSONL step log through `src/main/sim/step-log.ts`.

Protocol 2 is in `docs/protocol-v2.md`. The tests are `tests/mujoco-worker.test.ts`,
`tests/simulator-adapter.test.ts`, `tests/sim-supervisor.test.ts` and `tests/simulate-run.test.ts`.
### The two engines, and which of them is an adapter

| Engine | Where it lives | State on this machine |
| --- | --- | --- |
| MuJoCo 3.4.0 | `sim/mujoco_worker.py` behind `src/main/sim/mujoco.ts`, wrapped by `src/main/sim/adapter.ts` | the only engine that steps: loads, resets, steps, reports contacts and a state hash |
| PyBullet | nowhere: no module, no wheel | refused at install, so there is no second adapter and the cross-simulator diff runs as a labelled solver variant |

The MuJoCo adapter is the reference for the family. It is a process boundary rather than an import,
because a simulator that segfaults must not take the window with it: `probe` is static and checks the
model file is inside the folder it was given, `health` loads the model and closes the worker, and a
step that exceeds its budget kills the worker instead of hanging. The supervisor restarts a crashed
worker at most three times and keeps its stderr tail for the crash file.

```sh
pnpm robots:import                              # the four published models through the parser
npx vitest run tests/simulator-adapter.test.ts tests/sim-supervisor.test.ts
npx vitest run tests/mujoco-worker.test.ts tests/simulate-run.test.ts
```

The PyBullet adapter does not exist, and the reason is recorded rather than implied. `pip install
pybullet` was tried on this Intel Mac twice: PyPI has no `cp311` wheel and the source build fails in
bundled zlib, which is in `docs/probes.md` under K0.9. ADR-004 made that failure a cut line, so
`src/main/sim/cross-sim.ts` compares two MuJoCo runs and says `solver variant, not a second engine`
in the sentence it prints, and the panel says `second engine: coming soon`.

A second engine, when one can install, is the same contract in a different process: a Python worker
that speaks protocol 2, an adapter in `src/main/sim/` that owns its lifecycle, a `probe` that is
static, and a refusal with a code when it cannot step. It does not get a parallel copy of the
comparison: `cross-sim.ts` already takes two run traces and a tolerance, so the second engine feeds
the same function the labelled variant feeds today.
