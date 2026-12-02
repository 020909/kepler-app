# Captures

Every PNG here was taken by `scripts/capture-surface.mjs`, one fresh offscreen window per scene, and
has a `.probe.txt` of the same tick beside it: the station, the surface's state attribute, the
heading, the row count, the size and the hash of the PNG. `tests/captures-paired.test.ts` fails on a
PNG with no probe. A picture with no reading beside it is decoration.

## Running the pass

```
~/.capy/work/kepler-mutex.sh l20-captures npx electron scripts/capture-surface.mjs docs/captures
```

Named scenes are captured instead of all of them. The harness sets `KEPLER_HIDDEN=1` and
`KEPLER_IPC_ONLY=1` in its own source before the application boots, so the app opens no window of its
own, and it prints the line it checks — `kepler-window: hidden true · visible false · windows 0 ·
ipc-only true` — before the first frame. A window that exists before a scene, or a visible window at
any point, fails the run.

Each frame also prints one manifest line, and `KEPLER_CAPTURE_MANIFEST=<path>` writes those to a file
instead of the default `manifest.txt`. Nothing in a manifest line is a timestamp, so two passes can be
compared:

```
npx electron scripts/capture-surface.mjs --compare docs/captures/manifest-run1.txt docs/captures/manifest-run2.txt
```

## The other two modes

- `--icons` reads `rail-icons-16.probe.txt` and `rail-icons-20.probe.txt` and writes
  `rail-icons.diff.md`, naming every misalignment with the number that broke it.
- `--crop` cuts the three demo screens out of `station-loop-1440x900`, `station-data-1440x900` and
  `station-train-1440x900` at the canvas rectangle each of those probes recorded, into `demo/`. A crop
  is an asset, not a frame, so it has no probe of its own: its `.crop.txt` names the frame it came
  from and that frame's hash.

## What is here

| Frames | What they are |
| --- | --- |
| `station-<station>-1280x800`, `…-1440x900` | every station the rail mounts — nine, including Home — at both sizes |
| `state-loading`, `state-partial`, `state-error`, `state-permission`, `state-done` | five of the eight words in `docs/states.md`, each from a surface that really reaches it; `empty` is `station-project-1280x800` |
| `rail-icons-16`, `rail-icons-20` | the same rail with `--rail-glyph` at each size, with `rail-icons.diff.md` |
| `polish-shell-*`, `polish-data-*`, `polish-train-*` | the shell with its agent dock, and two stations, at 1280x800, 1440x900 and 1680x1050 |
| `shell-200pct` | the shell at 200% zoom |
| `data-`, `deploy-`, `first-launch-`, `cross-sim-`, `attribution-`, `physical-`, `update-` | the panels and stations earlier rows were ticked on |

Two of the eight states are not here and cannot be: `cancelled` is drawn by `LoadingState`, which is
mounted nowhere, and no surface in this build exposes a stop a person can press; `offline` needs an
update feed, and an unsigned build's check answers `manual` — `update-1280x800.probe.txt` is the
evidence for both.
