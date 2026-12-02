# Agent edits: propose, prove, undo

An agent edit is a proposal, never a write. A proposal is one of four kinds, and each kind has its own
validator in `src/main/code/proposal-kind.ts`: source text, a config document, a `1.0.0` overlay, and
a scene plan. A document offered as the wrong kind is refused by the validator that would have
accepted it — a plan is not an overlay because it happens to parse. `tests/proposal-gate-accept.test.ts`
runs all four and both directions of the refusal.

## The pipeline

`src/main/code/validate.ts` runs the stages in order and stops at the first failure:

| Stage | What it decides |
| --- | --- |
| `parse` | the file is syntactically readable |
| `typecheck` | the project's types still compile |
| `lies` | no new blocking physical finding (`blockingLieRefusal`) |
| `smoke` | a bounded run does not crash or diverge |
| `sealed` | the paired comparison that decides whether it helped |

`src/main/code/gaming.ts` refuses the four ways a patch can win by changing the measurement: a
changed success predicate, a training episode in the test split, a file that moved after review, and
a new blocking lie. Each refusal names the fact, not just a code — `tests/proposal-gate.test.ts`.

## The gate: smoke before accept, sealed after

`src/main/code/accept-gate.ts` is what a person's button reads, and it holds the order rather than
describing it:

- **Validate, then smoke.** Nothing is smoke-tested after a failed validation, because running a
  patch that does not parse tests the parser. `tests/proposal-gate-accept.test.ts`.
- **The accept is disabled until smoke passes.** `canAccept` is `false` while the smoke run failed,
  so the dialog's button cannot be pressed on a patch that does not run. The same test.
- **The sealed comparison runs after the accept, not before**, and its pair id is recorded on the
  proposal: `accept()` writes `pairId` and the answer beside it, and refuses to run the comparison at
  all when the review did not pass. The same test asserts the comparator was never called.
- **The smoke test is capped at 200 steps and 30 s** (`src/main/attribution/smoke.ts`), and a caller
  may lower the cap and never raise it: 400 steps is 200. A run that answers after its deadline is
  reported as the timeout it was, not as a late pass.
- **The agent is bounded**: ten proposals and five minutes per run, and a cancelled run takes none.
  `tests/proposal-gate-accept.test.ts` refuses the eleventh, refuses a run past its clock, and refuses
  after `cancel()`.

## The physical side

A patch to a model is shown twice. `src/main/code/physical-diff.ts` computes the source diff and, from
the same two texts through the importer's own parser, every joint limit, friction, origin, mass,
inertia tensor and shape the change moves, each with the line it was read from. It also returns the
old extent of each link whose geometry moved, which is the outline the 3D view draws behind the
current one, and the conventions the change depends on — a fix declared in degrees says so, because a
reviewer who does not know that cannot judge it. `tests/physical-diff.test.ts` checks the two named
changes and their lines, the single outline, and that a comment is reported as no physical change.

## The undo contract

An accept is a row; an undo restores the bytes. Both hold for one file and for a group:

- **One file.** The write is a rename via a temporary file beside the target, and undo restores the
  previous bytes for a create, a modify and a delete (`tests/agent-code-change.test.ts`).
- **A change over three files.** `proposeGroup` reviews them as one change and `acceptGroup` writes
  them together. Every file is checked against the proposal before any is written, so a file somebody
  edited since stops the whole accept; a write that fails partway puts back the files it already
  wrote; and the writes carry one group id, which is what lets a single `undo()` restore all three.
  `tests/demo-agent-edit.test.ts` proves the bar: after one undo every file reads byte for byte as it
  did before the accept, and the file the change created is gone. The same test proves that a stale
  file stops the whole accept, that a failed write rolls back, and that an undo refuses to restore
  anything when one file of an accepted group was edited afterwards.

The whole loop is one test: `tests/demo-agent-edit.test.ts` seeds an inverted joint limit that the
invariant registry reports as `JOINT_LIMITS_INVERTED`, proposes the swap through the code surface,
smokes it, records pair `pair-edit-1`, accepts it, watches the finding disappear, and undoes back to
the exact bytes the test wrote.

## What is not built

- **The accept dialog.** There is no renderer component for it: the content is
  `src/main/code/accept-gate.ts`, and the matrix says `not demonstrated` for that drawing rather than
  naming a surface that does not exist. **The physical-diff view is no longer in this list** — 
  `src/renderer/src/stations/code/PhysicalDiffPanel.tsx` draws it in the Code station's Change view,
  under the source diff, filled over `kepler:panels:physical`, and `docs/captures/physical-1280x800.png`
  with its probe is the picture of it. What it still waits on is a proposal that touches a model
  arriving in the agent's record: the panel reads the newest one, and says what to propose when there
  is none.
- **A smoke run against a policy.** The bounded run is proven against MuJoCo stepping a free-falling
  box; no trained policy exists on this machine, so no smoke test of one has been timed.

## Measured

From `tests/agent-smoke-budget.test.ts`, on the beta machine at load 2.9 on 8 cores:

| What | Number |
| --- | --- |
| Smoke run, 200 MuJoCo steps through the real worker | 2.0 ms p95 over 15 runs |
| The smoke harness around it | 0.77 ms p95 |
| Physical diff of one model file | 0.53 ms p95 over 50 runs |

`docs/perf-budget.md` carries the smoke row; the cap is thirty seconds and the honest statement is
that a 200-step run is two milliseconds of it.
