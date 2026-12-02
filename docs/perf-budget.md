# Performance budget

Measured on the beta machine: 2020 Intel MacBook Pro, 2.0 GHz i5-1038NG7, 8 cores, 16 GB, no GPU, macOS 26.5.1.
A target without a measurement is a wish, and a measurement without the metric it measured is a rumour. So this
file has a column for the baseline a target must beat, a column for what was measured, and a refusal in the
first column when there is no baseline yet. `tests/launch-docs.test.ts` reads the table: every cited baseline
key must exist in `docs/baseline.json`, and a row with no baseline must name the chunk that will measure it.

| Budget | Target | Baseline it must beat | Measured | How | Chunk |
| --- | --- | --- | --- | --- | --- |
| Cold start to first paint | 3.0 s | no first-paint baseline yet; `launch.coldMs` is window load, a different metric | 462 ms window load on an empty profile | `KEPLER_SMOKE=1`, fresh profile, `windowReadyMs` | K0, K17 |
| Warm start to first paint | 1.8 s | no first-paint baseline yet; `launch.warmMs` is window load | 462 ms window load on the same profile | the same launch, second time | K17 |
| App RSS and CPU, 30-minute session | 600 MB RSS | 511 MB median total RSS (p95 574, max 625; 369–625 over 149 samples at 10.7 s and 1587 s — 26.4 min, not the 30 this row names), CPU 0 % median (p95 0.7, max 3.2), demo project open on a hidden window with a screencast held for the whole session (5250 frames), load 0.92–69.23 on 8 cores | `~/.capy/work/kepo/l13-session.csv` and `l13-session.mjs`, packaged `0.9.0-beta.1` dmg sha256 `b4e51712…` | `~/.capy/work/kepo/session2.csv`, packaged `0.9.0-beta.1` at `4a3df34ca` | K20 |
| Renderer RSS, demo project | 600 MB | `rss.rendererBytes` is 116.1 MB on the empty shell, so a real project has 483.9 MB of room | 116.1 MB, empty shell, one renderer | hidden launch, `ps` after a 6 s settle | K17 |
| Station first paint, cached | 150 ms | no baseline yet | not measured: no capture pass ran in the shell lane | the capture harness | K16 |
| Viewport interaction | 60 fps, 30 fps resource mode | no baseline yet | not measured | frame budget print | K17 |
| Marker update, 2,000 findings | 100 ms | no baseline yet; K5 measures the panel's own finding-to-marker mapping | 0.33 ms for 2,000 findings, load 5.47 on 8 cores, judged | `tests/lie-panel-marker-budget.test.ts`, one warm pass then one measured pass | K5 |
| Episode list, 10,000 rows | 200 DOM nodes | no baseline yet | 37 rows in the window of a 10,000 row list at offset 120,000; the list itself is not yet wired to the window | `tests/shell-load.test.ts` computes the window; no DOM count | K17 |
| Palette index, 2,000 runs and 1,000 files | answer inside a frame | no baseline yet | 2.5 ms to index 3,000 items, 28.3 ms for a query, printed not judged at 13.86 load per core on 8 cores | `tests/shell-load.test.ts`, load-guarded | K14 |
| MuJoCo 10 s diagnostic, four models | 30 fps of kept frames, no NaN | tests.simulate-run is the evidence; no four-model baseline before K2 | panda 5,000 steps in 264 ms (18,939 steps/s), g1 633 ms (7,899), stretch 415 ms (12,048), crazyflie 115 ms (43,478); 313 frames each | `simulateModel` on `.venv` MuJoCo 3.4.0, 1 December 2026 | K2 |
| A/B run, 30 states | 12 minutes | no baseline yet | not measured | the run's wall clock | K6 |
| Agent smoke test p95 | 30 s | no baseline yet; this is the first bounded smoke run measured | 2.0 ms p95 over 15 runs of 200 MuJoCo steps through the real worker, harness p95 0.77 ms, load 2.9 on 8 cores, judged | `tests/agent-smoke-budget.test.ts`, nearest-rank p95 over one free-falling box | K12 |
| Deploy halt | 50 ms | no baseline yet | not measured | 100 iterations | K13 |

`docs/baseline.json` carries the measured side: the commit, the machine, the dmg's bytes and digest, two suite
runs, cold and warm window load, renderer and main RSS, and free disk. Its launch number is window load, not
first paint, so the two start rows above refuse to claim a target is met until a first-paint measurement
exists; a number that is not the target's metric is not evidence for the target.

Two targets are already refused rather than guessed. MuJoCo's step rate is not promised because no four-model
measurement exists, and the one-body probe on this machine is not a robot. The renderer's 600 MB is for the demo
project, and the empty shell's 116 MB says nothing about a loaded scene, so K17 measures the project rather than
carrying the shell number forward.