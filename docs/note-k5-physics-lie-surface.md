# K5 note: physics lie checks, the surface

What the person sees when a file lies about its own physics, what proves it, and what this build
still does not do. Every number here was read from a run on 2 December 2026; nothing is estimated.

## What shipped

| Piece | Where | What it does |
| --- | --- | --- |
| The lie panel | `src/renderer/src/stations/code/WorkspacePanel.tsx` | Groups findings by severity and file with a count per group, filters by severity, steps with `F8` / `Shift+F8`, and names the input a scan could not read |
| The marker half | `src/renderer/src/stations/code/workspace-markers.ts` | One finding with a line becomes one Monaco marker on that line |
| The 3D half | `src/renderer/src/stations/spatial/physical-overlays.ts` | Inertia ellipsoids from the principal moments, frame axes at every joint origin, primitive collision shapes, contact points only from a runtime trace |
| The fix | `src/main/overlay/index.ts`, `src/main/ipc/overlay.ts` | `Declare degrees` and `Fix scale` preview the exact overlay bytes, write `.kepler/overlay.v1.yaml`, and undo back to the previous bytes |
| The run's findings | `src/renderer/src/stations/spatial/RuntimeLiePanel.tsx`, `runtime-lies.ts` | A runtime finding's own instant (`t=0.412 s`) becomes a frame index and the playhead lands there; a finding about the whole run says `whole run` |
| The demo lie | `fixtures/lies/demo-degrees/` | One MJCF whose compiler block says `radian` and whose shoulder range is `-170.0 170.0`; one command resets it |

## Green, with counts

```
tests/lie-panel.test.tsx                 4 passed
tests/lie-panel-runtime.test.tsx         4 passed
tests/lie-panel-marker-budget.test.ts    1 passed
tests/lie-panel-models.test.ts           2 passed   (needs the Menagerie cache; skips without it)
tests/demo-lies.test.ts                  4 passed
tests/physical-overlay.test.ts           6 passed
tests/physical-overlays.test.ts          4 passed
tests/workspace-panel.test.tsx          10 passed
```

The four-model Check is real on this machine: Panda and Crazyflie produce no finding at all, G1
produces two `COLLISION_GEOMETRY_MISSING` warnings and Stretch one, and a planted degree lie in the
Panda is caught by code and marked on its line. The marker update on a 2,000-finding project
measured **0.33 ms** against a 100 ms ceiling at load 5.47 on 8 cores, so the ceiling was judged
rather than declined.

## The captures, and what they are worth

`scripts/capture-lie-panel.mjs` renders the panel on `fixtures/lies/demo-degrees` at 1280×800 and
1440×900 from the built application's own main process, presses the Code shortcut, reads the panel
out of the DOM, then presses `Declare degrees` and reads the review it opens.

The probe is the evidence; the PNG is decoration, and this run proves why. The two `review` captures
are **byte-identical** to the two `found` captures (digests `dd15e861…` and `d9716ff6…` in both
states), because a hidden offscreen window on this Mac does not repaint. The script flags that in its
own log — `review/1280x800 repeats found/1280x800 — the PNG is NOT evidence for that state` — and the
paragraph below is the DOM reading instead.

```
panel            ready
filters          All 1 · Errors 0 · Warnings 1
rows             invariant:UNITS_SUSPECT_DEGREES:robot.xml:12:shoulder_pan
group            warning:robot.xml  count 1
run panel        absent — "No run in this project yet"
physical view    robot.xml · Mass unknown (the finding's subject is a joint, not a link)
review opened    overrides.joints.shoulder_pan.angle_unit
review diff      schema_version: 1.0.0 / target_embodiment: robot.xml / overrides.joints.shoulder_pan.angle_unit: deg
overflow        0 px at both widths
```

## Not true yet, said plainly

- **The overlay is not read back by discovery.** After `Apply fix` the row stays on the list, because
  the scan reads the model file and does not yet consult `.kepler/overlay.v1.yaml`. The panel says
  what it wrote instead of pretending the row cleared. The fix's own demo therefore demonstrates a
  recorded, non-destructive correction — not a disappearing finding.
- **The run panel has no feed in the product path.** `Simulate 10 s` returns frames, contacts and a
  hash, and does not hand the panel a trace or runtime findings; the panel is written against a
  store slot (`useWorkspaceDiagnostics.setRun`) that nothing in the app writes yet. The demo's third
  step, "the physics lie panel shows no blocking findings", needs that one wiring in
  `src/main/sim/run.ts` and `BuiltinModelsPanel.tsx`, which this lane does not own.
- **K5.23 is open.** Its gate is a person who has never seen the app finding the planted lie and
  applying the fix unaided. Nobody is awake tonight, so it is marked `[blocked]` in the plan rather
  than claimed.
