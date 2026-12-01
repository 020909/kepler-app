# Performance budget

Measured on the beta machine: 2020 Intel MacBook Pro, 2.0 GHz i5-1038NG7, 8 cores, 16 GB, no GPU, macOS 26.5.1. A target without a measurement is a wish; this file keeps both columns and never replaces one with the other.

| Budget | Target | Measured | How | Chunk |
| --- | --- | --- | --- | --- |
| Cold start to first paint | 3.0 s | 1.2-1.8 s warm (A/B run, 053f8c43) | `scripts/launch-baseline.mjs`, then the capture harness | K0, K17 |
| Warm start to first paint | 1.8 s | 1.2-1.8 s | the split harness | K17 |
| Renderer RSS, demo project | 600 MB | to be measured in K17 | process sample over a 30-minute session | K17 |
| Station first paint, cached | 150 ms | to be measured in K16 | the capture harness | K16 |
| Viewport interaction | 60 fps, 30 fps resource mode | to be measured in K17 | frame budget print | K17 |
| Episode list, 10,000 rows | 200 DOM nodes | to be measured in K17 | the virtualization test | K17 |
| MuJoCo step rate, four models | recorded, not promised | to be measured in K2 | the worker's own timing | K2 |
| A/B run, 30 states | 12 minutes | to be measured in K6 | the run's wall clock | K6 |
| Agent smoke test p95 | 30 s | to be measured in K12 | the pipeline's own timing | K12 |
| Deploy halt | 50 ms | to be measured in K13 | 100 iterations | K13 |

The baseline file `docs/baseline.json` carries the commit, the machine and the dmg bytes. The A/B warm-launch numbers are carried from `KEPLER_CONTEXT.md`, not re-measured here, and the release note says which numbers are fresh.
