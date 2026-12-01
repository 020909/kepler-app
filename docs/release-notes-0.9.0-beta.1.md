# Kepler 0.9.0-beta.1 — release note (unsigned)

**Built 1 December 2026 · macOS Intel · simulation only.**

| Artifact | `dist/Kepler.dmg` |
| --- | --- |
| Size | 420 MB |
| SHA-256 | `a92799fc2073aba6f6c239eeab3a7c65881fece989cd61e492b18fec4b7f62d5` |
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
- **Evaluate or deploy from a screen.** The gates exist; the Evaluate and Deploy surfaces do not.
- **Train without a Kaggle quota.** The weekly quota is exhausted; SmolVLA has not run.
- **Use a second engine.** PyBullet cannot install here; the cross-simulator comparison is a
  labelled MuJoCo solver variant.
- **Prove three fresh installs or offline use.** One packaged launch is proven; that is not three.

## Updates

The channel is `manual`: `Check for updates` verifies an Ed25519 manifest and the download's
SHA-256, then reveals the dmg. No code path replaces the app bundle. A tampered manifest or a
tampered download is discarded with both hashes in the sentence.

## Feedback

Help → Send feedback builds a redacted bundle whose preview is the payload. Nothing is uploaded
automatically.
