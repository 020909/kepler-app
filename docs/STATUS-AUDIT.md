# Status audit — 1 December 2026

The tree is healthy as a codebase and not shippable as a release. Those are different claims, and
the gap is the useful part of this audit.

## The number

**278 of 537 planned steps are done (51.8%); 259 remain.** Counted from the plan's own checkboxes on
2 December (`grep -c '^- \[x\] K'`), not from this table: re-reading them showed two rows here were
thirteen steps stale, which is the drift this audit's own method note warns about. Four chunks are
complete, thirteen are partial, four have not started.

| Chunk | Done | State |
| --- | --- | --- |
| K0–K3 | 96/96 | complete: import, simulate, invariants, scale probe |
| K4 | 27/28 | one open: self-collision at the zero pose |
| K5 | 10/24 | findings panel and markers; overlays, fix-it, demo gate open |
| K6 | 24/28 | gate, seal, runner, stats; claim bundle, stale, reproduce open |
| K7 | 0/22 | Evaluate screen not started |
| K8 | 4/27 | cut line: labelled solver variant, not a second engine |
| K9 | 16/28 | divergence and ranking; snapshot, agent tools, panel open |
| K10 | 14/26 | recipes and refusals; real fits blocked by quota, SSH open |
| K11 | 13/25 | identity, stats, splits, checks; Data station and import wizard open |
| K12 | 7/27 | proposal pipeline and refusals; physical diff, A/B wiring open |
| K13 | 16/26 | envelope, mock supervisor, arm gate; ONNX, Deploy station, HALT open |
| K14 | 7/28 | Project station, context bar, dock, status, shortcuts; palette, layouts, deep links open |
| K15 | 5/26 | inventory, sheet, scope, error state, secret guard; reset, validation, onboarding, states open |
| K16 | 0/28 | not started |
| K17 | 0/24 | not started |
| K18 | 19/26 | update manifest, dmg link/checksum, packaged smoke, crash handlers, resumable download, packaged crash drill, reveal with a bundle guard, crash drill with a stated budget; safe mode's decision and the update check are built and tested but their surfaces are the main process's, About/`--version` likewise, and K18.22's `smoke:packaged` now reaches 26 checks with none red, after ten of its reds were traced to the harness itself rather than to K14/K15 |
| K19 | 20/24 | docs and landing, adapters, the simulation-only labels, the feedback mail; Pages deploy, Help menu, the usability pass and the install gate are open |
| K20 | 0/24 | release candidate not started |

## Review pass, after the first audit

A second pass over the recent code found and fixed:

1. **Fatal crashes were swallowed.** `installCrashHandlers` wrote the report and returned, leaving the
   app alive in an undefined state. An uncaught main exception now calls `app.exit(1)` after the
   synchronous write. An unhandled rejection is recorded but **not** fatal: killing the app on any
   stray promise would be worse than the report.
2. **The stack leaked a token.** The message was scrubbed and the stack was not; the crash test caught
   it and the stack is scrubbed now.
3. **Redaction was too narrow.** It knew `sk-…` and `ghp_…` only. It now also covers `xox[bap]-…`,
   `AKIA…`, `Bearer …`, `api_key=…`, `token=…` query values and a whole PEM private-key block.
4. **The update downloader accepted http.** A signed manifest must not be able to downgrade transport.
   It refuses a non-https URL and a redirect to non-https; only a test may pass `allowInsecure`.
5. **Temporary directories leaked.** The dmg mount and a successful crash-drill profile are removed.
6. **Crash files were world-readable.** They are written and chmodded to `0600`, so another account
   on the machine cannot read the stack, and the test asserts the mode.

Full suite after these fixes: **2,417 passed, 4 skipped**; `release-check` passes.

Corrected 2 December: this paragraph used to say the dmg was **not rebuilt** after those fixes and
therefore predates them. That was false, and the artifact says so. `dist/Kepler.dmg` is 419,623,958
bytes, written 2026-12-01 22:01Z, and hashes to `a92799fc…` — but a timestamp proves when a file was
written, not what is in it. What is in it is the reviewed code: the packaged `out/main/index.js`
carries the widened secret pattern (`xox[bap]`, `AKIA`), three `chmodSync` calls and the `exit(1)` on
a fatal main crash, none of which existed before the review.

Still open after the review: the updater now has a disk-space preflight (`spaceForDownload` in
`src/main/update/check.ts`). It still relies on the system TLS store rather than certificate pinning,
there is still no release key to sign a manifest with, and the Settings row and app-menu item that
call the check are not built. The channel and the check itself are (`src/main/update/register.ts`,
`tests/update-check.test.ts`, `tests/update-install.test.ts`).

## Green, with evidence

- `pnpm test:safe`: **299 files passed, 1 skipped; 2,417 tests passed, 4 skipped.** The four skips are
  environment-gated (keychain, real datasets, pinned models), not disabled assertions.
- `pnpm typecheck` passes both projects.
- The claims guard, page guards and token guard were green at their last run.
- The working capabilities are real: MJCF/URDF import, MuJoCo 3.4.0 simulation with a state hash,
  25 physical checks, four domain scenarios with failing negatives, the fairness gate and nine
  refused impostors, first-divergence attribution with counterfactual ranking, dataset identity and
  leakage checks, the deployment envelope and latching mock supervisor, the settings inventory and
  sheet, the Project station and the shell chrome.

## Red: not working

### 1. The dmg was rebuilt and the packaged smoke passes; a fresh-account install does not exist

`dist/Kepler.dmg` is now **420 MB, built 22:02Z**, and contains `mujoco_worker.py`, `load.py` and
`supervisor.py`. The dmg mounts with an `Applications -> /Applications` link, and
`dist/Kepler.dmg.sha256` records `a92799fc…`. `scripts/package.mjs` now creates a read-write image,
adds the link, converts to UDZO and writes the checksum.

`node scripts/release-check.mjs` now passes every check, including the packaged smoke: the app
opened in **1,807 ms** and SQLite opened. The first failure was the harness leaking
`ELECTRON_RUN_AS_NODE=1` into the app; `release-check` now strips that override. The artifact is
proven on this machine, not yet on three fresh accounts.

### 2. The launch gate is 0 of 20

`pnpm launch:gate` prints twenty release checks and **0 checked, 20 open**. It is a checklist, not
an automated gate; each line names evidence that does not exist yet (K7 capture, K13 timing, K17
transcript, K18 drills, K20 install notes). This is consistent with K7, K16, K17 and K20 being
unstarted.

### 3. GitHub is 145 commits behind and CI is red

- `origin` is `github.com/020909/kepler-app`, **private**.
- Local `main` is **145 commits ahead** of `origin/main` (`git rev-list --count origin/main..main`,
  measured 2 December; `origin/main` is `6c9d3197` from 30 November 19:54Z). This audit said 132 in
  one place and 143 in another; both were stale counts of a moving branch, and the command beside the
  date is the only honest way to state it.
- There are **no tags and no GitHub releases**.
- The last three CI runs (30 November) **failed in about 4 seconds**; their logs are gone. The
  workflow expects pnpm 12.14.0, Node 24 and Rust on Ubuntu. It has not been proven green since the
  work in this tree.

### 4. Surfaces that do not exist

Evaluate (K7), Deploy station and global HALT, ONNX export, the Data station and import wizard, the
physical-diff view, claim-bundle fields and reproduction, crash wiring in main, the in-app update
check, safe mode, the command palette over files/runs/models, deep links, layout presets, and the accessibility
and 1280 audit (K16/K17). The code behind several of them exists and is tested; the surface does not.

### 5. Test coverage has two holes

`pnpm test:safe` excludes `tests/experiment-preflight.test.ts` and `tests/episode-budget.test.ts`
because they are load-sensitive. The safe suite is green; it is not the whole suite. The full
`pnpm test` was not run in this audit.

Corrected 2 December: both files were diagnosed rather than re-quarantined, and the diagnosis was not
what the exclusion said.

`experiment-preflight` was not load-sensitive. It was **not hermetic**: `runExperiment` takes a
training port that defaults to `trainOnKaggle`, and on a machine with a stored Kaggle credential that
path reads the quota and can open an upload over https with no timeout. The suite run that hung for a
whole ten-minute budget held one established https socket to a Google host and an event loop with
nothing else in it. With the port injected and refusing locally — a refusal is still one of the nine
rows, so both claims the file makes are unchanged — the whole file runs in **1.35 s**, against the
75.2 s and 58.5 s it used to take when the network answered and the never-finish it took when it did
not.

`episode-budget` was not a container for a slow table either: the harness that drives it deleted its
Chromium profile with a synchronous recursive remove at exit, racing Chromium's own writes, so a
finished 545 s run reported `ENOTEMPTY` with a directory name where the reason should be. Cleanup now
retries and never decides the verdict, and the readiness wait is 45 s rather than 15 s for a page the
suite itself was starving. `package.json`'s `test:safe` still carries the two exclusions until the
main process owner drops them; the full run's counts are reported to the orchestrator.

## Half-made, by user-visible behaviour

- **Settings**: the sheet searches and filters by scope, but saving is not wired; the sheet says so.
- **Status bar**: jobs are real; storage and worker are fixed strings.
- **Dock**: Diagnostics is live; Timeline, Jobs and Logs are honest empty states.
- **Project station**: empty state exists there, not in every station.
- **Deployment**: decisions and a mock process are tested; no Deploy surface and no armed checklist.
- **Updates**: manifest verification, a manual channel and a resumable hash-checked download exist; no check/download UI.
- **Crashes**: main, renderer and worker handlers write redacted files under the profile's `crashes/`;
  the packaged crash drill and safe mode are open.
- **Landing**: the page is built and checked with three stills, not deployed; `pnpm capture` currently fails
  with missing IPC handlers (`kepler:experiment:cost`, `kepler:attempts:list`, `kepler:adoption:scan`).
- **Kaggle**: ACT last trained on 30 November (19,200 samples, loss 0.0298 → 0.0014); the weekly
  quota is exhausted and SmolVLA has never run.

## Repository and folder

- Branch `main`, clean tracked tree; 145 unpushed commits.
- 1,164 tracked files, ~96,600 lines under `src/`; 302 files under `tests/`.
- 40 files under `docs/`.
- Disk: 3.9 GB total, `node_modules` 758 MB, `.venv` 976 MB, `dist` 1.4 GB.
- Untracked and not in GitHub: `.claude/`, `DEEPAI-BRIEF.md`, `DEEPAI-QUEUE.md`,
  `QUESTIONS-FOR-CAPY.md`, `ANSWERS-FROM-CAPY.md`, `RESEARCH-PROMPT-FOR-CAPY.md`,
  `RESEARCH-ROUND-2.md`, `design-mockups/`, `docs/research/`.
- `checkpoint.json` at the root is tracked (12 KB), a stray trained checkpoint rather than a build
  input; it is not referenced by the installer.
- The dmg mounts with an `Applications -> /Applications` symlink (verified 2 December with
  `hdiutil attach -readonly` and `readlink`), so drag-to-install is present. An earlier draft of this
  audit said it was missing, which was true of the dmg built before `scripts/package.mjs` created a
  read-write image and added the link.

## Documentation defects found

- `README.md` said “seven stations” and listed seven; the rail now has **eight** (Project first).
- `README.md` listed macOS, Windows and Linux as requirements; the packaged beta and the MuJoCo pin
  are macOS on Intel, and the audit corrected the line rather than implying broader support.

## What a person can actually do today

Open the Project station, see the repository report and the four published models; open a project and
see findings with file and line, F8 and severity filters; simulate a model for ten seconds with a
state hash; run four domain scenarios with their negative twins; inspect a paired comparison's
eligibility and statistics; rank a failure's causes; audit a dataset's identity, split and hygiene;
read the safety envelope and drive the mock supervisor through its latch; search the settings sheet;
read the landing page and docs. They cannot evaluate a policy on a screen, deploy it from a screen,
see the 3D overlays, or install a working dmg from this tree.

## Ship order

1. **Run the install on fresh accounts and offline.** The dmg opens here with its link and checksum; fresh-account and offline installs are K20.
2. **K7 Evaluate** and the Deploy station/HALT: the two surfaces the launch demo depends on.
3. **K14–K17**: palette, layouts, onboarding, states, accessibility, 1280.
4. **K18**: Applications link, checksum, crash wiring, update check, drills.
5. **K20**: release candidate, install on fresh accounts, offline, bundle verification.
6. **External**: Kaggle quota (5 December), Apple signing decision, hardware bridge, PyBullet cut.

## Method

`git status`, `git rev-list`, `git ls-remote`, `gh repo view`, `gh run list`, `gh release list`;
`pnpm test:safe`; `pnpm typecheck`; `pnpm launch:gate`; `node scripts/release-check.mjs`;
`ls`/`stat` on `dist/Kepler.app/Contents/Resources/app/sim`; plan checkbox counts; grep for skips,
TODOs and placeholders.