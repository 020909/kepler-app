# Failure attribution: from a time to a cause

Two pieces, both measured:

1. **`src/main/attribution/align.ts`** joins a failed run to a passing baseline on one clock and
   reports the first qpos, qvel, contact-depth or frame-arrival departure, with the joint, the frame
   and the magnitude. No overlap is a sentence (`no overlapping frames`), not a clean bill.
2. **`src/main/attribution/counterfactual.ts`** ranks single-factor ablations by outcome-flip rate
   with a Wilson interval. It is the causal test, not a correlation: the failed episode is replayed
   with one factor removed, and the outcome is counted.

## Verdicts

| Verdict | When | What it says |
| --- | --- | --- |
| `cause` | at least one ablation flips, with two or more trials | the leading factor, its flip count and interval |
| `coupled` | every ablation has trials and none flips | no single cause is named; pairwise work is next |
| `insufficient` | every ablation has fewer than two trials | nothing is ranked |

## What it cannot prove

- That the ranked factor is the only cause. Single-factor ablations miss interactions.
- That the failure is real rather than a broken predicate; the sealed suite's predicate hash is the
  guard for that.
- That a policy fix transfers. The A/B gate decides whether a change improved the outcome.
- That one run is a population. The report prints the trial count; two trials is a floor, not power.

## Bench and tests

`pnpm attribute:bench` writes `docs/attribution.json` for the three planted cases. The tests are
`tests/attribution-align.test.ts` and `tests/attribution-ranking.test.ts`.
