# Kepler private beta

Thank you for trying Kepler. It is free, it runs on your Mac, and nothing leaves your machine unless you send it. This is an early build: please tell us what breaks, what is slow and what confuses you.

This build is 0.9.0-beta.3 at commit 7d1ae2cb5, built on 8 December 2026 from a clean tree. The download page resolves its dmgs at `../dist/`, so serve `site/index.html` from the repository root; a static host rooted at `site/` cannot reach them. Settings, About shows that version and that commit (with "uncommitted changes" beside the commit if the tree it came from was not clean), and the download page carries each dmg's SHA-256. Quote both when you report something: they are what makes it findable.

## Install (macOS, about 2 minutes)

1. Download the dmg for your Mac from the link in your invite: **Kepler-arm64.dmg** for Apple Silicon (M1 and later), **Kepler-x64.dmg** for Intel. Not sure? Apple menu → About This Mac: "Chip: Apple M…" means Apple Silicon.
2. Open it and drag **Kepler** into **Applications**.
3. Open Kepler. The beta is not notarized by Apple, so macOS refuses the first time. Open **System Settings → Privacy & Security**, press **Open Anyway** next to Kepler, and confirm. From then on it opens normally.

**Physics needs Python 3.10–3.13.** The dmg does not carry an interpreter. The first time you choose physics, Kepler builds a MuJoCo environment from a Python already on the Mac (Homebrew or python.org). Apple's built-in `/usr/bin/python3` is 3.9 and is refused by name; everything outside physics still runs without it.

Model tests run on your own free Kaggle account: add your Kaggle username and API key (kaggle.com → Settings → API) in Kepler's Settings → Kaggle. Opening data needs nothing.

<details><summary>Or run from source (for contributors)</summary>

You need Node 20.19 or newer, pnpm and Rust (for the small statistics helper).

```sh
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # once, if you have no Rust
git clone <the repository link in your invite> kepler
cd kepler
pnpm install
pnpm stats:build
pnpm dev
```

The first `pnpm dev` downloads Electron (about 100 MB). Linux (x64, Ubuntu 22.04 and newer) ships as an AppImage and a .deb built by `.github/workflows/linux.yml`; Windows is not supported in this beta.
</details>

## Four things to try

1. **Open the bundled sample first.** The first screen has **Open the sample**: 206 MIT PushT episodes, no download. It lands on Data with the ranking, the quality flags and the audit findings already read. Open an episode to play its camera, scrub its joints and see the gaps; choose Inspect → Find the closest demonstrations for the synced replay.
2. **Open your own data.** Data → Open a folder. Kepler reads LeRobot (v2.1 and v3), ROS 2 bags (MCAP), HDF5 (robomimic, ALOHA, DROID), RLDS / Open X-Embodiment and Zarr (Diffusion Policy, UMI) where they are, and ranks episodes worst first.
3. **See a real model test.** Evaluate opens on a real run: a LeRobot policy tested on a free Kaggle T4, with its success rate and an honest interval. Try Compare with…, **Save card**, **Export HTML** or Copy report.
4. **Test your own model.** Evaluate → Test a model: a Hugging Face model, a checkpoint on your disk, or a model you serve (openpi or GR00T), on a simulator you choose; your own Kaggle account, an SSH machine or a Slurm cluster runs it.

## Report a problem

Settings → About → **Report a problem** (or ⌘K, then "Report a problem"). Write one line about what happened and press Save report. Kepler saves a zip in `Kepler Reports` in your home folder and opens that folder. Attach the zip to an email to the address in your invite.

The zip holds your line, the page you were on, the build and Mac versions, Kepler's own log (keys removed, your home folder written as `~`) and any crash reports. It holds no dataset, no file contents and no keys, and nothing is sent until you send the email yourself.

## What to expect

- **Run for real:** opening data in every format, Evaluate's model tests on Kaggle (LeRobot policies, pi0 through openpi), Compare with, Copy report. **New and only tested against stand-ins**, so you may be the first real user: your own machine over SSH, Slurm clusters, GR00T servers, real-robot trials, the team results folder. Please report what happens with these.
- Opening a dataset takes under 2 seconds for most real public datasets we measured, and about 6 seconds for all of DROID-100 (2.1 GB). Numbers: `docs/beta/datasets.md`.
- A model test runs on your own Kaggle quota, your own machine or your own cluster; Kepler has no servers of its own.
- Known gaps are listed in `KNOWN-DEFECTS.md`.
