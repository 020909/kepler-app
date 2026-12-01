# Training: the two recipes the beta can afford

The beta trains on Kaggle, with a 30-hour weekly GPU quota and a 12-hour session cap. Two recipes
exist, both declared in `src/main/remote/recipes.ts`:

| Recipe | Epochs | Batch | Quantisation | LoRA | Frozen vision | Checkpointing | Estimate |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ACT | 400 | 8 | none | no | no | no | 0.9 min per 1,000 episodes per epoch |
| SmolVLA | 20 | 1 | 4-bit | yes | yes | yes | 6.5 min per 1,000 episodes per epoch |

`estimateTraining` multiplies the episode count by the recipe's declared rate, so a preflight can
refuse before an upload. `quotaPreflight` refuses at zero remaining hours and when the estimate is
over the quota. `resumeEligibility` refuses a weights-only checkpoint: a resume needs the optimizer
and the training state. `classifyFailure` names OOM, quota, timeout, NaN, auth and network;
`oomPolicy` retries exactly once at half the batch; `budgetStop` stops at 95% of the declared cap.

## What has actually run

**Nothing since the quota was exhausted.** The last real Kaggle fit was on 30 November: 19,200
samples, 400 epochs, loss 0.0298 to 0.0014, 23.3 s on a T4, checkpoint `sha256:f9dc05f6…`. The
weekly quota was spent on 1 December (30.328 h of 30 h, 0 remaining, reset 5 December). SmolVLA has
not run at all. This file does not claim a fit that did not happen.

## What is not demonstrated

- A SmolVLA fine-tune on Kaggle; the recipe is validated, the run is blocked by quota.
- A resume after a dropped connection on a real job; the eligibility rule and the manifest are
  tested, the network drop is not.
- A budget stop on a live job; the arithmetic is tested.

## Tests

`tests/remote-recipes.test.ts` covers the estimates, both quota refusals, the resume refusal, the
failure taxonomy, the 95% budget boundary and the single OOM retry.