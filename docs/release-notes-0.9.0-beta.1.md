# Kepler 0.9.0-beta.1 — release note (unsigned)

**Built 2 December 2026 at 06:05 UTC · macOS Intel · simulation only.**

| Artifact | `dist/Kepler.dmg` |
| --- | --- |
| Size | 428,826,604 bytes (409 MiB) |
| SHA-256 | `b64f1ce64e976cac40fff4bb6e8315ffaa46a3539a4d4cb5a59f951efd31ebbf` |
| Version | `0.9.0-beta.1`, from `package.json`, the packaged `Info.plist` and `build-info.json` |
| Commit | `105107aaa`, with uncommitted working-tree changes recorded as `dirty: true` |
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
  labelled MuJoCo solver variant.
- **Prove three fresh installs or offline use.** One packaged launch is proven; that is not three.

## Verification at the tag

Every number here was produced by a command on the tagged tree, and the logs are named beside it.

| Check | Result |
| --- | --- |
| `pnpm gate`, one command, **no exclusions** | 2,712 passed, 11 skipped, 2,723 tests in 341 files; `typecheck`, `tokens:check` and `pages:check` green; `claims-guard` and `launch-docs` green |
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
