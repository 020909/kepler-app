# Decisions for the beta

Seeded on 1 December 2026 from §4 of `docs/LAUNCH-PLAN.md`, as K0.19 asks. These are the choices a later
reader would otherwise re-argue, each with the trigger that should reopen it. The revisit column is the
point: a decision without one becomes folklore, and `tests/launch-docs.test.ts` fails a row whose trigger is
missing.

| ID | Decision | Why | Cost | Revisit when |
| --- | --- | --- | --- | --- |
| ADR-001 | Keep Electron main plus supervised Python subprocesses over the existing JSON-line protocol. Do not build `keplerd` or a FastAPI worker service in the beta. | About 85% reuse, one maintainer, $0, and the protocol already carries request ids, timeouts and closed error codes (B4). Option B would be a rewrite of the orchestration the app already has. | No local daemon, so SSH/Slurm is `later` and runs the same scripts through a thin remote shell. | A second machine is in daily use, or a worker must outlive the window. |
| ADR-002 | One graph. Extend `workspace.ts`, `Embodiment`, `iteration`, `attempt` and `claim` with `World`, `Suite` and `Deployment` references. Do not add a second graph file or a second ledger. | B1–B5 built the graph and brief §4.11 forbids a second one. A second graph under a different name is still a second graph. | The new objects are joins over existing records, not new stores. | A field cannot be expressed as a join. |
| ADR-003 | MJCF is the local simulation source; URDF is the interchange for cross-engine and ROS. Never convert a repo file in place. | The conversion losses B7 already reports, and the import path is two parsers over one canonical contract. | Two import paths, one canonical contract. | USD becomes a daily format for users. |
| ADR-004 | The second engine is PyBullet over URDF, probed in K0, and it is a cut line. If the wheel does not install on this Intel Mac, or K8 misses its gate, the panel says `solver variant, not a second engine` beside `second engine: coming soon` and the beta launches on the first two demos. | A same-file, two-engine comparison is the only honest cross-simulator demo at $0 on this machine, but it is not needed to sell the beta. | A pinned Python dependency (zlib licence) and a loss report. | PyBullet stops building, or Genesis becomes cheap. |
| ADR-005 | Fairness is a gate, not a report. A comparison is claim-eligible only when suite, engine, rig, seeds and predicate match; otherwise the UI says unsealed and the claim cannot be filed. | `src/main/evaluation/integrity.ts` is the seed; the plan extends it from integrity to fairness. | A refusal path and a second class of badge. | A legitimate comparison needs an exception the gate cannot express. |
| ADR-006 | Updates are signed-manifest checks with a user-approved manual install. No silent auto-update on an unsigned app. | Silent update plus an unsigned binary is a remote-code-execution path. Apple signing is out of scope. | A download-and-verify flow instead of a one-click update. | The app is signed and notarised. |
| ADR-007 | No telemetry. Feedback is a redacted bundle the user reviews and sends. | Lab data is sensitive and `KEPLER_CONTEXT.md` already puts secrets in the keychain. | Feedback depends on the user pressing send. | A paid team asks for opt-in crash reporting. |
| ADR-008 | Keep the seven rails and add Project. Consolidating to Project/Data/Worlds/Runs/Machines is `later`. | The seven stations are tested, `DESIGN.md` documents them, and the beta demo depends on them. A nav rewrite is not a launch blocker. | Two mental models coexist for one release. | The Project rail makes a station redundant. |
| ADR-009 | No CI. Gates run locally with `pnpm gate`; the two load-sensitive test files are quarantined by name and reported. | GitHub Actions minutes are out (`KEPLER_CONTEXT.md`). | The release gate is a script a person runs, not a badge. | Actions minutes are restored, or a second machine can host a runner. |

## What K0 changed about these

- **ADR-004 is live.** `docs/probes.md` records no macOS wheel for PyBullet on this platform and a source
  build that fails in the bundled zlib. The cut line is not hypothetical any more; K8 cannot meet its gate
  locally by installing the pinned wheel.
- **ADR-009 has a gate.** `pnpm gate` exists now, prints its two quarantined files with measured reasons, and
  runs typecheck, tokens, page keys, the safe suite and the claims guard.
- **ADR-002 gained a guard.** `tests/launch-docs.test.ts` reads §5 as data, so a second ledger or a feature
  dropped from the scope fails a test rather than a review.

## What a reader should not do with this file

Do not add a decision here without a revisit trigger. The trigger is what makes a decision revisitable rather
than permanent, and a permanent decision written by an overnight run is the kind of thing this plan spends
twenty-one nights avoiding.
