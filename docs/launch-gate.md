# Launch gate

Twenty checks the beta must pass before `0.9.0-beta.1` is tagged. `pnpm launch:gate` prints them and exits 1 while any is unchecked. A checked row names the evidence; a waived row names the reason and the owner. This is a checklist a person signs, not a badge.

- [x] 1. `pnpm gate` is green on the tagged commit, with the two excluded files printed in the release note. Evidence: the release note's verification table — `pnpm gate` is 2,712 passed, 11 skipped, 2,723 tests in 341 files with **no exclusions**, and both previously quarantined files are inside that count. Chunk K0, K20. 
- [x] 2. Four domains import from the pinned cache with zero silent drops. Evidence: `pnpm conformance`, four sources from the pinned cache, 644 MB, digest unchanged before and after, `docs/robots.json` regenerated. Chunk K1, K3. 
- [x] 3. Four domains simulate ten seconds with no NaN and a deterministic hash. Evidence: `tests/simulate-run.test.ts` steps Panda, G1, Stretch and Crazyflie for ten seconds each and reports a state hash and no NaN. Chunk K2, K3. 
- [x] 4. The physics lie corpus is caught 12 of 12 with zero false positives on healthy controls. Evidence: `docs/lies.json` — 14 cases, 14 caught, 0 missed, 0 false positives on the healthy controls. The corpus has grown from the twelve this row was written for. Chunk K4. 
- [x] 5. A planted lie is found and fixed with an undo from a clean folder. Evidence: `docs/demo-lies.md` and `fixtures/lies/demo-degrees`, a real MJCF whose compiler block says radians and whose shoulder range is ±170; `tests/demo-lies.test.ts` walks the whole script headlessly. Chunk K5. 
- [x] 6. The sealed A/B reproduces its interval and p from an exported bundle. Evidence: `reproduceBundle()` rebuilds the paired interval and p from `claim.json` in an empty folder; `tests/claim-reproduce.test.ts` 4 tests. Chunk K6. 
- [x] 7. All five rigged comparisons are refused by name. Evidence: `docs/ab.json` — the honest pair eligible and **8 of 8** impostors refused by name. The row says five because the corpus has grown since. Chunk K6. 
- [x] 8. The Evaluate screen shows the verdict and the refusal without a fixture. Evidence: the K7 walkthrough at 1280x800 and 2560x1440 in the built app, read back from `renders/k7-evaluate/evaluate-probe.json`: the honest pair shows `+20.0 pp · 95% [−4.8, +41.7] · McNemar p 0.031 · 30 of 30` and the rigged one is refused with both gate sentences. Chunk K7. 
- [x] 9. Agent edits are reviewable, smoke-tested and reversible, and a predicate change is refused. Evidence: `tests/proposal-gate-accept.test.ts` 12 tests and `tests/demo-agent-edit.test.ts` 2 — four proposal kinds, one writer, accept only after a passing smoke, undo back to byte-identical text, and a changed predicate refused. Chunk K12. 
- [x] 10. A dataset has an identity, a split and a leakage refusal. Evidence: `tests/datasets-gate.test.ts` and `tests/datasets-rungs.test.ts` — an identity, a split and a leakage refusal, with the RLDS rung refusing a shard that declares no rate. Chunk K11. 
- [ ] 11. A policy exports, runs against the mock target and halts under 50 ms. WAIVED, and the reason is arithmetic: the watchdog latches on 100 of 100 with p50 50.7 ms and a 2.0 ms worst overshoot, so it is **not** under 50 ms and cannot be while the check runs on a 1 ms tick. The bound that is asserted is two ticks. Owner: Aly, or whoever changes the watchdog to a spin loop. Chunk K13. 
- [x] 12. Every surface has an empty, error and loading state in `docs/states.md`. Evidence: `docs/states.md` lists one row per surface and state with the test that proves each, including the four states that are absences. Chunk K15. 
- [ ] 13. The keyboard path reaches every action at 1280x800 and 200% zoom. BLOCKED, not waived: the keyboard path at 200% zoom has not been walked on the packaged build, and a walkthrough an agent performs alone is not this row. Owner: a person at the machine. Chunk K17. 
- [ ] 14. Accessibility has zero serious axe findings and every icon-only control has a name. PARTLY WAIVED: every icon-only control has a name and a tooltip (`tests/rail-collapse.test.tsx`), and the contrast and type-scale tests pass, but there is no axe run — this repository has no axe dependency and adding one tonight was not worth the risk to a frozen tree. Owner: whoever adds the dependency. Chunk K17. 
- [ ] 15. The dmg installs on three fresh accounts, one offline, and opens. BLOCKED: one packaged launch is proven, not three, and none offline. There is one user account on this laptop. Owner: Aly, at three fresh accounts or VMs. Chunk K18, K20. 
- [x] 16. Main, renderer and worker kills each recover to a sentence. PROVED on the packaged dmg built from the tree at `86f9061a3` (404 MB, sha256 `ff5c51ac795bda9d691e5f23bffeb255296cd84ffbda1fac98ef7a59412c692a`), all three drills green with the window hidden — the app prints `kepler-window: hidden true · visible false` on every load, so nothing was painted on the screen while any of this ran. **Main:** `scripts/crash-kill-drill.mjs` 9 of 9 — a whole-app SIGKILL relaunches on the same profile with the station restored from `kepler.shell` storage, no safe mode and no run resumed, and no crash file because nothing could run on the way out. **Worker:** `scripts/worker-kill-drill.mjs` 11 of 11 (with `KEPLER_PYTHON` named) — SIGKILL of `sim/physics.py` mid-run stops the run at the demonstrate step with `physics mode refused: the physics backend was killed by SIGKILL`, the sentence names the signal now instead of a null code, a `SIGSTOP` that leaves the pipe open is ended by the one-minute ceiling at `the physics backend did not answer probe in 60 s, so the run stopped waiting for it`, a second run starts its own backend, and the application is up both times. **Renderer:** `scripts/renderer-kill-drill.mjs` 11 of 11 — the renderer is killed while Loop is drawn, main stays up and writes the redacted `kind renderer` report, and **the window is reloaded**: a document reads back with station `loop` 872 ms after the kill carrying `the window's renderer stopped (reason: killed) and Kepler reloaded the page, so you are back where you were. The crash report is …/crashes/crash-1ea6140efab5.txt`, on two hidden window loads. The relaunch is a normal boot that names the renderer it lost rather than starting as if nothing happened. Two reloads inside a minute are allowed and a third death stops the reloading instead of looping (`src/main/crash/recovery.ts`, `tests/crash-renderer-recovery.test.ts`), which is the one remaining limit: a window that keeps dying stays dead until Kepler is reopened. Chunk K18, L8, L12, L14. 
- [x] 17. A tampered update manifest and a tampered download are both refused. Evidence: `tests/update-check.test.ts` 6 and `tests/update-download.test.ts` 4 — a tampered manifest and a tampered download are both refused with their hashes named. Chunk K18. 
- [x] 18. The claim bundle verifies offline on a machine with no Kepler. Evidence: `bin/kepler-verify.mjs` verifies a claim bundle with no application installed; `tests/claim-reproduce.test.ts` and `tests/bundle.test.ts` cover it. Chunk K20. 
- [x] 19. Docs, landing page and release notes pass the claims guard and the link check. Evidence: `claims-guard` and `launch-docs` are inside `pnpm gate` and pass; `pnpm links:check` resolves **13 of 13**. Chunk K19. 
- [x] 20. The limitations are public: simulation only, no hardware, unsigned, Kaggle only. Evidence: `docs/limitations.md` and the simulation-only label beside every robot still, with `tests/landing-page.test.ts` proving the label is rendered. Chunk K19. 

**Cut-line rows.** Rows 2 to 4 are unaffected by K8. If K8 lands, add: the same URDF disagrees at a named link and millisecond, and the report separates engine from model, evidence `docs/cross-sim.md`. If it does not land, the release note says `second engine: coming soon` and this paragraph is the waiver.

## Sign-off, 2 December 2026

The review was held against the tree at `b8629e59`, at the end of the overnight run, with every row
read against the artifact rather than against the plan.

**15 of 20 checked. Five open, each with the reason and the owner on its own row:**

| Row | Why it is open | Who closes it |
| --- | --- | --- |
| 11 | the watchdog halts at 50.7 ms p50 on a 1 ms tick, so "under 50 ms" is arithmetically out of reach; the bound asserted is two ticks | Aly, or a spin-loop watchdog |
| 13 | the keyboard path at 200% zoom has not been walked on the packaged build | a person at the machine |
| 14 | icon names and contrast are tested; there is no axe run, because this tree has no axe dependency | whoever adds one |
| 15 | one packaged launch is proven, not three, and not one of them offline | Aly, at three accounts or VMs |
| 16 | main and worker are now proved on the packaged build (9/9 and 11/11); the renderer kill leaves a window nothing redraws and no sentence, so the row is not signed off | the shell's renderer-gone handler, which currently only writes a report |

`pnpm launch:gate` therefore exits 1, which is the correct answer for a beta that has not been
installed by anyone but its builder. A gate that printed 20 of 20 tonight would be a lie.

**Re-run on the packaged build, 2 December, L12.** Row 16 was carried as `the next run` and this was
the run. `pnpm package` at `449e984b3` produced `dist/Kepler.app` (built 12:30Z, sha256
`5f1c2669…`), and the two kills that were missing were exercised against it with the window hidden:
the worker kill recovers twice over (an exited backend and a wedged one) and the renderer kill does
not recover at all. Row 16 stays open; the sentence the renderer owes a person is the shell's to
write, and `docs/limitations.md` now says out loud what a person gets instead.
Logs: `~/.capy/work/l12/renderer-kill.log`, `~/.capy/work/l12/worker-kill.log` beside their
JSON records.
