# Kepler 0.9.0-beta.1 — release note (unsigned)

**Built 2 December 2026 at 18:03 UTC · macOS Intel · simulation only.**

| Artifact | `dist/Kepler.dmg` |
| --- | --- |
| Size | 408,277,669 bytes (389 MiB) |
| SHA-256 | `8fbabad61881b362b006be0de90a3de6f5bcf8ff6ce80ed20180c6acdd487a34` |
| Version | `0.9.0-beta.1`, from `package.json`, the packaged `Info.plist` and `build-info.json` |
| Commit | `a83ad7c17`. `git diff a83ad7c17 -- src/` is empty, so the binary and the tag describe the same code; `build-info.json` records `dirty: true` because this note and `PROGRESS.md` were written after the build and the five untracked owner files sit beside the tree — `.claude/`, `CAPY-CONTEXT.md`, `ANSWERS-FROM-CAPY.md`, `DEEPAI-BRIEF.md`, `DEEPAI-QUEUE.md` |
| Signature | none; this build is unsigned |
| Update channel | `manual` — the app never replaces itself |

## Install

Drag `Kepler.app` to Applications, then right-click **Open** the first time. macOS will refuse the
normal double-click because the build is unsigned; `INSTALL.md` names the dialog and the Open Anyway
path. The dmg carries an `Applications` link and this checksum.

## What this build does

- Opens a project and reports what it is, what it can run, and what the physical checks found.
- Imports MJCF and URDF, and opens the four published MuJoCo models.
- Simulates ten seconds on MuJoCo 3.4.0 with a state hash, contacts, frames and a bounded log.
- Runs 25 physical checks and four domain scenarios with failing negative twins.
- Refuses an unfair comparison by name; reports the paired interval and exact test when it is fair.
- Names the first divergence and ranks single-factor ablations, with a coupled verdict.
- Gives a dataset an identity, a split and a leakage refusal.
- Holds deployment to a safety envelope and a latching mock watchdog; nothing reaches hardware.
- Writes a redacted local crash file; sends nothing.

## What this build does not do

- **Drive a robot.** No command reaches hardware; every deployment surface is simulated.
- **Auto-update.** The manifest signature is verified, but installation is a manual drag.
- **Sign or notarise.** Apple signing is an owner decision and is not in this build.
- **Deploy from a screen.** The Evaluate station exists and reads a sealed comparison; the Deploy station is built and tested but takes a deployment record nothing in the app produces yet, so it is not mounted.
- **Train without a Kaggle quota.** The weekly quota is exhausted; SmolVLA has not run.
- **Use a second engine.** PyBullet cannot install here; the cross-simulator comparison is a
  labelled MuJoCo solver variant, and the true two-engine comparison is **coming soon** — PyBullet
  publishes no macOS wheel for the Python 3.11 this build pins, and its source build dies in its own
  zlib (`docs/probes.md`, K0.9).
- **Use a cloud model.** The picker names Anthropic, an OpenAI-compatible gateway and NVIDIA NIM;
  cloud models are **coming soon**, because this beta ships no cloud key, so a hosted provider has no
  account to answer with. The agent runs as a script until a model on this machine answers.
- **Prove three fresh installs or offline use.** One packaged launch is proven; that is not three.

## What changed since the first build of this version

Four things, each proved on the packaged app and each with a test that fails without it:

- **A dead renderer no longer leaves a dead window.** Main writes the report and a marker, reloads
  the window, and the reloaded page prints one sentence naming the crash reason and the report
  path; the next launch reads the marker once and says the same. Reloads stop at two inside a
  minute so a crashing renderer cannot become a reload loop. `scripts/renderer-kill-drill.mjs` is
  11 of 11 and refuses to pass if a window was ever visible.
- **The Deploy gate says what it is.** `compatibility` is now computed from a policy's own IO
  contract instead of never being produced, and the arm step refuses on it. The refusal a person
  sees is *this target is not armed: no policy is loaded, and this beta has no way to load one, so
  there is nothing to check against this target*.
- **PyBullet cross-simulator and cloud models are labelled `coming soon`** in the UI and in twelve
  document pages, with the reason beside the label, and a test that fails when a page stops naming
  which of the two it labels.
- **Accessibility was audited and repaired.** axe-core over 26 mounted surfaces and the built
  renderer at 1280×800 and 200 %: **zero serious findings**. The pass found five real defects — the
  worst was New task, Agent and Settings having no accessible name once the rail collapses — and 78
  text colours that painted information in the token the design keeps for text nobody must read are
  now at 6.09–7.31:1.

## Verification at the tag

Every number here was produced by a command in this run, and the log is named beside it. The gate and the package ran at `a83ad7c17`; the three benches last ran at `ace89fe4b` and are quoted from that run; the conformance, capture and demo rows were measured earlier in the night and each says which head it came from. Nothing is carried over from the previous release's numbers, and nothing in this table is a guess.

**This dmg replaces an earlier build of the same version.** The first build of the night,
`b4f1ce6…`'s successor `b4e51712…` at `ace89fe4b`, shipped before the renderer-recovery fix, the
Deploy compatibility report and the accessibility tone pass existed. Anyone holding a dmg whose
sha starts `b4e51712` has the earlier one; the artifact above is the one this note describes.

| Check | Result |
| --- | --- |
| `pnpm gate`, one command, **no exclusions** | 2,908 passed, 11 skipped, 2,919 tests in 389 files (386 passed, 3 skipped); `typecheck`, `tokens:check` and `pages:check` green; `claims-guard` and `launch-docs` green. Log `~/.capy/work/kepo/gate19.log`, head `a83ad7c17` |
| `pnpm build` | exit 0, `out/renderer/index.html` written |
| `pnpm conformance` | all B10 assertions pass, four sources, 644 MB cached, digest unchanged |
| `pnpm robots:verify` | both domains pass with the negative twins failing as designed |
| `pnpm lies:bench` | 14 of 14 lies caught, 0 false positives |
| `pnpm ab:bench` | the honest pair eligible, 8 of 8 impostors refused |
| `pnpm capture` | exit 0, both widths written |
| `node scripts/crash-drill.mjs`, packaged | the main process's real throw exits 1 and leaves a redacted report |
| `pnpm attribute:bench`, run twice | identical apart from `generatedAt` |
| `pnpm demo`, three runs at 1440x900 | 1,372 / 1,374 / 1,435 ms wall; window ready in 428 / 433 / 430 ms |
| `pnpm demo`, three runs at 1280x800 | 1,318 / 1,372 / 1,581 ms wall; window ready in 418 / 471 / 483 ms |
| all six demo runs | the same four outcomes every time: `fixture ok · wrong key refused · retargeted closes · 0 egress rows` |

Two files were quarantined by the previous run and are inside those counts: `experiment-preflight`
was not slow, it was not hermetic (its training port reached the network with no timeout), and
`episode-budget` was failing its own measurement harness, which deleted its Chromium profile while
Chromium was still writing into it.

## Updates

The channel is `manual`: `Check for updates` verifies an Ed25519 manifest and the download's
SHA-256, then reveals the dmg. No code path replaces the app bundle. A tampered manifest or a
tampered download is discarded with both hashes in the sentence.

## Feedback

Help → Send feedback builds a redacted bundle whose preview is the payload. Nothing is uploaded
automatically.
