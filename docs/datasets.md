# Datasets: identity, slices, statistics and the checks before a fit

`src/main/data/datasets.ts` treats a dataset as an object rather than a folder a table reads.

- **Identity** is a hash of the metadata and the sorted episode list. A moved folder keeps its id; an
  edited episode changes it. Nothing depends on a path.
- **Registry** lists records with format, episodes, fps, robot and licence; an unknown id is null.
- **Slice** is a deduplicated, ordered list of episode ids with its own hash. It is not a copy of the
  media, and the raw folder is untouched.
- **Statistics** per feature: mean, standard deviation, min, max, 1st and 99th percentiles. These are
  the numbers a checkpoint carries and an inference path must reproduce.
- **Split** is declared once, and an episode in two splits is refused by name with both splits.
- **Checks:** action outliers beyond six sigma above 0.1%, a dead camera below 0.01 variance, and a
  joint position outside its model limit by more than 1e-3.

## What a fit records about the dataset it read

`sim/train.py` takes `--dataset-id`, `--slice-ids` and `--split-hash`, filters its rows by episode id
rather than copying anything, and writes all three into `run.json` and into the checkpoint. A fit
therefore names the object, the slice and the split rather than a folder; `tests/datasets-gate.test.ts`
proves the slice was honoured by its sample count, not by the argument it was given.

## The two rungs that have no clock of their own

`src/main/data/rungs.ts` holds both, because both formats are holey in the same place.

- **RLDS** as DROID publishes it carries no timestamp per step. `rldsRate` reads a rate from the
  shard's metadata or takes one that was declared, marks a declared rate as declared, and refuses
  when there is neither: `scripts/rlds-convert.py` now requires `--fps` and says why.
- **rosbag2** can carry two clocks at once — the bag's receipt time and the simulator's `/clock` — with
  nothing in the format that maps them. `reportClocks` lists every domain it found and reports
  `missing` rather than choosing one for the person. A declared mapping is reported as declared, and
  which clock the episode stamps use.

## The Data station

`src/renderer/src/stations/data/` is the surface: a virtualised episode list, four filters, audit rows
with code, severity, episode, frame and reason, a slice builder that saves the filtered ids, a
histogram per feature with its unit, an empty state with three ways in, an error state that names the
corrupt file and offers `Exclude`, and an import wizard that detects LeRobot, RLDS, rosbag2 and MCAP
and refuses an unknown folder before anything is copied.

## What this module does not do

- It does not read Parquet or video. The callers pass values; the readers live in the intake ladder.
- It does not write the slice to disk. The record is the object a caller persists under app data.
- It does not prove a dataset is representative. A clean audit is a hygiene result, not a sampling
  guarantee.

## Tests

- `tests/datasets-registry.test.ts`: identity stability, registry lookup, slice deduplication, known
  statistics, a leaked split refused, a clean split hashed, and the three findings with their negatives.
- `tests/datasets-rungs.test.ts`: the RLDS rate refusal naming `fps`, the converter refusing to run
  without one, and a bag with two clock domains and no mapping.
- `tests/datasets-gate.test.ts`: audit, identity, slice, split and a fit that records all three.
- `tests/data-station.test.tsx`: one test per claim the station makes, including the row count under a
  thousand episodes and the listener-free inert state.