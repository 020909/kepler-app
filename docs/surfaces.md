# Surfaces

Every surface the shell mounts, with two things recorded for each: what a person sees on a fresh
launch with nothing configured, and the one thing they do there.

The launch gate K15.25 is a stronger claim than that, and it is the table below: **every surface has
a first state, a worst state and a way out**, each cell naming the code that draws it.
`tests/surfaces-gate.test.ts` parses this page and fails if a cell is empty, if a cell names a file
that does not exist, if a cell names no file at all, or if a station the shell mounts has no row. A
surface may only escape a cell by writing **Not built**, followed by what would be built — never by
leaving it blank.

The three columns:

- **First state** — the fresh launch, nothing configured, nothing opened. What is on screen before a
  person has done anything, and the one control that starts them.
- **Worst state** — the failure that matters for that surface: the refusal, the empty, the
  unreachable, the halted. Not every error it can raise — the one that leaves a person stuck.
- **Way out** — the control, sentence or route that ends it. A way out that exists only as a key a
  person cannot see does not count; it is named here so the difference is visible.

The per-surface paragraphs under the table carry the reason where a cell needs a sentence.
`tests/stations-surfaces.test.ts` holds the older, narrower promise on this page — one paragraph and
one primary action per station — and both tests read the same file.

| Surface | First state | Worst state | Way out |
| --- | --- | --- | --- |
| Project | `src/renderer/src/stations/project/ProjectStation.tsx` `ProjectStation` — `EmptyState` "No project" with `actionLabel="Open a folder"` | `src/renderer/src/stations/project/ProjectSurface.tsx` `ProjectSurface` — a `refused` capability row from `capabilityRows` (`src/renderer/src/stations/project/capability.ts`), with `unknownsOf` printing the file that would settle it | `src/renderer/src/stations/project/ProjectSurface.tsx` `ProjectSurface` — the `data-project-rescan` button calls `readRoot` (`src/renderer/src/state/open-folder.ts`), and the entry points call `setStation` |
| Code | `src/renderer/src/stations/code/Workbench.tsx` `Workbench` — `EmptyState` "Open a project" with `actionLabel="Open folder"`, whose action opens the platform dialog; the Change view's own empty state is `EmptyState` "Nothing proposed yet" over `openFolderFlow` (`src/renderer/src/state/open-folder.ts`) | `src/renderer/src/stations/code/FileTree.tsx` `FileTree` — `wb-refusal`, from `treeRefusal` written by `openProject` (`src/renderer/src/state/workbench.ts`) when a folder will not walk | `src/renderer/src/stations/code/FileTree.tsx` `FileTree` — `data-tree-escape` "Choose another folder" calls `chooseFolder` (`src/renderer/src/state/open-folder.ts`) |
| Record | `src/renderer/src/stations/record/RigPanel.tsx` `RigBoard` — the all-grey board and `data-rig-connect` "Connect robot" | `src/renderer/src/stations/record/RigPanel.tsx` `RigBoard` — `data-rig-refusal`, `role="alert"`, holding the refusal `rigConnect` returned or the sentence that this window has no bridge | `src/renderer/src/stations/record/RigPanel.tsx` `RigBoard` — the same `data-rig-connect` control, relabelled "Reconnect", retries the connection |
| Train | `src/renderer/src/stations/train/LaunchPanel.tsx` `LaunchAbsent` — "No attempt yet" and "Compose a command", which focuses `[data-runbar-command]` | `src/renderer/src/stations/train/TrainStation.tsx` `TrainStation` — `data-unstarted` holding `refusedSentence` (`src/renderer/src/stations/train/launch.ts`), and the `unknown` attempt whose `attemptLine` says the process may still be alive | `src/renderer/src/stations/train/RunBar.tsx` `RunBar` — a new command, and `LaunchPanel` starts the next attempt from it |
| Data | `src/renderer/src/stations/data/DataStation.tsx` `DataStation` — the `empty` branch over `emptyCopy` (`src/renderer/src/stations/data/data.ts`), three `data-way` buttons | `src/renderer/src/stations/data/DataStation.tsx` `DataStation` — the `error` branch over `corruptIndex`, `data-error-file` naming the file that did not read, `role="alert"` | `src/renderer/src/components/StationSurface.tsx` `bodyFor` — `onAction` answers `open-folder` with `openFolderFlow`, `import` with the Project station and `generate` with the loop |
| Visualise | `src/renderer/src/stations/episode/EpisodeStation.tsx` `Nothing` — `EmptyState` "No dataset open" over `openFolderFlow` | `src/renderer/src/stations/episode/EpisodeStation.tsx` `Unreadable` — "Could not read", the folder, the reader's reason, and "Nothing was changed on disk" | `src/renderer/src/stations/episode/EpisodeStation.tsx` `Unreadable` — `data-episode-open` "Choose another folder" calls `openFolderFlow` |
| Replay | `src/renderer/src/stations/compare/CompareStation.tsx` `CompareStation` — `EmptyState` "Nothing read yet" over `openFolderFlow`, and the same component for "No pair to compare" and "No interval to draw" | `src/renderer/src/stations/compare/CompareStation.tsx` `CompareStation` — `data-compare-refusal`, carrying the code from `refusalFor` (`src/renderer/src/stations/compare/compare.ts`) inside the shared `ErrorState` | `src/renderer/src/stations/compare/CompareStation.tsx` `CompareStation` — the shared component's one action, "Choose another folder", calls `openFolderFlow`, on all four dead ends |
| Evaluate | `src/renderer/src/stations/compare/EvaluateStation.tsx` `EvaluateStation` — `data-evaluate="absent"` with `EmptyState` "No project open" over `openFolderFlow`; with a folder open and nothing loaded it is `EmptyState` "No comparison loaded", whose action loads the named file | `src/renderer/src/stations/compare/EvaluateStation.tsx` `EvaluateStation` — `data-evaluate-refused`, the "Not claim eligible" list of codes and sentences, and `data-evaluate-note="error"` for a document that would not read | `src/renderer/src/stations/compare/EvaluateStation.tsx` `EvaluateStation` — `data-evaluate-read` "Load" reads another document, and the empty state's own action does the same from the pane a person is looking at |
| Replay — cross-simulator panel | `src/renderer/src/stations/compare/CrossSimDoor.tsx` `CrossSimDoor` over `src/renderer/src/stations/compare/CrossSimPanel.tsx` `CrossSimPanel` — the two labels (`solver variant, not a second engine`, `second engine: coming soon`) and the empty sentence "No comparison yet", with `Compare` beside them | `src/renderer/src/stations/compare/CrossSimDoor.tsx` `CrossSimDoor` — `data-cross-sim-refusal` carrying the main process's own sentence, "no interpreter with MuJoCo answers on this machine, so there is no second run to compare" | `src/renderer/src/stations/compare/CrossSimPanel.tsx` `CrossSimPanel` — the `Compare` control on the same panel asks `src/main/ipc/panels.ts` again once an interpreter answers; what is **Not built** is a way inside the app to build the one the refusal names |
| Replay — attribution panel | `src/renderer/src/stations/compare/AttributionPanelView.tsx` `AttributionPanel` — `data-attribution="empty"` with the module's own "No passing baseline to compare" and the sentence naming the two step logs to point at | `src/renderer/src/stations/compare/AttributionPanelView.tsx` `AttributionPanel` — `data-attribution="error"` naming the artifact that is missing, from `src/main/attribution/panel.ts` `attributionPanel`, and `data-attribution="refused"` for a log that is there and will not parse | Not built — the panel has no picker: a run's two step logs are named by the window (`attribution-failed`, `attribution-baseline`) and what would be built is a pair of file fields reading the folder's own `physics/*.jsonl` |
| Code — physical diff panel | `src/renderer/src/stations/code/PhysicalDiffPanel.tsx` `PhysicalDiffPanel` — `data-physical="absent"`, "No model change is open", with what a model proposal is reviewed as | `src/renderer/src/stations/code/PhysicalDiffPanel.tsx` `PhysicalDiffPanel` — `data-physical="refused"` naming the side that would not read, or the model that would not parse | `src/renderer/src/stations/code/AgentPane.tsx` `AgentPane` — a proposal against an `.xml` model in the Agent tab is what fills this panel; there is nothing to press on the panel itself |
| Home | `src/renderer/src/stations/loop/LoopStation.tsx` `LoopStation` — the sentence field, the `data-loop-try` chips, and `EmptyState` "Nothing has run yet" under them, whose action puts an example in the field; `RecentWork` still draws nothing when the record holds nothing | `src/renderer/src/stations/loop/LoopStation.tsx` `LoopStation` — `data-loop-answer` with `data-loop-refusal="yes"`, the `refused` phase `checked` writes (`src/renderer/src/state/loop-run.ts`) | `src/renderer/src/stations/loop/LoopStation.tsx` `LoopStation` — the field and `data-loop-run`: editing the sentence and pressing Run begins again from the refusal |

## What the audit changed

Four of those ways out did not exist before this pass, and the repointing of five more is the reason
the table could be filled honestly at all.

**Every "Open a folder" button on a fresh launch was a no-op, and that was five surfaces.** Project,
Visualise (twice), Evaluate and the first launch all called `openRoot(state)`, which is the store's
*selector* for the folder that is currently open. On an empty launch it returns `null` and changes
nothing, so the one control a stranger meets first did nothing at all; `Cmd O` worked, and nothing
said so. They now call `openFolderFlow` in `src/renderer/src/state/open-folder.ts`, which is the
keymap's own path extracted into a function; Project's `Rescan` was the same bug and now re-reads
through `readRoot`.

**Replay had a sentence and no control, four times.** `docs/states.md` recorded this as unbuilt and
it was: no evaluations open, no pair to compare, a refusal, no interval — each a `<div class="standing">`
with prose. Each now carries `data-compare-open`. **Code's tree refusal** was the same shape: a folder
that will not walk printed `wb-refusal` and left `Cmd O` as the only exit, so `FileTree` now offers
`Choose another folder`. **Visualise's unreadable folder** said "Nothing was changed on disk" and
stopped there; `Unreadable` now offers the folder dialog.

**K15.20 turned four of those first states into the shared component.** Code, Replay, Evaluate and
Home each drew a block of this build's own prose as their first state: a `.standing` div, a
`wb-standing` div, a note beside a button, and — on Home — nothing under the composer at all. They are
`EmptyState` now, `src/renderer/src/components/StationSurface.tsx` has no fallback left (a fallback
there was a heading and a sentence for a station with no body), and the evidence is two tests:
`tests/stations-states.test.tsx` walks all nine first states and requires a control in each and none of
the "nothing here" blocks without one, and `tests/stations-empty-actions.test.tsx` presses each of the
four actions and looks at what moved — the folder dialog, the workbench's root, Home's field.

**Data's three ways in were inert in the application.** The station has always reported its actions
through an `onAction` prop, and the shell mounted it with none, so every button went nowhere outside
a test. `StationSurface` now answers the three: `open-folder` opens a folder, `import` goes to the
Project station where the wizard is, and `generate` goes to the loop, which is the surface that
writes demonstrations.

## Home (Loop)

The call that composes the other six. Idle, it is one question and one field: what should the
robot learn. A person types a sentence, presses Enter, and watches nine steps run with the claim
that came out at the end. **Primary action: type what the arm should do.** The station is live on a
machine with nothing open, because its only input is a sentence.

The refusal is the state worth reading. An impossible sentence stops at the reachability step —
`the gripper opens 0.05 m and the wide cup is 0.08 m across` — having written no file, and the way
out is not a button of its own: the sentence is still in the field, and the two chips beside it are
the two things this machine answers differently. A `failed` run puts its detail in the same place.

## Project

What this folder can and cannot say. Four rows — robot, dataset, runs, physics checks — each with
the file it was read from, the unknowns listed together with the file that would settle each, the
stations that are live for this folder, one `Rescan`, and the import wizard. **Primary action: open a folder** (and, once one is open, import a robot or a dataset). This is the surface a stranger
meets first, so it never shows a number it cannot name a source for.

The worst state here is not an error: it is a row that reads `refused`, or an unknown with no value.
Both print the file that would settle them, which is why the row underneath them is "What would
settle the rest" rather than a retry button — nothing is broken, one fact is absent.

## Code

The policy source, its config, and the join between them. The file tree, the editor and the change
that was proposed against them; the agent's view is one switch away rather than the point of the
station. **Primary action: open a policy repository.**

The station has no empty state of its own: with no folder it is the workbench's, on the Workbench
view. The change and agent views under it are reached by a proposal or a deep link and are empty in
their own words until one exists.

## Record

The take, the task card, the rig and the judgement at the moment of release. The Record draws over
whatever station is behind it, because a rig is recorded against the thing on screen. **Primary action: attach a rig.**

Everything about this surface is the worst state: the board is grey until something is attached, an
amber cell carries the fix in its own words, and a take does not count until the board is green. The
one control, `Connect robot`, is also the way out, which is why it becomes `Reconnect` once it has
either failed or succeeded.

## Train

The fit as a process Kepler owns. Expectations before the number exists, the budget, the lanes and
the checkpoints; a launch that refuses when the preflight rows do not pass. **Primary action: paste
a training command.**

Two states are refused rather than reported as failure. An attempt whose process nobody can see is
`unknown`, never `failed` — it may still be alive on a cluster. And a launch the launcher would not
start puts the launcher's own words in `data-unstarted`; the way out is the Run bar above it, not a
retry button on the refusal.

## Data

What a dataset is, what the checks found in it, and exactly what a fit would read if it started
now. The station is a view over a record rather than a browser over a folder, so it opens honestly
empty until something imports one: an empty dataset says so instead of drawing a plausible one.
**Primary action: open a dataset.**

A corrupt index is the worst state and it names its file. `Exclude` never touches the raw data — it
is a record beside the dataset — and the sentence says so. The station's actions leave through
`onAction`; the shell is what answers them.

## Visualise

The episode list, which is the dataset's object. Every episode with its task, length and the
revision it was read from; the table is the centre, the inspector is its evidence, and the strip at
the bottom says what the keys do. **Primary action: open a dataset and choose an episode.**

Three ways to have no table: nothing open, a folder that would not read, and a dataset with no
episodes. The middle one is the one that used to dead-end, so it carries the folder dialog itself.

## Replay

Two evaluations read together: the same seeds on one axis, one transport, and the difference
between playback and reconstruction. **Primary action: point Kepler at two evaluations that share a
seed range.**

Four dead ends, and none of them is an error: no folder, no pair that shares a prefix, a refusal
because the two samples differ, and no interval because neither evaluation has rollouts. Each says
which and offers the folder dialog, because another folder is the only thing that changes any of
them.

## Evaluate

The number and its design, together. The brief says what finished, what changed because of it and
which rows need a person; the statistics say when nothing happened. **Primary action: point Kepler
at an evaluation output.**

The refusal that matters is "Not claim eligible": a list of codes with a sentence each, printed
above the number rather than instead of it, so a person reads the reason beside the value it
disqualifies. The way out is a different document, which is the `Load` beside the file field.


## The three doors

Three surfaces were built, tested and unreachable — the cross-simulator panel, the attribution panel
and the physical diff — and each is now drawn where a person can get to it. The distinction they were
stuck behind is the one this page exists for: a component its own test renders is a component, and a
surface a person can open is a door.

**Cross-simulator** (`CrossSimDoor` in Replay, beside the divergence ledger). One model, two solver
regimes, and the one control that runs both. It carries both labels in every state, because a screen
that showed a comparison without saying it is a solver variant would be the claim K8 must not make.
What it cannot do on this machine is run: the comparison needs an interpreter that imports MuJoCo,
and the refusal says so in the main process's own words rather than showing an empty plot.

**Attribution** (`AttributionPanel` in Replay, under the divergence ledger). Where the failed run left
its baseline, which joint moved, and the ablations that flip the outcome when they are removed. Every
number and sentence is `attributionPanel`'s; the panel places them and composes nothing. A folder with
no baseline says that, and a step log that is missing is named — the two absences are different and
neither is a silence.

**Physical diff** (`PhysicalDiffPanel` in Code's Change view, under the source diff). The same patch
read twice: the lines a reviewer reads on one side and the links, joints, inertia and frames it moves
on the other, each with the line it was read from, and the conventions the change rests on printed
underneath. It fills from a proposal the agent's record holds against an `.xml` model, and it is empty
— in words that say what to propose — when there is none.

## What no surface does

No station claims a hardware result, a paid provider or a real training run. Every surface that
touches a number prints `Simulation only` in the context bar above it, and the claims guard fails
the build if the copy slips.

## Not built

Named here rather than implied by a cell that reads as finished:

- **Data: `Exclude` from the corrupt-index state, and `Save slice`.** Both are reported through
  `onAction` and `StationSurface` does not answer them, so they are drawn and inert in the
  application. What would be built: an exclusion record beside the dataset keyed by episode index —
  `DataStation` already keeps that list for the findings path — and a slice writer on the main side,
  which has no channel yet. The finding-level `ExcludeControl` in the ready state is built and local.
- **Offline as a state of its own.** A station whose worker dies shows the panel boundary's error,
  not an offline state. `RigBoard`'s refusal is the closest thing and it is specific to the rig.
- **A permission state for a folder Kepler cannot read.** `Unreadable` prints the operating system's
  reason and offers another folder; it does not distinguish "not allowed" from "not a dataset".
