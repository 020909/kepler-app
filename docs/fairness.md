# Fairness: when a comparison may be quoted

`src/main/evaluation/fairness.ts` decides eligibility before a number is read. Eight refusals, all
named in one pass:

| Code | What it means |
| --- | --- |
| `UNSEALED` | the reference-set root or suite version is missing |
| `SUITE_DIFFERENT` | the arms used different suite ids or versions |
| `SEEDS_DIFFERENT` | different seed lists, different paired counts, or a paired scene outside the declared seeds |
| `ENGINE_DIFFERENT` | different simulator or version |
| `RIG_DIFFERENT` | different machine or calibration record |
| `PREDICATE_CHANGED` | the success question moved between the arms |
| `INSUFFICIENT_TRIALS` | fewer paired scenes than the policy (default 30) |
| `SAME_POLICY` | both arms are the same checkpoint or controller |

`src/main/evaluation/interleave.ts` runs the arms: even scenes candidate first, odd scenes baseline
first, and `prepare(scene)` before each arm so the second one starts from the restored state. An arm
that cannot run is excluded, not counted as a failure; `pairedOf` already computes the paired
Newcombe interval and exact McNemar test from the resulting table.

## What the gate cannot see

- A correct table over a biased seed sample: the suite hash is the guard, not the gate.
- A predicate that is stable but wrong: a locked wrong question is still wrong.
- Operator drift between scenes: interleaving shares it, it does not remove it.
- A rig record that exists but is stale: calibration age is a separate check.

## Tests

`tests/fairness.test.ts` accepts the honest pair and refuses eight impostors;
`tests/interleave.test.ts` proves the order, the 60 preparations and the 63/200 against 200/200
table. The rigged cases live in `fixtures/fairness/cases.json`, so the bench and a reader see the same
list. `src/main/evaluation/fairness-stats.ts` attaches the cluster-robust interval and the
anytime-valid sequential answer from the sidecar to an eligible report. `pnpm ab:bench` writes
`docs/ab.json`: the honest pair is eligible and every fixture impostor is refused by its own code,
and `release:check` reads that file before a release.