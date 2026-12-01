# Agent edits: propose, prove, undo

An agent edit is a proposal, never a write. The pipeline in `src/main/code/validate.ts` runs the
stages in order and stops at the first failure:

| Stage | What it decides |
| --- | --- |
| `parse` | the file is syntactically readable |
| `typecheck` | the project's types still compile |
| `lies` | no new blocking physical finding (`blockingLieRefusal`) |
| `smoke` | a bounded run does not crash or diverge |
| `sealed` | the paired comparison that decides whether it helped |

`src/main/code/gaming.ts` refuses the four ways a patch can win by changing the measurement: a
changed success predicate, a training episode in the test split, a file that moved after review, and
a new blocking lie. Each refusal names the fact, not just a code.

Accepting a proposal uses the existing atomic write and undo machinery (`src/main/code/`): nothing
reaches disk before an accept, the write is a rename, and undo restores the previous bytes for a
create, a modify and a delete.

## What is not built

- The smoke stage's 30 s cap is not enforced in this pipeline; the runner has its own timeout.
- The sealed A/B after accept is not wired to the proposal record yet.
- The physical-diff view (source beside geometry) is a renderer surface and is open.

## Tests

`tests/proposal-gate.test.ts` proves the stage order, the stop and the four refusals; the existing
code-change tests cover the atomic write and undo.