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

## What this module does not do

- It does not read Parquet or video. The callers pass values; the readers live in the intake ladder.
- It does not write the slice to disk. The record is the object a caller persists under app data.
- It does not prove a dataset is representative. A clean audit is a hygiene result, not a sampling
  guarantee.

## Tests

`tests/datasets-registry.test.ts`: identity stability, registry lookup, slice deduplication, known
statistics, a leaked split refused, a clean split hashed, and the three findings with their negatives.