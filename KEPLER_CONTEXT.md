# Kepler: project context

**Last updated:** 25 November 2026, 23:14 UTC
**On `main` at:** `62dbd9fa`
**Company:** Kyros Labs · **Repository:** github.com/020909/kepler-app (private)
**Plans of record:** `handoffs/BUILD-PLAN-steps.md` (eighteen steps), `handoffs/BUILD-PLAN-phase2.md` (the gesture), `handoffs/BUILD-PLAN-final.md` (everything to the beta)
**Spec of record:** `handoffs/kepler-build-spec-v3.md`

This page is the status every agent reads before touching the build. It is written from verified state. If a claim here is not true, that is a defect in the page.

**How to edit this page:** one row per step in the tables below, edited in place. Prose sections only for the phase that is currently open, and never more than three of them. Do not append a section per step; the tables carry the status and the sections carry the reasons.

## What Kepler is

Cursor for physical AI: one desktop application where a robot learning engineer reads the data, judges a recording, prices a change, starts a run, watches the rollout, replays the failure and defends the number without opening another window. Six stations on a permanent rail, plus the record as a layer through all of them.

There is no chat panel and there never will be. Every AI action takes an argument that already exists on screen and returns a type the application already validates. The model proposes; Kepler computes.

## Where the build stands

**Merged on `main`, nothing in a queue.** Gate at the head the workbench lane's fourth slice landed on: typecheck clean in both zones, **117 test files, 1076 passed, 3 skipped**, and the whole suite is run once under `TZ=UTC` as well, because the runner's timezone is not this laptop's.

### What is built against the spec

Of the 62 buildable items in `handoffs/kepler-build-spec-v3.md` — the index tables 4.1 (1.1–1.27), 4.2 (2.1–2.23) and 4.3 (3.1–3.12) — **11 are built, 28 are partly built and 23 are not built**, measured against `main` at `62dbd9fa` on 25 November 2026. Phase one is 8 built, 17 partly, 2 not; phase two 1, 9, 13; phase three 2, 2, 8.

The number is low because *partly* is counted strictly: a real module behind a panel that only a capture script can feed is a component a harness drives, not a feature a person has. Every row's evidence, and the split between what needs hardware, what needs a decision and what is simply not done, is in `handoffs/GAP-spec-v3.md`.

### The first plan, eighteen steps

| Step | What it is | Status |
|---|---|---|
| 1 | The shell, the token layer, the rail | done; the rail now dims a station whose context is missing and answers the dimming with a sentence (`design/availability.ts`), draws a pip only from what a station reports, `W` opens Replay's debug mode once a judgement exists, and the Record draws as a layer over the station behind it |
| 2 | The LeRobot v3 reader and the episode table | done |
| 3 | Identity: BLAKE3 tree hash and manifest root | done |
| 4 | The ISO BMFF sample table | done |
| 5 | The pixel budget and the named demotion | done |
| 6 | The fossil reader over the run history | done |
| 7 | The statistics sidecar | done |
| 8 | Pairing over shared seeds, or a refusal | done |
| 9 | The audit and its checks | done |
| 10 | The scan with its coverage stated | done |
| 11 | The reference set pinned | done |
| 12 | The claim with `assisted_by` inside the id | done |
| 13 | The bundle and `kepler verify` | done |
| 14 | The config resolver and `_target_` | done |
| 15 | The AI floor: one socket, one ceiling | done |
| 16 | The repair action with a real demotion | done |
| 17 | The brief | done |
| 18 | The unsigned dmg and the release check | done |

### The gesture, seven steps

| Step | What it is | Status |
|---|---|---|
| 19 | The composed change, four bands | done |
| 20 | The bill for knowing, five cells | done |
| 21 | The expectation and its return row | done |
| 22 | The propose verb, three grammars and an anchor | done |
| 23 | The action surface at `Cmd K` | done |
| 24 | An exclusion performed, a row not a rewrite | done |
| 25 | The loop: a declared dependency table, no cache | done |

### The final build, in progress

| Step | What it is | Status |
|---|---|---|
| 26 | The launch surface, the attempt object, the launcher | done; the object now names what a run used (dataset, checkpoint, policy) as the command named it |
| 27 | The simulation runner, the first real target | done; a launch produces takes, mean coverage is the outcome |
| 28 | The design card and the sample, read | done; the design row is kept in the record; a state's picture decodes in the window |
| 29 | The remote launcher and the queue | a real submission collected and parsed; a GPU fit trained and its checkpoint collected; the checkpoint driven against the controller and compared, −12.6 points (−32.6 to 7.4) |
| 30 | The simulation environment a packaged app builds | done; built from nothing and used by a real run |
| A2 | The discriminating query (1.19) | the condition is stated in the window as a column, a comparator and a number, scored against every episode through `kepler:query:score`; the outcome half is read from the evaluation's own `per_episode` list (a new read, `src/main/fossil/rollouts.ts`), and an episode nothing measured or nothing scored stays unknown rather than counted as outside the filter or as a pass |
| A2b | The adoption scan (1.2) | done |
| F1b | The claim verdict control (3.8) | a claim row is judged from its own closed reason list, the value following the reason, and the row leaves the queue for the feed; `warn` and `unknown` are not reachable for a claim from this control |
| F1 | Onboarding, the first useful screen (5.x) | the scan now finds the datasets on the machine, the surface offers the one action that opens one, and a launch reaches the episode table in about two seconds on a machine too busy to judge; a first launch on a home with no dataset still ends on the picker |
| A6 | The take as an object (A5) | done |
| 2.7 | The corpus query over takes | a structured builder over the dataset's own parquet — eight columns, filters with the operators each kind allows, an order and a limit — with the question saved as a chip and re-run by clicking it; over libero it reads 500 of 1,693 takes in about two seconds, answers `stalled` for 2 of them, and prints what it read; there is no SQL engine over parquet in this build, so no join and no aggregate, and `verdict` reads `none` until a person judges an episode in that folder |
| A7 | The iteration object (A4) | done for what the record can prove; a claim attaches only when both a pinned root and a checkpoint are named, and the record names neither yet. The selection now reaches the station bodies through one rule (`state/selection.ts`), and Replay's pair, the brief's "what changed" and the episode station's query are all views of it |
| A3 | The adoption scan (1.2) | not started |
| 1.21–1.23, 1.27 | The way in: compose, price, expect, design | the Code station composes a change from a real file (`load the file` reads it through `kepler:config:read`) and prices it through `kepler.bill` over the folder's own history; the Train station's expectation is about the selected iteration's attempt and checks through `kepler.expectation` against the open dataset; the Replay station writes a design through `recordDesign` and reads it back with `design`. Every fixture remains as a capture input, and none of them is the default path |
| 1.24 | The claim writer's way in | one button in the handoff body files the claim the open folder can prove: the number is the newest evaluation's own successes and trials, the pins are read from the folder's files (policy from the nearest training config, evidence from that evaluation, reference set from the newest pin), and a folder that cannot prove a pin gets an incomplete claim recorded in the ledger naming it rather than a document that looks finished |
| A8 | The refusal rehearsal (1.25) | done, and now a CI step: `pnpm rehearse` walks six claims, refuses four by name, and exits on the verdict, so a build that accepts what it should refuse fails the gate |
| D1 | The attempt index (3.1) | `Cmd Shift F` ranks the corpus by three named signals — FTS5 over the defect vocabulary and every word the record carries, a cosine over the change against the attempt's parent under the same config, and rig equality — with the reason on each row (`shares training.device · the same rig`); `like this` asks the third question from the row a person points at, and a query that matches nothing says how much it searched (`nothing in 4 attempts mentions "quaternion"`). A rig select narrows the same read, and the rig timeline names each machine with the policy families it has run |
| D4b | A second reference set on demand | the `pin-episodes` action hashes the episodes the table shows and pins them; every dataset on this machine was pruned of camera files, so a pin over anything past the first chunk refuses by name |
| D3 | The sweep (3.3) | the definition is editable — base fit, knobs and their ranges, **the metric and its direction**, the trial budget and the pruning rule — with the spend stated before it runs; trials are drawn as parallel coordinates over the swept knobs, a pruned trial is a short bar with a cut end and never a zero, and the winner respects the direction (`promote` appears only on the best measured trial). A sweep stops on the boundary below or on its budget, and says which |
| D4 | The data diff (3.4) | two pinned reference sets diffed by content hash, with the per-task table and the strip; a folder holding one pin has nothing to compare, and a pin from another dataset gets no per-task row |
| D5 | The review queue and the feed (3.8) | the queue, its four cost bands and the feed are done for what the record holds; a claim cannot carry a verdict in this build, and the feed has no bundle in it because nothing tells it where one was written |
| RB | The robot interface (2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.11, 2.15, 3.9) | 2.1 is done: a `Rig` interface with the six calls (connect, state, act, reset, capture, capabilities), a simulator behind it (`sim/rig.py`, a 20 Hz control loop and a 10 Hz camera), and the record extended to the device shape — serials, firmware, joint zero offsets, encoder resolution, gear ratios, declared against observed limits, camera intrinsics with the date taken, loop period and its tail, clock domain, kernel, real-time posture — 24 hashed rows and a record root, with version 1 records upgraded on read. Everything else in the group is still open, and every surface of it says `simulated` |
| W1 | The workbench: the tree, the tabs, Monaco and the bindings panel (1.14) | done; the composed config's every leaf carries the file and line that wrote it, a defaults entry's line included, and a click opens it |
| W2 | `_target_` as a symbol (1.15) | done; `F12` or `Cmd`+click opens the module a target names, a rename writes the definition and every `_target_` that names it, and a target that resolves to nothing is underlined where it is written |
| W3 | The glue pane (1.13) | done; `Tab` opens a shell in the project folder, a bar names the iteration it is attached to, and every line submitted is kept with it — the record keeps the session, not a per-line exit code |
| W4 | The run button that shows its argv (1.16) | done; a pasted line is composed into the argv the launcher runs — Hydra `key=value` or draccus `--flag value`, decided from the line itself — and the command and exit code are read back off the attempt |
| V1 | The spatial view (3.7) | the arm at the playhead from the published SO-101 URDF, a sweep cast against it in this window, and the count in the corner in every state: `895k/913k` beside `cap 900k · thinned past 2.40 m`, and `279k/2.1M` while the revolution is arriving |
| R1 | The registry and the conformance suite (3.10) | `Cmd Shift G` lists every policy this profile admitted under the hash of its own bytes, each opening its bundle, its claim's seven pins, its rig and the six-line report `kepler verify` prints; a person admits a bundle folder through the platform dialog, the same bytes twice is `already admitted`, a modified bundle is a second entry, and a tampered or unsigned one is refused by name. Local only: hosting it in front of strangers waits for Aly's word |
| R2 | Published tasks and the release ladder (3.11) | `Cmd Shift L` holds versioned task suites, each with its reference set root and its initial states, and the ladder of claims over that set with their intervals, their dates and the machine each was measured on. A suite is written from the pinned dataset a person has open; the tag gate passes only when every policy in the suite has a verified claim measured against this suite's own set, and a refusal names the policy and the reason (`no claim`, `stale since <date>`, a different root, printed both ways). Local only: publishing waits for Aly's word |
| R3 | The sequential stop (3.12) | the sweep's stop rule is an anytime-valid confidence sequence — a hedged-capital betting martingale in `sidecar/src/seq.rs`, Waudby-Smith and Ramdas' construction — so a sweep that stops early stays valid at the pair count it stopped at. The panel reads `continue, undecided · 19 more pairs and this resolves`, `stop, decided · stopped at 30 of 90 · boundary crossed above one half`, and names the rule that ended it. Validated by simulation: 2,000 null runs stopped at any pair count decide 3.75 percent of the time, against 47.9 percent for a fixed-horizon interval on the same streams |

`handoffs/BUILD-PLAN-final.md` holds the rest: the loop, real training through Kaggle, the corpus and team, hardware, and the beta.

**A5c, the panel that arrived late.** The bridge keeps no backlog, so a panel that opens mid run reads the record once: the record carries the attempt's last take rather than the list, and the panel says so — `this panel opened mid run: the record carries the attempt's last take only, and the rest are in its takes folder` — instead of presenting one recovered take as the whole run. Anything the stream delivered is never overwritten by the record, and a panel that arrived late will not claim the run came back short.

**A5b, takes as they land.** The takes panel is wired to the running attempt: each line the child writes reaches the window as `{ attemptId, at, event }` with the runner's JSON untouched, and the hook appends in arrival order and never sorts, because a list that reorders under a cursor loses the reader their place. While a run is in flight the line is provisional and looks it — `coverage 0.41 so far, 4 of 10 takes`, with no interval, because a moving mean printed as a result is indistinguishable from a finished one. A run that ends short says so with its exit code: `7 of 10 takes came back, and the runner exited 0`.

Two guards that came out of building it: a line that is not a take is never offered to the take reader, so the runner's own traceback does not paint the record red; and a panel that mounted after the run started will not claim the run came back short, because it never saw the start line.

**A4, the iteration, first slice.** An iteration joins a reference set, a checkpoint, the evaluations scored over it, the claim written from it and a run with its takes, and it is keyed on the two fields that decide whether two evaluations are the same experiment: the reference set's root and the checkpoint's digest. Everything else is a projection, which is why the object is built from the fossil index without asking a person to name it.

The strip now renders one row per iteration — `#412 · 50 rollouts · act · 68% [54, 79] · 11 Nov` — and pressing a row is the global selection, so what it changes is what all six stations are views of. Beside the rows, the sentence the object exists for: `the policy changed from act to diffusion, and the checkpoint moved from a11f3c9 to b71c2ee`. Two evaluations that name no checkpoint stay apart rather than merging, because two evaluations with no digest are two experiments.

Comma and period step one iteration at Fit tempo and one frame of the transport at Take tempo, and `T` switches between them, because the keys are the product's claim: what changes with the scale is what a key steps, not the map. Both live in `src/renderer/src/state/keys.ts`, where the tempo is part of the decision, and the comparison surface no longer listens for the key at all — it listens for the keymap's event — so one press can never move the transport and the selection together. The proof is a count, not a keystroke: the comparison registers zero keydown listeners.

The inspector answers for the selection it has, including when nothing is joined to it: `#412 has no claim written from it and no run attached to it, so the number here and the takes behind it are not the same evidence yet.` A step lands on any iteration and the panel says what is missing, because a key that works on some rows and silently does nothing on others teaches a person that the product is unreliable rather than that the record is empty.

**A4b, the selection reaches the bodies.** The strip highlighted a row while the stations behind it showed whatever they happened to compute, because each body answered "which iteration is in view" for itself or not at all. There is now one rule in `state/selection.ts` — the stored id when it still names an iteration, the newest when it does not, nothing when the folder holds none — and the strip, Train, Replay, Evaluate and Visualise all resolve through it, so the highlighted row is the row the bodies are about.

What each body does with it: Replay's pair is anchored on the selection, so the candidate arm is one of the selected iteration's own evaluations when it forms a prefix pair and the folder's pair otherwise, and every body carries a scope line naming the iteration it is a view of. The episode station's discriminating query defaults to the selected iteration's evaluation instead of the newest file, which is the first place the selection picks a data join rather than a label. Two stations stay out and say so: **Code** composes from a config a person picks, and an iteration names an attempt rather than an editable config, so it carries the scope line without its content moving; **Record** has no body yet.

Two evaluations with no checkpoint digest are two iterations, so their ids are `#412/7` rather than both being `#412`: one selection cannot be named twice. **The join.** `claimId`, `runAttemptId` and `takes` are read from what the record proves rather than from what looks plausible. A claim attaches only when it names the same pinned reference set **and** the same checkpoint; a run attaches only when its own command line carries the iteration's checkpoint digest, because nothing on disk ties a simulation run's folders to a checkpoint and the simulation does not train.

An iteration's `referenceSetRoot` is null, and stays null: the fossil index names the repository an attempt trained on, which is a different identifier — a repository can be revised, a root cannot — so the repository has its own field and `changed since` compares that. Joining on a repository string would attach claims to experiments they were not about, and would work on exactly the folder where the strings happened to line up.

So most fields are null in public, and the surface says why rather than going quiet: `this folder holds 2 claims, and none can be attached: the record names no pinned reference set for this iteration`. Two additive reads carry it — `kepler:claims:read`, which parses the ledger and refuses a malformed line by naming it rather than skipping it, and `kepler:attempts:takes`, which reads a run's folder as rows rather than pixels.

**A5, the take as an object.** A take is the atom the record is built from, so it carries provenance or it is refused: a line that cannot name its attempt is not stored, and the surface prints the refusal rather than dropping it, because a dropped take makes the count quietly low. A take nobody measured (`success` absent) is counted separately and never as a failure.

The number the roll-up leads with is **coverage**, because success is a threshold that almost never fires: `10 takes · coverage 0.39 [0.35, 0.43] · 1 of 9 crossed the success threshold · 1 unrecorded · slowest 41.2 s`. The interval comes from the spread of the takes, and with one take the line says `one take, so no interval` rather than drawing a fabricated one.

**A3, the adoption scan.** On a first launch Kepler reads what the machine already has before it shows anything: the shell history with each launcher's own grammar, the model cache, any `outputs/` folder holding a `train_config.json`, the repository, and the keybindings. A forty pixel line across an otherwise empty window names the source it is on and the number it has read, fed by per-source progress events from the main process rather than by a fixture.

The findings come back as rows, each with what it would be used for, and each with a `remove` control that deletes the inference as well as the line. Nothing is used before it is shown, and the surface says in its own footer that nothing leaves the machine. A bounded read says what it left out — `stopped after 2,000 folders; deeper folders were not read` — and a machine with nothing to adopt says so and offers the folder picker instead of an empty reconstruction.

**The fit and the queue.** A fit starts from the Train station: takes folder, episodes, epochs, the kernel slug that decides the target, and a GPU asked for explicitly because it spends quota. Two acts, and the second one confirms the bill rather than the form — `10 episodes × 40 epochs · 400 passes over the takes · to aly/pusht-fit · a GPU is asked for, and it spends quota`. The identity is minted before anything is sent, so a submission that fails still leaves a row to look up.

Starting a job and watching it are one surface, not two: the form stays where it is, and the row it made is marked in the list beneath it. The sentences say different things rather than the same thing in different colours — `waiting for a GPU, last seen 40 s ago`, `running, and the service last said "kaggle says: Running", last seen 12 s ago`, `this window no longer holds a view of this job; the last thing it saw was running, 6 min ago`. A local row prints no last-seen time at all and says `answers by existing`, because a local process either is alive or is not and there is no service to ask.

A finished fit has a checkpoint and a checkpoint is not a result, so the panel measures it: the comparison's own sentence is printed verbatim with `inside the noise` or `these episodes separate the two runs` read from `resolved`, and a refusal renames itself — `has not produced a checkpoint yet, so there is nothing to measure` rather than a zero that looks like a result.

**A8, the refusal rehearsal.** `pnpm rehearse` is the demo's last beat as something a stranger runs: six claims, one line each, either the verification that passed or the refusal with its reason in the product's own words, and an exit code. The four refusals are the four the product makes, not four chosen to look good — an unpinned reference set (the seven-pin writer), a comparison inside the noise (Newcombe's interval over the two arms), a number that moved after the run started (the claim's own recomputation), and evidence that does not resolve (the bundle verifier, over a bundle the run wrote and then broke).

The exit code is the verdict, and it is the part that makes this a rehearsal: `src/shared/rehearsal.ts` compares each claim's verdict with what was expected of it, so a build that accepted something it should have refused fails even when every line above reads fine. Its test holds that rule against a build that says yes to all six.

**A2, the discriminating query.** A 560 pixel bar above the corpus takes a condition rather than a number — `fails when gripper closes before contact` — and answers with counts: `18 of 23 · 4 of 27 · +63 points [37, 78]`, Newcombe's hybrid score interval built from the two Wilson intervals. Fifty ticks of four pixels show whether the failures are together or scattered. Its refusal is the feature: `needs 140 to separate 10 points · you have 23 · 6 unmeasured`, where 140 is computed from the complement's own failure rate through the two proportion form that also lives in `src/shared/stats.ts`, so this bar and the Replay station's power sentence read one arithmetic.

**D1, the attempt index.** `Cmd Shift F` opens the corpus: every attempt this machine recorded, from the book it launched and from the open lab folder, in one table. The row carries what the record can say — dataset, config, checkpoint, outcome, the takes behind it — and the four filters are the four fields a person actually asks about, with the free text described as the substring match it is.

Nothing invented decides the surface. A training that was never evaluated says `this training was never evaluated, so it has a folder and no number`; a takes folder that is gone carries the reason rather than a zero; a launched attempt's dataset is null because the book does not record one, and the row says so instead of borrowing the lab's. The line above the list leads with what was read (`5 attempts · 1 evaluated · 1 exited · …`) and counts the rows that cannot say how many takes separately, and a query that matches nothing answers with how much it searched: `nothing in 5 attempts mentions "skew"`.

A row opens its takes in place: the episodes, their success flags, and `success not recorded` where nobody measured one.

Two rows can be compared. The pane composes both configs through the same call the Code station uses, so the comparison is over the values the launcher would actually pass rather than over the text of two files, and it leads with the sections — `policy · 32 removed`, `dataset · 19 added`, `training · 17 removed` — then the first twelve lines with `… and 119 more, across 11 sections` stated rather than dropped. The demo's two configs are genuinely 131 keys apart, which is why the section counts come first: a hundred and thirty one lines is not a diff a person reads.

A field one side cannot answer is never drawn as a change. One side missing a checkpoint reads `checkpoint: only one of the two attempts names one, so the difference is an absence rather than a change`, and a rig known on one side only says `rig: only 413 names one, so the difference is an absence rather than a change` rather than being dropped from the pane.

The rig is written where the run happens. Before the launcher starts an attempt, the machine that is about to run it records what it is — hostname, platform and architecture, cores, memory, the interpreter's own version, torch and the GPU with its driver where either exists — into a file beside the attempt's takes, and the corpus reads that file by attempt id rather than asking the reader's machine. So the row carries its hostname, or `rig unknown` with a sentence, and the diff names the fields that differ: `rig.python · 3.11.9 → 3.9.6` is a diff between two runs of one laptop under two interpreters, which is the kind of difference that explains two results. Two captures of one rig say `both attempts ran on the same machine, field for field` rather than drawing an empty diff.

**D4, the data diff.** `Cmd Shift D` answers the question an engineer asks in the second meeting and nothing answers: what is actually different between the dataset this model trained on and the dataset it trained on last month. Two pinned reference sets, added, removed and changed, three counts, a strip of episode ticks, and the per-task table underneath.

The comparison is exact because it is by content hash. An episode with the same index and different bytes reads as `episode 7  a900b708 → b7c1d2e3`; the same bytes under a different index reads as `the same recording sits at episode 0 on the left and 1 on the right` and is counted in `moved` rather than as a removal, and its tick stays `both`. That distinction is the whole reason a diff can be exact rather than by filename: a filename says either thing on either day.

The per-task table is the point of the second half of the spec. A set whose block-stacking task gained two episodes and had one recording replaced while the cube task lost one reads `stack the blocks +2 −0 ~1` and `put the cube in the box +0 −1 ~0` — two movements that a single `24 → 25` would have hidden behind a net one.

Nothing is invented to fill a panel. A folder with no pin says `no reference set is pinned in this folder, so there is nothing to compare`; a folder with one pin says `this folder holds one pinned reference set, so there is nothing to compare it with` rather than diffing the pin against itself; a pin file that does not parse is named (`1 file in the pin folder did not read as a pin: broken.json`) instead of being counted as a folder with fewer pins; and an episode the open index does not cover is counted under `no task recorded` with a sentence saying how many, so the table never covers half the diff and looks like all of it.

**F1b, the claim verdict control.** E2 built the target kind, the channel, the second closed reason list and the ledger's migration; the last step from a click to a row was the panel's, because the panel is this thread's. A claim row now carries `judge this claim`, which opens the five reasons in a person's words — `the number and its own evidence disagree`, `the reference set moved after the number was written` — and pressing one records the judgement.

Two decisions, both about not inventing a choice. The value follows from the reason: `claim-holds` is the one reason that means the claim stands and is recorded as a pass, and the other four name ways a claim is wrong and are recorded as failures. Asking for a value as well would let a row record "the number disagrees" as a pass. And the evidence pin is not sent from the surface at all: the main process attaches it from the claim the folder holds, so a window cannot assert what a judgement rested on.

**1.21–1.23 and 1.27, the way in.** Four surfaces were finished arithmetic behind a hash or a canned beat: the bill, the composed change, the expectation and the design. All four now read and write real state through the bridge, and the hash only fills fields for a capture.

*Compose and price.* The Code station carries a composer — the file, the text the edit would leave, who wrote it, the launch overrides, the effect it is meant to find — and `load the file` reads the config through `kepler:config:read`, bounded to the folder the window has open and to a config's size. The four bands are still the resolver's; the strip beside them is `kepler.bill` over the folder's own finished attempts. A change nobody can price is still a change: band four and the bill are different questions, and the panel asks both.

*Expect.* The expectation used to be about attempt `413`, a number that existed in a fixture. It is about the iteration every station is a view of — or the newest attempt the record holds — and the episodes are chips from the dataset's own index. `check it against the dataset` sends the entry through `kepler.expectation` against the open folder; the live preview above stays local because the arithmetic is the same one and a keystroke should not be a request.

*A design.* The Replay station writes the six fields the record freezes — pairing, episodes per arm, statistic, strata, the smallest difference it could resolve — through `recordDesign`, and reads back the frozen design with `design`. A number with no design still says `design unknown` with the sentence saying why, because a number designed badly and a number with no design at all are different facts.

One bug came out of building it and is worth recording: a selector that builds an array (`iterationsOf(state)`) returns a new array on every store read, so the Train station re-rendered until React refused (#185). The fix is to select the three stable values and join them once in a `useMemo` — which is the rule for every selector in this build that derives rather than reads.

**1.24, the claim writer's way in.** The writer was strict and unreachable: seven pins, or no document and an incomplete row, and nothing in the window called it. The handoff body now carries `file the claim about this folder`, which names the folder and nothing else — every pin is a fact about the folder, so a field asking for a hash would be a field that lets somebody type the wrong one. `kepler:claim:file` assembles what the folder proves: the policy from the nearest training run's config, the evidence from the evaluation file the number was read from, the reference set from the newest pin, and the number from that evaluation's own successes and trials with a Wilson interval (the fossil index prints 74, and a claim carrying 74 would read as a 7,400% success rate).

A folder that cannot prove a pin gets the claim the writer is designed to produce: no document, a ledger row, and a sentence naming the pins — `no claim was written, and the ledger records why: this claim is missing 5 pins: policy (the policy configuration this number is about)`. Complete claims become possible the day a folder holds the rig, the weights and a design that states how it stopped, and nothing here invents one of those to make the button look productive.

The row then follows the record, not the click. A recorded judgement leaves the queue, because the queue is who needs a person, and the feed carries the line: `verdict fail · episode …` becomes `verdict pass · claim …` in the same stream. The footer's sentence gains the count — `4 waiting · … · 1 claim judged, in the feed` — so a row that moved is a record rather than a disappearance. A refusal from the channel keeps the row where it is and prints the channel's own sentence above the queue.

What this control cannot record is stated rather than papered over: `warn` and `unknown` are unreachable for a claim, because the reason list's only positive code means the claim holds and nothing on the list means "a person is unsure".

**F1, onboarding.** The first launch reads the machine, shows what it found, and now has somewhere to go. Two things were missing and both are fixed here.

**The scan could not see a dataset.** It looked for `meta/info.json` four directories deep, which is one level short of `repo/datasets/name/meta`, and it never looked in the Hugging Face cache at all — the folder a dataset is actually downloaded into. It now reads the cache and the home, one level deeper, with the entry count as the real bound: a bound that cannot see where the thing lives is not a bound but a blindfold, and a walk that stops says so beside the findings.

**Nothing on the first screen led anywhere.** A scan that found a dataset said so and offered `keep N and carry on`, which dismissed the surface onto the Code station with no dataset open. Now a dataset row carries the folder it came from and an `open <name>` button — the primary act on the row — and pressing it dismisses the surface onto the episode table with that folder read: the first screen that says something true about the person's own work. When no dataset was found the footer still offers `open a folder`, because a first launch that ends on "found 6 things" and no way to use any of them has wasted the two minutes.

**The measurement, and what it is worth.** Wall clock from process start, hidden window, throwaway profile, one dataset in a temporary home so the scan has something to find: first paint 1.62 s, adoption report 1.72 s, episode table after pressing `open pusht` 1.94 s. **Those numbers are marked *not judged*:** the machine's load average was 67 on 8 cores because another thread was running its own gate, and the harness prints the load beside the number for exactly that reason. What is not in doubt is the shape: five bounded reads and one folder open, in seconds rather than minutes. The two minutes the slice is measured against have never been the risk; the risk was the dead end after them, and that is what changed.

On this machine the scan finds no dataset, and it says so honestly: `looking for datasets · no LeRobot dataset found`. Every dataset here lives under `~/.capy/work`, which the walk skips the way it skips any dot directory, and the Hugging Face cache holds text corpora rather than robot data. The frames that show a dataset row come from a home built for the purpose, and the ones that show no dataset come from this machine.

**D4b, a second reference set on demand.** The data diff could compare pins and the machine held one, so `pin-episodes` now makes the second one inside the window: it takes the episodes the table is showing, in the order it shows them, hashes each episode's own slice — the data chunk and the camera files it occupies, plus a header of its row range and video spans — and pins the result through the same write-once file the rest of the build uses. The preview runs the identical code with writes suppressed, so a preview cannot describe a pin the real call would not take.

Two facts decide the shape of it. A pin is what a person chose to measure over, so the set is the rows on screen and never "everything" invented behind a filtered table; and an episode the folder can no longer hash is not skipped quietly, because a set that covers half of what it claims to is the failure this product exists to catch. So a folder missing files its own `meta/info.json` declares refuses the whole pin and names the first missing file and its episode: `nothing pinned: 1 of 1 episode could not be hashed because this folder is missing files its own info declares, starting with …/videos/observation.images.image/chunk-000/file-000.mp4 for episode 100`.

The reference set that landed is real. Two pins were taken through the window's own bridge over a working copy of the libero fixture — `2 episodes hashed and pinned to 5c52f643…` and `fa341e2a…` — and the diff of those two reads `2 → 2 episodes · 1 added · 1 removed · 0 changed · 1 identical`, with the per-task table carrying real task names out of the dataset's own `meta/tasks.parquet` moving in both directions at once: one task gained an episode, another lost one. That pair is what `renders/KEPL-75/pin/` shows.

The copy exists because every dataset here was pruned of its camera files, and a pin placed in the tracked fixture would break the dataset verification that asserts those folders are pruned. So the capture copies libero into `~/.capy/work`, puts its two surviving mp4s where its info says they belong — which makes episodes 0, 1 and 2 whole and nothing after them — pins from the copy, and removes it. The machine's fixtures are exactly as they were found.

**D5, the review queue and the activity feed.** `Cmd Shift R` asks the other question about every station at once: what is waiting for a person, and what happened while nobody was looking. The queue is a 480 pixel column, ordered by the cost of being wrong, and the feed sits beside it.

`not reviewed` is the sentence the surface exists for, and it is set at the weight of a heading rather than in the mono micro line, because it is the only sentence in this product a competitor cannot print: nobody else knows what a review would be of.

The order is the cost of being wrong, and every band comes from a field the record actually carries rather than from a ranking chosen for the picture. `a written claim the record contradicts` is a claim whose `number.agrees` is false, and the row prints both numbers — `the author wrote 79.0% and this build recomputes 72.6% over the same pinned evidence`. `evidence a written claim rests on` is an episode nobody judged in a folder a complete claim names as its `referenceSetRoot`. `a refused claim` is a row whose `missing` pins are named. `nothing written depends on it` is everything else, and says so. A row whose band cannot be placed reads `cost unknown` with the reason and sits after the ones that can, because a queue ordered by a guess is worse than a list that admits it.

A claim cannot carry a verdict in this build at all: the verdict schema's one target is an episode. So every claim row says `no verdict kind exists for a claim in this build, so this claim waits for a judgement this build cannot record` instead of letting a computed status stand in for a person's decision. An episode a person has judged is out of the queue and in the feed, because a queue that kept showing decided rows would teach a person to stop reading it.

The feed reads like a commit log with error bars: `25 Nov 13:58 · attempt 413 · exited · rollout.json`, `25 Nov 13:20 · claim · 68.0% [54.0%, 79.0%] · 50 of 74 · complete`, `25 Nov 12:44 · verdict warn · episode 9 · joint-lag · aly`. Times are stamped from UTC parts, so the minute a record claims is the minute every machine reads. An attempt with no exit code says `no exit code was recorded` rather than printing a zero, and a refused claim's own sentence is carried on the line beneath it.

The fourth kind the spec names — signatures — is an absence with a sentence rather than a missing row: `no bundle is in this stream: this build writes a bundle into a folder it is not later told about, so the stream cannot list one`.

The two remaining fields are filled at read time and only where the record can answer. A launched attempt's dataset is composed from the config it actually ran — the first of `dataset.repo_id`, `dataset_repo_id`, `dataset.dataset_path`, `dataset_path` the launcher would pass — and a config that names none says `its config names no dataset this build can resolve`. A checkpoint comes from `--out/<attempt>/checkpoint.json` existing, because that is where the command the record holds would have written it; a command that names no output folder answers null, which is a truth rather than a guess.

## The three sections worth reading

### The launch surface

A run shows the exact command it will execute, verbatim and wrapping rather than ellipsised, with the working directory and the config it resolves against. The bill's five cells and the expectation row sit in the same row, so the price of finding out is on the same line as the command that would spend it. Start is two acts.

An attempt has four faces and every one renders. `unknown` says: *Kepler cannot see its process, so it cannot say whether the fit is still alive. It may have exited, and closing it here would be a guess.* A process nobody can see is not a failure, and the product refuses to convert ignorance into a verdict.

### The design of a number

Every number carries its design, composed rather than hand typed: `50 per arm · paired on 40 states · Wilson 95 · strata task 4, rig 2 · resolves 11 pp`, with membership as the sentence a person repeats to their manager, `41/50 scored · 4 quarantined · 5 not run`. A number with no design wears a dashed rule and `design unknown` permanently, because a number of unknown provenance must never look like one of ours.

The sample beneath it states the four facts that decide whether the number means anything: the count, whether the states were held out, the candidate revision, and the instructions the states were performed under. Instructions are a field, not a caption.

The picture beside it is decoded, not drawn: `kepler-media://` answers a video's byte ranges with a wildcard origin, because a page on `file://` taints every canvas it draws a video into, and a thumbnail whose pixels cannot be read is not a thumbnail. The first state costs 118 ms and carries the video load; every state after it is 17 to 21 ms at 96 pixels, which is why the sample can show a column of them and not one.

### What the simulation measured

PushT through `gym-pusht` 0.1.8 on this laptop: a 300 step episode in 210 ms, one second per episode with a small policy in the loop, and a whole iteration of ten takes plus a training pass plus three evaluations in **38 seconds**. That is the loop, without a robot.

The runner (`sim/rollout.py`) is a separate process like every other job: `pnpm demo:rollout` submits it through the application's own launcher, a real python steps PushT, and three episodes come back as three take files in **2.5 s** with the attempt recorded `exited`. Its constants live in a JSON config the run composes, so a gain can be changed and the run compared against the last one.

**The outcome it reports is mean coverage, not the success flag.** PushT's threshold is a binary that almost never fires on a controller of this shape, and a record built on a flag that is always false teaches nothing; coverage is continuous and can carry an interval. Over twenty episodes the shipped controller **finished covering 0.1395 of the goal and reached 0.3012 at its best**, and the two numbers are recorded separately because the gap between them is whether the block drifted back out or never arrived. Within one family of constants a torque gain of 20 finished on 0.000, 40 on 0.067 and 80 on 0.061, which is a lever that moves the number and then stops. The defect entry says what would fix it: a push-primitive planner over the measured torque map, or a small learned policy.

**The bundled application ships its runner.** The dmg carries `sim/` beside `out/`, `simScripts` resolves `rollout.py` and `train.py` from the bundle's own resources when packaged and from the checkout otherwise, and the release check asserts both files inside `dist/Kepler.app` — because a bundle without them opens a window and can start nothing, which is what the last dmg did.

**A packaged application can make the interpreter a run needs.** On first use, with no interpreter configured, Kepler builds a virtual environment under its own data directory: it chooses a base by asking each candidate's version rather than guessing (the window is 3.10 to 3.13, because `gym-pusht` needs 3.10 and its `pygame` dependency has no wheel past 3.13 — this machine's own `python3` is 3.15 and fails to compile it, and Apple's `/usr/bin/python3` is 3.9 and finds no distribution at all), installs three pinned packages, marks the environment complete, and moves it into place with one rename. `pnpm demo:environment` builds one from nothing and then runs an episode with it: **180 s to build, 1 take, exit 0**, base `/usr/local/bin/python3.13`.

**A remote run is a real attempt.** `RemoteLauncher` implements the same state machine the local one does — identity before submission, `queued` and `running` mapped onto `starting` and `running`, `unknown` when the service stops answering — and it writes collected takes into the same folder shape, so the reader does not care which backend produced them. Every view carries `lastSeenAt` and a poll count, because the absence of news is not news: a job nobody can see is `unknown` with the time it was last seen, never `running` because nobody asked again. What is proven is the stub; the Kaggle driver's network paths have never run, and that is in the defects.

**A fit goes to the kernel the person named, and it makes its own takes.** `FitRunner` builds its driver from the request instead of at construction, so the slug in the box is the kernel the job is sent to and two fits in one session are two kernels rather than one that was chosen when the application started. The kernel is not the rollout kernel wearing a different title: it writes `sim/rollout.py` and `sim/train.py` from the same two files this application runs, generates the episodes it was asked for on the GPU, then trains on those and hands back `checkpoint.json` — because the person's takes are on their own disk, no upload path puts them on the service, and a fit that trained on nothing while reporting a loss would be the worst kind of quiet. `kepler:fit:submit`, `kepler:fit:poll` and `kepler:queue:list` are registered at launch, and the queue is one read over the attempt book with each remote sighting folded in: a remote row carries when it was last seen, a local row carries nothing rather than a fabricated time, and an attempt whose view this process forgot still appears, because a job on somebody else's GPU is not gone when a process forgets it.

**A fit has now been submitted from the application, and it is the wire that had to change.** Six runs against `alymaknojiya/kepler-fit-live` before one came back whole, each failure a thing the code believed that the service contradicted:

| what the run said | what was wrong |
|---|---|
| `refused — Kaggle refused the push: … hasError` | the push body was snake_case; Kaggle ignores it, answers `200`, and creates nothing |
| `starting` then `unknown — Kaggle answered 403` | Kaggle derives the kernel's slug from its **title**, so the driver polled a name nobody had created |
| `unknown — Kaggle answered 403 about /code/…` | the push receipt's `ref` is a route, not `owner/name`; splitting it gave an empty owner |
| `refused — Maximum batch GPU session count of 2 reached` | quota, and honestly refused rather than retried |
| `exited` with no checkpoint | the collector dropped `checkpoint.json`, and the launcher dropped it again at the write |
| `the learned arm did not finish: exited with exit 2` | torch records a Linear as `[out, in]`; the runner multiplies `[in, out]` |

Then, verbatim, from one run:

```
submit    fit-kepler-fit-live-20261125213521 is starting — pushed alymaknojiya/kepler-fit-live to Kaggle
moved     running — Kaggle says running
ended     exited — the job finished
queue     exited · service kaggle · last seen 2026-11-25T21:39:28.560Z · 0 lines
lost-view exited · last seen never (this process never saw it) · kaggle
sentence  policy differs but the coverage moves -12.8 points (-32.8 points to 7.1 points), which these episodes cannot separate from noise
coverage  baseline 0.1788 (0.0000 to 0.3712) · learned 0.0506 (0.0000 to 0.1123)
token     0 of 4118 files carry the key
```

The page called `window.kepler.submitFit`; the registered channel recorded it before anything left the machine; the runner handed it to the remote launcher; the driver pushed a kernel that writes both scripts from this application's own `sim/`, generates its ten episodes on a `cuda` GPU, trains forty epochs and writes `checkpoint.json`; and the measurement then drove that file against the controller over the same ten episodes through the interpreter the application built for itself. **The last row is the one that matters: a cold second process, holding no sighting of its own, still showed the row with its service and no last-seen time.** A hand did not press the button — a script drove the same bridge a button drives — and that sentence belongs beside this one.

**A checkpoint is measured by driving it, never by existing.** `scoreFit` takes the file a fit produced and runs two real attempts through the application's own launcher: the arm the checkpoint replaces first, then the checkpoint itself, over the same episodes and the same seed — sequentially, because eight threads are shared with a person — and answers with `compareRuns` between them. The sentence is the product's own arithmetic, so the fit's completion reads *9.7 points (−27.7 to 47.0), which these episodes cannot separate from noise* rather than a file size. Two refusals carry it: a fit whose output holds no `checkpoint.json` is refused with the path it looked for, and an arm that did not finish is refused with its state and exit code instead of being compared against a run that did not happen. `kepler:fit:score` makes that call from the surface, and it answers when both arms have ended rather than before, because the answer is a measurement.

**And it has now been measured on this machine.** `pnpm demo:score` drives the checkpoint the fit produced — 4,800 training samples, numpy backend — through the real interpreter over ten episodes, and the controller over the same ten: **expert 0.1788 (0.0000 to 0.3712), learned 0.0530 (0.0000 to 0.1163), a difference of −12.6 points (−32.6 to 7.4)**. The interval includes zero, so the sentence is the honest one: *policy differs but the coverage moves −12.6 points (−32.6 to 7.4), which these episodes cannot separate from noise*. Two attempts, twenty-four events on the channel, 9.6 s of wall clock at a load of 86 on eight cores — the number is correctness, not speed, and the load is printed beside it because it would be meaningless without one.

**A sweep is a definition, and its runs are ordinary attempts.** A sweep names the attempt it starts from, the knobs and their values, the metric and which way is better, and the rule that stops it early — saved in its own book, editable, and re-readable after the fact, because a sweep that existed only as the rows it produced could not be re-run or audited. Each run goes through the same `FitRunner` a fit uses, so it has the same identity minted before submission, the same record, the same bill, and it appears in the queue as one more attempt whose question happens to have a sweep behind it. Nothing about a sweep run is a second code path.

Three rules are arithmetic rather than a surface's manners, because a surface cannot enforce them. A metric with direction `none` **cannot be compared**: the run is refused by naming what would fix it, rather than assuming coverage is better high. A run that failed is **a row with its sentence**, never a gap — a sweep that dropped its failures would report the best of the survivors as the best of the attempts. And the record states the **GPU sessions it spent**, because this is the one object that spends somebody's quota N times without being asked N times.

Measured on this machine: a sweep of `epochs 20` and `epochs 40` over six episodes, two runs, both on a GPU, **0.0209 and 0.0367 coverage against the controller** — *2 of 2 runs · best 0.0367 at epochs 40 · 2 GPU sessions* — 521 s end to end including both measurements, four progress events on `kepler:sweep:progress`, and the winner promoted in one action. The 120 files it wrote carried no credential.

**D3, the sweep's surface.** `Cmd Shift S` opens the definition a person edits: the base fit it starts from, the knobs and the values each one tries, the metric and which way is better, and the rule that stops it. A field that would ask nothing is refused with a sentence naming it — *this sweep moves no knob, so every run would ask the same question: give episodes or epochs a value to try* — rather than a button that does nothing.

Above the button, before anything is submitted, the spend: *3 runs, each a submit to lerobot/act: 3 GPU sessions of your quota, spent without being asked again*. It is computed from the definition's own arithmetic (`expand` and `runLimit`), so a cap of two runs reads two, and a base that asks for no GPU reads *3 runs on the CPU, so no GPU sessions* rather than staying silent.

Each run is a row carrying its own value, and a run that produced no checkpoint says so in words and why instead of drawing a zero. The winner — the record's own arithmetic, never a second opinion computed on the surface — offers `promote`, which calls the channel the book already registers. What the panel cannot do yet is say which run was promoted after a restart: the book stores the attempt id but `SweepRecord` does not carry it, so the note reads `promoted in this session` and `KNOWN-DEFECTS.md` says so. The frames in `renders/KEPL-75/sweep/` are fixtures standing in for a book, because no sweep has been written to this machine's real profile by a person pressing the button.

**Comparing two runs is arithmetic over the takes, not an opinion about two numbers.** `meanEstimate` puts a t-interval on a bounded mean, `meanDifference` puts a Welch interval on the difference so the runs need not be the same length, and `compareRuns` reads the parameters out of the takes themselves so two runs configured alike answer `no parameter differs` instead of reporting noise. Measured on two real six-episode runs that differed only in torque gain: *torque_gain differs but the coverage moves 9.7 points (−27.7 to 47.0), which these episodes cannot separate from noise.*

The wall: `torch` stopped shipping Intel wheels at 2.2.2, so `lerobot>=0.2` is unsatisfiable on this machine. The runner pins `torch 2.2.2`, `numpy<2` and `gym-pusht 0.1.8`, and **the application never imports torch**: simulation and training are separate processes that emit JSON lines the app reads.

**The verifier refused to say "ok" to an empty folder, which it had been doing.** `kepler verify` compares the manifest against the files it lists, folds their leaves into a root, recomputes the claim's id from its own content, checks an egress row beside every assisted proposal and refuses a claim that is not complete — five lines and an exit code, with no application, no network and no Python. Every one of those comparisons is between the manifest and something the bundle carries, so an empty manifest compared equal to an empty folder: a directory holding nothing printed `0 of 0 match the manifest`, `verdict  ok`, and exited zero. A stranger who ran it there was told the strongest claim the product makes had held. The writer now refuses to produce such a bundle (`no-evidence`, before it copies anything) and the verifier refuses to approve one by name, each with a test that fails on the old code — because a verifier that approves silence has taught a stranger that silence is approval.

**And the claim cannot contradict itself either.** A claim that says it is complete while pinning nothing, or while listing what it is missing, is refused before a single file is hashed: *this claim is complete and names no pins, so there is nothing it pinned and nothing to have verified*. `writeClaim` would never build one — seven pins or incomplete — which is the point: a verifier that trusts the writer's guarantees is not verifying a stranger's bundle, it is verifying its own homework.

**A claim is judged by a person, and the queue says which person.** The verdict system was built with one target — an episode — and its own comment said a second kind was additive. It is: `VerdictTarget` is now an episode or a claim, and a claim's target carries the **evidence pin the claim rested on when it was judged**, so a claim re-pinned tomorrow is not silently judged by today's verdict. The reasons are a second closed list, because a recording is wrong in ways a frame shows and a claim is wrong in ways only the record shows: `claim-holds`, `number-disagrees`, `evidence-missing`, `pins-incomplete`, `reference-set-moved`. An episode reason on a claim is refused rather than stored, the way an unknown code always has been.

The evidence is attached in the main process from the claim the folder holds, never from what the surface sent: what a judgement rested on is a fact about the claim, and a surface that could assert it could assert the wrong one. A judgement is a row that names the row it supersedes, it survives a restart because it is a row in the profile's own ledger, and a profile written before this landed keeps its episode verdicts and gains the column it needs on open.

On the row, the difference is the sentence and then the absence: a claim row used to say *no verdict kind exists for a claim in this build, so this claim waits for a judgement this build cannot record*, and now it says `not reviewed` until somebody decides — and then it leaves the queue, which is *who needs a person* and cannot keep rows nobody needs. The judgement is not lost with the row: the feed carries it, naming the claim it was about (`verdict fail · claim aaa111 · number-disagrees · aly`), and the queue's own sentence counts what left — `3 claims judged, in the feed` — because a queue that quietly shrank would be indistinguishable from one that lost something.

**The installed app was run, not the dev tree.** The dmg built from `main` was mounted, `Kepler.app` copied out to a throwaway folder, and driven from there with a clean profile. First run, cold, on this laptop: **the window was ready in 855 ms, the adoption scan settled at 2.29 s having found two model caches, six stations were in the rail and the code station's body had rendered.** A second launch: 1376 ms ready, 3.28 s to a settled scan, 4.1 s end to end. What it writes: **7.5 MB in its profile** — `kepler.db`, `attempts.db`, `designs.db`, `sweeps.db` and Chromium's own caches — and nothing outside it except the interpreter it builds when a run needs one. The bundle is 738 MB unpacked, 381 MB as a dmg, and 28 KB of it is the python that does the work.

**Provisioning from an installed bundle had never been run, and it did not work.** The environment lab resolved `sim/` from `process.cwd()`, which is the repository while a developer runs it and is whatever folder a stranger launched the app from — so the child refused with exit 2 and zero takes. That is a harness resolved the wrong way rather than a product that cannot run, and it is fixed at the resolution point: the lab now takes the same `SimRoots` the application does, `app.isPackaged` and the bundle's resources, so the harness tests what ships. Rebuilt, repackaged, reinstalled: **a virtual environment from nothing in 21.5 s, one episode, exit 0**, from inside the installed bundle. One episode took 90.9 s in a brand new environment on a machine at load 31 to 41 with a render running; the same work measured 2.5 s on an idle machine earlier, and the load is printed beside it because that number is a machine and not a product.

The network question, answered: the first run and the adoption scan need nothing. The environment build needs PyPI for three pinned packages, and once built, nothing.

**The spatial view draws an arm it did not measure, and says so inside the frame.** The Visualise station's viewport is the SO-101's published URDF — committed verbatim from TheRobotStudio's SO-ARM100 with its Apache-2.0 licence, and checked joint for joint against the shipped table by a test that parses the file — with each link drawn *and swept* as one capsule, because a proxy can be intersected two million times and a mesh cannot. The pose at the playhead is scripted, because no recording on this machine carries joint states for an SO-101. The cloud is a simulated revolution: 128 channels by 16,384 azimuth steps, 2,097,152 rays, cast from a sensor this build placed against the arm, a tabletop and a backboard. At the captured pose 912,868 rays returned and distance thinning kept 894,939 — `895k/913k` beside `cap 900k · thinned past 2.40 m` — and mid revolution the same corner reads `279k/2.1M`, because a count that is only shown once the work is finished is not a count a person can see working. It reads in every state, including on a machine with no WebGL, where the surface says the sweep is counted and not drawn.

**A bundle now says who wrote it, with a key rather than a hash chain.** A manifest root proves the files agree with each other and says nothing about authorship: a stranger can edit every file, recompute every hash and rewrite the root, and the bundle then verifies perfectly against itself. So the manifest is signed with **Ed25519** and the private key lives in the login keychain under `kepler-envelope-key`, created the first time a bundle is written; a machine with no login keychain — CI's Linux runner — falls back to a key file at `~/.kepler/envelope-key`, written `0600` inside a `0700` folder, and the note it prints names the file and says it is protected by permissions rather than by an OS that asks, because a key file somebody else can read is refused rather than used. `writeBundle` **requires** a key, so no code path in this build can produce an unsigned bundle. The public half travels in `envelope.json` beside `bundle.json` with the signer, the instant and `notarized: false`, a field rather than an omission because an omission reads as unknown.

`kepler verify` refuses an unsigned bundle **by name** (*this bundle is unsigned: a manifest hash proves the files agree with each other and nothing about who wrote them*), refuses a manifest edited after it was signed, and prints the sixth line: `signed   ed25519 · alymaknojiya · fingerprint 3639 d703 6f1a 1677 · signed 2026-11-26T00:37:16.740Z · signed, not notarized`. It reimplements the canonical JSON and the domain separator instead of importing them, because the program a stranger runs cannot depend on the thing being tested.

Measured on this machine: `pnpm demo:bundle` wrote a bundle, signed it with the key in the keychain and verified it — **`signed   ed25519 · alymaknojiya · fingerprint 3639 d703 6f1a 1677 · signed, not notarized`, `verdict  ok`** — and the keychain holds one item, `kepler-envelope-key`, account `alymaknojiya`. Editing one hash in that bundle's manifest turns the verdict into *the signature does not cover this manifest*, proved in `tests/envelope.test.ts` against the real CLI.

**The vocabulary join: four lists that either agree or name the position where they stop.** A robot model states the joints a policy commands, a dataset's `meta/info.json` states the names and width of `observation.state`, a `meta/modality.json` states which component owns which slice, and a policy config states how many inputs it reads. Held against each other they either agree or the join prints a sentence with the position in it — *the slices describe six positions and the model has seven joints, so `wrist_rot` is in no component and a policy reading the sliced vector never sees it*, *position 2 is `shoulder_pitch` in the dataset and `shoulder_lift` in the model*, *the policy is configured for seven inputs and the state vector holds six, so training reads one column that neither the dataset nor the model has*. The failure it answers raises nothing on its own: the mismatch completes and the loss looks plausible.

The model reader reads names rather than building a chain, which is why a URDF whose kinematic tree this build would refuse still states a vocabulary; a fixed joint is structure, a free joint is a body, and neither is a command. MJCF is read through its `<actuator>` references when there are any, because those are the joints a controller writes to. Silence is the agreement case: `joinVocabulary` returns sentences, and an empty list means the four lists are the same list. `kepler:vocabulary:join` reads the files and returns every sentence with the sources it read; no renderer draws it yet.

**The launch reader: a launch file is a config with a worse dialect.** `$(find pkg)` resolves against the workspace's own `package.xml` files, `$(arg name)` against what the file declares or its caller supplies, and every `<include>` is checked for existence and for the argument handoff — including the child `<arg>` tags ROS actually passes, which is the detail a reader written from memory gets wrong. Three failures, three sentences with a line: *$(find nav2_not_here) names a package that no package.xml under … declares*, *$(arg never_declared) is used and this file declares no `<arg name="never_declared">` and nothing passes it, which is the argument roslaunch fails on a file you did not open*, and *<include file="…"> names …, which is not a file*. An include that passes an argument its target does not declare gets a **warning** rather than an error, because ROS drops it silently and the file still starts.

Package discovery walks the workspace, bounded at four folders and four hundred manifests, and skips `build`, `install`, `log`, `node_modules` and dotted folders — build output is not a workspace a person means. The scanner reads the subset it can be sure about (`<arg>`, `<include>`, every `$( … )`) and does not claim to validate XML it does not understand. Nine tests: the file's own arguments and includes, a substitution inside a comment that must not count, discovery, and each of the three failures plus the caller-supplied argument that clears it.

**The simultaneity contract: measured, assumed, or unknown, and no fourth state.** Every viewer in this field draws one playhead over a camera, joint telemetry and an action trace, and none of them establishes that those streams happened at the same instant. A LeRobot export makes it concrete: the picture is an mp4 with a declared frame rate and no per-frame stamps, the telemetry has a timestamp per row, and the only thing joining them is a row index — so the honest statement is `sync assumed · shared frame index`, in words, with **no number in the badge**, because a reassuring `0 ms` is the exact failure this row exists to prevent.

Three states and three badges. Both streams stamped in one clock domain is `sync measured · worst 3.1 ms`, and that number is the arithmetic rather than a claim: the worst absolute difference between the picture's stamps and the telemetry's, over the frames that carry both. A shared index and nothing else is `sync assumed · shared frame index`. Neither is `skew unknown`. The **weakest stream decides the contract**, because the playhead draws all of them at once: a dataset whose telemetry is stamped and whose video is merely colocated is `assumed`.

`src/main/sync/index.ts` looks for the columns a capture would write (`capture_timestamp`, `video_timestamp`, `camera_timestamp`), and refuses a folder it cannot read as a dataset **by name** rather than answering `unknown` — "I could not open this" and "this carries nothing" are different statements and only one is about the data. One channel, `kepler:sync:contract`, so every surface that draws a playhead prints the same sentence about what it assumes. Seven tests hold the three states, the weakest-stream rule, the absence of a number in an assumed badge, and the refusal.


**The verdict speaks the specification's five words, and the order is what makes them honest.** It said `the candidate is ahead`, `cannot decide` and `cannot compare`, which is a vocabulary a stranger has to learn twice and which lacks the two statements that matter most: a run that could not have seen the effect anybody cares about, and a run whose sample is broken. `src/shared/verdict-words.ts` now holds `better`, `worse`, `inside the noise`, `underpowered` and `sample broken`, and the station's `verdictFrom` delegates to it.

The order decides which word wins, and the order is the honesty. A broken sample is a **verdict** that names what broke — *these two runs share no scored seeds, so there is no pair to compare* — rather than an exception or an empty panel. A difference the test actually separated stays decided, so `underpowered` is never used to deny evidence a run really has: four pairs with a clean split is `worse`, not `underpowered`. And `underpowered` is reachable only when somebody named an effect, because "too few pairs" is meaningless without one — with nothing named, an unresolved run is `inside the noise` and the interval says how much it could still hide.

Each line carries the numbers the spec asks for, in one place: `worse −25.0 pp [−44.8, −0.6] · 1 discordant of 4 · p 0.045`, and `underpowered 2.0 pp [−6.2, 10.2] · 7 discordant of 50 · p 0.210 · need 312 pairs, have 50`. The paired sample-size form moved out of the station into `shared/stats.ts` beside the unpaired one, so the sentence, the refusal and the verdict read one piece of arithmetic rather than three copies of it. Eleven tests hold the rules, including that a decided difference is never relabelled and that the paired count lands on the specification's "about 314" at the two significant figures it is quoted to.


**A change can be composed from a file a person picked, and priced in the same call.** The resolver could compose a change and the bill could price an effect, and neither could be reached from a surface: the only way in was a hash in a URL, and the bill wanted a question nothing assembled. Two channels close the last hundred metres, both additive. `kepler:change:draft` hands back the text of the config at a path a person chose — refusing *there is no file at …*, *… is not a file*, and *… holds binary data, and a change is composed against a config's text* — so a surface composes against a real file instead of a fixture. `kepler:change:price` composes and then bills in one call, and reads the vocabulary question from **band three of the composed change** rather than from the caller, because a change that alters the dataset's vocabulary forces a rerecord whatever a surface believes; a bill computed from a claim about a change would be a bill for a different change.

Seven tests in `tests/change-draft.test.ts` hold the rules: the draft is the file's own text with its path resolved, a missing path, an empty path and a binary file are each refused in their own words, a priced change carries band one's line-addressed edits, an empty folder bills `not enough history` rather than a guess, a refused edit stays a refusal with no bill beside it, and both channels answer over IPC the way the functions do.

What is still E1's: no renderer calls either channel yet, and the registry's `composed-change` action still lists with an unmet precondition because `contextFor` supplies `params` only for the two exclusion actions.

**The credential a stranger can actually add.** Tonight's fits ran on `KAGGLE_USERNAME` and `KAGGLE_KEY`, which is a developer's path: nobody who installs the dmg can set an environment variable for it, so the product had a capability with no door. The credential now lives in the **login keychain**, written and read through `security` — a tool Apple signs, which is the whole reason this works from a bundle that is not signed: an unsigned application calling the keychain API is the case that prompts for a grant it cannot receive. The key never travels in an argv — that is readable through `ps` by anything running as the same person — and leaving the value out does not help either: `add-generic-password -w` with no password prompts twice, which makes the call interactive, and the same code that answered in 161 ms from a plain node process blocked indefinitely inside the test runner. So the line goes through `security -i`, the tool's own interpreter, on stdin: no argv and no prompt. `security` keys an item on its service *and* its account, so a save under a different username added a second item rather than replacing the first and `find-generic-password` then answered with whichever it found — replaced credentials kept being used. Saving now clears the service first and forgetting deletes until the service answers nothing.

A surface learns **presence and owner**, never the key: `credentialStatus` returns `present`, `username` and which of the three sources answered, and has no field the key could travel in. The panel — `Kaggle Credentials…` in the application menu, which is the only route a stranger has — says who and where and takes a replacement, and clears the field on save so a screenshot of this window carries nothing. Resolution order is environment, then keychain, then `~/.kaggle/kaggle.json`, and a machine with none of the three refuses **before the first request**: *no Kaggle credential: add yours in Kepler's Kaggle credentials, or set KAGGLE_USERNAME and KAGGLE_KEY, or write …/kaggle.json. None of the three is present, so nothing was sent anywhere* — with a test asserting the fetch was never called, because a refusal after the push is a refusal that already spent the thing it was refusing. A key Kaggle has revoked comes back as the service's own words through `redact`, with the key it quoted replaced rather than repeated.

Thirteen tests in `tests/credentials.test.ts` prove the path with an in-memory `security` that keys items the way the real one does, so the suite never spawns a process and can never write over the credential the person using this machine saved — and the rule that matters is asserted on the recorded arguments: the argv is `-i` alone and the key is inside the stdin line. `pnpm demo:credential` is the other half, against the real login keychain on a throwaway service: **absent at start, saved in 614 ms, read back in 147 ms, one item after a replacement under a new username, forgotten in 125 ms, and not a single process-table sample carried the key.**

## What is not proven

- Nobody has looked at a pixel. Every visual claim is a DOM read beside a captured frame.
- Three episode video checks skip: only one dataset's video is on this machine.
- The dmg is unsigned. Gatekeeper warns on first open.
- The six hundred megapixel budget is the specification's figure, not a measurement here.
- All six verdict reasons record `fail`; there is no pass gesture, and `actor` is the literal `operator`.
- The demo lab is manufactured and says so in `dataset/GENERATED.md` and `meta/info.json`.
- No robot, no rig record, no live capture, and no training run has yet been launched by this application.
- Three of three accepted model offers is not a rate.
- The discriminating query has never been scored over a real run sheet: nothing in this build measures a variable per episode, so the bar states that absence and the counts above come from the specification's own example.

## The token layer emits what the stylesheets read

Two names the station and drawer sheets had been reading for weeks were never in the registry: `--void`, which eleven declarations use as the scrim under an overlay and the ink on a filled accent, and `--well`, a recessed fill inside a card. A declaration whose variable resolves to nothing is dropped by the browser whole, so five drawer backdrops were painted without their dim and nothing failed — `pnpm tokens:check` compared the generated stylesheet against the registry and never asked what the stylesheets read.

Both names are tokens now (`void` beside the on-dark inks, `well` beside the canvas as a recess rather than a rung), and the check walks **every** stylesheet under `src/renderer/src` and fails, naming the file and the variable, when one reads something nothing defines. A sheet may still declare a variable of its own. Nine declarations read `--space-6` or `--space-10`, which the spacing scale does not carry, and they round up to the emitted step — `--space-8` and `--space-12` — rather than adding two steps the design document does not have.

## How it is gated

The full suite runs twice on every push — `America/New_York` and `UTC` — as one job with two
matrix entries in `.github/workflows/ci.yml`, so the both-zone requirement is a gate rather than a
habit nobody can prove. Locally the gate is `pnpm typecheck`, `pnpm tokens:check`, `pnpm build` and
the tests that cover what changed; the whole suite on this laptop is a courtesy, not the authority.

Every heavy command takes `~/.capy/work/kepler-mutex.sh` for **itself and gives it back**: one
acquisition per `pnpm typecheck`, one per `pnpm vitest run`, never one wrapping a sequence of them.
Under the lock the suite runs with `--maxWorkers=2`, because vitest spawning a worker per core while
an Electron capture renders took this machine to a load of 109 on eight cores.

## How to run it

```
pnpm install
pnpm start          # the application
pnpm test           # 108 files, 1,003 passed, 3 skipped
pnpm demo:frame     # four frames off the fixture video, decoded, timed, with the load beside them
pnpm demo:rollout   # two runs of the same environment with one gain moved, compared with intervals
pnpm demo:bridge    # a run watched live: the page's own subscription receives every line
pnpm demo:environment # build the simulation environment from nothing, then run an episode with it
pnpm demo:keys      # twelve keystrokes, hidden window, the record read back
pnpm demo:edit      # eighteen keystrokes, an exclusion performed and the number moving
pnpm demo:score     # drive a fit's checkpoint against the arm it replaced, through the launcher
pnpm demo:bundle    # write a bundle and verify it with no application and no network
pnpm demo:credential # the credential against the real keychain, on a throwaway service
```

Every heavy command goes through `~/.capy/work/kepler-mutex.sh <label> <command>`, because two Electron harnesses at once have taken the load average to 22.9 and made the owner's own applications throw.
