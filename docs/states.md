# States

One row per surface and state, and the test that proves it. A surface may not be reachable in a
state this page does not list, and a row with no test is a state nobody has seen work.

The vocabulary is fixed: **empty** (nothing is there and here is the way in), **loading** (the
machine is working and says what it is doing), **partial** (some of it has arrived and the rest has
not), **error** (something failed and the code says which), **permission** (a key, a folder or a
capability is missing), **offline** (the endpoint or the worker is not answering), **cancelled**
(a person stopped it), **done** (the work completed).

## Every surface

| Surface | State | What it prints | Test |
| --- | --- | --- | --- |
| Whole window | Render failure in one panel | The panel's name, a code and `Reload`; the rest of the window stays | `tests/panel-boundary.test.tsx` |
| Whole window | Nothing open | The rail, the context bar and a station that says why it is empty | `tests/stations-states.test.tsx` |
| Settings sheet | Value refused | The rule's sentence under the row, the row marked, and the save count | `tests/settings-live.test.tsx` |
| Settings sheet | Model unreachable (401) | A code, a sentence, and the sheet still usable | `tests/settings-live.test.tsx` |
| Settings sheet | Zero quota | `No GPU hours remain this week` before a run is launched | `tests/settings-live.test.tsx` |
| Settings sheet | Read-only cache root | `That folder is read-only… Choose a folder you can write to.` | `tests/settings-live.test.tsx` |
| Settings sheet | Secret present | The field says `stored in the keychain` and never shows the value | `tests/settings-live.test.tsx` |
| Command palette | Empty result | `Nothing in this project matches “…”.` | `tests/palette.test.tsx` |
| Context bar | A fact with no value | `no project`, `no robot`, `no world`, `no run pair` | `tests/context-facts.test.tsx` |
| Context bar | Target not attached | The option is listed, disabled, and says `not attached` | `tests/context-facts.test.tsx` |
| Empty state (shared) | Empty | A title, one line, exactly one action | `tests/stations-states.test.tsx` |
| Error state (shared) | Error | A code, a sentence, one next step | `tests/stations-states.test.tsx` |
| Loading state (shared) | Loading | What is happening, and a cancel when cancelling is real | `tests/stations-states.test.tsx` |
| Loading state (shared) | Partial | `N of M · percent` | `tests/stations-states.test.tsx` |
| Loading state (shared) | Cancelled | `Nothing is running now`, and no error role | `tests/stations-states.test.tsx` |
| First launch | Empty folder | `no robot, no dataset and no run… nothing here is broken` | `tests/stations-states.test.tsx` |
| First launch | Unknown capability | The row says which file would settle it | `tests/stations-states.test.tsx` |
| First launch | No model | The step is skippable and every station stays usable | `tests/stations-states.test.tsx` |
| Project | No folder | `No project` with `Open a folder` | `tests/project-station.test.tsx` |
| Visualise | No dataset | `No dataset open` with `Open a folder` | `tests/stations-states.test.tsx` |
| Visualise | Dataset unreadable | `Could not read`, the label, the reason, `Nothing was changed on disk` | `tests/stations-states.test.tsx` |
| Visualise | Dataset with no episodes | `No episodes` with `Choose another folder` | `tests/stations-states.test.tsx` |
| Train | No folder | The station's own empty sentence and its controls | `tests/stations-states.test.tsx` |
| Record | No rig | The board renders and `connect rig` refuses in its own words | `tests/stations-states.test.tsx` |
| Right dock | No tab to show | Falls back to the first tab in the layout | `tests/shell-selection.test.tsx` |
| Rail | Station not live | A sentence that says what would make it live | `tests/rail-availability.test.tsx` |

## What is not built yet

Recorded here rather than implied by a blank space:

- **Offline** is not reachable in this build, and it is not in the agent pane either — that sentence
  does not exist. The update check is the one channel an offline answer could come from, and for an
  unsigned build its own status word is `manual`, because there is no feed to be offline from:
  `docs/captures/update-1280x800.probe.txt` reads `update status: manual`. A station whose worker
  dies shows the panel boundary's error, not an offline state of its own.
- **Cancelled** is drawn by `LoadingState` and mounted nowhere. No attempt, operation, run or scan in
  this build exposes a stop a person can press, so the state exists as a component and as a test and
  never as a frame.
- **Permission denied** exists for the model key and the cache root. It does not exist for a
  folder Kepler cannot read, which shows `Could not read` with the operating system's reason.
- **No station's first state is a sentence without a way out any more.** Replay, Code, Evaluate and
  Home each drew theirs as a block of their own prose; all four draw the shared `EmptyState` now, and
  each action is pressed in `tests/stations-empty-actions.test.tsx`. The shell's fallback for a station
  with no body was the last place a heading could appear with a sentence and no control, and it is
  deleted rather than styled.
- **The error states are mostly the panel boundary's.** `components/surface-matrix.ts` lists, per
  surface, whether an error is drawn by the surface itself (`Data`, `Train`, `Deploy`) or by the panel
  boundary with a code and a `Reload`. A surface that grew its own error panel without the table
  saying so fails `tests/stations-state-matrix.test.tsx`.
- **Busy states exist on the four surfaces that do work** — Project, Data, Train and Evaluate — and
  the other four cannot be loading, because nothing they draw takes time to arrive.
