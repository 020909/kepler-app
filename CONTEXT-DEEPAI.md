# deepAI working context

## Current step
0.1 is complete. The next step is 0.2: read `KEPLER_CONTEXT.md`, `KNOWN-DEFECTS.md`, `DESIGN.md`, the three reports and the files named in brief 4.11, then write the verified capability map here (about 40 lines).

Starting commit for the run: `2a9ca9ec`. Inherited main tip: `1cb1b0d2`.

## Verified capability map
Not written yet. Step 0.2 owns this section; nothing below is a capability claim.

## Code map
To be filled in 0.2. Known entry points from the brief: `src/shared/` for contracts, `src/main/` for the record and processes, `src/renderer/src/stations/` for the seven station bodies.

## Gotchas
- The UI pass is committed as `2a9ca9ec`; do not revert `fc593647` or this pass while working on Stage A/B.
- The full suite is known to hang or fail on this laptop around `tests/episode-budget.test.ts` and sometimes `tests/experiment-preflight.test.ts`; the brief says to exclude those two if it stalls, not to edit them.
- `main` is 33 commits ahead of `origin/main`; never push.
- `KEPLER_CONTEXT.md` and `KNOWN-DEFECTS.md` use `merge=union`; `pnpm pages:check` guards duplicate keys and dropped item names.
- The brief forbids committing `.claude/`, `ANSWERS-FROM-CAPY.md`, `QUESTIONS-FOR-CAPY.md`, `RESEARCH-PROMPT-FOR-CAPY.md`, `RESEARCH-ROUND-2.md` and `design-mockups/`.
