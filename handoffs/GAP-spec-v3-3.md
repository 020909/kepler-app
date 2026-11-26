# The spec against the tree, third reading

Audit of `handoffs/kepler-build-spec-v3.md`: the buildable items in the three index tables, 4.1
(1.1–1.27), 4.2 (2.1–2.23) and 4.3 (3.1–3.12), **62 items in all**, against `main` at `4d6a15df`
(26 November 2026), read on 26 November 2026.

It replaces `GAP-spec-v3-2.md`, which measured `main` at `1a2ba2f0`. **Thirty-six commits have
landed since, one of them the amendment to the second reading; across 256 files, 21,990 insertions
and 1,350 deletions** — and 1,347 deletions is the number to notice, because the previous interval
added 40,480 lines across 286 files and this one added half that while finishing twenty-one rows.

## What changed since the second reading

**Twenty rows moved up, none moved down, one moved inside its verdict, forty-one are exactly
where they were.** It was 28 built, 20 partly, 14 not built. It is now **44 built, 16 partly, 2 not
built**.

Up to **built** (16): 1.12 (the simultaneity badge), 1.17 (the take ledger), 1.23 (the expectation
as a record, gated on acceptance), 1.27 (the design record and joined membership), 2.2 (the rig panel), 2.3 (the live capture strip), 2.4 (the
at-the-wrist gate), 2.5 (the teleprompter), 2.6 (reset in one key), 2.9 (live lanes), 2.10 (the
checkpoint shelf), 2.13 (sample lanes), 2.14 (event alignment and the divergence ledger), 3.5 (the
vocabulary join), 3.6 (the launch reader's squiggles), 3.12 (the sequential stop, finally on `main`).

Up from **not built** to **partly** (4): 2.11 (the probe — a module with tests and **no door**), 2.15
(the probe bench — a sheet with **no runner**), 2.16 (the bisect — the flip is read, the protocol is
not run), 3.9 (rig equivalence — the comparison exists, the surface can only compare a rig with
itself).

**Moved inside its verdict: 1.18.** The run sheet landed and it is real — five keys, each read from
the record and each opening the attempts that share it — but the spec's row asks for *every episode*
to carry a row of keys **and a row of conditions**, and the sheet says on its face that a key
describes the run rather than one episode. The conditions half does not exist (`condition` appears in
neither `main/run-sheet/` nor the panel). So the row is further along than the second reading found
it and it is not built.

**Moved down: none.** Nothing regressed by deletion, and three defects from the second reading were
closed on the way: the rail now opens Record (`design/availability.ts`, the case is `live(true)`),
Train no longer prints a bill from a fixture (`TrainStation.tsx` mounts no `BillStrip`), and the
data diff's reference read is live (`DataDiffDrawer.tsx:79`).

### The two rows that are still nothing, and the one that is a purchase

**2.18, remote attach over SSH**, and **2.20, the sample built**, have no code behind them. `ssh`
appears in no file of `src/`; there is no writer of a sample object anywhere (`writeSample`,
`initialStates`, `pose` as a sample field: none of them exist). 2.20 is the cheapest row left in the
document — no robot, no purchase, no decision — and it is the row the whole "every number is scored
over a sample" argument rests on.

**2.17's hardware-held key is blocked on a purchase Aly deferred.** The envelope is now DSSE over
the claim hash, the evidence root and the recompute result, carrying an in-toto predicate, and
`kepler verify` refuses by name a statement that does not say a person was at the machine
(`bin/kepler-verify.mjs:242`). What it cannot do is hold the key in hardware: no WebAuthn, no
passkey prompt, no Secure Enclave — `webauthn` and `passkey` appear in no file. Until an Apple
signing identity is bought, **the signature is a software key**, and the document and the page both
say so: it proves this machine's key signed the bundle, not that a person's presence was required.

### What this reading checked that the last one did not

The second reading counted reachability. This one asked four harder questions of every row, and
three of them changed verdicts.

1. **The verb.** A row is built only if a person can *do* the thing, not merely see a panel about
   it. That is what holds 2.11, 2.15, 2.16, 2.21 and 3.9 at partly with their sentences intact.
2. **A field written and never read.** `RigCamera.extrinsic` was the second reading's example; it
   now has a reader (`extrinsicsLine` at `src/shared/rig.ts:273`, drawn as its own record row at
   `:415`), so that defect is closed. `RigCamera.serial` feeds the drift comparison, the run sheet
   and the rig record. No new orphaned field was found in this pass.
3. **A surface printing a number it did not compute.** The registry's report is re-run over the
   stored bytes on read (`main/registry/index.ts` `readEntry` → `inspectBundle`), the wrist gate has
   one implementation (`wrist-gate.ts:236`) and the keep key is coloured by its verdict, and the
   sweep's boundary comes from the sidecar sequence, not from the panel (`main/sweep/index.ts:35-36`).
4. **The page against the tree.** `KEPLER_CONTEXT.md` now points at the audit for its count, which
   is right — and it is 5 commits behind (`On main at: 5d315f3a`), and its `RB` row header still
   reads "2.1 and 2.2 are done" while 2.3–2.6 also landed and 2.11, 2.15 and 3.9 did not.

## The rule for this table

- **Built** — a person can reach it in the application, and it does what the spec's *Does* says. The
  evidence column names the **verb** a person performs, then the file that decides it. Reachable
  means mounted in `App.tsx` or a station it renders, reading from the main process over
  `window.kepler`, and doing the thing rather than displaying the thing.
- **Partly** — it exists but a person cannot reach it, or it does half the job, or it displays the
  row's subject without letting anyone act on it. The row names the missing half in one clause.
- **Not built** — searched, and there is nothing.

Two limits, stated before the rows. **No application was run**, and no suite: every citation is a
file and a line, and the machine was shared with four other lanes. **A row built only against the
simulator is built and marked** — the simulator is a device `sim/rig.py` supplies, not a fixture, and
the five rows that depend on it say so in their evidence and are listed again at the end.

## The number

| Phase | Items | Built | Partly | Not built |
|---|---|---|---|---|
| One (4.1) | 27 | **22** | 5 | 0 |
| Two (4.2) | 23 | **11** | 10 | 2 |
| Three (4.3) | 12 | **11** | 1 | 0 |
| **Total** | **62** | **44** | **16** | **2** |

Forty-four of 62 is **71.0 percent**. Phase one is done but for five rows, phase three but for one.
What is left is concentrated in phase two and in the robotics half of it.

**The answer to "is the build finished" is no, and it is a much shorter no than it was:** two rows
have nothing behind them (2.18, 2.20), fourteen have a real half a person cannot reach, and one —
2.17 — is finished in software and blocked on a purchase. Seven of the fifteen are missing exactly
one verb, and each names it.

## Phase one: four weeks on history

| # | Feature | Verdict | Evidence, verb first |
|---|---|---|---|
| 1.1 | The shell and the token layer | **Built** | **Open the window and read six stations and every drawer in one token layer** — `design/tokens.ts` (the registry), `tokens.generated.css` gated by `pnpm tokens:check` at `.github/workflows/ci.yml:49` and by `tests/tokens-css.test.ts`, which fails on any variable a stylesheet reads that the registry does not emit. Unchanged; the window still opens larger than the spec's 1280×800, which is the capture viewport. |
| 1.2 | The adoption scan | **Built** | **Launch on a machine with history, watch six sources report, and open the dataset a row names** — `main/adoption/index.ts`, `stations/adopt/FirstLaunch.tsx`, per-source progress over IPC, `open <name>` as the row's primary act. Caveat unchanged and in `KNOWN-DEFECTS.md`: on this laptop every dataset sits under a dot directory the walk skips, so the honest reading here is `no LeRobot dataset found` and the picker. |
| 1.3 | The iteration and the tempo switch | **Partly** | **The verb is missing: change the iteration and have all six stations follow.** Four bodies resolve through one rule (`state/selection.ts`) and Train, Replay, Evaluate and Visualise move. **Code** prints the scope line at `CodeStation.tsx:196-197` and its content does not move — the composer's subject is a config file a person picks. **Record** has a body now, but it is the rig's, not the iteration's. Four of six. |
| 1.4 | The station rail | **Built** | **Press `Cmd 1`–`Cmd 6`, hover a dimmed glyph for the sentence that says why, press `W` once a verdict exists, and see the Record drawn over the station behind it** — `design/shell.ts:6-11`, `design/availability.ts` (`record` is `live(true)` now, so the rail no longer lies about a station that works), `components/Rail.tsx:29,54,74` (the pip from the station's own report), `state/keys.ts:177`, `StationSurface.tsx:24-30`. |
| 1.5 | The morning brief | **Built** | **Open a folder and read three questions in the order a person would lose money getting them wrong** — `stations/brief/brief.ts`, `BriefStation.tsx:26-28`, every interval computed in `shared/stats.ts` rather than read from a file's summary. Unchanged. |
| 1.6 | The fossil reader | **Built** | **Point it at a dataset or an `outputs/` tree and get one index, with no Python** — `main/fossil/`, `shared/fossil.ts`, `scripts/fossil-ingest.mjs`. Unchanged. |
| 1.7 | The interval bar | **Built** | **Read any rate as an interval with two handles and the percentage subordinate** — `shared/stats.ts` (the method named in the estimate), `compare-handle is-low`/`is-high` at `stations/compare/CompareStation.tsx:327-328`, intervals on every brief row. Unchanged. |
| 1.8 | The pairing audit | **Built** | **Put two evaluations on the pair and read whether they can be compared, and why not** — `shared/pairing.ts` (seed intersection, 2×2, McNemar, `task-set-changed`), `main/pairing/index.ts`, a refusal that draws no bars. Unchanged. |
| 1.9 | The LeRobot reader in TypeScript | **Built** | **Open a LeRobot v3 dataset on a machine with no Python** — `main/lerobot/`, `shared/lerobot.ts`, `scripts/verify-datasets.mjs`. Unchanged. |
| 1.10 | Arrival by hypothesis | **Partly** | **The verb is missing: open on the step where the policy's action first left the demonstrated manifold.** The ordering half is real — `kepler:outcomes:read`, the Success column joined from every evaluation, a third sort that puts failures first, a header that states position, outcome, rank and agreement. `manifold` and `residual` as an action measure appear in no file; the only `residual` in the tree is 2.14's divergence band (`shared/events.ts`). So `failed at 4.21s` is still not a fact this build can state. |
| 1.11 | The camera wall and the pixel budget | **Built** | **Open up to nine cameras under a megapixel budget and see the tile that was demoted named** — `stations/cameras/`, `shared/governor.ts`, `main/governor/`, allocation over IPC. Unchanged. |
| 1.12 | The simultaneity contract | **Built** | **Open an episode and read one badge above the table that says whether its streams are genuinely simultaneous or merely colocated** — `stations/episode/SyncBadge.tsx:21` calls `window.kepler.syncContract`, mounted at `EpisodeStation.tsx:474`; three states and no fourth (`main/sync/index.ts`), the weakest stream decides, and an assumed contract carries no number. `tests/sync-contract.test.ts`. |
| 1.13 | The glue pane | **Partly** | **The pane is real; the verb is missing: inspect a command the record holds, edit it, rerun it** — and the `you ran this 14 times with one argument changing` card. `node-pty` + `@xterm/xterm`, `Tab` at `state/keys.ts:146`, the session's folder, iteration, argv, lines and tail at `shared/terminal.ts:26,46`. No rerun path and no per-framework flag parser (`rerun` appears nowhere). |
| 1.14 | Bindings, the composed config | **Built** | **Open a config, read every leaf's resolved value with the file and line that wrote it, and click to that line** — `stations/code/Workbench.tsx` at `CodeStation.tsx:247`, `BindingsPanel.tsx:265,285`, `kepler:project:tree` and `kepler:composeConfig`. Monaco's tokenizer rather than tree-sitter, and `hydra.searchpath` unresolved — both stated. |
| 1.15 | `_target_` as a symbol | **Built** | **Press `F12` or `Cmd`+click to reach the definition, rename across every config, and see a target that resolves to nothing underlined** — `bridge.renameSymbol` from `BindingsPanel.tsx:175`, resolution in `main/config/python.ts`, `tests/symbols.test.ts`, `tests/workbench-symbol.test.tsx`. |
| 1.16 | The run button that shows its argv | **Built** | **Paste a command line, read the argv it composed, run it, and read the exit code off the attempt** — `shared/runbar.ts:15,108` (Hydra or draccus decided from the line), `stations/train/RunBar.tsx`, `commandLine` in `shared/attempt.ts`, `tests/runbar-surface.test.tsx`. |
| 1.17 | The take ledger, over history | **Built** | **Open a dataset and read what its takes add up to — started, kept, rejected with their codes, stalls, and each channel's recorded rate against its declared one** — `stations/brief/TakeLedgerRow.tsx`, mounted at `BriefStation.tsx:171` over `kepler:takeLedger` (`shared/bridge.ts:167`), counted from the dataset's own rows with the folder's verdicts joined on. A take nobody judged reads `unjudged`, and a partial read says what it covered. |
| 1.18 | The run sheet and the hypothesis file | **Partly** | **Two of three halves are built: write a hypothesis file and run `kepler test`, and read the five keys a run carries and open the attempts that share each** — `components/RunSheetPanel.tsx` at `Inspector.tsx:77` over `main/run-sheet/index.ts` (`policy`, `set`, `rig`, `serving`, `protocol`, each exact-joined), and `kepler test` printing supported / refuted / undecidable / stale off the same call the panel uses. **Missing: the row of conditions.** The spec asks every episode to carry the measured state of the world for that trial with named absence, and `condition` appears in neither the sheet's module nor its panel; the sheet's own face says a key describes the run rather than one episode. |
| 1.19 | The discriminating query | **Built** | **State a condition as a column, a comparator and a number, and read the two rates, the interval, the tick strip and the refusal** — `stations/episode/DiscriminateBuilder.tsx` over `kepler:query:score` (`main/query/`), `DiscriminateBar.tsx`. Unreadable columns count as unknown, not as outside the filter. |
| 1.20 | The attempt object and the pty launcher | **Partly** | **The record is real and names what a run used; the verb is missing: an attempt that carries its environment, its code commit, its dataset commit and its parent.** `RunUses` and `runUses` read `--env`, `--checkpoint` and `--policy` off the command; `codeCommit`, `datasetCommit` and `parentAttempt` appear in no file. No terminal attached to the selected row. |
| 1.21 | The bill for knowing | **Built** | **Load a config, change it, and read what finding out would cost against this folder's own history** — the composer's one call (`ChangeComposer.tsx:100` → `kepler:change:price`) and `BillStrip` mounted with that bill at `CodeStation.tsx:261`. The second, fixture-fed bill on Train is gone. |
| 1.22 | The composed change | **Built** | **Pick a config file inside the open folder, read the text diff, the composition, the vocabulary consequences and the validation state, and accept or refuse it** — `kepler:change:draft` (`ChangeComposer.tsx:63`) with its three refusals, `ChangePanel` at `CodeStation.tsx:260`. |
| 1.23 | The expectation | **Built** | **Type what you changed, what you expect and which episodes are behind it before the run; read it beside the result; and accept the iteration only by confirming it or saying what surprised you** — three typed columns written before launch (`TrainStation.tsx:147` → `kepler:expectation:write`, a second write refused by name), four readings in the row, and the accept control at `ExpectationGate.tsx:145` closed until the prose exists on a miss. |
| 1.24 | The claim writer and the handoff card | **Built** | **Press one button on the handoff body and have the claim the folder can prove filed — or an incomplete row naming the pins it could not prove** — `stations/brief/ClaimFiling.tsx` over `kepler:claim:file`. Unchanged from the second reading. |
| 1.25 | The demo path and the refusal rehearsal | **Built** | **Run `pnpm demo` as a stranger, and let `pnpm rehearse` refuse four of six claims in CI** — `.github/workflows/ci.yml:58`, six cases in `src/main/rehearsal/index.ts`, six evaluations and two configs generated by `scripts/demo-workspace.mjs`, whose `FIXTURE.md` states the counts from its own files: two byte-for-byte from `fixtures/published/`, four generated, one mp4. |
| 1.26 | The sample, read | **Built** | **Open the comparison and read the sample's states, where they came from, and which fact is missing** — `main/sample/index.ts` digests each episode's first state and orders it by an evaluation's failures; `CompareStation` renders it with a source line or a refusal. Unchanged from the second reading. |
| 1.27 | The design card, and membership | **Built** | **Write the six fields for a sample, read the frozen design beside every number, and read which episodes are in the number and which are out** — `DesignForm` → `kepler:recordDesign` (a second, different design refused naming the field that moved), and the membership line now joined live from the sample against the evaluation's own per-episode list (`CompareStation.tsx:325` `membershipOf(...)`, passed at `:506`) instead of from the hash. |

## Phase two: the robot and the process

| # | Feature | Verdict | Evidence, verb first |
|---|---|---|---|
| 2.1 | The agent and the rig record | **Partly** | **The record is the device shape and a person can connect a rig; the verb missing is the agent's: install a static, read-only binary on the robot and have it write the record at capture.** The record is 24 hashed rows — arm and leader serials, firmware, zero offsets, encoder resolution, gear ratios, declared against observed limits, camera intrinsics and extrinsics with the date taken, loop period and its tail, clock domain, kernel, real-time posture (`shared/rig.ts:326-420`) — and the six-call interface is `main/rig/agent.ts`. What stands behind it is `sim/rig.py`: a Python simulator, launched by this build, not a binary on an arm. |
| 2.2 | The rig panel | **Built — against the simulator** | **Open Record, press `connect rig`, and read nine cells plus what moved since the last connect** — `stations/record/RigPanel.tsx:73` (`bridge.rigConnect`), one cell per question with `none` and its reason for a part the rig lacks (`rig-cells.ts:204`), amber carrying its fix, the record's hashed rows and the drift line beside it. The rail now opens the station (`design/availability.ts`, `live(true)`), which the second reading found it did not. |
| 2.3 | The live capture strip | **Built — against the simulator** | **Watch the rig's own frames and the policy's 160×120 inset during a take, with a badge that counts what arrived** — `stations/record/CaptureStrip.tsx:75,80,99,100` over `rigWatch`, `rigFrame` and `rigState`, mounted at `RigPanel.tsx:222`; a simulated camera reads `no bus` rather than `0 MB/s`. No window frame is offered as evidence on this machine — the capture rules in `CREW.md` and `KNOWN-DEFECTS.md` say why. |
| 2.4 | The pre release gate at the wrist | **Built — against the simulator** | **End a take and read nine checks over the buffer, with a keep key coloured by the verdict that never blocks** — `stations/record/WristGate.tsx` over one implementation at `wrist-gate.ts:236` (skew against 33 ms, frame gaps, joint margin, stalls, jerk and spectral arc against the reference take, start distribution, the environment's success predicate, object-in-frame, calibration age). Probed on the live simulator: `2 of nine checks came back amber: stall windows first`, three grey because this rig declares no start distribution and has no wrist camera. |
| 2.5 | The teleprompter and the task card | **Built — against the simulator** | **Read the task card during a take: the goal, three variation chips with the next one highlighted, and the counter counted from the rig's own episode number** — `stations/record/Teleprompter.tsx` inside the capture strip, over a YAML card parsed with refusals that name the field, compiled into the per-frame task strings a dataset carries. |
| 2.6 | Reset in one key | **Built — against the simulator** | **Press `r` (or the button beside `connect`) and watch the follower return to the take's first pose as a plan the loop advances one step per period** — `RigPanel.tsx:97-111` over `kepler.rigReset` / `rigState`, so the loop-rate cell holds its period through a reset rather than a move inside one tick. |
| 2.7 | The corpus query over takes | **Partly** | **The builder is real; the verb is missing: ask a question with a join or an aggregate, and open a take at its worst frame.** `components/TakesQueryPanel.tsx` reads `kepler:takesTable` and `kepler:takeChips` (`:98`) over the dataset's parquet — eight columns, per-kind operators, order, limit, a saved chip — and prints what it read (`500 of 1693`). But `openTake` (`:151-163`) selects the episode in the table and says so; it does not open the take at its worst frame, and `worst` appears in no file of the panel. No SQL engine over parquet, so no join and no aggregate. |
| 2.8 | The Launch Form and preflight | **Built** | **Edit the launcher's own config, then rehearse the run over seven rows before the queue commits, and be stopped by a sentence rather than a disabled button** — `stations/train/FitPanel.tsx` and `main/preflight/index.ts` (`PREFLIGHT_BUDGET_MS` = forty seconds; a row nobody reached is `unknown`, a row nobody named is `absent`), `tests/preflight.test.ts`. On this laptop two rows pass and three cannot be answered until an environment is built, and the panel says exactly that. |
| 2.9 | Live lanes with the machine on the same axis | **Built** | **Open a run's lanes and read its per-step numbers with this machine's utilisation and memory below them on one axis, sampled while the panel is open** — `stations/train/LanesPanel.tsx` at `TrainStation.tsx:287` over `kepler:lanes` (`shared/bridge.ts:373`), amber `host bound, kernel launch` when step time climbs while utilisation falls, nothing claimed from fewer than five samples, and the GPU lane absent on a machine with no accelerator rather than zero. |
| 2.10 | The checkpoint shelf and resume | **Built** | **Read a run's `checkpoints/` as cells — step, bytes, age, parameter count from the header, the metric at that step — and resume from the one that can be resumed** — `stations/train/ShelfPanel.tsx` in Train; a weights-only cell offers export and refuses a resume in a sentence naming what it lacks; a resume is a fit carrying `resume_from` to the kernel (`main/fit/index.ts:109-111`), recorded as the request rather than as a claim the weights loaded. |
| 2.11 | Probe | **Partly** | **The arithmetic and the record are real; the verb is missing: run a probe.** `main/rig/probe.ts` and `shared/probe.ts` exist with two test files (`rig-probe.test.ts`, `rig-probe-live.test.ts`), and **nothing imports `rig/probe.ts`**: no IPC registration, no preload entry, no bridge method, no renderer caller. The commit that "put 2.11 back" (`#136`) restored the page's row, not the wiring. This is the second reading's definition of *partly* applied to a module with no surface at all. |
| 2.12 | Fit tempo and the labelled reconstruction | **Partly** | **Fit tempo is built and the reconstruction runs; the verb missing is a reconstruction with dynamics: an arm that can go somewhere the command did not ask.** The episode's commanded stream is replayed through the published SO-101 model and held against the recorded joints — `widest 25.0 mm at moving_jaw_so101_v1_link · first past 5.0 mm at 0.10s · kinematic reconstruction` (`ReconstructionPanel.tsx`, `reconstruct.ts`, mounted at `CompareStation.tsx:501`), with the note that it has no dynamics, no contact and no slip. `mujoco` appears only as a format name in `main/vocabulary/`. A kinematic replay's divergence is a lag, and the row says so. |
| 2.13 | Lanes that show samples, not curves | **Built** | **Read lanes where every mark is a sample at its own timestamp, with the nearest value hollow within one and a half frame periods and an em dash past it** — the same `LanesPanel.tsx`; a curve drawn between two readings would tell the eye a joint moved smoothly between values it never had, and the panel prints which rule it follows. |
| 2.14 | Event alignment and the divergence ledger | **Built** | **Hold two artefacts as one, step them by event with `[` and `]`, and press `N` to jump to the widest departure** — `stations/compare/DivergencePanel.tsx:539` over `kepler.events`; both segmented on one threshold derived from the pair, warped event to event, a ledger of at most nine rows each naming the left artefact's nearest event to the frame where the gap was widest, listeners installed once and read from a ref. A constant offset is reported; too few frames reports nothing rather than nothing moved. |
| 2.15 | The probe bench and the commissioning run | **Partly** | **The sheet is real; the verb is missing: run one of the four probes.** `shared/bench.ts` holds the four probes, their parameters and their availability rules (occlusion needs an image observation, swap two cameras, removal a physics handle — a simulated arm reports all three `cannot` with the reason), and `BenchSheet.tsx` draws them at `RigPanel.tsx:223`. It makes no bridge call: no runner, no channel, no commissioning run. |
| 2.16 | The bisect | **Partly** | **The flip is read; the verb missing is "runs one protocol across them".** `stations/compare/BisectPanel.tsx:536` over `kepler:bisect` (`shared/bridge.ts:364`) reads each member's own per-episode list, refuses the whole bisect when a member's pairing does not hold, and reports the first adjacent pair where an outcome flipped with the episodes that flipped — `main/bisect/index.ts` reads evaluations, it does not run a protocol. |
| 2.17 | The envelope, WebAuthn and `kepler verify` | **Partly — and blocked on a purchase** | **The verb a person can perform: stand behind a claim by signing it, and have a stranger refuse a bundle no person signed.** The envelope is DSSE over the claim hash, the evidence root and the recompute result, with an in-toto predicate checked field by field; `kepler verify` refuses by name an unsigned bundle, a manifest edited after signing, and a statement that says no person was at the machine (`bin/kepler-verify.mjs:242`); identity is a local pinned-key list, so the line reads `identity unverified` until a person pins the key. **What is missing is hardware and a third party**: no WebAuthn, no passkey prompt, no Secure Enclave or TPM, no trusted identity — `webauthn` and `passkey` appear in no file. **The hardware-held key needs an Apple signing identity Aly deferred, so the signature is a software key**: it proves this machine's key signed the bundle, never that an agent could not have. That is unfinished-by-decision, not unfinished-by-work. |
| 2.18 | Remote attach over SSH | **Not built** | **Nothing to do: there is no SSH.** `ssh` appears in no file of `src/`; remote compute is Kaggle, a hosted service rather than a box a person attaches, and the build still does not say it made that substitution. This is also a decision rather than a backlog item — see the remaining work. |
| 2.19 | The post hoc mark and the preregistration lock | **Partly** | **The three typed fields are now a record and acceptance is gated on them; the verb missing is the mark: file a claim whose metric, sample size or holdout moved after the run started and have it refused a signature.** `postHoc` appears in no file, so nothing compares a claim against the expectation it was written under. Both halves it needs now exist — the expectation row (1.23) and the signed claim (2.17) — which is why this is one comparison away rather than a feature. |
| 2.20 | The sample, built | **Not built** | **Nothing to do: no sample is ever written.** `main/sample/` holds a reader only (`readDatasetSample`); `writeSample`, `initialStates` and a pose as a sample field appear in no file. The simulator has a saved state and a seed — the spec's simulation case — and nothing builds one. |
| 2.21 | The paired trial | **Partly** | **The ledger and the blindness are real and a person can open them; the verb missing is "runs the candidate and the baseline interleaved".** `TrialPanel.tsx:542` over `kepler.trial` gives one row per state per arm, an interleaving plan (even states candidate first, odd baseline first), `A`/`B` until both cells are scored and only then `cand`/`base`, half-rows hatched and excluded, McNemar's exact test over the discordant states. `main/trial/index.ts:1-16` says it plainly: the harness that runs one state at a time through `lerobot-eval` is not in this build, and the rows are read from evaluations the record already holds. |
| 2.22 | The verdict, including refusal | **Built** | **Read one of five words with its numbers, and see a run refused when the evidence does not support one** — `shared/verdict-words.ts` (`better`, `worse`, `inside the noise`, `underpowered`, `sample broken`), the station delegating, each line carrying the discordant count, the interval and the p, and the order deciding the word. Unchanged. |
| 2.23 | The strata and the gate | **Partly** | **`strata` is a field a person types and the design line prints it; the verb missing is a verdict per stratum with a correction across the ones actually tested, and a gate over the checkpoints a job emits.** `holm` appears in no file. The field is at `shared/design.ts:43`, printed at `:120`, and no stratum gets its own verdict. |

## Phase three: six months

| # | Feature | Verdict | Evidence, verb first |
|---|---|---|---|
| 3.1 | The attempt index | **Built** | **Press `Cmd Shift F`, search the defect vocabulary, and read why each row is here; `like this` asks the third question from a row** — `main/search/index.ts:28` (FTS5), a cosine over the change against the parent under the same config, rig equality (`shared/search.ts:90-94` names the method), the reason on every row. Unchanged. |
| 3.2 | The intake ladder | **Built** | **Point it at a foreign folder and have it convert into the same take table the gates read, or refuse by name** — `shared/intake.ts` + `main/intake/`, `components/IntakeDrawer.tsx` at `App.tsx:180`. Unchanged from the second reading. |
| 3.3 | The sweep | **Built** | **Edit a definition, read the spend before it runs, run it, read the coordinates and the pruned bar, and promote the best measured trial** — `components/SweepPanel.tsx` over `sweeps`/`saveSweep`/`onSweepProgress`. Unchanged. |
| 3.4 | The data diff | **Built** | **Press `Cmd Shift D` and read two pinned sets by content hash, with the per-task rows** — `components/DataDiffDrawer.tsx:79` over `window.kepler.referenceSets`. Unchanged; the read was already live and the second reading's doubt about it was wrong. |
| 3.5 | The vocabulary join, complete | **Built** | **Open the workbench and read where the four vocabularies diverge, at which position** — `stations/code/VocabularyPanel.tsx:26` calls `window.kepler.joinVocabulary` (`main/vocabulary/`), whose sentences carry the position (`position 2 is shoulder_pitch in the dataset and shoulder_lift in the model`). Reads names rather than kinematics, and the join is positional — both stated in `KNOWN-DEFECTS.md`. |
| 3.6 | The launch reader | **Built** | **Open a launch file in the workbench and see its refusals underlined on the line that caused them** — `stations/code/EditorPane.tsx:218` reads `window.kepler.launchRead` and sets Monaco markers through `launchMarkers` (`launch-diagnostics.ts`), with three sentences carrying a line. A scanner, not an XML validator, and it says so. |
| 3.7 | Point clouds with a stated budget | **Built** | **Open the spatial view and read the count against the cap in every state** — `stations/spatial/` over the published URDF and a simulated revolution, `895k/913k` beside `cap 900k · thinned past 2.40 m`. Unchanged; the cloud has never met a lidar and the arm is a capsule proxy, both stated. |
| 3.8 | The review queue and the activity feed | **Built** | **Press `Cmd Shift R`, read the queue by the cost of being wrong, and judge a claim from its own reason list** — `components/ReviewPanel.tsx`. Unchanged. |
| 3.9 | Rig equivalence and the drift ledger | **Partly** | **The comparison exists; the verb missing is "decide whether two machines are close enough".** `shared/rig-drift.ts` compares two records field by field and says what a difference means for a score, and `RigEquivalence.tsx` draws it — but the only pair the surface can hand it is `record` and `report.previous` (`RigPanel.tsx:220`), one rig seen twice. The component is honest about it in words: `two records of the same rig cannot answer whether two machines are comparable; this is what changed between two moments on one`. Nothing lets a person bring a second machine's record in. |
| 3.10 | The registry and the conformance suite | **Built** | **Press `Cmd Shift G`, admit a bundle folder, and read the six lines `kepler verify` prints, re-run over the stored bytes** — `components/RegistryDrawer.tsx` over `kepler:registry` and `kepler:admitBundle`; `main/registry/index.ts` re-inspects every entry on read and marks a changed subject stale rather than deleting it. Local only, which is what the row asks for first. |
| 3.11 | Published tasks and the verified ladder | **Built** | **Press `Cmd Shift L`, write a suite from the pinned dataset you have open, read the ladder of claims over it, and run the tag gate** — `components/LadderDrawer.tsx` over `suiteList`/`ladder`/`gateRelease`; a refusal names the policy and the reason. Local only: nothing publishes a suite, so no second lab can fetch one yet. |
| 3.12 | The sequential stop | **Built** | **Stop a sweep early and read `decided` or `continue, undecided · N more pairs and this resolves`, with the rule that ended it** — `sidecar/src/seq.rs` (a hedged-capital betting martingale, `METHOD` named), called from `main/sweep/index.ts:35-36` through the sidecar, drawn at `SweepPanel.tsx:61,73`. **This is the row the second reading found on a branch and not on `main`; it is on `main` now.** |

## The remaining work, ordered by what unblocks the most

Eighteen rows are short. They are not seventeen problems: **six** close with a writer, a door, a
runner and two comparisons (2.20, 2.11, 2.15, 2.19, 2.23, 3.9); **three** share one harness the queue
already half has (2.16, 2.21, 1.13); **three** are rows a record does not yet carry (1.20, 1.10,
1.18's conditions); **three**
want a shape rather than a seam (2.7, 1.3, 2.12); and **three** need an arm, a certificate and a
decision (2.1, 2.17, 2.18).

### 1. 2.20, the sample built — the cheapest row in the document and the only pure-build one left

No robot, no purchase, no decision. The simulator has a saved state and a seed; the rig records a
pose at capture. What does not exist is the object that names them — `writeSample`, `initialStates`,
a pose field. It is also what makes 1.26 and 1.27 "the sample this build made" rather than "the
sample this build read", and what 2.21's trial would be scored over. **Start here.**

### 2. 2.11's door and 2.15's runner — two rows, one module

`main/rig/probe.ts` and `shared/probe.ts` are written and tested and nothing imports them; the bench
sheet draws four probes and can run none. The probe loop is the missing piece both rows name — one
channel (`kepler:probe`) and one button on the sheet would close 2.11, and the runner 2.15 needs is
the same loop. This is the second reading's oldest finding still open: **the computation is ahead of
the surface**, now in exactly one place.

### 3. 2.19's post hoc mark — one comparison between two things that both now exist

The expectation is a record with three typed columns (1.23) and the claim is a signed document
(2.17). Nothing compares the claim's metric, sample size or holdout against the expectation written
before the run. That comparison, its refusal and one sentence on the card is the row.

### 4. 2.23's strata verdict and Holm — arithmetic over a report that already exists

`strata` is typed and printed; the pairing report already carries the pairs. A verdict per stratum
plus a correction across the strata actually tested is a function and a column, not a surface.

### 5. 3.9's second machine — a surface over a comparison that already exists

`rigEquivalence` handles two records and says what a difference means for a score. The Record station
can only hand it one machine and its own previous self, and prints that sentence instead of a
verdict. What is missing is a way to bring a second record in — a file, or the corpus's rigs by
attempt — and one panel that shows the pair.

### 6. The harness rows — 2.16, 2.21, and 1.13's rerun — one seam

All three need the same thing: a queue that runs a command and hands back a per-episode stream. The
queue exists (`main/queue/`, the fit runner) and so does the stream parser. The trial's interleaved
harness, the bisect's protocol-across-members, and "edit and rerun this command" are three callers of
it. Until then each reads a record someone else produced, and each says so in its own words.

### 7. 1.10's action residual and 1.20's identity fields — one sub-step apart

The residual needs the dataset commit and the code commit on the attempt row before it can compare
an episode's actions against the demonstrations that episode was recorded among. Four fields and a
sidecar pass; then the header's fourth fact exists.

### 8. 2.7's SQL and worst-frame jump, 1.3's two stations, 2.12's physics

Three rows with a shape rather than a seam: 2.7 wants an engine over parquet (or an honest aggregate)
and the worst-frame jump the audit already computes; 1.3 wants a product decision about what a change
composed *for* an iteration is, and a Record body that is a view of the selection rather than of the
rig; 2.12 wants MuJoCo 4.0.1 through WASM, which is a dependency and a render loop, not a mystery.

### 9. The three that need somebody else: 2.1, 2.17, 2.18

- **2.1** needs the arm. The record is device-shaped and a simulator stands behind the interface;
  a static read-only binary on the robot is a hardware slice.
- **2.17** is finished in software and **blocked on the Apple signing identity Aly deferred**. Until
  it is bought the signature is a software key and the row says so. This is the difference between
  *unfinished* and *waiting on a purchase he postponed*: nothing in the code is owed.
- **2.18** is a decision, not work: SSH to a box the person owns, or Kaggle as the supported remote.
  The build already chose Kaggle and calls it remote compute; the row cannot close until Aly decides
  which one the product supports.

## Small things found while reading, and deliberately not fixed

1. **2.11 has a module, two test files and no door**, and the commit titled "Put 2.11 back" restored
   the page's row rather than the wiring. That is the failure mode this document exists to catch,
   caught one layer down: the page is right that something exists, and wrong about what a person can
   do with it.
2. **2.15's bench is a sheet.** `BenchSheet.tsx` draws four probes and their availability and makes
   no bridge call. The page's `RB` row lists 2.15 among a group whose header reads "2.1 and 2.2 are
   done", which a reader takes as the rest being done too. It is not.
3. **3.9's equivalence is a one-machine comparison in a two-machine row**, honestly labelled. The
   sentence is the right sentence; the row is not the row.
4. **`KEPLER_CONTEXT.md` is five commits behind** — `On main at: 5d315f3a` against a head of
   `3fb3b128` — and its `RB` row's header is older than its contents.
5. **The record's camera serial and extrinsic are consumed now — and the last step of it landed while
   this was being read.** At `3fb3b128` the record row existed (`extrinsicsLine` at
   `shared/rig.ts:273`, drawn at `:415`) but the panel's camera cell and the drift comparison did not
   read either field. `#151` landed exactly that: `rig-cells.ts` reads both and `rig-drift.ts`
   compares them, so the spec's argument about two units of one arm model is now reachable. Closed,
   and worth saying because the check will be run again.
6. **A window PNG on this machine is not evidence**, and the tree says so in `CREW.md` and in
   `KNOWN-DEFECTS.md`. Every claim in this document that describes a surface's output comes from a
   probe in the repository or from reading the code, never from a picture.

## The packaged application: two numbers, and the one that describes Kepler

The hand-off from the build, verified in the tree (`scripts/smoke-packaged.mjs`, #149): a freshly
copied, unsigned bundle **mounted at 54.6 s on its first launch and 2.5 s on its second**, at a load
of 68 and 72, while the dev-tree control mounted in 1650 ms. The first-launch cost is macOS
verifying a copy it has not seen before — the second launch is faster at a *higher* load, which is
what rules out the machine. **The number that describes Kepler is the warm one; the cold one is
Gatekeeper.** Nothing in the spec says this and Aly will meet it on the first double-click, so it
belongs wherever the build is handed to him.

## The bottom line

At `3fb3b128`: **44 built, 16 partly built, 2 not built, of 62.** Phase one is 22/5/0, phase two is
11/10/2, phase three is 11/1/0. The build is not finished, and for the first time the remaining
distance is short enough to name without a paragraph: one object nobody writes (2.20), one module
nobody can reach (2.11) and one runner nobody calls (2.15), one comparison between two records that
both exist (2.19), one function over a report that exists (2.23), one column that can hold a second
machine (3.9), one queue with three callers (2.16, 2.21, 1.13), a conditions row and four identity
fields (1.18, 1.20, 1.10), and three that need an arm, a certificate and a decision (2.1, 2.17,
2.18).

**Five rows are built only against the simulator** — 2.2, 2.3, 2.4, 2.5, 2.6. Every one of them is
a surface that works, probed against `sim/rig.py`, and not one has met a robot. That is the list to
read beside the number, because it is the difference between "the rig station works" and "the rig
station has been used on a rig".
