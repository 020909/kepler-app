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

## What is not built

- The ONNX export and its parity check (K13.4-5): no ONNX runtime is pinned in this environment.
- The mock controller is `sim/supervisor.py`: a heartbeat past the watchdog latches a stop, a
  command outside its limits is clamped, and only an acknowledgement clears the latch. The Deploy
  station that calls it, and the global HALT, are not built.
- The Deploy station, the armed checklist and the global HALT (K13.13-14).
- A real robot. Never in this beta; the capability matrix says deploy is not demonstrated on hardware.

## Tests

`tests/deploy-envelope.test.ts`: a valid envelope, a wider one, a slow watchdog, an inverted
geofence, a halt past the age, a clamp, a compatibility mismatch and a simulated dry run.