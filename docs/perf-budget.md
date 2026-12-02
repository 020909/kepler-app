# Performance budget

Measured on the beta machine: 2020 Intel MacBook Pro, 2.0 GHz i5-1038NG7, 8 cores, 16 GB, no GPU, macOS 26.5.1.
A target without a measurement is a wish, and a measurement without the metric it measured is a rumour. So this
file has a column for the baseline a target must beat, a column for what was measured, and a refusal in the
first column when there is no baseline yet. `tests/launch-docs.test.ts` reads the table: every cited baseline
key must exist in `docs/baseline.json`, and a row with no baseline must name the chunk that will measure it.

| Budget | Target | Baseline it must beat | Measured | How | Chunk |
| --- | --- | --- | --- | --- | --- |
| Cold start to first paint | 3.0 s | no first-paint baseline yet; `launch.coldMs` is window load, a different metric | 1216 ms median (n=8, every launch on a profile directory that did not exist, load 5.0-7.9 on 8 cores), first contentful paint 844 ms; the old 462 ms window load was a different, earlier event | `scripts/measure-launch.mjs`: spawn to the `first-paint` entry added to `performance.timeOrigin` | K0, K17 |
| Warm start to first paint | 1.8 s | no first-paint baseline yet; `launch.warmMs` is window load | 1182 ms median (n=8, one shared profile warmed once before the series, load 5.4-9.5 on 8 cores, one of the eight sampled above the core count), first contentful paint 856 ms | the same script, cold and warm interleaved so a drifting machine cannot be mistaken for a profile | K17 |
| App RSS and CPU, 30-minute session | 600 MB RSS | no baseline yet; this is the first 30-minute session measured | 555 MB median total RSS (p95 606.3, max 641; 388–641 over 176 samples at 10.3 s and 1808 s), CPU 0 % median (p95 0.7, max 1.2), demo project open on a hidden window with a screencast held for the whole session (4815 frames), load 0.92–5.15 on 8 cores | `~/.capy/work/kepo/l13-session.csv` and `l13-session.mjs`, packaged `0.9.0-beta.1` dmg sha256 `b4e51712…` | K20 |
| Renderer RSS, demo project | 600 MB | `rss.rendererBytes` is 116.1 MB on the empty shell, so a real project has 483.9 MB of room | 217 MB median, p95 285, max 286, min 193 over 117 samples at a 5.1 s interval for 602 s, demo project open and the rail walked, 1223 screencast frames so the renderer was drawing, load 3.33-5.00 on 8 cores; the four processes together read 561 MB median and 658 MB p95 | `scripts/measure-memory.mjs --mode session`, `~/.capy/work/kepo/l21-session.csv` | K17 |
| Memory growth over 50 station navigations | under 5 % | no baseline yet; this is the first fifty-navigation test here | 8 MB over 50 navigations, 0.16 MB each, 3.9 % of a 205 MB baseline taken after a V8 collection; the retained series reads 207, 208, 209, 210, 211, 268, 213, 215, 213, 213 MB every five navigations, so the early +1 MB per five flattens instead of climbing, and the raw series sawtooths between 205 and 283 with its last ten samples 7 MB above its first ten. A second run of the same test read 0.22 MB each and 5.37 %, missing the ceiling by 0.37 points on the same flattening shape, so the honest figure is 0.16-0.22 MB per navigation | `scripts/measure-memory.mjs --mode leak`, `~/.capy/work/kepo/l21-leak.csv` | K17 |
| First interaction, first keystroke | 60 fps, one frame | no baseline yet; this is the first keystroke latency measured here | 10 ms cold (n=8) and 6 ms warm (n=8), keydown to the frame after the loop's sentence field changed, measured after first paint so it never inflates a start | `scripts/measure-launch.mjs`, `~/.capy/work/kepo/l21-launch.csv` | K17 |
| Station first paint, cached | 150 ms | no baseline yet; this is the first per-station measurement | click on a rail entry to the second frame after that station's body exists, demo project open on the packaged app: Project 33.0, Code 32.4, Record 32.5, Train 32.0, Data 32.8, Visualise 87.8, Replay 33.3, Evaluate 32.6, Home 33.1 ms (Visualise p95 187.4 and max 187.4, the one tail above the ceiling), 12 samples per station, frame cadence 16.7 ms, load 5.95-6.44 on 8 cores, judged | `scripts/measure-first-paint.mjs`, written to `~/.capy/work/kepo/l21-first-paint.csv` | K16 |
| Viewport interaction | 60 fps, 30 fps resource mode | no baseline yet | not measured | frame budget print | K17 |
| Marker update, 2,000 findings | 100 ms | no baseline yet; K5 measures the panel's own finding-to-marker mapping | 0.33 ms for 2,000 findings, load 5.47 on 8 cores, judged | `tests/lie-panel-marker-budget.test.ts`, one warm pass then one measured pass | K5 |
| Episode list, 10,000 rows | 200 DOM nodes | no baseline yet | 37 rows in the window of a 10,000 row list at offset 120,000; the list itself is not yet wired to the window | `tests/shell-load.test.ts` computes the window; no DOM count | K17 |
| Palette index, 2,000 runs and 1,000 files | answer inside a frame | no baseline yet | 2.5 ms to index 3,000 items, 28.3 ms for a query, printed not judged at 13.86 load per core on 8 cores | `tests/shell-load.test.ts`, load-guarded | K14 |
| MuJoCo 10 s diagnostic, four models | 30 fps of kept frames, no NaN | tests.simulate-run is the evidence; no four-model baseline before K2 | panda 5,000 steps in 264 ms (18,939 steps/s), g1 633 ms (7,899), stretch 415 ms (12,048), crazyflie 115 ms (43,478); 313 frames each | `simulateModel` on `.venv` MuJoCo 3.4.0, 1 December 2026 | K2 |
| A/B run, 30 states | 12 minutes | no baseline yet | not measured | the run's wall clock | K6 |
| Agent smoke test p95 | 30 s | no baseline yet; this is the first bounded smoke run measured | 2.0 ms p95 over 15 runs of 200 MuJoCo steps through the real worker, harness p95 0.77 ms, load 2.9 on 8 cores, judged | `tests/agent-smoke-budget.test.ts`, nearest-rank p95 over one free-falling box | K12 |
| Deploy halt | 50 ms | no baseline yet | not measured | 100 iterations | K13 |

`docs/baseline.json` carries the older measured side: the commit, the machine, the dmg's bytes and digest, two
suite runs, cold and warm **window load**, renderer and main RSS, and free disk. Its launch number is window
load, which is a main-process callback that fires when the document has loaded and says nothing about whether
anything was painted — so the two start rows above no longer cite it as a measurement of first paint, and their
`Measured` cells carry the first-paint number taken from the renderer's own `paint` entry instead. A number that
is not the target's metric is not evidence for the target, and a baseline table that has quietly changed its
metric is worse than one that says which metric it holds.

Three things this page will not claim. MuJoCo's step rate is not promised because no four-model measurement
exists, and the one-body probe on this machine is not a robot. And every number in the station, start, session
and leak rows was taken on a **hidden** window of the packaged application, so none of them is a claim about
what a person sees with a GPU present: this machine has none, and the Visualise row's 187 ms tail is raster cost
that a GPU would change and this measurement cannot. The renderer's 600 MB is for the demo project, and the
empty shell's 116 MB says nothing about a loaded scene, so the row reads the project with the demo open and
says so.