# Surfaces

One paragraph per station: what it is for, and the one thing a person does there. Every station
declares its primary action in `design/shell.ts` (`STATIONS[].action`), and
`tests/stations-surfaces.test.ts` fails if a station has none or if this page skips one.

## Home (Loop)

The call that composes the other six. Idle, it is one question and one field: what should the
robot learn. A person types a sentence, presses Enter, and watches nine steps run with the claim
that came out at the end. **Primary action: type what the arm should do.** The station is live on a
machine with nothing open, because its only input is a sentence.

## Project

What this folder can and cannot say. Four rows — robot, dataset, runs, physics checks — each with
the file it was read from, the unknowns listed together with the file that would settle each, the
stations that are live for this folder, one `Rescan`, and the import wizard. **Primary action: open a folder** (and, once one is open, import a robot or a dataset). This is the surface a stranger
meets first, so it never shows a number it cannot name a source for.

## Code

The policy source, its config, and the join between them. The file tree, the editor and the change
that was proposed against them; the agent's view is one switch away rather than the point of the
station. **Primary action: open a policy repository.**

## Record

The take, the task card, the rig and the judgement at the moment of release. The Record draws over
whatever station is behind it, because a rig is recorded against the thing on screen. **Primary action: attach a rig.**

## Train

The fit as a process Kepler owns. Expectations before the number exists, the budget, the lanes and
the checkpoints; a launch that refuses when the preflight rows do not pass. **Primary action: paste
a training command.**

## Data

What a dataset is, what the checks found in it, and exactly what a fit would read if it started
now. The station is a view over a record rather than a browser over a folder, so it opens honestly
empty until something imports one: an empty dataset says so instead of drawing a plausible one.
**Primary action: open a dataset.**

## Visualise

The episode list, which is the dataset's object. Every episode with its task, length and the
revision it was read from; the table is the centre, the inspector is its evidence, and the strip at
the bottom says what the keys do. **Primary action: open a dataset and choose an episode.**

## Replay

Two evaluations read together: the same seeds on one axis, one transport, and the difference
between playback and reconstruction. **Primary action: point Kepler at two evaluations that share a
seed range.**

## Evaluate

The number and its design, together. The brief says what finished, what changed because of it and
which rows need a person; the statistics say when nothing happened. **Primary action: point Kepler
at an evaluation output.**

## What no surface does

No station claims a hardware result, a paid provider or a real training run. Every surface that
touches a number prints `Simulation only` in the context bar above it, and the claims guard fails
the build if the copy slips.
