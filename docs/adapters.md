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
