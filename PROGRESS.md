# deepAI overnight progress
Start commit: 2a9ca9ec (main; inherited tip 1cb1b0d2) · Started: 2026-12-01T06:40:12Z
Baseline: typecheck ok · default full suite exits 1 on two known environment/load failures; 236 files / 2,192 tests pass with Electron enabled and the preflight excluded · seeded SO-101 99.0% [96.4, 99.7] over 200 held-out episodes (198/200), seed 7

## Checklist
- [x] 0.1 Run `git log --oneline -3` and `git status --short`; record the starting commit; create `PROGRESS.md` and `CONTEXT-DEEPAI.md` (commit `df68dcdb`)
- [x] 0.2 Read `KEPLER_CONTEXT.md`, `KNOWN-DEFECTS.md`, `DESIGN.md`, the three research reports, and the files named in brief 4.11; write the verified capability map (in `CONTEXT-DEEPAI.md`; commit `3af54b18`)
- [x] 0.3 Baseline typecheck and full suite; record counts and one seeded SO-101 result. Default suite: `episode-budget` fails because the shell exports `ELECTRON_RUN_AS_NODE=1`, and `experiment-preflight` times out at 120 s under parallel load. Both pass alone. Clean accounting with Electron enabled and preflight excluded: 236 files / 2,192 tests pass, 4 skipped. Seeded SO-101: 99.0% [96.4, 99.7], 198/200 held-out, seed 7, 84.5 s at load 9.31 (not judged) (commit `de74b9dc`)
- [x] A1 Design the shared embodiment contract types in `src/shared/embodiment/types.ts`; `tests/embodiment-types.test.ts` compiles one sample. Typecheck pass; 2/2 tests pass (commit `61885ca9`)
- [x] A2 Move the SO-101 data into `src/shared/embodiment/so101.ts` as an `Embodiment`; the renderer file re-exports it. The shared URDF types also moved to `src/shared/embodiment/urdf.ts` so the shared table does not import the renderer. Typecheck pass; 56 tests in the first SO-101 set and 134 in the remaining consumers, all pass (commit `bd3f71ca`)
- [x] A3 Switch the seven main-process importers to `src/shared/embodiment/so101.ts`. `generate/index.ts` and `experiment/policy.ts` now read the jaw limit from `SO101_EMBODIMENT`; the other five read the shared table directly. Typecheck pass; 145 main SO-101 consumer tests pass. Four main files still import the renderer's `kinematics.ts`, which A4 moves or guards

## Carried in
- `2a9ca9ec` finishes the prior UI brief: the Train `attempt 414` fixture is deleted and the empty launch is honest; first launch uses one sentence and one primary action; the top bar says Commands; Home has a recent-work strip. It was already green on `pnpm typecheck`, `tokens:check`, `pages:check`, 10 targeted test files (115 tests), `pnpm build` and `pnpm package` (447 MB dmg), so it was committed before step 0.1 rather than left to mix into every overnight commit.
- Untracked working-tree files are not part of this run's commits: `DEEPAI-BRIEF.md`, `DEEPAI-QUEUE.md`, `docs/`, `design-mockups/`, `.claude/`, and the CAPY notes. The brief forbids committing the last group; the brief, queue and research docs stay untracked for now.

## Decisions
- 2026-12-01 Commit the carried UI pass first because it was already verified. Step 0.1 then starts from a tree whose only untracked files are notes and research material.
- 2026-12-01 Treat the starting commit as `2a9ca9ec`, with `1cb1b0d2` recorded as the inherited main tip, so the run does not hide the commit it actually starts from.
- 2026-12-01 The shell starts with `ELECTRON_RUN_AS_NODE=1`, so `episode-budget` must be run with it unset; the default suite's failure is the harness environment, not the code.
- 2026-12-01 `experiment-preflight` takes 117.7 s alone and times out at 120 s under parallel load. The suite stays as it is; the baseline records it as load-sensitive rather than calling the parallel run green.
- 2026-12-01 A1 keeps the contract canonical (metres, radians, seconds, right-handed, `xyzw` with named components) and moves every source convention into a `Convention` attached per source or stream. Provenance is a discriminated union, so `inferred` and `executable-load` can say they have no line instead of inventing one.
- 2026-12-01 A1 models `mimic` and `passive` as joint kinds, and also carries a `passive` boolean so an unactuated revolute joint keeps its motion kind instead of losing it.
- 2026-12-01 A2 moved the URDF's joint/origin/model types to `src/shared/embodiment/urdf.ts` as a prerequisite: a shared SO-101 table must not import the renderer's parser. The parser stays in the renderer and re-exports the types.
- 2026-12-01 A2 keeps `SO101_JOINTS` and `SO101_TOOL_CHAIN` byte-for-byte, builds the `Embodiment` from them, and converts the published rpy origins to the contract's canonical `xyzw` quaternion. The missing inertial and mesh geometry is declared in `unsupported`, not filled with a guess.
- 2026-12-01 A3 switches the seven SO-101 importers but leaves the generators on the shared `UrdfJoint` table: their contracts are that table, and wrapping it back out of `JointSpec` would be a conversion nobody needs. `SO101_EMBODIMENT` is used where it carries the fact (the jaw limit), and the four remaining renderer `kinematics.ts` imports are named for A4.

## Later (out of scope ideas)
- The architecture report's `keplerd`/CRWG proposal is a larger boundary than Stage A/B; record it as a direction, not a dependency.

## Log
- 2026-12-01T06:40Z 0.1 Read the brief and section 6 templates; skimmed `docs/research/strategy-gpt.md`, `master-brief-gpt.md` and `architecture-gemini.md`; recorded git state; created both working files (commit `df68dcdb`).
- 2026-12-01T06:52Z 0.2 Inspected the shared and main contracts named in 4.11, checked the defects page for what is only partial, and wrote the verified capability map to `CONTEXT-DEEPAI.md` (commit `3af54b18`).
- 2026-12-01T07:02Z 0.3 Typecheck passed. Default full suite exited 1 on `episode-budget` (Electron env) and `experiment-preflight` (120 s timeout). `episode-budget` passed alone with `ELECTRON_RUN_AS_NODE` unset (63.5 s); `experiment-preflight` passed alone (117.7 s, 5/5). The clean run with Electron enabled and preflight excluded passed 236 files / 2,192 tests, 4 skipped.
- 2026-12-01T07:05Z 0.3 Seeded SO-101 experiment: 99.0% [96.4, 99.7] over 200 held-out episodes (198/200), seed 7, kinematic, 84.5 s at load 9.31, not judged. The Kaggle fit ran on a T4; the claim is written and refused at the signature because no person was present (commit `de74b9dc`).
- 2026-12-01T07:12Z A1 Added `src/shared/embodiment/types.ts` (embodiment, link, joint, tool, sensor, action, observation, convention, transform, provenance, capability, unsupported feature) and a compile sample in `tests/embodiment-types.test.ts`. Typecheck passed; the test passed 2/2 (commit `61885ca9`).
- 2026-12-01T07:25Z A2 Moved the SO-101 table and helpers to `src/shared/embodiment/so101.ts`; added `SO101_EMBODIMENT` (7 joints, 8 links, parallel jaw, six-channel action/observation, three-state capabilities, one named geometry gap). The renderer file is a re-export, `src/shared/embodiment/urdf.ts` holds the parser types, and `tests/embodiment-so101.test.ts` checks the tree, limits, tool, quaternion norms and the re-export identity. Typecheck passed; 56/56 and 134/134 relevant tests passed (commit `bd3f71ca`).
- 2026-12-01T07:40Z A3 Switched the seven main importers to the shared SO-101. `grep -rn renderer/src/stations/spatial/so101 src/main` is empty. `generate/index.ts` and `experiment/policy.ts` derive the jaw limit from `SO101_EMBODIMENT`; the others use the shared table. Typecheck passed; 145/145 main consumer tests passed. Four renderer `kinematics.ts` imports remain for A4.
