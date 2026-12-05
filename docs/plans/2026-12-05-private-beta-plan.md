# Private beta Implementation Plan

> **For agentic workers:** executed natively in one session (owner's standing instruction: pick the recommended option, don't ask). Steps use checkbox (`- [ ]`) syntax; the Log at the end records each commit.

**Goal:** Kepler is ready for 5–10 invited testers (labs, solo researchers): every screen holds Home's bar, every data format opens real public data, a clean clone runs, and a tester can file a problem with one click.

**Architecture:** Electron + React renderer (`src/renderer`), main process readers (`src/main`), Rust stats sidecar. Changes are cuts and rewordings inside existing stations, one new main-process IPC (`diagnostics:bundle`), and fixes found by measuring real datasets. No new dependencies.

**Tech Stack:** TypeScript, React, Vitest, electron-vite, Rust sidecar; Python scratch venvs only for fixture generation.

**Spec:** `docs/plans/2026-12-05-private-beta-handoff.md` (owner's decisions and work list), plus this plan's Design section.

## Global Constraints

- Free and local; nothing is sent anywhere. No Linux build, no Apple account (unsigned app or run from source), no money.
- Home (`station-loop`) is the bar and is not redesigned: one clear action, one line of text per item, the full sentence on hover, a real result one click away.
- Kepler is for all physical AI: no LeRobot/so101/MuJoCo context shown unless the open project uses it.
- `pnpm gate` before every commit, chained with `&&`; never weaken a test; commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; push only `git push origin HEAD:backup/main`.
- Every shell command prefixed `export PATH=$HOME/.nvm/versions/node/v24.15.0/bin:$PATH`.
- No secrets or personal details in fixtures, frames or bundles (reference frames that show the owner's name stay in `~/Desktop/kepler-refs/frames/beta`, outside git).
- Disk: 24 GB free. Real datasets go to `~/Desktop/kepler-refs/beta-data/`, at most ~8 GB at once, deleted after measuring; only measurements are committed.

## Design (brainstorm, owner opted out of questions; every line is my call)

**Research finding.** Kepler's tokens already equal Antigravity's live values (canvas #070709, surface #111114, card #131317, body #BCBDC6, mute #87888F, 6 % hairlines; re-read today over its DevTools port). The gap is composition per screen, not palette. Antigravity's list page measured today: one 832 px column; title 18/28 weight 450 (−0.27 px); section 16/24 weight 450 with a 12/16 grey line under it; rows 14/20 weight 450 with a 12/16 grey second line; segmented pill control 32 high (2 px inset, 6 % edge, active pill 7.5 % white); search pill 32 high at 4.3 % white; feature card 24 px radius on #131317. Cursor (Grok Build) had no window open; its K29 frames in `docs/design/sota-frames/cursor` stand.

**Baseline (22 frames, `docs/design/sota-frames/kepler/beta-before`).** What breaks Home's bar, worst first:
1. Record, Visualise, Replay and Train show `so101 / Local · MuJoCo 3.4.0 / No runs yet` with no project open (`App.tsx` `fullBar`), and Train/Record/Code show the status bar (`Timeline · Jobs · Diagnostics 0 · Logs … main 35 ↑629 · 60 fps · Simulation only`, `showDock`).
2. Visualise prints debug chips: `895k/913k drawn / returned`, `Synthetic`, `thinned past 2.40 m · cap 900k`, `no WebGL`, `sync assumed · shared frame index`, `Demo pose · the recording is plotted below`; its table shows Revision and Ledger (`unjudged`) columns and all-dash Success/Initial state columns.
3. Data's empty state: "No dataset is open, so nothing here has been audited", three cards with three-line text, "Import a rung" and "Generate one" (demo leftovers). The table card keeps a fixed height with empty space under eight rows.
4. Train with no run: a dense form (Hypothesis, What changed, Expected success % ±, Check against dataset, Fit on a service, Checkpoints on disk, Metrics and the machine) — the form the owner dislikes.
5. Replay with nothing open: "Attribution" and "Cross-simulator comparison · Second engine soon" sections under the empty state.
6. First launch: says it read `.zsh_history` and lists absolute paths with two-line explanations; a lab tester will read shell-history access as a privacy problem.
7. Evaluate, Settings, Code, Project are close; check sheets, light theme and 1440×900.

**Approaches considered.**
- A. *Cut and reword inside the existing stations* (chosen): remove what does not belong, gate context on what is open, one line per item. Small diffs, keeps 3,353 tests meaningful, reaches the bar fastest.
- B. Rebuild each station on a new shared page template (832 column, section rows). Cleaner long term, but rewrites tested surfaces a week before testers arrive; rejected for now.
- C. Hide unfinished stations (Record, Replay, Code) from the rail for the beta. Rejected: Record is how real-robot trials work and Code holds the workbench; instead their empty states get one line and one action.

**Report a problem.** Settings › About and the command palette get "Report a problem…". It writes `~/Kepler Reports/kepler-report-<timestamp>/` with `report.md` (what the tester types, app/Electron/Node/OS versions, station, the last 500 lines of the app's own log, recent renderer errors) and opens it in Finder. No dataset contents, no paths under the home directory (replaced with `~`), no environment variables, no keys. Nothing is sent.

## Review Focus

- A tester opens a real ROS 2 bag of several GB: Data must list episodes without reading the whole bag into memory (measure RSS).
- A tester opens a dataset folder with an unsupported layout: one plain line saying what was expected, no stack trace.
- Light theme on every changed screen: no dark-only colours introduced.
- A path containing the tester's username never reaches a report bundle.
- An unsigned app on first open: the README's steps must match what macOS 15/26 actually shows (System Settings › Privacy & Security › Open Anyway).

---

### Task 1: Context bar and status bar only when they mean something

**Files:** Modify `src/renderer/src/App.tsx:236-238`. Test: `tests/beta-shell.test.ts` (new).

- [ ] Test: with no project and no runs, `shellChrome({ station, project: null, runs: 0, jobRunning: false })` returns `{ fullBar: false, dock: false }` for record, visualise, replay, train; with a project and runs on train → `{ fullBar: true }`; `jobRunning` → `dock: true`; code with a project → `dock: true`.
- [ ] Implement `shellChrome(input): { fullBar: boolean; dock: boolean }` in `src/renderer/src/design/shell.ts`; use it in App.tsx.
- [ ] Capture station-record/visualise/replay/train; gate; commit.

### Task 2: Visualise without debug detail

**Files:** `stations/spatial/SpatialViewport.tsx`, `stations/episode/EpisodeStation.tsx`, `stations/episode/EpisodeTable.tsx`. Test: extend the existing episode/spatial tests.

- [ ] Draw-count, Synthetic, thinned and WebGL chips move behind a `title` on the viewport (hover) — not on screen. Sync line shows only when sync is *not* assumed-ok (a real warning). "Demo pose" sentence removed.
- [ ] Table columns that are empty for every row (Success, Initial state, Revision, Ledger, Cameras) are not drawn; `visibleColumns(rows)` in `EpisodeTable.tsx` with a test (all-dash column dropped, one value keeps it).
- [ ] Capture mcap-camera, m2-visualise-plot, lerobot-v21, hdf5-camera; gate; commit.

### Task 3: Data empty state and table

**Files:** `stations/data/data.ts`, Data station component and CSS. Test: existing data copy tests updated to the new copy (copy change, not a weakened assertion).

- [ ] Empty state: title "Open a dataset", one line "LeRobot, ROS 2 bags, HDF5, RLDS or Zarr, read where it is", two actions: Open a folder (primary), Import from Hub. "Import a rung" and "Generate one" removed from the empty state (still reachable from the palette).
- [ ] Table card height follows its rows (no fixed min-height); Audit sits right under it.
- [ ] Capture data-mcap, m2-data-quality, station-data, light-data; gate; commit.

### Task 4: Train opens on its two actions

**Files:** `stations/train/*` (Train station root, `LanesPanel.tsx`, `ExpectationBox.tsx`). Test: train station test for the empty view.

- [ ] With no run selected, Train shows "Fine-tune a model" and "Watch a training run" as two Home-style cards (one line each) plus "Run a command" as a quiet third; Hypothesis/Expected success/Checkpoints/Metrics appear only once a run is selected.
- [ ] Capture station-train, demo-train, watch-sheet; gate; commit.

### Task 5: Replay, Record, Code, Project empty states; first launch wording

**Files:** `stations/compare/CrossSimPanel.tsx`, Replay station root, `stations/adopt/*`, `src/main/adoption/index.ts`.

- [ ] Replay with nothing open: only the empty state (Attribution and Cross-simulator sections render once a pair is open; "Second engine soon" removed).
- [ ] First launch: shell history is no longer read; found items are one line each with the path on hover; `adopt` tests updated to assert history is not read.
- [ ] Capture station-replay, first-launch, station-record, station-code, station-project; gate; commit.

### Task 6: Evaluate, sheets, Settings, Agent pane check

- [ ] Capture every Evaluate scene, settings-*, polish-shell at 1280×800 and 1440×900, dark and light; fix what fails the bar (one line, no debug detail, no clipped text).
- [ ] Gate; commit.

### Task 7: Hardening on real public data

**Files:** `docs/beta/datasets.md` (measurements), fixes where measured. Script: `scripts/beta-measure.mjs` (loads a path through the same router Data uses, prints episodes, wall time, peak RSS).

- [ ] Download (free, public): a LeRobot v3 dataset and a v2.1 dataset from the Hub; one DROID or Bridge RLDS shard set; a robomimic HDF5 (lift ph low_dim); ALOHA sim episodes (HDF5); the Diffusion Policy PushT Zarr; a multi-GB public ROS 2 MCAP bag with a camera.
- [ ] Measure each: open time, episode count, peak memory, camera frame time. Anything over 5 s to list episodes or over 1.5 GB RSS is a bug: systematic-debugging, fix, add a regression test with a generated file of the same shape, re-measure.
- [ ] Record the table in `docs/beta/datasets.md`; delete the downloads; gate; commit.

### Task 8: Report a problem

**Files:** create `src/main/diagnostics/bundle.ts`, IPC in `src/main/index.ts` + `src/preload`, palette entry and Settings › About row in the renderer. Test: `tests/diagnostics-bundle.test.ts`.

- [ ] Test: `writeBundle({ dir, note, versions, logLines, errors, home: '/Users/tester' })` writes `report.md` containing the note and versions; every `/Users/tester` becomes `~`; lines matching `/(api[_-]?key|token|secret|password)\s*[:=]/i` are dropped; no file other than `report.md` is written.
- [ ] Implement `writeBundle(input): Promise<string>` (returns the folder); IPC `diagnostics:bundle` opens it in Finder with `shell.showItemInFolder`.
- [ ] Gate; commit.

### Task 9: Clean install and tester README

- [ ] Fresh `git clone` of `backup/main` into scratch; `pnpm install`, `pnpm stats:build`, `pnpm build`, launch; note every step that fails or needs a tool a tester lacks (Rust, Xcode CLT).
- [ ] Write `docs/beta/README.md`: install (from source; unsigned app path), three things to try (open your dataset in Data; see the real model test in Evaluate; test your own model server), how to report a problem (Report a problem… then email the folder). Under one page.
- [ ] Gate (launch-docs test covers docs links); commit.

### Task 10: Beta checklist, verified

- [ ] Every station captured at 1280×800 and 1440×900, light and dark, empty and full, into `docs/design/sota-frames/kepler/beta-after`; contact sheet reviewed against Home.
- [ ] No console errors in captures (probe files); `pnpm gate` and `pnpm test` green.
- [ ] Update the handoff's checklist with evidence; Brain BOARD/STANDUP/log; push.

## Design decisions added by review (auto-picked, owner's standing rule)

1. **One card component.** Data's and Train's empty-state cards reuse Home's `loop-card` (`stations/loop/LoopStation.tsx`: icon, 14/20 title, 12/16 grey line) so every empty state reads as Home's examples, not a new card style. No three-column grids: two cards side by side at most, a quiet text link for a third.
2. **Column.** Station content keeps its existing width; text pages (Project, Replay empty, Record empty) align to Antigravity's measured title 18/28 and section 16/24 values already in `type.css`.
3. **States.** Data opening a large file shows the existing loading row with the file name and size, never a blank table; an unsupported folder shows one line ("This folder has no LeRobot, ROS 2, HDF5, RLDS or Zarr data") plus Open another folder. Report a problem ends with a one-line toast "Saved to Kepler Reports · Show in Finder".
4. **Journey for a tester.** Install → first launch (one screen, one line per found item, Keep and continue) → Home → open their own data in Data → Evaluate's real example → Report a problem. Task 9's README follows that order.
5. **Accessibility.** Every new control is a real `button` with a visible focus ring (existing `focus.ts`); Report a problem is in the palette (⌘K) and Settings › About; hover text is also the `aria-label` where the label is cut.
6. **Light theme and sizes.** Each task's captures include light and 1440×900; no colour outside the token set (`pnpm tokens:check`).

## Log

(time · task · result · commit)

- 10:20 · plan · Antigravity values re-read live; 22 baseline frames; plan + design review · 80d3107f1
- 10:55 · Tasks 1–3 · robot bar and dock only with a project/runs; Visualise without the scripted arm or debug chips, v3 plays its own camera span, empty columns dropped; Data two ways in · f0614abc2
- 11:25 · Tasks 4–5 · Train starter cards; first launch reads no shell history, one line per find; Replay pair sections hidden until runs are read · 7b64bf5ed
- 11:30 · Task 6 · Evaluate, sheets, Settings, Agent pane, light and 1440×900 checked; no change needed
- 12:20 · Tasks 7–8 · 8 real public datasets measured; fixed Zarr bit shuffle + float frames, MCAP raw Image, RLDS caching/streaming, LeRobot-only refusal and audit; Report a problem · ec00d86c9, 189e89368
- 13:40 · Task 7 (more) · quality flags judged against the dataset (DROID 100/100 → 33/100, robomimic 192/200 → 16/200), high-rate jitter not dropped frames, one camera in Visualise · a9ee3292b
- 14:10 · Task 10 · 76 frames, 0 console errors, 0 overflow; pnpm test 3,380 passed; checklist in the handoff
- 12:45 · Task 9 · clean clone: install failed (protobufjs ignored build) → fixed; stats 19 s, build 23 s, boots to first launch/Home/Data/Evaluate; docs/beta/README.md · 60ee5178b

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | not run | owner set scope in the handoff |
| Outside Review | none | Independent 2nd opinion | 0 | skipped | owner: no questions; not requested |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 0 | not run | gate + full suite stand in |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | issues_found → resolved | 6 decisions added (cards, column, states, journey, a11y, themes) |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | not run | Task 9 covers clean install |

Scores (before → after): Info architecture 6 → 8; States 5 → 8; Journey 5 → 8; AI slop 7 → 8; Design system 8 → 9; Responsive/a11y 5 → 8; Decisions: 6 resolved, 0 deferred. Mockups not generated: the plan works from real captures of Kepler and Antigravity (owner's reference-value method).

- **OUTSIDE COVERAGE:** skipped (owner opted out of questions; no outside provider run).
- **VERDICT:** Design review CLEAR for implementation; eng review not run (pnpm gate and full suite are the check).

NO UNRESOLVED DECISIONS
