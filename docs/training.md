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

## What travels with a job

- **The code revision** (`src/main/remote/revision.ts`): the pushed scripts are digested, embedded in
  the kernel and checked with `hashlib` before the fit starts, then written into `run.json`. A script
  mangled in transit refuses rather than training a different program.
- **The normalisation** (`src/main/remote/norm.ts`, `sim/train.py`): per-channel mean, spread, min,
  max and the 1st and 99th percentiles, measured from the rows, written beside the checkpoint as
  `norm_stats.json` and inside it, collected with it, and verified on this side against the same
  numbers computed from the data.
- **The session** (`src/main/remote/session.ts`): a 720-minute cap that stops six minutes early, and a
  checkpoint every thirty minutes written from inside the epoch loop.
- **The cost** (`src/main/remote/cost.ts`): `$0.00` and the GPU-hours, written as `cost.json` beside a
  finished run.
- **A slice**: `--slice-ids` filters rows by episode id and `--dataset-id`, `--split-hash` record what
  was read, so a fit says which slice of which dataset it trained on (`docs/datasets.md`).

## What has actually run

**Nothing since the quota was exhausted.** The last real Kaggle fit was on 30 November: 19,200
samples, 400 epochs, loss 0.0298 to 0.0014, 23.3 s on a T4, checkpoint `sha256:f9dc05f6…`. The
weekly quota was spent on 1 December (30.328 h of 30 h, 0 remaining, reset 5 December). SmolVLA has
not run at all. This file does not claim a fit that did not happen.

## What is not demonstrated

- A SmolVLA fine-tune on Kaggle; the recipe is validated, the run is blocked by quota.
- A resume after a dropped connection on a **live** job. The whole path — submit, poll, a drop in the
  middle of the artefact, a resume that fetches only what is missing — is tested against a stub
  service shaped like the wire (`tests/kaggle-resume.test.ts`), and the local fit that resumes is
  measured (`tests/remote-fit-gate.test.ts`); a real network drop is not tested.
- A budget stop on a live job; the arithmetic is tested.
- An SSH or Slurm target: `src/main/remote/ssh.ts` names the fields and refuses by naming the first
  missing one, and refuses a configured target too, because the transport is marked `later`.
- `docs/training.json`: not written, because the fits it would describe are blocked by the quota and a
  result file with no result in it is a placeholder.

## Tests

- `tests/remote-recipes.test.ts`: the estimates, both quota refusals, the resume refusal, the failure
  taxonomy, the 95% budget boundary and the single OOM retry.
- `tests/remote-revision.test.ts`: the revision digest, the kernel's own check, the session arithmetic
  and a capped run that stops at its last checkpoint, the cost line and the SSH refusal.
- `tests/kaggle-resume.test.ts`: the stub service, the drop, the resume and a tampered file refused.
- `tests/remote-fit-gate.test.ts`: a fit, a resume and an evaluation, measured end to end.
- `docs/notes/K10.md`: the numbers, and the exact blocker for the two fits that did not run.