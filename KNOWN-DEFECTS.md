# Known defects

## Nothing runs a capture script, and a merged one was unparseable for two days

`scripts/capture-data-diff.mjs` reached `main` with four unresolved conflict blocks in it, because a
capture script is not type-checked, not imported by the build and not run by the suite: every gate was
green while `node --check` on that file fails with a `SyntaxError` at line 27. `tests/conflict-markers.test.ts`
now walks `git ls-files` and fails on a marker in any tracked text file, so the family cannot recur.

What remains open is the larger half: the same test now runs `node --check` over every `scripts/*.mjs`,
so a script that does not parse cannot land, but **no gate executes one**, so a script can parse and
still be wrong — an API renamed under it, a selector that no longer matches, a probe that would throw.
The only thing that runs them is a person holding the machine lock, and a capture that throws is
discovered by whoever tries to take the picture.

## Composing, pricing and designing all need a folder, and a capture has none

The four surfaces now read and write real state, and each opens in its **default state with no folder
open**: fields, buttons and the sentences saying what each one needs, which is a value read from the
page rather than a picture of it. Nothing in those frames is typed for the picture, and none of them shows a filled bill, a
composed band or a written design, because a hidden window has no folder to fill them from.

What each surface needs, so a person is not surprised:

- **The bill** prices from the finished attempts in the folder's own book, so a folder with no
  history gets the strip's `no finished attempt carries a duration` sentence rather than a figure.
- **The composer** reads a config through `kepler:config:read`, which refuses a path outside the
  open folder and a file past 512 kB.
- **The expectation** checks against the open dataset's index; with no dataset open it says so and
  the local preview still answers, which is the same arithmetic over the same reference episodes.
- **The design form** writes to the design book, which freezes the first design forever. A second,
  different design for the same sample is refused by the book, and the form prints the refusal.

## A claim can be filed, and most folders cannot prove five of its seven pins

The window can now file the claim a folder holds — `kepler:claim:file`, one button in the handoff
body — and on this machine's lab folders the answer is usually an **incomplete** claim: the ledger
records the row, no document is written, and the sentence names what is missing. That is the writer
working as designed rather than the surface failing, but the reasons matter and each is its own gap:

- **checkpoint.** A LeRobot evaluation records no weights, so `checkpointId` is null and the pin
  cannot be proved from the folder. 1.20's attempt object is where a digest would come from.
- **rig.** The rig is written by this build beside an attempt it launched; a lab folder's
  evaluations predate it. The claim assembler passes null rather than reaching into `userData` for a
  record about a different machine.
- **design.** The design book freezes six fields and says nothing about **stopping** or
  **preregistration**, and a `ClaimDesign` needs both. Turning the book into the pin would mean
  inventing two of its four fields, so `design` is passed as null and named as missing.
- **reference-set.** Only when the folder holds a pin; a folder with no pinned set says so.

What is proven is the number itself: successes over trials with a Wilson interval, the reported value
from the lab's file when it states one, and `agrees` computed rather than assumed.

## The two-minute claim has never been measured on an idle machine

The first launch reaches its first useful screen in about two seconds here — first paint 1.62 s,
the adoption report 1.72 s, the episode table 1.94 s after pressing the one action — and every one
of those numbers was taken at a load average of 67 on 8 cores, because this build's other threads
run their own gates on the same laptop. The harness prints the load beside the number and marks
them *not judged* rather than letting a busy machine look like a fast one, and no run has yet
happened on a quiet machine. What the numbers do establish is the shape: five bounded directory
reads and one folder open, in seconds.

**What the measurement excludes:** Electron's own bundle load before the window exists, the
installer, the macOS first-run security prompt, and any machine whose home is large enough that the
bounded walks stop early. On a home with more than 2,000 directories under the walk's roots the
scan reports that it stopped, so the number it reports is about the folders it reached.

## The scan finds no dataset on this machine, and the frames that show one are from a built home

Every dataset on this laptop lives under `~/.capy/work`, and the adoption walk skips dot
directories the way any scan of a stranger's home must. The Hugging Face cache holds text corpora,
not robot data. So the honest report here is `looking for datasets · no LeRobot dataset found`, and
the first useful screen falls back to `open a folder`.

The `first-launch-arrived` frames come from a temporary home with one LeRobot dataset copied into
`datasets/pusht`; that is the case the slice is designed for, and it has been measured and rendered,
but a stranger's real layout is unverified beyond that one shape.

## A row that opens requires the folder to still be readable at press time

The scan's dataset rows carry a path, and pressing one asks the reader to read it. A folder deleted
between the scan and the press fails on the reader's own refusal sentence rather than the surface's,
and no test covers that race because it needs a person and a deletion at the same moment.


Every line here is something I could not measure, not something I did not get to. Where
a number is missing, the reason is given instead of a guess.

## Nothing identifies the weights an evaluation scored

A LeRobot evaluation directory holds `per_episode`, `aggregated` and `video_paths` and
nothing else. `eval_info.json` is written from that dict and no other; `config.json` beside
it is the **policy's** constructor config; `train_config.json` names the training output
directory, not the checkpoint inside it. The only step number in the record is inside a
video path's directory name, which is a launcher convention, not an identity.

Consequence: two evaluations can be proven to share a seed range, and cannot be proven to
share weights. The brief says "the same sample", never "the same checkpoint". The fossil
index carries a nullable `checkpoint_id` that is always null for current formats, so the
next person does not repeat the search.

## What a run used is read from its command, and the simulation's environment is not on it

The record now names the dataset, the checkpoint and the policy a run used, read from the command the
run actually ran (`--env`, `--checkpoint`, `--policy`) rather than from what a surface meant to send.
The gap is that the simulation runner's environment is a **constant inside `sim/rollout.py`**, not a
flag: `ENV_ID = "gym_pusht/PushT-v0"` is baked in and reported in the runner's own details line. So a
simulation attempt's record answers null for the dataset, with the sentence *its command names no
--env, so the record cannot say what this run read*, and the corpus still resolves the dataset from the
composed config the way it did before.

The fix is a flag on the runner and a field on the rollout request, which touches `sim/rollout.py` and
the launch surface E1 owns, so it is a slice of its own rather than a quiet edit inside this one.

## The way in for a change exists and no surface asks for it yet

`kepler:change:draft` and `kepler:change:price` are registered, exposed on the bridge and tested, and
nothing in `src/renderer` calls them: the Code station still composes from a URL hash and the bill
strip still reads a fixture. The registry's `composed-change` action also still lists with an unmet
precondition, because `App.tsx`'s `contextFor` supplies `params` only for `exclude-episode` and
`pin-episodes`.

So 1.21 and 1.22 are half-closed by this: the last hundred metres now exist on the main process's side
of the wall, and the surface that would walk them is E1's. A person still cannot compose a change from
their own config by any gesture, and the audit row stays *partly* until one can.

## The take query is a builder, not SQL, and it reads 500 takes of 1,693

Spec 2.7 asks for `select take_id, max_joint_margin from takes where task='fold' and verdict='kept'`
over the parquet take table, with DuckDB underneath. This build has no SQL engine over parquet —
`hyparquet` reads rows and nothing else — so the surface is a structured query builder: columns to
show, filters over eight named columns with the operators each column's kind allows, an order and a
limit. It answers the same question (`every take where the arm stalled and the task was stack the
blocks`) and saves it as a chip, and it refuses a clause it cannot run by naming the field rather
than dropping it. What it cannot do is a join, an aggregate, or a filter on a column this reader
does not compute; a person asking for `max(coverage)` gets no answer rather than a wrong one.

The read is bounded at 500 episodes and 10 seconds, whichever comes first, because a folder of
1,693 episodes is 273,465 frames and reading all of them before the first row appears makes the
query something to wait for. The panel prints what it looked at — `500 of 1693 read in 2136 ms` —
and `complete` travels with the table, so a query over a sample says it is one.

Two columns are honest and thin. `verdict` is `none` for every take until a person records a
judgement on that episode in that folder, because the column is joined from the folder's own ledger
rather than from anything the dataset carries; on this machine no dataset has one judged yet, so the
column reads `none` throughout. `max_joint_margin` is the largest absolute joint reading, not a
distance to a hard limit, because LeRobot's episode metadata carries per-episode statistics for some
exports and not others and a margin against a limit this reader does not have would be invented.

`stalled` is the whole arm frozen — every joint within 1e-4 of the frame before, for three frames or
more — which is the audit's stall. It was first written over the gripper channel alone, and the real
data refused it: on libero the gripper is parked for most of every take, so the column was true of
0 of 500 takes at bitwise equality and of 500 of 500 at a 1e-4 tolerance. As built it finds 2 of the
first 500, both `turn on the stove and put the moka pot on it`.

## `underpowered` needs an effect, and no surface offers one yet

The verdict can now say `underpowered`, and it only does when the caller names the effect the run was
meant to find. The Replay station passes no `effectPoints`, so a person looking at two runs sees
`inside the noise` with the interval — honest, but the weaker of the two statements. Offering the field
that would unlock `underpowered` is E1's surface, and until it exists the word is reachable from the
data layer and from no gesture.


## The sync contract is stated and nothing prints it yet

`kepler:sync:contract` answers with the badge and the sentence, and the Visualise station's playhead does
not ask it: E1's surface still draws one playhead over its streams without saying whether they are
simultaneous or merely colocated. The data layer's half of 1.12 exists and is tested; the badge on screen
is E1's.

Two further halves are not built at all, and both belong to the agent the specification describes rather
than to this thread: nothing writes per-frame capture stamps in a shared clock domain, so `measured` is
reachable only when a dataset was captured by something that did, and no rig record carries observed skew
between two recording devices.


## The vocabulary join reads names, not kinematics

`src/shared/vocabulary.ts` reads joint names out of a URDF or an MJCF and holds them against a dataset's
names and slices. It is not yourdfpy and it is not MuJoCo's compiler, which is what the specification names
for the two formats: an MJCF whose joints are defined through `<include>` files or a `<default>` class
contributes only the names written in the file itself, a URDF whose joints are named through Xacro macros
reads as having none, and neither format is validated. The join is also positional — position 4 of the
dataset against position 4 of the model — so a dataset that orders its columns differently from the model's
joint order is reported as names diverging rather than as an ordering, which is the same defect wearing a
different label.

The policy width is read from one shape only, `input_features["observation.state"].shape` as LeRobot policy
configs write it; a training config that states its width in some other dialect is refused by name rather
than guessed at. Nothing draws the join yet: `kepler:vocabulary:join` answers and no station asks it, so the
band of sentences the specification describes is E1's half of this row.

## The launch reader is a scanner, not an XML validator

`src/shared/launch-file.ts` reads `<arg>`, `<include>` and every `$( … )`, which is the subset the checker
answers for. XML it does not understand — a tag split across lines, an attribute without quotes, a CDATA
block — is not validated and is not refused either, so a launch file that is malformed in a way the
scanner does not model reads as clean. `$(if …)` and `$(unless …)` are counted as substitutions of an
unknown kind rather than evaluated, and nothing resolves `$(dirname)` or `$(env …)` into a value.

The diagnostics also have no surface: `kepler:launch:read` answers and no panel asks it, so the squiggles
the specification describes are E1's half of this row.

## Preflight asks the machine, and on this machine two rows can only say they could not look

Spec 2.8 asks the rehearsal to prove the dataset resolves, the checkpoint loads, the interpreter
answers and the policy's shape matches the observation space. Six of the seven rows are answered by
looking — the dataset through the episode table's own reader, the config through the composer, the
checkpoint by a header read of `model.safetensors`, `optimizer.pt` and `training_state.pt`, the
target by the launcher's slug rule — but two of them cannot answer on a machine with no environment
built, and they say so rather than passing:

- **interpreter** reads `unknown` with `no environment is built yet, so there is no interpreter to
  ask`. It reads `pass` only once `kepler:env:build` has produced one, and nobody has run preflight
  on this machine after a build, so the green reading of that row has never been observed here.
- **framework** depends on it: with no interpreter there is nothing to import torch in.

So the rehearsal on this laptop reports `7 rows · 2 pass · 3 needs a look · 2 not named` over the
`libero` export: dataset and target pass, config and checkpoint are not named by this draft, and the
interpreter, torch and shape rows could not be answered. That is the honest shape of it, and it is
also the shape a person sees before they have built an environment — which is the moment the
rehearsal is most useful and the moment it can prove least.

Three thinner facts about the rows:

- **The launcher config is not a tree.** The spec's *Looks like* is a config tree on the left with a
  diff against the last run on the right and provenance on every field. What this build has is the
  file itself, opened as text through the workbench's own read and write channels and saved back
  whole. It edits the launcher's own config rather than only the knobs, which is what *Does* asks
  for, and it is not a structured editor: a person typing a wrong key gets a file that composes
  wrong, and the `config` row names it afterwards rather than warning first. The path it opens is
  inferred as `<takes>/train_config.json`, so a launcher whose config lives elsewhere is not
  reachable from this button.
- **The shape row compares only when both sides are numbers.** A config that declares
  `dataset.state_shape` or `dataset.state_dim` against the dataset's `observation.state` shape gets a
  real comparison; a config that names a policy type and nothing else gets `pass` with the sentence
  saying the policy reads the shape at load time, which is a weaker claim than a comparison.
- **A checkpoint that is a `.json` record is `unknown`, not a resume.** A fit leaves
  `checkpoint.json`, which is a record of where weights are rather than the weights, so the row says
  it cannot be resumed from rather than guessing.

## The corpus is a table, not yet a ranking

The attempt index reads every attempt the book and the open lab folder hold, and answers filters
by dataset, config, checkpoint and outcome. The specification's 3.1 asks for more than that: an
FTS5 index over the defect vocabulary and the expectation text, and a ranking by similarity of
change, rig and defect vocabulary.

**Unproven here:** the free-text filter is a case-insensitive substring match over six fields, not
an FTS index, so a person searching for a word that appears in a defect note with different
spacing gets no answer. There is no change vector, so no row is ranked against another, and the
drawer says "substring" where it should say nothing.

**Why it is still not a ranking, now that the record carries more:** a launched attempt's dataset
and checkpoint are read at load time, and the rig is written by the machine that ran it, but only
for attempts this build launched and only for checkpoints whose `--out` folder the record still
names. A lab folder read from disk names no machine and no checkpoint at all. A similarity score
over those fields would rank a row by whether it was recorded rather than by what happened on it:
two identical runs, one launched here and one read from a colleague's folder, would score as
different because only one has a rig. The rank waits for the whole record, not for more fields.

## The rig is written by this build, and a lab folder still names no machine

The corpus compares two attempts on their composed configs, their checkpoints and their rigs. The
rig comes from a file this build writes beside an attempt before launching it, read by attempt id:
hostname, platform and architecture, cores, memory, the interpreter, torch and the GPU with its
driver where one exists. That covers every attempt Kepler launched on this machine after this
slice, and **no attempt that arrived as a lab folder**: LeRobot writes the dataset's name and the
policy's config and never the host it trained on, so a fossil row says `read from a lab folder,
which names no machine`.

Two further absences are honest and specific. `torch` and `gpu` are recorded as null because this
build's environment holds no torch and the simulation runs on the CPU; nothing queries either, so
a future GPU run would record the same nulls it does today, and a rig line saying `no GPU` would
be a claim this build cannot make. And a checkpoint is read from `--out/<attempt>/checkpoint.json`
existing on disk: a command that names no output folder, or whose folder was cleaned, answers null
and the diff says so rather than drawing a change.

Consequence: two attempts can now be proven to have run on different machines or different
interpreters, and the proof covers only attempts this build launched. A comparison between a
launched attempt and a lab folder is an absence on one side, in words.

The diff is also over resolved values only: a key that resolves through an interpolation reads as
the interpolation text (or `(unresolved)`), not as the value it would evaluate to, because this
build never runs Hydra. Two attempts that resolve the same interpolation differently are reported
as identical at that key when their interpolation text matches.

## A pin needs the files an episode is made of, and this machine's datasets were pruned

The diff is exact over what it compares and covers less than the spec's sentence suggests.

**A second pin is now an action, and the datasets on this machine cannot all satisfy it.**
`pin-episodes` hashes the episodes the table is showing and writes the pin, so a person can make
a second set without leaving the window. What stops it past the first chunk is that every dataset
in `~/.capy/work/kepler-datasets` was pruned of its camera files: `meta/info.json` declares video
features, the `videos/` tree was emptied, and one mp4 per camera was left at the dataset root. An
episode's identity covers those files, so the action refuses the whole pin and names the first
missing file rather than pinning the rows alone under the same identity.

What was done to get a real pair, and what it means: the capture makes a **working copy** of
libero under `~/.capy/work`, puts its two surviving camera files at the paths its own info
declares — which completes episodes 0, 1 and 2 and nothing after them — pins from that copy, and
deletes it. The two pins are over those episodes, and the pins are the evidence rather than the
captures beside them: a pinned set carries hashes and an episode table, and a frame cannot name the
surface that produced it on this machine. The tracked fixture was
not written to: a pin or a `videos/` tree placed in it fails the dataset verification that asserts
those folders are pruned, which is how I found out that restoring files into shared data is not a
capture's business. Restoring the rest of the videos is a dataset download — bandwidth and time,
not money — and is his call rather than this thread's.

**The diff still needs two pins that exist.** A folder with one pin says so —
`this folder holds one pinned reference set, so there is nothing to compare it with` — rather than
diffing the pin against itself, and a folder with none says that. Nothing generates a pin from a
dataset automatically; a person asks for one.

**The per-task rows need the index of the folder that is open.** Task names come from
`meta/tasks.parquet` through the dataset index, and a pin carries only `{episode, hash}` plus the
repo and revision. So a diff between the open folder's pins splits by task, and a pin taken from
another dataset cannot: its episodes fall under `no task recorded`, with a sentence counting how
many. That is honest and it is less than 3.4 asks for — a diff across two checkouts would need the
task list stored in the pin, which is a schema change to the reference set.

**An episode's hash covers the files it occupies, not its decoded frames.** `hashEpisode` hashes
the data chunk and the camera files the episode spans, plus a header carrying its row range and
video spans. Two datasets copied from one source at two roots hash the same, because the leaf
names are relative. A dataset whose videos were re-encoded from the same recording hashes
differently, which is reported as a change and is arguably true — the bytes a policy would read are
not the same bytes.

**Nothing caches an episode hash.** A new pin costs hashing whole parquet chunks and whole camera
files per episode, so pinning a large dataset is minutes of disk on this laptop, and the drawer
never does it: it reads the pins that exist.

## A claim is judged from a row, and the feed cannot list a bundle

The review queue orders every claim and every unjudged episode by the cost of being wrong, and one of
the spec's four feed kinds is short of what 3.8 asks for.

**A claim is judged on its own target kind now**, with its own closed list of reasons and the evidence
it rested on recorded in the row, and the judgement survives a restart the way an episode's does. The
control is on the row in the review panel: `judge this claim` opens the five reasons in a person's
words, pressing one records the judgement, and the row leaves the queue for the feed with the count of
what left in the queue's own sentence.

**What the control deliberately cannot record.** The value follows from the reason rather than being
a second choice: `claim-holds` is the one reason that means the claim stands and is recorded as a
pass, and the other four name ways a claim is wrong and are recorded as failures. So `warn` and
`unknown` are unreachable for a claim from this surface — a person who is unsure has no way to record
that, and inventing a reason to carry it would put a judgement in the record that the closed list does
not mean. The reason list is E2's and is not restated here.

What is still a limit rather than a defect: a claim's cost band is read from the record before any
judgement, so a claim whose number agrees and whose pins are whole is band 4 whether or not a person
has read it — the queue cannot say that a claim nobody has read is more expensive than one somebody
judged and left alone, because nothing records who read what besides the verdict itself.

**No signature reaches the feed.** A bundle is written with a manifest and hashed files, and
nothing records where it went, so the stream cannot list one after the fact. The panel says
`no bundle is in this stream: this build writes a bundle into a folder it is not later told about,
so the stream cannot list one` rather than showing three kinds and letting a reader assume the
fourth is empty.

**The cost bands cover what the record carries, and no more.** `a written claim the record
contradicts` needs `number.agrees`; `evidence a written claim rests on` needs a complete claim
naming the folder as its `referenceSetRoot`; `a refused claim` needs `missing`. What the record
does *not* carry is which episodes a claim's number included — the evidence pin is a hash over the
evidence, not a list — so an episode row can say that a claim was written over its folder and
cannot say that its particular recording is inside the number. A third absence follows from the
same limit: an evaluation file carries no timestamp, so an episode row has no time of its own and
sorts after the rows that do rather than borrowing a claim's time to look ordered.

**What a queue ordered by the cost of being wrong still cannot do:** it cannot weigh a wrong
number's consequence in the world — a claim a customer already quoted costs more to be wrong about
than a claim on somebody's laptop — because nothing in the record says who read what. The order is
within one folder's record, and the panel shows one folder at a time.

## The envelope proves a key, not an identity, and it is still not notarized

A signature over the manifest answers *which key signed this*, and nothing more: it does not say the
person behind the key is who the bundle claims, and it does not say the key is one a stranger should
trust. Verification here is honest about that — it prints the signer's machine user, a fingerprint and
`signed, not notarized`, and it never says Apple, certified or trusted — but the missing layer is real:
there is no registry of known keys, no way to check a key against a person, and no signature chain from
a previous bundle to this one.

On a machine with no login keychain the key is a file at `~/.kepler/envelope-key` with `0600`
permissions, which the printed sentence names. That is weaker than a keychain — the filesystem enforces
it, not an OS that asks before handing a key over — and it is what lets the verifier and the rehearsal
run honestly on a Linux runner without pretending the two stores are the same. A key file readable by
others is refused rather than used.

`notarized: false` and the Apple certificate both stay deferred; that is Aly's decision and it costs
money. What exists is a self-signed envelope, which is enough to make authorship checkable and to stop
a bundle being edited by anyone who does not hold the key.

## The verifier proves integrity, and not sufficiency

`kepler verify` refuses a bundle that lists no evidence, and refuses a claim that contradicts itself: no pins while calling itself complete, or listing what it is missing while calling itself complete. Both happen before a file is hashed.

What it still cannot prove is that the evidence is *enough*. A claim with all seven pins, beside a bundle holding one trace that hashes correctly, verifies `ok`. Integrity is a property of files and sufficiency is a property of an argument, and no hash decides the second. The pin count and the file count are printed so a reader can see how thin a bundle is — `1 of 1 match the manifest · 7 of 7 pins` — which is the honest half. What would close it is a rule about which files a kind of claim must carry, and that has to come from what a claim can prove rather than from a number chosen to make a check pass.

## The video half of episode identity is unproven

`hashEpisode` hashes the files that carry an episode, including its camera video. E1 owns
that download and it has not landed, so the test that hashes a full episode is written and
skipped, and there are three skips in the suite because of it. The data-only path is
proven on the real `pusht` chunk.

## 600 megapixels a second is the spec's measurement, not mine

The governor's budget is the spec's part 1.11 figure. It is not re-measured on this
machine; the wall's own decode rate is measured and inside it. A number that came from a
document says so.

## The repair action has never been used by a person

Twenty hand written cases produce two offers and two closures. Two offers cannot retire an
action, so the acceptance line reads *offered 2 of 20, too few to judge*. The demotion
sentence is proven on a synthetic twenty. Whether the action survives contact with a real
model and a real engineer is the model pass's question, and it has not run.

## `libero` lists 378 entries and ingests 377 data chunks

Every episode's file exists and every frame tiles, so this is a listing artefact rather
than a missing file. Unconfirmed, and it is recorded rather than smoothed over.

## The dmg is unsigned

Consequence: a first launch needs one trip through System Settings → Privacy & Security, or
one `xattr -dr com.apple.quarantine`. `INSTALL.md` says so plainly. A signature needs an
Apple developer account and there is no budget for one in this round.

## Packaging copies the whole runtime dependency tree

379 MB in the dmg, because pnpm links package names into `.pnpm` and a bundle without it
ships symlinks pointing at nothing — which is how the first packaged build hung on its
first native require. A production bundle would prune this. It is not pruned tonight
because pruning is where a bundle silently loses the one module that matters.

## The shipped rollout controller does not solve PushT

The runner starts, steps, and writes a take per episode, but the controller that ships with it
covers little of the goal and **has never crossed PushT's 95 % success threshold**. Over twenty
episodes at the shipped constants it **finished covering 0.1395 of the goal and peaked at 0.3012**.
The success flag stays the environment's own `is_success`, carried into the take, so the plumbing
is real; the policy is what is missing.

**Two coverage numbers, because they answer different questions.** `coverage` is where the episode
finished; `bestCoverage` is the most of the goal it ever covered. A config that pushes hard and
loses the block afterwards looks good on the second and bad on the first — an earlier set of
constants finished on 0.0607 with a *higher* peak of 0.4588. Reporting only the peak flatters the
wrong controller, which is why both numbers are in the take.

**Why it is hard, measured rather than assumed.** The block is a **T**: one polygon spanning 120 px
and one spanning 60 px, with the centre of mass about 41 px along the stem. The goal region is the
same T at π/4, so coverage is an intersection of two T shapes, and translating the T onto the goal
without matching its rotation caps out near 0.65. A disc carries no torque of its own, so the only
lever it has on orientation is where it pushes. Probing twelve approach angles, each push inward by
40 px, gave this map of the turn in radians:

| approach | 0° | 30° | 60° | 90° | 120° | 150° | 180° | 210–300° | 330° |
|---|---|---|---|---|---|---|---|---|---|
| turn | +0.02 | +0.12 | +0.17 | +0.04 | +0.24 | **+0.29** | −0.10 | **0.00** | +0.05 |

A quarter of the approach angles produce **no motion at all** — the disc never reaches the body
there. That asymmetry, not a tuning constant, is what stops a simple pusher from turning the T.

**What was tried and failed.** Gentle pushes at 10–28 px per step, which let the T settle instead
of turning it (mean coverage 0.14–0.23). A rotation phase that presses at an arm tip with force
perpendicular to the arm, which left the angle error exactly where it started (0.97 rad in, 0.97
rad out). Rehearse-and-execute planning, which the deterministic seed makes legitimate: 24 random
ten-waypoint schedules per episode reached 0.023, because position-space planning without push
primitives is worthless. Within one family of constants, a torque gain of 20 finished on 0.000, of
40 on 0.067 and of 80 on 0.061 — a lever that moves the number and then stops.

**What would fix it.** One of two designs, neither a parameter change: a **push-primitive planner**
built on the measured torque map above, sequenced by pose error, or a **small learned policy** —
torch 2.2.2 is the last Intel wheel for this machine and costs nothing. Until then the loop's
honest outcome is coverage with a distribution rather than a pass mark, which is what the product
argues for anyway.

Two things that cost an afternoon, in case the next person writes another controller. PushT's
action space is an **absolute position** in arena coordinates (`Box(0, 512, (2,))`), not a
normalised velocity, so a controller returning values in `[-1, 1]` drives the disc into a corner
and the block never moves — indistinguishable from a broken environment. And the disc pushes only
what is in front of it in the direction it travels, so a controller that orbits too close shoves
the block away from the goal instead of toward it.

## The shapes of the Kaggle wire, learned by being wrong

The driver has talked to the service many times now, created kernels, pushed versions, run GPU fits
and collected their checkpoints. What follows is the list of shapes that had to be learned by being
refused, kept because the next person will otherwise learn them the same way.

A real submission ran on 25 November 2026: one episode, no GPU, private. The kernel embedded
`sim/rollout.py`, installed the pins, wrote `episode-0000.json`, and the file came back **downloaded
by URL** and parsed through the same `readTakes` a local run uses (episode 0, coverage 0.0943, 300
states, the controller's parameters carried). The token grep over everything the run wrote found no
occurrence of the key.

Four shapes were learned the hard way and are now in the code, not in this list by accident:

- **Kernels want a bearer token**; basic auth returns `401 {"code":401,"message":"Unauthenticated"}`
  while the same key works on `/datasets/list` in the same second. A `401` is an auth *shape* error.
- **Status and output take `userName` and `kernelSlug` as query parameters**, not as a path — the path
  form returns the HTML page — and status answers `{"status":"running"}` and `{"status":"complete"}`.
  `running` is now observed; `queued` still is not; anything unrecognised is passed through in the
  note rather than mapped to `failed`.
- **The output lists files as URLs**, so a take is a second download per file.
- **A push is camelCase and needs a real title**, and it answers `200` for a failure: without
  `newTitle` it returns `{"error":"New kernels must have a title specified","hasError":true}`, and
  with `newTitle: false` it created a kernel literally named `false`. `hasError` decides, not the
  status code. A snake_case body is *ignored outright*: `200`, no kernel, and the same missing-title
  error — which is how a fit from the application came back with nothing behind it.
- **Kaggle derives a new kernel's slug from its title, not from the `slug` field**, and the `ref` it
  returns is a route — `/code/owner/slug`. Polling the slug that was asked for, or splitting the ref
  on `/` without dropping `code`, each answered `403` about a kernel nobody had created.
- **A finished job's output arrives a file at a time.** The status says `complete` while the listing
  still lags, so a fit is only finished when its `checkpoint.json` is in the listing.

A GPU training run is proven twice over: by `scripts/kaggle-train.mjs` (torch on `cuda`, 1440 training
and 360 validation samples, loss 1.9939 → 0.0212) and by a fit submitted from the application, whose
entry follows. Also unknown: there is no working delete route from the API
(`DELETE /kernels/delete/{user}/{slug}` answers an empty `400` for every body tried), so a stray kernel
has to be removed in the Kaggle UI.

## A fit runs from the application; a person has not pressed the button

`alymaknojiya/kepler-fit-live` has been driven from a page through the preload, the registered channel,
the runner, the remote launcher and the Kaggle driver: submitted, polled to `exited`, checkpoint
collected, and measured against the controller it replaced — **expert 0.1788 (0.0000 to 0.3712)
against learned 0.0506 (0.0000 to 0.1123), −12.8 points (−32.8 to 7.1), which the episodes cannot
separate from noise.** A cold second process still lists the row with its service.

What is still not true is that a person has done it. The code path is the application's and the
keystrokes were a script's; no surface has a fit form yet, so the honest sentence is that a fit works
end to end from the application's own bridge and nobody has filled one in.

Two smaller things this leaves behind: the run wrote 4,118 files into its profile and none carried the
credential, which is the token rule proved against output rather than against intent; and the kernel's
`queued` and `running` words are now observed rather than guessed, with `running` the word Kaggle
actually says.

## A sweep measures coverage, and nothing else yet

`sweepSentence` and the book are built for any metric the record can read, and this build can read
exactly one: coverage, taken from the checkpoint run `scoreFit` produces. A definition naming `loss`
is refused with that sentence rather than silently measured as something else — the refusal is real
and the limit is behind it.

What a sweep cannot do yet: stop on a *changing* metric without a run boundary (each run is measured
once, at the end, so the stopping rule sees one number per run and never a trend inside one), and say
which run was **promoted** after a restart. `SweepBook.promote` writes the attempt id to the `sweep`
row, but `read` does not return it and `SweepRecord` has no field for it, so the panel that offers
`promote` can only report the promotion it performed in this session — `promoted in this session` —
and cannot claim it on the next launch. Exposing it is one column through `read` and one field on
`SweepRecord`, and it is deliberately left to E2's record rather than added from the surface.

The surface it does have: a definition a person edits (base fit, knobs and ranges, metric and
direction, stop rule), the GPU sessions stated before it runs, and each run as a row carrying its own
value or its own sentence. Those sentences are computed from the record, and every frame that shows
them is a fixture standing in for a book, because no sweep has been written to this machine's real
profile by a person pressing the button.

## The spatial view's cloud has never met a lidar, and the arm it draws is a proxy

There is no lidar on this machine and no recording of one, so every point in the
Visualise station's viewport was cast a moment ago by the window that draws it.
The surface says so in words, in the frame, and not behind a disclosure. What that
leaves unproven is everything a real sweep would test: the intensity model is a
reflectance and an inverse-square falloff I chose, the cell is a tabletop plane and
a backboard rather than a room, and the returns' distribution is that cell's and
nobody else's. The thinning rule holds at 900,000 over *this* cloud — 912,868
returns, 894,939 kept, thinned past 2.40 m — and a real room's returns would land
in different bands and keep a different share.

The arm is the SO-101's published URDF, but it is drawn and intersected as one
capsule per link, not as the meshes the file names. Six of the seven capsule ends
are a joint origin in the file, so the proportions are the model's; the radii and
the jaw's length are this build's own numbers. A silhouette is not a surface, and
nothing here has checked the proxy against the printed part.

The pose is scripted. No dataset on this machine carries joint states for an
SO-101 — the recordings are ALOHA and LIBERO camera data — so the playhead drives
a deterministic reach inside the URDF's limits, and the label says *scripted pose*
rather than showing a robot doing what a recording said it did.

**A window shot on this machine proves nothing at all.** It began as a narrower finding — a hidden
window's `capturePage` composites the DOM and not the WebGL layer, so a window frame shows the canvas
empty while `*-viewport.png` is the viewport's own pixels read back from the page — and KEPL-81
established the larger one on 26 November: a hidden window here does not repaint, so `capturePage`
returns whatever frame the compositor last had. Changing the page's own background to red produced
byte-identical bytes, `Page.captureScreenshot` behaved the same, and a shot taken today was
byte-identical to one taken four hours and one build earlier. So a window frame cannot establish even
that the canvas is empty: it is a picture of an earlier moment. The viewport read-back, and every
number read from the page's DOM, remain evidence; a window PNG does not.

**And nothing was measured on a quiet machine.** Cost per ray is asserted (159 ns
of CPU per ray at load 4.9 on 8 cores, so a full revolution is about 330 ms of
arithmetic), but no frame rate was judged: every capture ran at a load between 4
and 230 while four other lanes built on the same laptop.

## The installed app is unsigned, and the first run's quit was slow once

Opening the dmg on a machine that is not this one raises Gatekeeper's warning, because signing and
notarising cost money and that is Aly's call. What was measured tonight does not change that: two
launches from an installed copy, one adoption scan, one environment built from nothing.

One observation kept rather than smoothed: the very first launch of the installed app took about
twenty seconds to quit after its work was done, while every later launch quits in under five. It was
not reproduced and it is not diagnosed — a first run writes four SQLite files and a Chromium profile
at once — so it is written down as something seen once rather than as a defect with a cause.

## An old note kept for its lesson: the driver had never talked to Kaggle

`src/main/remote/kaggle.ts` is written against the documented API and shaped to the same interface
the stub proves, but **no submission has been made with a real credential**, so every network path
in it is unverified: the push endpoint, the status shape (`status` as a string, mapped through a
table), and the output listing that `takeFiles` reads. Code that has never run is not evidence, and
this note goes when the first real submission passes.

What is not deferred is the credential's rule: it is read from the keychain, or from
`KAGGLE_USERNAME` and `KAGGLE_KEY`, or from the user's own `~/.kaggle/kaggle.json`; it is sent only
as an auth header, it never enters an argv (the job travels as kernel source text), and everything a
service says is redacted through `redact` before it reaches a note, a take or the record. A test
writes a canary key into a take body and asserts the string does not appear anywhere the run wrote.

## The credential has not been read from an installed bundle yet

The keychain path is proved on this machine from the development tree, against a keychain service of
its own so a test cannot overwrite the credential a person saved. What is **not** proved is that
`Kepler.app` — unsigned, launched from a dmg — reads the item the same way. The design is supposed to
make that question moot: the keychain is reached through `security`, which is Apple-signed, so the
application itself never asks for keychain access and never meets the prompt it could not be granted.
That is an argument, not a measurement, and it is the one thing that could turn C3 into a certificate
decision rather than a code one.

Also unbuilt: no test drives the panel, so its rendering is unobserved — the shell claims behind it
(`credentialStatus`, `saveCredential`, `forgetCredential`, `onOpenCredentials`) are all registered and
tested, and the panel is a form over them.

## The environment build needs a Python between 3.10 and 3.13

`gym-pusht` requires 3.10 or newer, and its `pygame` dependency ships no wheel past 3.13, so a
build on this machine's `/usr/local/bin/python3` (3.15) fails while compiling pygame and one on
Apple's `/usr/bin/python3` (3.9) finds no matching distribution at all. The application therefore
chooses a base by **asking each candidate its version** and refusing outside the window with a
sentence that lists what every candidate said. What it does not yet do is install a Python for a
machine that has none in the window: that would need a download this build has not budgeted, and a
stranger's Mac with only the system 3.9 is currently a machine where a rollout cannot start.

## The workbench follows Hydra by name, not by search path

The bindings panel composes a `defaults` chain one named entry at a time: a plain file, a
`group: name` entry, `_self_` in the position it is written, and a `# @package _global_` header. It
does not read `hydra.searchpath`, does not follow `override` entries, and resolves a
`# @package some.group` header (as opposed to `_global_`) as if the header were absent. A config
whose groups live outside its own folder therefore shows the values it holds and marks the entry it
could not find, rather than inventing a composition. `${eval:…}` and every other Hydra resolver are
printed as `run time` on the row and are never guessed; the change panel keeps treating a missing
key — and only a missing key — as a load failure.

## Monaco highlights Python; nothing in the workbench parses it

Spec 1.14 names tree-sitter for Python, YAML, XML, TOML and Bash. This build ships Monaco's own
tokenizer and the resolver's symbol table instead: a `class` or `def` at column zero in a `.py` file
under the project root is the definition a `_target_` resolves to. A symbol defined through an
alias, a decorator or a re-export is invisible to it, nothing knows a dataclass's fields, and a
`.toml` file opens as plain text because Monaco 0.58 carries no TOML grammar. The reason is the
build, not the idea: `web-tree-sitter` needs grammar WASM compiled and vendored per language, and
the surface — a config composed and navigable — is what the item is for.

## The workbench's editor is a large dependency, loaded when it is first used

Monaco is a 7.6 MB chunk on top of a 1.0 MB renderer entry chunk, and it is imported the first time
a project file is opened rather than at startup, so the shell does not pay for it. It is still the
largest thing in the build, and the first file open on a cold disk is where that cost lands. The
package root would have been 9.8 MB: the import is trimmed to the editor's core contributions and
the six grammars a config tree holds — YAML, Python, JSON, shell, XML and markdown for a README.

## A rename moves the definition and the configs, not the imports

`_target_` is a symbol: go to definition opens the module that defines it, and rename writes the
new name into the definition and into every `_target_` in the folder's configs. What it does not
rewrite is an `import` line that names the class, or a call site in Python that uses it. A rename
therefore leaves a module whose imports still name the old symbol, and the report says which lines
it moved rather than claiming the tree is consistent. The rename walks the folder's configs only,
so a `_target_` in a config outside the project root is not touched either.

The same boundary shows up in the diagnostic. The resolver searches the project's own source roots,
so a target that names a third-party class — `torch.optim.AdamW`, `timm.create_model` — resolves to
no file and is underlined, with the message "no code behind it yet" rather than "typo". That is
honest about what the resolver knows and wrong about what a person meant: an underline on a
correct third-party target is a false alarm, and the fix is to resolve the module through the
project's own Python environment rather than through its source roots.

## The glue pane records a session, not a command's exit code

The terminal is a pty, and the record keeps the session: the shell's argv, the folder, the
iteration the bar named, every line a person submitted, the tail of what the shell printed, and
how the shell ended. It does not keep an exit code per submitted line, because a shell does not
report one without a `preexec`/`PROMPT_COMMAND` hook, and a number guessed from the output would
be worse than none. The pane also does not yet offer "edit and rerun" from an attempt — that is
the run button's job (1.16) — and there is no flag parser per framework, so the "you ran this 14
times with one argument changing" card has nothing to read yet. The shell runs as a login shell,
so a machine whose rc files print warnings prints them in the pane before the prompt.

## The discriminating query measures one column this machine has never exercised

The condition is real now: `kepler:query:score` measures an episode's length from the dataset index
and compares it against the number a person typed, and the outcome half is read from the evaluation's
own `per_episode` list. What has **not** been proved on a real corpus is the second column,
`action.magnitude`: `measureEpisodes` reads the `action` column of the episode's row window out of its
data chunk, and no test on this machine has driven that path against a real LeRobot v3 chunk — the
fixture datasets are pruned of camera files, and whether the action column and the full row windows
read here is unknown. It is covered by a unit test with a stubbed measurement and by nothing else.

The failure mode is honest rather than wrong: an episode whose column cannot be read comes back
`null`, the row is `matched: null`, the bar counts it under `unmeasured` and the line says
`N unmeasured, and counted as unknown rather than as outside the filter`. So the risk is a query that
answers an age of unknown rather than a wrong percentage — but a person arranging a subset should
know that `episode_length` is the column with a walked path.

Also true of the surface, and by design: with **no dataset open** the builder is a door — the four
fields, the condition line and the refusal it would print. There is no bar, because a bar over an
empty corpus answers `0 of 0 separated` and looks like a measurement.

## Two of the six stations are not yet views of the iteration

The selection reaches Train, Replay, Evaluate and Visualise, and each of them changes what it shows
when the selection moves. It does not reach:

- **Code.** The composer's subject is a config file a person picks, and an iteration names an
  attempt, not an editable config, so the station prints the iteration in its scope line and its
  content stays where it was. Making it move means deciding what a change composed "for" an
  iteration is, which is a product question rather than a wiring gap.
- **Record.** It has no body yet; it renders the standing panel that says what would fill it. That is
  the station rail's remaining work (1.4), not the selection's.

The strip's highlighted row and every body's scope line now come from one resolution rule, so the
two cannot disagree; the risk that remains is the inverse of the one that was fixed — a body that
shows the right iteration *label* while its numbers come from somewhere else. Only the episode
station's query picks a data join from the selection today; Train already did.

## 1.10's action residual is not built, so the header has three facts and not four

Evidence ordering lands with the evaluation's own per-episode outcomes, and the header states where an
episode is, what the evaluation found, the rank of that failure among the run's failures, and whether
another run agreed. What it cannot state is **the step** — `failed at 4.21s` — because nothing
computes an action residual against the demonstration set. That is the row's second half: a per-step
comparison of an episode's actions against the demonstrations, a threshold in sigma, a sidecar to keep
the answer so it is computed once at ingest rather than at open, and a read to serve it. Until then the
header is honest about the shape it has rather than inventing a step number.

The evidence order is also scoped to one evaluation at a time: the selected iteration's own when the
record names one, the newest otherwise. A folder whose evaluations disagree about which episodes failed
orders by the newest, and the header names the file it read so the claim has a scope — but a reader who
wants the other run's ordering has to change the selection, which is a second, smaller gap.
## The rail's pip has two producers, not three

The pip is drawn only from what a station reports, and two stations report today: Train while a fit's
takes are streaming, and Evaluate while the last filed claim is incomplete. **Record never reports a
capture session**, because a capture session needs the robot agent (step 18) and there is no such
state in this build to report from. The rail's `capture` kind exists and nothing sets it; it is named
here rather than silently dropped, and it lights when the record layer has something to attach.

The dimming is honest about Record: it stays dark with the sentence naming step 18, which is the
truth of the build rather than a placeholder.

## The rehearsal's two verifiers are deliberately two, and only one of them is a stranger's

The six cases now live in one module, and both callers use it — but they verify the last case
differently. `scripts/rehearse.mjs` runs `bin/kepler-verify.mjs` as a child process, which is the
standalone verifier a person with none of this installed can run; `kepler:rehearsal:run` goes through
the app's own admission suite. That is the point of the pair rather than a fork in the rehearsal: one
proves a stranger can check the bundle, the other proves the product checks itself, and both throw the
same six cases at the same checks.

Two consequences worth naming. The window's sixth line can therefore differ in wording from CI's,
because the admission suite and the CLI phrase their refusal differently — the verdict is identical,
the sentence is the caller's. And the window's rehearsal writes into the app's profile, so the lines a
person reads there come from a bundle written a moment earlier in a scratch folder rather than from
the folder they have open; the panel says so.

## The sample reads initial states, not the LIBERO suite, and carries no pictures yet

1.26's row asks for two sources and a thumbnail per state. What is on `main` now is the first source,
complete: `kepler:sample:read` reads each episode's own initial state out of its data chunk, digests
it, and orders the states by an evaluation's failures. Two things are not there, and neither is
half-built:

- **The LIBERO fixed-state suite.** The tree holds no suite, no `.npz` reader and no fixture for one;
  LIBERO's fixed states live in its own repository (`.pruned_init` files) and are read through its
  Python package. Reaching them at runtime would put a Python dependency back into a build whose whole
  claim is that it has none, so this half waits for a decision about a provisioned interpreter rather
  than being approximated from a fixture.
- **Thumbnails.** Every state comes back with `frame: null` and `thumbnail: null`, which the panel
  prints as `no frame` in the slot rather than as a blank that reads like a picture of nothing. The
  frame a state's first row corresponds to is `time 0` of its episode's cameras, and decoding that is
  the camera wall's work on an episode the window already has open.

Two facts stay unknown in the sample record and are printed as unknown rather than defaulted:
`heldOut` and the candidate revision. They are claims about training, and nothing in a dataset makes
them — which is the sentence the panel exists for.

## The chunk path was relative, and one reader swallowed the error it caused

`dataFilePath` expands the dataset's own template, which is relative to the folder it came from. Two
readers opened it unresolved: the sample reader (which refused every episode and looked like a dataset
with no states) and 1.19's per-frame measurement (which caught the `ENOENT` and reported the episode as
`unmeasured`, so a broken read looked like an honest absence). Both now resolve against the dataset
root. The second was named in this file as "never exercised against a real chunk" and this is what it
was hiding: not an unreadable column, a relative path.

A parquet reader asked for a column a file does not have refuses the whole read, so the sample reader
reads the first row whole and picks the state column from it. A single missing column name had made
every episode unreadable for the same reason.

## The reconstruction is kinematic, so its divergence time is a lag and not a departure

2.12 asks for a reconstruction that replays the action stream and reports the time it diverged, and the
spec's own example reads `diverged at 4.21s`. That number is a claim about a *simulation*: an arm whose
dynamics and contact carry it somewhere the recording did not go. What this build has is forward
kinematics over the published SO-101 model, and a kinematic replay can only ever disagree with a
recording by the amount the controller had not caught up at that frame. So the sentence is true — the
model and the recorded joints really do part by more than five millimetres from that frame on — and it
is not the claim the spec's example makes. On the demo's take the qualifier reads `first past 5.0 mm at 0.10s`, because a
commanded stream leads a recorded one from its first frame — which is why the headline leads with
`widest 25.0 mm at moving_jaw_so101_v1_link` and puts the time second.

The row says `kinematic` and the note beside it says no dynamics, no contact and no slip, so a reader
cannot take it for a simulation. What is missing is the other half: MuJoCo 4.0.1 through its WASM
build, which is where a mid-take divergence becomes a fact about contact rather than about lag. Two
things would change with it: the tolerance becomes a physical one rather than five millimetres, and the
divergence time becomes the scrub target the demo script assumes it is.

Two smaller boundaries, both deliberate. The tolerance is a constant, not a property of the arm: the
URDF declares no repeatability, so five millimetres is this build's stated threshold and is printed in
the note wherever the number is used. And the frame separation is measured at the model's own link
frames rather than at the swept jaw proxy the viewport draws — the proxy carries this build's invented
45 mm jaw length, and a reconstruction that measured it would be reporting a picture's number.

## The episode budget's harness reports zero rows on a loaded laptop, on `main` as well as on a branch

`tests/episode-budget.test.ts` builds the app, loads it in a hidden offscreen window and waits ten
seconds for `.episode-row` to appear. On 30 November 2026, with this laptop between load 10 and 34,
that wait expired three times in a row — and it expired **identically on `origin/main` at `986f3005`,
checked out in its own worktree and run through the same mutex**, with the same six
`No handler registered` lines (that harness never mounts the main process, so those lines are normal
and are not the failure). So this is not a branch's regression and it is not a missing handler.

What a live-page probe of the same built bundle reads back: `#capture=libero` is in the hash, the
libero fixture chunk fetches with a 200, and the table's own header says `1,693 episodes, none rendered
yet` with zero `.episode-row` in the DOM and a `.episode-scroll` that exists. The dataset loads and the
virtualised window never fills, which is what a starved offscreen renderer looks like — not a reader
that failed and not a surface that threw.

Two consequences worth keeping:

- **A failure of this test is a statement about the machine until a probe says otherwise.** The
  message is `the episode table never rendered`, which reads as a regression in the table and is
  usually a laptop that cannot produce frames. Read the probe before reading the diff.
- **It is not a ceiling to raise.** The ten-second wait is the acceptance's own budget for a first
  paint; making it a minute would hide a real regression behind a slow machine. The number that is
  missing here is a countable one — rows in the DOM after one animation frame with the window given
  frames — and that is the fix when someone owns this harness.

Until then the same evidence that cleared it for this branch is available: run
`node_modules/.bin/electron scripts/measure-episodes.mjs` on `main` and on the branch, and compare the
two failures rather than the two green runs.

## A model on this machine answers, and none of the four here can call a tool

The operation surface is now wired to the gateway, so a provider configured in `agent.json` runs the
loop for real and the run's header row names it. Ollama 0.40.16 is installed on this laptop and four
tool-capable models were already pulled, so the no-account path was measured rather than assumed. What
it does today is this, and every number includes the load average it was measured at:

| Model | One tool, minimal prompt, straight to Ollama | Prose answer | Whole run through the loop |
| --- | --- | --- | --- |
| `qwen2.5-coder:1.5b` | `content` holds `{"name": "read_take_table", "arguments": {"dataset": null, "root": null}}`, `tool_calls` empty | yes | answered in 105.5 s at load 50; first token at 51.8 s; called no tool, invented a `read_claims` CLI |
| `qwen2.5-coder:7b` | `content` holds `{"name": "read_take_table", "arguments": {"root": "unjudged"}}`, `tool_calls` empty | yes | answered in 299.7 s at load 25; first token at 68.1 s; called no tool, invented a claim about the folder |
| `parable/qwen3-fable:latest` (4B) | puts everything in `message.thinking` | **no** — `content` is empty | no tokens in 300 s; ended at the generation ceiling |
| `JOSIEFIED-Qwen2.5:0.5b` | not tested: half a billion parameters | — | — |

Three findings, each of them a thing to fix rather than a reason to stop:

- **The qwen2.5-coder family does not use Ollama's tool channel.** Both sizes answer with the call as
  text in `content` and leave `tool_calls` empty even with one tool and a five-word prompt, so this is
  the model rather than the brief, the catalogue or the wire. Nothing about the harness can fix it and
  no prompt would have: the loop sees zero calls and the provenance check then catches whatever number
  the model invents in place of a read.
- **A thinking model reads as a hang, and did until this was fixed.** `qwen3-fable` streams its
  reasoning in `message.thinking`; the adapter dropped it, so the pane showed nothing, no delta
  arrived, and the run ended at the ceiling with an empty answer. The adapter now reads it and streams
  it on its own channel as a labelled `thinking` row, and names any non-empty field it does not read.
  What is still open is the cost rather than the silence: a 4B thinking model on this CPU ran longer
  than 300 s without finishing, and the model's competence at calling tools is unchanged — the
  qwen2.5-coder family above still answers with the call as text.
- **A thinking model reads as a hang.** `qwen3-fable` streams its reasoning in `message.thinking`,
  which `src/main/agent/wire/ollama.ts` does not read, so the pane shows nothing, no delta arrives, and
  the run ends at the ceiling with an empty answer. Either the adapter should surface thinking as a
  separate, clearly-labelled stream, or the pane should refuse a model whose capabilities include
  `thinking`. **This one is the blocker for the no-account promise**, because a person
  with no money will pick a small model and most current small models think.
- **`ollama pull` cannot fetch a new model on this machine.** `ollama pull llama3.2:3b` fails with
  `tls: failed to verify certificate: x509: OSStatus -26276` — the binary's trust store, not the
  network. So the four models already in `~/.ollama` are the whole testable set, and the one model
  known to have an Ollama tool template (`llama3.2`) could not be tried. Anyone repeating this needs
  to fix that first, or nothing about the local path can be measured beyond what is above.

  **No local model works here** is bounded by that broken pull rather than proven for every model.
  Do not work around it by turning certificate verification off: a fetch that skips the trust check is
  a downloaded model that could be anything, and the point of the promise is that it costs nothing,
  not that it verifies nothing.

What the run does prove is that the harness holds under a weak model: the 1.5B run's answer was
stopped once by provenance with *"this answer states 2 numbers no tool returned — 88, 88"*, given its
one correction round, and the run's closing row carries the verdict either way. The loop, the gate, the
repair policy and the record all behave; the models do not call tools.

## The physics mode's hand is modelled, and the object it holds is a ring of fins

The stepped scene draws a two-finger parallel jaw: **both** faces sit on prismatic carriages whose
positions are equalities on the published jaw joint, so the pinch is centred on the tool axis open and
closed. That is not the SO-101's gripper. The URDF carries the moving jaw as an STL mesh and gives it
one hinge whose axis runs along the jaw's own length, so the published capsule rotates in place and
touches nothing. The faces, their sizes, their mass and the linear transmission are this build's own
numbers, printed in the scene's header and in every episode's provenance.

Three defects in the modelled hand were found on 30 November while raising the physics loop's success
rate, and each is worth carrying rather than rediscovering:

- **The carriage's slide axis was written in the wrong frame.** MuJoCo resolves a body joint's axis in
  the frame the body hangs in, not in the frame its own `quat` gives it; `axis="1 0 0"` on a face whose
  closing direction is the jaw frame's z made the jaw *sweep sideways past* the cup instead of closing
  on it. Every physics number before KEPL-121 was measured with a jaw that never closed. Fixed: both
  axes are the jaw frame's z, and `tests/physics-mode.test.ts` refuses a scene whose carriages do not
  slide along it.
- **One face fixed to the wrist cannot work at all.** A single moving finger has to leave its fixed
  partner where the *closed* pair puts it, which is inside the object's own width, so the finger scrapes
  the object on the way down. Measured: the tool stalled 50 mm short of the grasp with
  `cup_wall_07 <-> jaw_fixed_face` in contact at the rim. Both faces now move.
- **The cup's wall is a ring of radial fins, not a wall.** `cupParts` writes each segment with
  `axisangle = angle`, which turns the box's wide axis radial: twelve 11 mm × 4 mm slabs standing out
  from a 20 mm circle with 6.5 mm gaps between them, a sieve rather than a vessel. Fixed it would make
  the cup 5 mm narrower and change what every physics number measures, so it is **not** fixed here: it
  is a scene change, and the owner's call. The grasp is closed on the object's real outline (50.27 mm
  across) rather than on a radius, so the jaws grip the fins that exist.

Two more things the physics mode states and does not do:

- **The release commands the cup five millimetres through the container floor.** The place target is
  the cup's resting centre, and the hand holds the cup `graspLiftM` (30 mm) below the tool, so the tool
  arrives 30 mm higher than the cup's centre should be and the cup is pressed into the tray before the
  fingers open. Adding the grasp offset back puts the retreat pose out of the arm's reach for 38 of 200
  sealed scenes at seed 3 (measured), which trades a defect for 19 % of the evaluation not running, so
  it is left as it is and named.
- **The friction draw's low half never reaches a contact.** MuJoCo combines two geoms' sliding friction
  by taking the larger, and every surface this cup touches — the table, the drawer, the jaw faces — is
  at 1.0 in the scene's default class. Measured: with the cup's own friction forced to 0.35, the
  cup-table contact still carries 1.0. The declared range 0.35–1.4 therefore randomises only its upper
  end.

What this means for a number: a physics-mode rate is a rate for *this* hand in *this* scene, which is
why the claim carries the declared jaw with it. It is not a rate for an SO-101 grasped by its own mesh,
and no row anywhere should read it as one.

## A claim cannot be signed from inside the installed application, and the click is still his

Found on 30 November while proving the dmg at `e28a03eb`. The path was wrong twice and both halves
are now fixed; what remains is not a defect but the promise, and it is his to press.

`kepler:experiment:sign` built its verifier path from `process.cwd()` — `bin/kepler-verify.mjs` — and
ran it with `process.execPath`. In a packaged application the first is `/bin/kepler-verify.mjs`, which
does not exist because the bundle never shipped `bin/`, and the second is the Kepler binary itself,
which launches the application rather than evaluating a script unless it is started with
`ELECTRON_RUN_AS_NODE`. So in the dmg **ask this machine to sign it** could not complete: the run
answered that the claim was written and that this machine had no verifier to check it with, and a
build that had shipped the script without the second half would have opened a second Kepler window
instead.

**The fix, at the resolution point.** `src/main/verifier/index.ts` is the one place that answers where
the signer is and what runs it, and both callers — the composer's claim step and the signing channel —
go through it. The script is found from where the code sits (`../../bin` from `out/main`, which is
`<checkout>/bin` in a checkout and `Contents/Resources/app/bin` in a dmg), never from the working
directory and never from `app.isPackaged` in a caller. `bin/` now ships beside `out/` and `sim/`,
because the verifier imports `hash-wasm` from the runtime modules the bundle carries. The program is
the application's own binary started as node (`ELECTRON_RUN_AS_NODE=1`), which is the only runtime in
a dmg that can evaluate a script; a program that is not executable is refused by name, with the path
in the sentence, rather than being launched as a second window. The signing channel resolves the
verifier before it asks a person, so a build that cannot check a signature says so instead of asking
somebody to authorise one.

**What is not a defect and did not move.** The signing key stays out of the application and a
signature still needs a person at the machine — this fix is about where the signer is, not who may run
it. `KEPLER_PRESENCE=absent` was unreachable from a packaged build when this was written; from 2
December it is honoured for a hidden launch (`KEPLER_HIDDEN=1`), because that is the one case where
there provably is nobody to ask. It can only ever refuse a signature, never grant one, and the
alternative was the packaged smoke raising a real consent dialog on the owner's screen and recording
whichever button the next person to touch the Mac pressed.

**What still holds, and stays his.** A hidden probe cannot press a native confirmation, so the end of
this path is a click: in the dmg, **ask this machine to sign it** asks the machine's dialog, and the
person who presses **Sign** is the one who signed it. Until somebody does, the claim the loop writes
is unsigned and says so, which is the honest state. The same signature from a terminal, unattended and
without the application, is `pnpm experiment --sign-only <path>` in a checkout — the documented path
rather than a workaround, and the one to quote to a stranger.

**Proven on 30 November.** The packaged application asked, a person pressed **Sign**, and the bundle
it wrote verifies: `verdict ok`, 4 of 4 files, 7 of 7 pins, a signed statement naming the machine's
user and fingerprint, human present. The verifier re-run from the bundle prints the same line. What
has not changed is what the signature means: a key this machine holds, not a notarised identity.

## The physics number is deterministic now, and the floor that measures it needs torch

Two things made one seed produce different physics numbers: the fit was unseeded (`torch.manual_seed` was missing, so two fits of one dataset drew different weights), and `sim/physics.py` multiplied the cup's **current** inertia by the mass ratio on every reset, so the two hundredth episode was not the same cup as the first. Both are fixed on `kepl/physics-determinism` (commit `cad65191`): two 400-epoch fits of one dataset hash the same, and three 200-scene runs at seed 7 give one number in each arm.

What is not fixed is the fit this machine runs without torch. The same 400-epoch recipe on the numpy floor lands at 0 of 200 held-out scenes; on torch (CPU) it lands at 200 of 200 kinematic. The application's environment pins do not include torch, so a run with no `KEPLER_FIT_PYTHON` and no working Kaggle session measures the numpy floor and reports a real 0%. Adding torch to the pins is a download and a size decision, not a code decision.



## A paired number is an argument about scenes, not samples

The paired evaluation joins the two arms by scene and reports Newcombe's paired score interval
(method 10) over the 2×2 table, with the exact McNemar test on the scenes the arms disagreed on. A
scene either arm could not run is excluded and counted, never treated as a failure.

On 200 sealed scenes, seed 7: trained **63/200 (31.5% [25.5, 38.2])**, scripted **200/200 (100.0%)**,
difference **−68.5 pp [−74.5, −61.5]**, McNemar **p < 1e-40** over 137 discordant scenes (0
trained-only, 137 scripted-only). This is one seed and one checkpoint. It says the trained policy is
worse than the script on these scenes; it does not say how the gap moves with another seed, another
scene distribution, or a policy that has seen real demonstrations.

The fit behind it came from Kaggle (19,200 samples, 400 epochs, T4, loss 0.0298 → 0.0014). Training
on this laptop is not part of the product: the environment pins do not include torch. The 400-epoch
default is the recorded recipe; the free tier's original forty epochs reached 0.006 loss and **0 of
200** scenes, which is why the default changed.

## Kaggle mounted version 1 of a dataset that had 117 versions

A generated dataset was uploaded under one slug per scene, and each run added a version. The kernel
kept attaching to the version it first saw: the fit reported **384 samples and 4 episodes** while the
local dataset held 19,200 and 200. Two fixes: the dataset slug now carries the seed and a run suffix,
so a run's dataset is a new dataset with one version; and the upload waits for the dataset's status
endpoint before the kernel is pushed, because a push in the indexing window answers 200 with
`invalidDatasetSources` and the kernel runs without the data. Attaching a version number to
`datasetDataSources` would be the tidier fix, and the current one is the behaviour that was measured.

## The audit's one simulator fault is a demonstration, not a held-out failure

In the 200-scene trained run, the audit found 1 stuck-to-gripper flag among 138 failed episodes: a
demonstration whose cup followed the retreating hand. The 137 held-out failures were the policy's.
That is the distinction the moat needs: a failed demonstration is a training-data problem, a failed
held-out episode is a policy problem.


## The audit pass, and what it changed

The physics audit originally keyed its logs on `evaluation` and the scene index, so the trained arm
overwrote the scripted arm's file: the audit saw 400 episodes where a paired run writes 600, and the
scripted arm's faults were invisible. The arms now log as `evaluation-baseline` and
`evaluation-trained`; the 200-scene run writes 600 files, 72,000 frames, and the one simulator fault
is a demonstration.

Other things this pass changed: a reused run folder's `physics/` is cleared before the run (a stale
log is not this run's evidence); a step log that cannot be written is reported in the audit sentence
instead of swallowed; the paired result carries its 200 per-scene pairs, so the 2×2 and the interval
can be recomputed from the evidence; the flagged episodes' logs travel in the bundle; the claim now
recomputes the Wilson bounds as well as the rate; and the Kaggle kernel is derived from the
credential (`<username>/kepler-fit`) rather than the developer's slug.

What is still true and not fixed:

- **CUDA is not bitwise deterministic.** The fit now seeds the device generator, pins cuDNN, sets
  the cuBLAS workspace and asks for deterministic algorithms, but some CUDA kernels still reduce in
  a hardware-dependent order. The checkpoint digest is the evidence that two runs were the same; a
  rate that moves between two GPU fits is not a bug in the seed.
- **The verifier checks the rate and its bounds, not the secondary statistics.** The paired p value,
  the Newcombe bounds and the audit flags are in the evidence and can be recomputed by hand from the
  pairs and logs; `kepler verify` does not recompute them. The cluster-robust interval is not
  recomputed by the claim either.
- **The demo harnesses still name `alymaknojiya/kepler-fit-live`** under `KEPLER_FIT` and
  `KEPLER_SWEEP` in `src/main/index.ts`. They are environment-triggered development paths, not a
  surface a packaged user reaches.
- **A dataset slug carries `Date.now()`**, so the dataset reference differs between two runs of one
  scene even when the bytes and the checkpoint do not. The ref is provenance, not a pin.

## The physics audit has three checks, and only a failed episode is blamed

The backend writes a JSONL step log per episode: every cup contact (pair, depth, normal force), the
solver's iteration and warning counters, the largest distance any body moved in one 1/600 s substep,
and a header saying whether the episode succeeded. `src/main/audit/physics.ts` reads it and runs
three checks:

- **solver-ejection** — a body moved more than 3 mm in one 1/600 s substep while more than 2 mm
  inside another body.
- **spawned-inside-support** — at the reset frame the cup already overlaps the table, the tray or
  the floor by more than 1 mm.
- **stuck-to-gripper** — after the jaws were commanded near full open, the cup followed the
  retreating tool for five frames, staying within 90 mm of it.

The frame is not the threshold. A cup released 25 mm above a tray legitimately falls about 10 mm in
a 1/30 s frame; an earlier version of the ejection check flagged every release. A released cup can
also brush an open jaw for a few frames without being held, which is why the stuck check reads
motion — tool and cup moving together — rather than contact alone.

A flag is kept only when the episode's own header says it failed. A successful episode that contains
the same motion has no failure to explain, and calling it a simulator fault would put a policy's
success in the wrong column. On 200 sealed scenes a paired run writes 600 episodes (200 demonstrations, 200 scripted, 200
trained) and 72,000 frames: 0 ejections, 0 spawned inside a support, 1 stuck to the gripper — a
demonstration whose cup followed the retreating hand. Every held-out failure in the trained run is
the policy's; the one simulator fault is a training demonstration.

What the audit cannot see: a move under 3 mm, a contact that never involves the cup, a cup that stays
still while stuck, and any run in kinematic mode (there is no step log). Those are limits, not passes.

## The Kaggle credential was a legacy key, not a code defect

The stored key was a legacy Kaggle key: `GET /api/v1/datasets/list` answered 200 with it, while `POST /api/v1/blobs/upload` answered 401 with both Basic and Bearer. A `KGAT_` token is what the upload flow reads. One is now in the login keychain, and both calls answer 200; the legacy `~/Downloads/kaggle.json` is unused and can be deleted. Kepler does not read `~/.kaggle/access_token` or `KAGGLE_API_TOKEN` — the keychain is its store, or `~/.kaggle/kaggle.json` when no keychain item exists.
