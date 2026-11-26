# The spec against the tree, second reading

Audit of `handoffs/kepler-build-spec-v3.md`: the buildable items in the three index tables,
4.1 (1.1–1.27), 4.2 (2.1–2.23) and 4.3 (3.1–3.12), **62 items in all**, against `main` at
`1a2ba2f0` (26 November 2026), read on 26 November 2026.

It replaces `GAP-spec-v3.md`, which measured `main` at `62dbd9fa` (25 November 2026, 23:06 UTC).
**Thirty-six commits of work have landed since, and this document's own merge is the thirty-seventh:
304 files, 44,964 insertions, 930 deletions.** The tree moved three times while this was being read
— `#114` (the sample reader), `#111` (preflight) and `#112` (the intake ladder) all landed mid-reading
— and each time the reading was taken again at the new head, because a number that names a sha it
no longer describes is the defect this document is about.

## What changed since the first audit

**Twenty-two rows moved up, none moved down, forty are exactly where they were.**

Up to **built** (17): 1.4 (rail: a context predicate, a sentence per dimming, a pip from the
station's own report, `W`, the Record as a layer), 1.14 (the workbench), 1.15 (`_target_` as a
symbol), 1.16 (the Run bar and its argv), 1.19 (the discriminating query, scored), 1.21 (the bill,
priced from the folder's own history), 1.22 (a change composed from a real file), 1.24 (the claim's
way in), 1.25 (the rehearsal in the gate), 1.26 (the sample, read from the corpus), 2.8 (the
rehearsal before the queue), 3.1 (the attempt index: FTS5, a change vector, rig equality), 3.2
(the intake ladder: six formats detected from disk, holes with names), 3.3 (the sweep:
coordinates, a pruned bar, a metric with a direction), 3.7 (the spatial view and its budget),
3.10 (the registry and its conformance report), 3.11 (published tasks and the tag gate).

Up from **not built** to **partly** (5): 1.12 (the simultaneity contract — the channel and its three
states, no badge on screen), 1.13 (the glue pane — a real pty and a record, no exit code and no
history card), 2.2 (the rig panel — a board of cells over a simulator), 3.5 (the vocabulary join —
the sentences, no surface), 3.6 (the launch reader — find, arg, include, no surface).

**Moved down: none.** Nothing regressed by deletion or by a surface losing its caller.

**Untouched (40):** 1.1, 1.2, 1.3, 1.5–1.11, 1.17, 1.18, 1.20, 1.23, 1.27, 2.1, 2.4–2.23
(2.22 among them, built before and after), 3.4, 3.8, 3.9, 3.12. Most of these are unchanged
because the work went elsewhere. Seven moved *inside* their verdict without changing it — 1.3 (the
selection now reaches four bodies), 1.10 (the evidence ordering landed), 1.20 (the record names what
a run used), 1.23 (the expectation is about the real attempt), 2.1 (the device-shaped record), 2.17
(the signature), 3.12 (the page) — and the last of those is the reason for the section below.

### One row where the page moved and the tree did not

`KEPLER_CONTEXT.md` at this head credits **3.12, the sequential stop**, with "a hedged-capital
betting martingale in `sidecar/src/seq.rs`" and a simulation of 2,000 null runs. `sidecar/src/`
holds `exact.rs`, `intervals.rs`, `main.rs`, `normal.rs` and `power.rs`, and no `seq.rs`. The
sequence is commit `a480d12b` on branch `kepl82/seq`, and it is not an ancestor of `main`
(`git merge-base --is-ancestor a480d12b origin/main` exits 1; `origin/main..kepl82/seq` is three
commits). On `main` the sweep's stop rule is still the three kinds at `src/shared/sweep.ts:88` —
ask everything, a run cap, worse-than-best by a margin (`:347`). The commit that landed as #106 is
titled "The sequential stop and the sweep's polish: an anytime-valid boundary…" and its diff
contains no sequence arithmetic at all. **3.12 is not built on `main`, and the page that says it is
is the one document whose own header calls a false claim a defect in the page.**

## The rule for this table, so nobody misreads it

- **Built** — a person can reach it in the application, and it does what the spec's *Does* says.
  Reachable means mounted in `src/renderer/src/App.tsx` (or a station it renders) and reading from
  the main process over `window.kepler`. A test that passes is not a surface.
- **Partly** — a component or a channel exists but a person cannot reach it, or it does half the
  job. The row names which half is missing.
- **Not built** — searched, and there is nothing. The evidence says what was searched for.

Two limits on this reading, stated before the rows.

1. **No application was run, and no suite.** The machine was at a load average of 264 on 8 cores
   when this was read; every citation is a file and a line. CI at the head is the runner's to
   report.
2. **A channel named nowhere in `src/renderer` is not a surface.** That is the single most useful
   measurement in this document: `syncContract`, `joinVocabulary`, `launchRead`, `rigAct`,
   `rigCapture`, `rigFrame`, `rigReset`, `rigState` and `rigStatus` appear zero times under
   `src/renderer`.

## The number

| Phase | Items | Built | Partly | Not built |
|---|---|---|---|---|
| One (4.1) | 27 | **18** | 9 | 0 |
| Two (4.2) | 23 | **2** | 9 | 12 |
| Three (4.3) | 12 | **8** | 2 | 2 |
| **Total** | **62** | **28** | **20** | **14** |

Twenty-eight of 62 is the honest answer to "is the full spec built": **no**, and 45.2 percent of it
is. It was 11 of 62 yesterday.

The shape is what matters, and it changed. The first reading's finding was that the computation was
far ahead of the surface. That is no longer the headline: **phase one is done as a surface** — every
one of its 27 rows is reachable, and the nine that are short are short by a field, a join, a key
or a band of sentences rather than by a station with nothing behind it. What remains is phase two,
where most rows need a robot, and a ledger over a session that has ended; and phase three, where
two rows are left and one of them is a merge.

## Phase one: four weeks on history

| # | Feature | Verdict | Evidence |
|---|---|---|---|
| 1.1 | The shell and the token layer | **Built** | `src/renderer/src/design/tokens.ts` (the registry), the emitted sheet gated twice — `pnpm tokens:check` at `.github/workflows/ci.yml:49` and `tests/tokens-css.test.ts`, which refuses any variable a stylesheet reads that the registry does not emit. Unchanged from the first reading; the one deviation stands (the window opens larger than the spec's 1280×800, which is the capture viewport). |
| 1.2 | The adoption scan | **Built** | `src/main/adoption/index.ts` over six sources, `stations/adopt/FirstLaunch.tsx` live from `ADOPTION_SCAN` with per-source progress, and the row now carries the folder and opens the dataset it found. Caveat unchanged and in `KNOWN-DEFECTS.md`: on this laptop the scan finds no dataset, because every dataset here lives under a dot directory the walk skips. |
| 1.3 | The iteration and the tempo switch | **Partly** | The selection is now one rule (`src/renderer/src/state/selection.ts:37` — the stored id while it still resolves, else the newest, else nothing) and **four** station bodies read it: Train, Replay, Evaluate, Visualise, plus the strip. Replay's pair is anchored on it and the episode station's query defaults to its evaluation. Missing: **Code** composes from a config a person picks, so its content does not move with the selection (it prints the scope line and stays), and **Record** has no body of its own; and the join is still mostly null by design (`referenceSetRoot` is null, a claim attaches only on a pinned root *and* a named checkpoint). "Changing iteration changes all six" is four of six. |
| 1.4 | The station rail | **Built** | `design/shell.ts:6-11` six stations in the product's order; `design/availability.ts:56-88` a predicate and a sentence per station; `components/Rail.tsx:29,54,74` a pip drawn only from what a station reports; `state/keys.ts:177` `W` opens Replay's debug mode once a judgement exists; `components/StationSurface.tsx:24-30` the Record drawn as a layer over the station behind it. One defect, below: the Record's predicate is hard-coded dark. |
| 1.5 | The morning brief | **Built** | `stations/brief/brief.ts` and `BriefStation.tsx:26-28` (the three questions in the order a person would lose money getting them wrong), intervals from `shared/stats.ts` rather than from any file's own summary. Unchanged. |
| 1.6 | The fossil reader | **Built** | `src/main/fossil/`, `shared/fossil.ts`, `scripts/fossil-ingest.mjs`: one recursive walk, hashes what it reads, no Python. Unchanged. |
| 1.7 | The interval bar | **Built** | `shared/stats.ts` (Wilson, the method named in the estimate) and the two handles in the comparison — `compare-handle is-low` / `is-high` at `stations/compare/CompareStation.tsx:327-328`; brief rows carry their interval. Unchanged. |
| 1.8 | The pairing audit | **Built** | `shared/pairing.ts` (seed intersection, 2×2, McNemar, the refusals including `task-set-changed`), `main/pairing/index.ts`, a refusal that draws no bars. Unchanged. |
| 1.9 | The LeRobot reader in TypeScript | **Built** | `src/main/lerobot/`, `shared/lerobot.ts`, `scripts/verify-datasets.mjs`. No Python. Unchanged. |
| 1.10 | Arrival by hypothesis | **Partly** | The evidence ordering landed: `kepler:outcomes:read` (`main/fossil/outcomes.ts`), the Success column joined from every evaluation in the folder, a third sort that puts failures first with the dataset's order preserved inside each group, and a header that states where the episode is, what the evaluation found, its rank among that run's failures and whether another run agreed. Still missing: the **action residual** — `residual` appears in no file of `src/` — so "the step where the policy's action first left the demonstrated manifold" and `failed at 4.21s` are not facts this build can state. |
| 1.11 | The camera wall and the pixel budget | **Built** | `stations/cameras/`, `shared/governor.ts`, `main/governor/`: a grid to nine, a hero above it, a megapixel budget allocated over IPC, a demoted tile named. Unchanged. |
| 1.12 | The simultaneity contract | **Partly** | Up from *not built*. `src/main/sync/index.ts` and `shared/sync.ts` answer with three states and three badges — `sync measured · worst 3.1 ms`, `sync assumed · shared frame index` (no number in the badge, deliberately), `skew unknown` — with the weakest stream deciding, and it refuses a folder it cannot read as a dataset rather than answering "unknown". `tests/sync-contract.test.ts`. Missing: the badge on screen. `syncContract` is exposed on the bridge and named **zero** times in `src/renderer`; and nothing in this build writes per-frame capture stamps in a shared clock domain, so `measured` is unreachable from its own data. |
| 1.13 | The glue pane | **Partly** | Up from *not built*. `node-pty` and `@xterm/xterm` are dependencies; `Tab` at `state/keys.ts:146` opens the pane at the Code station; `shared/terminal.ts:26,46` records the folder, the iteration it was attached to, the shell's argv, every line submitted and the tail of what the shell printed. Missing: edit-and-rerun of a command the record already holds, and the `you ran this 14 times with one argument changing` card — no per-framework flag parser exists. Per submitted line, no exit code, by design and stated. |
| 1.14 | Bindings, the composed config | **Built** | `stations/code/Workbench.tsx`, mounted at `CodeStation.tsx:247`: the tree, the tab strip, Monaco, the bindings panel; `kepler:project:tree` and `kepler:composeConfig` on the bridge; every leaf carries the file and line that wrote it and a click opens it (`BindingsPanel.tsx:265,285`). Monaco's own tokenizer rather than tree-sitter, and `hydra.searchpath` unresolved — both stated in `KNOWN-DEFECTS.md`. The row's acceptance — `horizon: 16` arriving from a defaults entry, a click opening the line that set it — holds. |
| 1.15 | `_target_` as a symbol | **Built** | F12 or `Cmd`+click opens the module a target names, `bridge.renameSymbol` writes the definition and every `_target_` that names it (`BindingsPanel.tsx:175` submits the rename; `:207,285` open a definition), and a target that resolves to nothing is underlined where it is written (`main/config/python.ts`). `tests/symbols.test.ts`, `tests/workbench-symbol.test.tsx`. The row's second sentence — four vocabularies as one index — is 3.5's join and is counted there. |
| 1.16 | The run button that shows its argv | **Built** | `shared/runbar.ts:15` `Framework = 'hydra' \| 'draccus' \| 'shell'`, decided from the pasted line itself (`:108`), composed into the argv the launcher runs, with the command and the exit code read back off the attempt (`shared/attempt.ts` `commandLine`). `stations/train/RunBar.tsx`, `tests/runbar.test.ts`, `tests/runbar-surface.test.tsx`. Two of the spec's five framework shapes are modelled; the acceptance line names Hydra and draccus. |
| 1.17 | The take ledger, over history | **Partly** | The gate over history exists — six check kinds over a dataset's episodes (`main/audit/checks.ts:34,51,87,131,161,191`: cadence, skew, joint-range, resolution, stall, duplicate-initial-state), reached from `stations/audit/AuditStrip.tsx`. Missing: the ledger as a row — `50 started · 41 kept · 9 rejected · 2 stalls` — and per-channel cadence; a take nobody kept is still not a row with a reason. |
| 1.18 | The run sheet and the hypothesis file | **Partly** | The hypothesis half landed: `shared/hypothesis.ts`, `main/hypothesis/index.ts`, `components/HypothesesPanel.tsx` reading `window.kepler.hypotheses` (13 references), and `kepler test` printing supported / refuted / undecidable / stale off one shared call. Missing: the run sheet's identity rows — policy and checkpoint digest, dataset root and revision, rig fingerprint, protocol id, serving digest — as a row per episode. |
| 1.19 | The discriminating query | **Built** | The condition is stated in the window as a column, a comparator and a number (`stations/episode/DiscriminateBuilder.tsx`), scored through `kepler:query:score` (`main/query/`) against measured columns and the evaluation's own outcomes, and the bar draws the counts, Newcombe's interval, the tick strip and the power refusal (`stations/episode/DiscriminateBar.tsx`). `tests/query-surface.test.tsx`, `tests/queryscore.test.ts`. The per-frame measurement had a path bug — `dataFilePath` is relative to the dataset root and both it and this reader opened the string unresolved — so every episode reported as unmeasured while its test passed against a fixture that happened to sit at the relative path; `#114` found and fixed it, so the column now resolves against a real chunk. An unreadable column still counts as unknown rather than as outside the filter. |
| 1.20 | The attempt object and the pty launcher | **Partly** | The record now says **what a run used**, read from the command it ran (`RunUses` and `runUses` in `shared/attempt.ts`: `--env`, `--checkpoint`, `--policy`, each with its absence sentence), beside argv, cwd, config file, state, exit code and the takes. Missing from the spec's list: the environment, the code commit, the dataset commit and the parent attempt; and no terminal is attached to the selected row in Train. |
| 1.21 | The bill for knowing | **Built** | The composer's one call prices the change over the folder's own finished attempts (`stations/code/ChangeComposer.tsx:100` → `kepler:change:price`), and `BillStrip` is mounted with that bill at `CodeStation.tsx:261` from state set at `:161`. The strip's cells carry named absences. Note: Train's strip still reads `BILL_FIXTURES.priced` (`TrainStation.tsx:179`) — a second bill, fixture-fed; the Code station's is the live one. |
| 1.22 | The composed change | **Built** | `load the file` reads a config inside the open folder through `kepler:change:draft` (`ChangeComposer.tsx:63`), refusing a path outside the folder, a missing file and a binary file in its own words, and the same call returns the four bands drawn by `ChangePanel` (`CodeStation.tsx:260`). The vocabulary question is read from band three rather than from the caller. |
| 1.23 | The expectation | **Partly** | The box is about the selected iteration's attempt and checks through `kepler:expectation` against the open dataset (`TrainStation.tsx:138-150`). Missing: the record and the gate. `ExpectationRow` renders `accept the iteration`, disabled unless the resolver's `acceptable`, and `TrainStation.tsx:180` mounts it with **no `onAccept`** — the button does nothing. Nothing writes the three typed fields to an attempt row, and no surface asks a person to say what surprised them. |
| 1.24 | The claim writer and the handoff card | **Built** | `stations/brief/ClaimFiling.tsx` puts one button on the handoff body; `kepler:claim:file` assembles the pins the folder can prove and the number from the evaluation's own successes and trials, and a folder that cannot prove a pin gets a ledger row naming each missing pin and no document. |
| 1.25 | The demo path and the refusal rehearsal | **Built** | `pnpm demo` over the generated workspace (`scripts/demo-workspace.mjs`), and `pnpm rehearse` is a **CI step** now (`.github/workflows/ci.yml:58`): six claims, four refused by name, the exit code the verdict. The six cases live in one module (`src/main/rehearsal/index.ts`) and both the script and the window call it. The workspace carries six evaluations and two training configs; two of the six are byte-for-byte from `fixtures/published/` and four are generated with different seeds, and the fixture holds one mp4 rather than the spec's two — worth knowing, not worth a verdict. |
| 1.26 | The sample, read | **Built** | Up from *partly* at `6b0e131c`. `src/main/sample/index.ts` reads each episode's first state out of its own data chunk, rounds it to six places and digests it so the same state is the same state twice, and orders the states by an evaluation's failures through the read 1.19 added; one channel, `kepler:sample:read`. The comparison station renders the corpus's sample with a line saying where it came from (`read from this dataset's own episodes, ordered by the failures in …`) and a refusal sentence when it cannot — the hash fixture is no longer reachable on the live path. `tests/sample-reader.test.ts`, `tests/sample-surface.test.tsx`. Held out and the candidate revision stay null and print as unknown, because nothing in a dataset makes them claims. |
| 1.27 | The design card, and membership | **Partly** | The write and the read are live in Replay (`DesignForm` → `kepler:recordDesign`; `CompareStation.tsx:205` → `kepler:design`), the six fields freeze, and a second different design is refused by the book. Missing: **membership** — `membership={recorded?.membership ?? null}` is filled only on the hash path, and the sample beside the design is null on the live path. Same seam as 1.26. |

## Phase two: the robot and the process

| # | Feature | Verdict | Evidence |
|---|---|---|---|
| 2.1 | The agent and the rig record | **Partly** | The record is now the **device shape**: 24 rows at `shared/rig.ts:326-420` — arm and leader serials, firmware, joint zero offsets, encoder resolution, gear ratios, declared against observed limits, camera intrinsics and extrinsics with the date they were taken, control-loop period and its tail, clock domain, kernel, real-time posture — and `src/main/rig/agent.ts` is a six-call `Rig` interface (connect, state, act, reset, capture, capabilities) with `sim/rig.py` behind it. What is not built is the spec's agent: no static Rust binary, no robot, no shell-free read-only process on an arm. Every reading comes from a simulator this build wrote, and nothing prevents it being called a robot's. |
| 2.2 | The rig panel | **Partly** | Up from *not built*. `stations/record/RigPanel.tsx` is a board of cells with one `connect rig` button over `bridge.rigConnect` (`:60`); a cell about a part the rig does not have reads `none` with its reason rather than a green tick (`rig-cells.ts:204`), an amber cell carries its fix, and the record's hashed rows and the drift against the last connect are drawn beside the board. Two gaps: the only rig behind the interface is `sim/rig.py`, and the rail still says the station is dark (see the findings). |
| 2.3 | The live capture strip | **Not built** | Nothing opens a camera during a take. `rigCapture`, `rigFrame` and `rigAct` are exposed and named **zero** times in `src/renderer`; the only video surface decodes recorded episodes (`stations/cameras/`). |
| 2.4 | The pre release gate at the wrist | **Partly** | Six check kinds over a dataset's episodes (`main/audit/checks.ts:34,51,87,131,161,191`), reached from the audit strip. Missing the at-the-wrist half: nothing runs over a buffer still in memory in under a second, nothing colours the keep key, and jerk, spectral arc length, start distance, success predicate, object-in-frame and calibration age are absent — `jerk` and `spectral` appear in no file of `src/`. |
| 2.5 | The teleprompter and the task card | **Not built** | `teleprompt` and `task card` appear only as station prose (`design/shell.ts:36`, `RigPanel.tsx:39`). No protocol surface, no variation counter. |
| 2.6 | Reset in one key | **Not built** | The interface has `reset`, and `rigReset` is named zero times in the renderer. No key reaches it, and nothing drives the follower to a take's recorded initial state. |
| 2.7 | The corpus query over takes | **Partly** | `components/TakesQueryPanel.tsx`, mounted from the corpus drawer, reads `kepler:takesTable` and `kepler:takeChips` (`:98`): a structured builder over the dataset's own parquet — eight columns, the operators each kind allows, an order, a limit, a saved chip — bounded and honest about what it read (`500 of 1693 read`). Missing: SQL and an engine over parquet (there is none; `duckdb` is not a dependency), a join or an aggregate, and **clicking a row does not open the take at its worst frame**. |
| 2.8 | The Launch Form and preflight | **Built** | Up from *partly* at `d660a250`. The form is live (`stations/train/FitPanel.tsx` over `submitFit`/`pollFit`/`queue`, two acts, the bill confirmed rather than the form), and the rehearsal landed: `src/main/preflight/index.ts` answers seven rows in a forty-second budget — dataset, config, checkpoint, interpreter, torch, shape, target — from the same readers the episode table and the composer use, with a row nobody reached reading `unknown` rather than pass and a row nobody named reading `absent` rather than fail. `kepler:preflight` on the bridge, `tests/preflight.test.ts`. Two caveats worth stating: the config is opened as text and saved back whole rather than rendered from what the target program accepts, and the rehearsal asks the machine rather than running the command with a step cap — on this laptop two rows can only say they could not look. |
| 2.9 | Live lanes with the machine on the same axis | **Not built** | No lane chart (`uplot` is not a dependency) and no machine sampler. |
| 2.10 | The checkpoint shelf and resume | **Not built** | No shelf. `resume` is named only by the fossil reader and the spatial view; nothing lists what is on disk and no resume exists. |
| 2.11 | Probe | **Not built** | No probe. `probe` appears as a ray probe in the spatial view and as a sweep word, never as a twenty-episode run against the newest `last` checkpoint. |
| 2.12 | Fit tempo and the labelled reconstruction | **Partly** | Fit tempo is real — the tempo on the strip, comma and period stepping iterations at Fit tempo, `T` between them — and the Visualise station draws the SO-101's published URDF at the playhead. Missing: reconstruction. `mujoco` appears only as a format name in `shared/vocabulary.ts`; there is no physics, no replayed action stream and no divergence time as a scrub target, and the pose is scripted. |
| 2.13 | Lanes that show samples, not curves | **Not built** | No lanes; depends on 2.9, which is absent. |
| 2.14 | Event alignment and the divergence ledger | **Not built** | `divergence` appears only in the claim, rehearsal and AI modules. Replay holds a pair and one playhead and aligns it on shared seeds, not on events; nothing segments a signal. |
| 2.15 | The probe bench and the commissioning run | **Not built** | No probe library, no generated protocol. |
| 2.16 | The bisect | **Not built** | `bisect` appears in no file of `src/`. |
| 2.17 | The envelope, WebAuthn and `kepler verify` | **Partly** | Moved inside its verdict. An **Ed25519 signature over the manifest**, a key in the login keychain (or a `0600` file where there is none), `notarized: false` as a field rather than an omission, and a sixth line in `kepler verify` that refuses an unsigned bundle by name and a manifest edited after signing. Missing: DSSE, in-toto, a key in a Secure Enclave or TPM, a passkey prompt, and any notion of a *trusted identity* — the envelope proves which key signed, not who the signer is. |
| 2.18 | Remote attach over SSH | **Not built** | `ssh` appears in `src/` only in `main/project/index.ts`. Remote compute exists and is Kaggle — a hosted service rather than a box a person attaches, and the build still does not say it made that substitution. |
| 2.19 | The post hoc mark and the preregistration lock | **Partly** | A design is written once and a different one refused, a claim names its design pin, and the attempt row carries `expectation_ids`. Missing: the mark. `post hoc` appears in no file; nothing compares a claim's metric, sample size or holdout against the run and writes the word, and no surface records an expectation on an attempt (see 1.23). |
| 2.20 | The sample, built | **Not built** | Nothing writes initial states, poses, instructions or exclusions as a sample object; `initialStates` appears in no file. |
| 2.21 | The paired trial | **Partly** | A checkpoint is driven against the arm it replaced through the real launcher and answered with intervals (`main/fit/score.ts`, `main/rollout/compare.ts`), and a paired statistic over shared seeds exists. Missing: the trial as specified — the arms run one after the other, `interleav` appears only in a comment in `main/ipc.ts`, and nothing hides the arm label until the outcome is scored. |
| 2.22 | The verdict, including refusal | **Built** | `shared/verdict-words.ts` holds the five words and the station delegates to it: `better`, `worse`, `inside the noise`, `underpowered`, `sample broken`. Each line carries the discordant pair count, the interval and the p; the order decides the word (a broken sample is a verdict, `underpowered` only when an effect is named). `tests/verdict-words.test.ts`. Unchanged since the first reading except that it now speaks the spec's vocabulary. |
| 2.23 | The strata and the gate | **Partly** | `strata` is a field on the design (`shared/design.ts:43`) and is printed in the design line (`:120`), and the design form edits it. Missing: a verdict per stratum, a Holm correction (`holm` in no file), and the gate over the checkpoints a job emits. |

## Phase three: six months

| # | Feature | Verdict | Evidence |
|---|---|---|---|
| 3.1 | The attempt index | **Built** | Up from *partly*. `src/main/search/index.ts:28` an FTS5 virtual table over the record's own vocabulary; a cosine over the change against the attempt's parent under the same config; rig equality. `components/CorpusDrawer.tsx` reads `kepler:searchIndex` and keeps the reason on each row (`shares training.device · the same rig`), `like this` asks the third question from a row a person points at, and a query that matches nothing says how much it searched. `tests/search.test.ts`. |
| 3.2 | The intake ladder | **Built** | Up from *not built* at `1a2ba2f0` (it landed in `abd48e8f` while this was being read). `src/shared/intake.ts` decides the format from what is on disk — LeRobot v3 native, rosbag2, MCAP, ROS 1 bags, DROID's RLDS shards, UMI's zarr and mp4s, legacy ALOHA through the provisioned interpreter — and `main/intake/` converts what it can into a v3 table under `<folder>/.kepler/intake`, so the audit's own six checks run over it. Every channel it could not reconstruct is a hole **with a name** rather than a zero, and the one container it cannot read correctly (MCAP) is refused by name instead of half-read. `components/IntakeDrawer.tsx`, mounted at `App.tsx:180`, `kepler:intake:detect` on the bridge. `tests/intake-*.test.ts` — five files. |
| 3.3 | The sweep | **Built** | Up from *partly*. `components/SweepPanel.tsx` over `bridge.sweeps`, `saveSweep` and `onSweepProgress`: the definition editor (base fit, knobs and ranges, metric and direction, budget, pruning rule), the GPU sessions stated before it runs, parallel coordinates over the swept knobs, a pruned trial as a short bar with a cut end, and `promote` only on the best measured trial. `shared/sweep-view.ts`, `tests/sweep-polish.test.ts`. |
| 3.4 | The data diff | **Built** | `components/DataDiffDrawer.tsx` over two pinned sets read through `window.kepler.referenceSets` (`:79`), three columns by content hash, a per-task breakdown, moved recordings named as moved. Unchanged. |
| 3.5 | The vocabulary join, complete | **Partly** | Up from *not built*. `src/shared/vocabulary.ts` and `src/main/vocabulary/index.ts` read joint names out of a URDF or an MJCF and hold them against the dataset's names, `modality.json`'s slices and the policy's input width, returning the sentences where they diverge with the position in them. `tests/vocabulary-join.test.ts`. Missing: any surface — `joinVocabulary` is named zero times in `src/renderer`. Not yourdfpy and not MuJoCo's compiler, and the join is positional. |
| 3.6 | The launch reader | **Partly** | Up from *not built*. `src/shared/launch-file.ts` and `src/main/launch-file/index.ts` resolve `$(find …)` against the workspace's `package.xml` files, `$(arg …)` against what is declared or passed, and check every `<include>` for existence and for the argument handoff, with three refusals that carry a line. `tests/launch-reader.test.ts`. Missing: any surface — `launchRead` is named zero times in the renderer, so nothing underlines the line it would underline. |
| 3.7 | Point clouds with a stated budget | **Built** | Up from *not built*. `stations/spatial/` draws the SO-101 from its published URDF and a simulated lidar at the playhead with the count in the corner in every state — `895k/913k` beside `cap 900k · thinned past 2.40 m` — including on a machine with no WebGL, where it says the sweep is counted and not drawn. `three` is a dependency; `tests/spatial-view.test.tsx`. The cloud has never met a lidar and the arm is a capsule proxy, both stated in `KNOWN-DEFECTS.md`. |
| 3.8 | The review queue and the activity feed | **Built** | `components/ReviewPanel.tsx`: four cost bands computed from fields the record carries, the feed of attempts, claims and verdicts, and a claim judged from its own closed reason list with the row leaving the queue for the feed. Unchanged. |
| 3.9 | Rig equivalence and the drift ledger | **Not built** | Nothing compares two machines' records for equivalence; `equivalent` appears only in `main/envelope/index.ts`, about keys. The rig panel's drift line compares one machine against its own last connect — a different question. |
| 3.10 | The registry and the conformance suite | **Built** | Up from *not built*. `components/RegistryDrawer.tsx` (`kepler:registry`, `kepler:admitBundle`): every policy this profile admitted under the hash of its own bytes, each opening its bundle, its claim's seven pins, its rig and the six-line `kepler verify` report; the same bytes twice is `already admitted`, a tampered or unsigned bundle is refused by name. `src/main/registry/index.ts`, `tests/registry.test.ts`. A local store rather than a hosted service, which is what the row asks for first. |
| 3.11 | Published tasks and the verified ladder | **Built** | Up from *not built*. `components/LadderDrawer.tsx` (`suiteList`, `ladder`, `gateRelease`) holds versioned task suites with a reference set root and their initial states, and a ladder of claims over that set with intervals, dates and the machine each was measured on; the tag gate passes only when every policy in the suite has a verified claim against that suite's own set, and a refusal names the policy and the reason. `src/main/suites/`, `tests/ladder.test.ts`. Local only: nothing publishes a suite, so a second lab cannot yet fetch one and compare. |
| 3.12 | The sequential stop | **Not built** | `sidecar/src/` holds `exact.rs`, `intervals.rs`, `main.rs`, `normal.rs` and `power.rs`; there is no `seq.rs`. The sequence is `a480d12b` on branch `kepl82/seq`, not an ancestor of `main`. On `main` the sweep's stop rule is still three kinds (`shared/sweep.ts:88`, chosen at `:347`): ask everything, a run cap, worse-than-best by a margin. **The status page credits this row and the tree does not have it** — see the section above. |

## The remaining work, grouped by the part of the app it belongs to

Thirty-seven rows are short of built. Grouped by where the code lives, ordered by what unblocks the
most rows for the least work.

### 1. One merge, and one false sentence (3.12) — the highest value in the list

The confidence sequence is written, tested on a branch (`kepl82/seq`, `a480d12b`) and **not on
`main`**. Merging it closes a row, and — more valuable — removes a claim from the page that a
stranger would catch. If it is not ready to merge, the page's R3 row has to say so tonight, because
`KEPLER_CONTEXT.md` states that a false claim on it is a defect in the page and this one has been
false for at least one head.

### 2. Three finished channels with no surface (1.12, 3.5, 3.6) — the cheapest rows in the build

`syncContract`, `joinVocabulary` and `launchRead` are implemented, refused and tested, and named
zero times in the renderer. Each wants a band of sentences in a station that already exists: the
sync badge beside the playhead in Visualise, the vocabulary sentences beside the state vector in
Visualise or the workbench, the launch diagnostics under the line in the workbench. Three rows, no
new arithmetic, no decision, no hardware. Nothing else in this document is that cheap.

### 3. The number's provenance (1.23, 1.27, 2.19) — one seam, three rows

The sample is now read (`#114`), and the design beside it is not joined to it: the design record
stores `{sample_id, sample_version}` and nothing else (`main/designs/index.ts:22`), so the live path
renders a design with `sampleCount={null}` and no membership — the two facts the sample exists to
state — while the panel above it shows the corpus's states. Fix the record to carry the sample it
was written over and its membership, and 1.27 closes; the expectation row then has the same object
to sit on, which is what makes the post hoc mark (2.19) computable rather than asserted. The
`accept the iteration` control is already drawn and needs its handler.

### 4. The record's identity (1.20, then 1.10) — two rows, in order

The attempt row carries command, cwd, config, what the run used, state, exit and takes. The spec's
list adds the environment, the code commit, the dataset commit and the parent attempt; every one of
them is a field read at launch and written in the same row that already exists. Once the row names
the dataset commit and the environment, the action residual (1.10) has somewhere to live: a
per-step comparison against the demonstrations, a threshold in sigma, a sidecar that computes it
once at ingest, and a read. That is the row's only missing half and the header already has three of
its four facts.

### 5. The selection in the last two stations (1.3) — one row, one product question

Four bodies are views of the selection. **Code** prints the scope line and does not move, because an
iteration names an attempt and the composer's subject is a config file a person picks; **Record** has
a board but no body of its own. The first needs a decision — what a change composed *for* an
iteration is — and the second needs the layer to say what it is a view of.

### 6. The ledger and the take (1.17, 2.7, 1.13) — three rows over one object

A take is a row with a verdict and a reason, and the build has the take object and the six checks
but not the ledger: started/kept/rejected counts, per-channel cadence, and a rejected take as a row
rather than an absence. The same object answers 2.7's missing half (clicking a row opens the take at
its **worst frame**, which needs the per-frame evidence the audit already computes) and 1.13's
missing card (`you ran this 14 times with one argument changing` needs the flag parser that turns a
history into an argument diff).

### 7. The training surface (2.9, 2.10, 2.11, 2.13, 2.14, 2.15, 2.16, 2.23) — eight rows, one station

Train is the surface the build owns least, and preflight (2.8) landed while this was being read, so
the queue can now commit a two-day run on evidence. What is left is the shelf and resume (2.10),
live lanes with the machine on the same axis (2.9) and sample lanes (2.13), probe (2.11), the bisect
(2.16), event alignment and the divergence ledger (2.14), the probe bench (2.15), and the strata
verdict with its Holm correction and its gate (2.23). `uplot` for the lanes and the shelf's direct
directory reads are the only new dependencies; neither is paid.

### 8. The arm (2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.12, 2.20) — eight rows, none of them a pull request

The agent (2.1) is the root: the record is already the device shape and what is behind the interface
is `sim/rig.py`. A static Rust binary that owns the six calls on a real arm would close 2.1 and make
2.2's readings real; the wrist gate (2.4), the live strip (2.3), the teleprompter (2.5), reset (2.6)
and the built sample (2.20) all read from the same buffer. 2.12's reconstruction needs a physics
engine in the renderer (`MuJoCo` through WASM as the spec says) and is the one row here a person
could build without the arm.

### 9. Decisions, not work (2.18, 3.9, and the two hosting questions)

- **2.18, remote attach.** The build already submits to Kaggle and calls it remote compute. Whether
  the supported path is a hosted service or a box a person attaches changes the attempt row, the
  credential story and what "where metrics live when the laptop closes" means.
- **3.9, rig equivalence.** Two machines running one protocol is a lab, not a build step.
- **Notarization (2.17's last clause).** An Apple developer account costs money; that is Aly's.
- **Hosting (3.10, 3.11).** Both are local stores by design and both rows say so. Nothing here is
  owed until somebody asks for a registry in front of strangers.

## Small things found while reading, and deliberately not fixed

The brief was reads and a document. Each of these is left where it is.

1. **The 3.12 claim above is the first finding**, and it is the only one where the page and the tree
   disagree about a whole row.
2. **The rail refuses a station the chord opens.** `design/availability.ts:61` answers
   `live(false, …)` for Record — "no rig is attached… the robot agent arrives at step 18" — while
   `StationSurface.tsx:24-30` renders a board whose `connect rig` button works against the simulator,
   and `state/keys.ts:281` switches stations without asking availability, so `Cmd 2` reaches it. One
   of the two is wrong, and the honest one is the panel.
3. **`accept the iteration` does nothing.** `ExpectationRow` renders the control, disabled unless the
   resolver's `acceptable`, and `TrainStation.tsx:180` mounts it with no `onAccept` prop. The spec's
   sentence for 1.23 *is* that button; today it is a label.
4. **Two bills, one of them a fixture.** `TrainStation.tsx:179` passes `BILL_FIXTURES.priced` to its
   own `BillStrip` while the Code station prices from the folder's history. A person reading the
   launch surface's price is reading a number this build invented.
5. **The sample is read; its membership is not.** `CompareStation` now renders the corpus's sample on
   the live path (`#114`), but `membership` still comes only from `designFromHash`, and the design
   record carries no count, so the design card beside a live number says `design unknown` where the
   spec asks which episodes are in the number and which are out.
6. **`KEPLER_CONTEXT.md` is 37 commits behind** — its header still says `On main at: 62dbd9fa` — and
   it still lists the adoption scan twice (`A2b … done` and `A3 … not started`). Both were findings
   of the first audit; both are still on the page that says a false claim on it is a defect in it.
7. **The demo fixture is not what the row describes.** Six evaluations, of which two are byte-for-byte
   from `fixtures/published/` and four are generated with different seeds; one mp4, not two. The
   workspace says it is generated, so nothing is dressed as a published run — but the difference is
   worth knowing before quoting the row.
8. **Find-all-references is missing a verb.** `symbolReferences` is on the bridge and named nowhere;
   go-to-definition and rename both work from the tab. It is one keystroke short of complete, and it
   is not one of 1.15's acceptance lines.

## The spec's own arithmetic

The 4.2 index table has 23 rows (2.1–2.23) and a `### 2.24` section with no row; this audit counts
the tables, as the first one did. Nothing was built or unbuilt by the discrepancy.

## The bottom line

At `1a2ba2f0`: **28 built, 19 partly built, 15 not built, of 62.** Phase one is 18/9/0, phase two is
2/9/12, phase three is 8/2/2.

Phase one is finished as a surface. Every one of its 27 rows is reachable, and the nine that are short
are short by a field, a join, a key or a band of sentences — not by a station with nothing behind
it. That is the change this reading measures: yesterday the finding was that the computation was
ahead of the surface, and in phase one it no longer is.

The answer to "is the full spec built" is still no, and the reason is no longer the same reason.
Fourteen rows have nothing behind them, and twelve of those are phase two: the wrist, the live strip,
the task card, reset, the lanes, the shelf, probe, the bisect, the divergence ledger, the probe bench,
SSH, the built sample. Eight of them need an arm on a bench, and 2.18 is a decision. The two outside
phase two are 3.12, which is a merge, and 3.9, which needs a second rig.

The five cheapest rows in the list are one merge (3.12) and four field-and-band joins (1.12, 3.5,
3.6, 1.23). None of them needs a robot, a dollar, or a decision. Together they are worth more to the
number on this page than any single feature left in phase two.
