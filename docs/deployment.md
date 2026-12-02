# Deployment, simulated

The beta ships a deployment path, and every part of it is labelled simulated. No policy reaches a
physical robot in this build.

## The envelope

`src/shared/deploy/types.ts` and `docs/schemas/safety.v1.json` define `SafetyEnvelope`: per-joint
position, velocity and torque limits, a watchdog age, a geofence and a latched soft stop.
`validateEnvelope` refuses an envelope wider than the model's own limits, a watchdog slower than
100 ms, an inverted geofence and a joint the embodiment does not have.

## The gate

- `watchdogHalt(age, watchdog)` stops motion past the age.
- `clampCommand(value, lower, upper)` bounds a command and says it clamped.
- `compatibility(policy, embodiment)` checks action dimension, unit and rate, and names each field.
- `dryRun` computes commands, compares them and applies nothing; the sentence says so.
- `latencyHistogram` reports p50, p95 and p99 over the samples it was given.

## The export

`sim/export_onnx.py` writes a checkpoint as an ONNX graph, built with `onnx.helper` from the
checkpoint's own weights rather than exported from a framework: MatMul, Add, Relu, MatMul, Add, and a
multiply by the scale the policy was trained on. `onnx.checker` runs on the file that is on disk, and
a sidecar (`policy.onnx.json`) carries the input and output widths, the scale, the opset and the
digest of the checkpoint it came from. A graph without its sidecar is refused, because a driver that
has to guess the scale produces plausible garbage.

`sim/onnx_parity.py` then compares the graph with a numpy forward pass written from the checkpoint, on
twenty fixed observations, at 1e-4. A seeded perturbation of one weight makes that check fail, which
is what makes it a check rather than a ceremony. `src/main/deploy/onnx.ts` is the same two steps as
functions this build calls.

## The station and the halt

The Deploy station shows the target, the envelope and its findings, a four-item checklist
(acknowledged, envelope, compatibility, dry run), the dry run's own numbers, and a HALT. The arm
button is disabled while any item is missing, and the sentence beside it says which.

`HaltArbiter` in `src/renderer/src/stations/deploy/deploy.ts` is one keydown listener for the life of
the window, reading its state from the object rather than from the render that installed it. `Esc`
halts while a deployment is active and does nothing while none is, so the key keeps its other
meanings. The stop is a latch: a second press keeps the first reason, and only an acknowledge clears
it.

## The watchdog, measured

`sim/watchdog_bench.py` drives the shipped `Supervisor` for a hundred halts and prints every sample,
p50/p95/max, the overshoot past the threshold, and the load average with the core count. Its measured
result is in `docs/notes/K13.md`; the countable fact — 100 of 100 latched — is asserted on every run,
and the latency is judged only when the machine is not busier than its cores.

## What is not built

- A deployment to a real robot, a fleet or a customer. Never in this beta; the capability matrix says
  deploy is not demonstrated on hardware.
- A hardware watchdog. The 50 ms threshold is a decision in a simulated supervisor, timed on this
  machine; a motor amplifier's own stop has not been measured here and is not claimed.
- The ONNX export has not been run against a real ACT or SmolVLA checkpoint: the weekly GPU quota is
  exhausted until 5 December, so the checkpoint it exports is one this build trained locally.
- The Deploy station is not registered in the shell: its component and its tests exist, and the
  station id it needs is a diff reported to the orchestrator rather than taken from another lane.

## Tests

`tests/deploy-envelope.test.ts`: a valid envelope, a wider one, a slow watchdog, an inverted
geofence, a halt past the age, a clamp, a compatibility mismatch and a simulated dry run.