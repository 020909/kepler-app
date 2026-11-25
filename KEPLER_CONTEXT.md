# Kepler — Project Context

**Last updated:** 25 November 2026  
**Founder:** Aly Maknojiya, 19, Boston MA  
**Company:** Kyros Labs  
**GitHub:** github.com/020909/kepler-app  

---

## What Kepler Is

**Kepler is Cursor for physical AI.**

One desktop app where a robot learning engineer does their entire job without switching tools: write policy code, record demonstrations, train, visualize trajectories, replay episodes, debug failures, run evaluations — all in one place.

The analogy: a film editor doesn't go to one building for picture, another for sound, another for color. It's all one desk. Kepler is that desk for robot engineers.

Today a robot engineer uses 5+ disconnected tools: VS Code, LeRobot CLI, Rerun, Weights & Biases, a spreadsheet. They spend a third of their day walking between them. Kepler closes that loop.

**What it is NOT:**
- Not a "system of record" (that's one feature inside it)
- Not a compliance tool
- Not a data platform
- Not a verifier
- Not niche tooling for one part of the workflow
- No chat panel
- No code editor that happens to have robot features bolted on

---

## The Seven Surfaces

Six stations on a permanent left rail + one layer:

1. **Code** — policy source, config, and the join between them (Monaco editor)
2. **Record** — capture takes, task card, rig, judgement at moment of release
3. **Train** — fit as a process Kepler owns, not just a curve a library reports
4. **Visualise** — camera wall, joint plots, signal lanes
5. **Replay** — same episode at fast (75s) or slow (3hr) tempo; watch mode + debug mode
6. **Evaluate** — the number and its design, with honest statistics
7. **The Record** (layer, not station) — runs through all six; every artefact can be pinned, judged, carried out

**The key insight:** there are two loops, not one:
- Fast loop (75 seconds): Code → Record → Visualise → Replay
- Slow loop (3 hours): Code → Train → Evaluate → Replay

Every competitor built for one tempo. Kepler reads both. Same playhead, same transport, two time scales. That's the thing nobody has.

---

## Architecture (Locked)

- **Electron** desktop app (for Web Serial, browser compositor, one language/build — NOT for AV1 hardware decode, which doesn't exist on Intel/M1/M2 Macs)
- **React 19** + TypeScript + Tailwind 4 + dockview (panel composition) + Zustand (state)
- **Rust sidecar** in main process for hashing, demuxing, kinematics
- **Linux agent** — small static Rust binary on the robot's computer (read-only, never in control path)
- **Monaco** for the code editor panel

---

## The Five Objects

Everything in the product reads/writes these five:

1. **Rig record** — what the machine is, measured not specified. BLAKE3 hashed, immutable.
2. **Reference set** — which exact episodes a number was computed over. Immutable, hashed to a root.
3. **Attempt** — the unit of work (replaces "a run"). Carries command, config, code commit, checkpoint lineage, expectation before launch, reason it ended.
4. **Verdict** — human judgement: pass/fail/warn/unknown + reason. One keystroke. Override recorded, not overwritten.
5. **Signature** — which person could have refused and didn't. Key in Secure Enclave/TPM, passkey prompt, DSSE envelope.

---

## Build Status

**Last updated:** 25 November 2026

**Plan of record:** `BUILD-PLAN-steps.md` (eighteen steps, in his drive under `handoffs/`). The twenty day table further down this file is the older v2 plan and is history, not the order. **Spec of record:** `kepler-build-spec-v3.md`, 51,749 words.

**Step:** 4 of 18, *the sample table*, on `e1/step-4-samples`. Steps 1 and 2 are green and unmerged, E2 has the identity work on `e2/step-3-identity`, and the sample table is mine.

### What exists

- **The scaffold.** pnpm 12.14.0, electron-vite 6.0.0, Vite 7.3.8, TypeScript 5.9.3 in strict mode, vitest 5.1.1, Tailwind 4.3.5, Electron 45.4.1, React 19.3.1, Zustand 5.1.0. Versions pinned exactly from Part 5 of the spec. `dockview` 8.9.1 is installed and not yet composed: panels land with the camera wall, not before. Nothing is paid and every dependency is permissive.
- **The token registry.** `src/renderer/src/design/tokens.ts` is the only place a colour, type size, spacing step, radius or motion duration may be defined. `scripts/emit-tokens.mjs` writes `tokens.generated.css` from it, and `pnpm tokens:check` runs inside `pnpm build` and in CI, so the stylesheet cannot drift from the registry. Light and dark are one registry with one attribute, `data-theme`. Violet is marked `humanOnly` and a test asserts it is the only token that is.
- **The shell.** The 48 pixel rail with six stations, the 32 pixel iteration strip with the Take/Fit tempo switch, the canvas and the 360 pixel inspector. Every station is empty and every empty station states what would fill it and the step that action arrives at. The inspector never goes blank: with no selection it says `not measured`. Density follows the spec, 24 pixel rows below 1440 logical pixels and 28 at or above it.
- **Theme through native chrome.** The renderer owns the theme, persists it with the station and the tempo, and tells the main process, which sets `nativeTheme` so the window chrome matches.
- **CI.** `.github/workflows/ci.yml` runs install, typecheck, the token check, tests and build on every push and pull request.
- **The capture harness.** `scripts/capture.mjs` renders the built app offscreen at 1280x800 and 2560x1440 in both themes and writes the PNGs, plus the computed measurements of the frame it captured.
- **The LeRobot v3 reader.** `src/main/lerobot` reads `meta/` and the chunks with `hyparquet`, computes every number it reports rather than trusting the dataset's own summary, and names each episode's task from the data rows. The renderer reaches it through one bridge method, `window.kepler.openDataset(root)`, and never touches the file system. E2's half of step 2.
- **The sample table.** `src/main/mp4` reads an ISO base media file by its box headers and never from the front: `moov` is located by arithmetic, `mdat` is skipped unread, and every frame gets a presentation time, a byte offset, a size and whether it is a sync sample. A 42 minute capture indexes in 19.5 ms by reading 155,042 bytes of 6,890,970, and a seek lands on the exact frame in 0.045 ms at p95 across a thousand of them. E1's half of step 4.
- **The episode table.** The Visualise station reads that index and shows it as seven columns: index, task, length, success, cameras, initial state and revision. It is virtualised to a fixed row height, so 1,693 rows cost 35 rows in the DOM at 1280x800 and 55 at 2560x1440. `J` and `K` step a single selection object in the order on screen, the inspector is a view of that same object, and `Esc` clears it. Empty, loading, error and unreadable-dataset states each state a reason. E1's half of step 2.

**Fonts.** Geist and Geist Mono ship inside the application through `@fontsource`, both SIL Open Font License 1.1, because an air gapped lab has no network for a web font. The design system is `DESIGN-raycast.md`: one dark theme and no light one, the surface ladder instead of shadows, and IBM Blue for what is active or selected.

### Step 3, identity

A directory's root is a BLAKE3 Merkle root over its files: relative path, byte length and content hash per leaf, ordered by path, combined pairwise with domain separation. No absolute path and no timestamp enters it, so two copies at two paths hash equal. An episode is hashed over the files that carry it plus a header naming its row range and camera spans. Paths that cannot be read are named and make the tree incomplete rather than being dropped.

**The rate, in the words the captain asked for:** 4 GiB over about 15,300 files hashed at 6.6 s best on 25 November, 8.2 and 9.0 s with two build threads contending, within 15 percent of the disk's own read rate, and re-measured at step 13 on a quiet machine. Never a bare 8 seconds. `pnpm measure:hash <dir>` prints the tree, its file and byte counts and the machine's load beside the rate, so the step 13 run is comparable.

### Phase 2, steps 19 to 23

`phase2` is the integration branch for this phase, and every step above merges into it rather than into `main`. Five surfaces landed on it, each with the gate it had to pass.

- **Step 19, the composed change.** One change from a config's before and after text reads as four bands: what the value was, what it becomes, what the task it names loses or gains, and the verdict the run would carry at launch. `composeChange` composes the config after the edit and prints the four bands; nothing is written, because a change lands as an edit by a person.
- **Step 20, the bill.** Before a question is asked, the app prices what knowing would cost — wall time and GPU time, from this project's own finished attempts rather than a library's estimate. Three recorded attempts on the same `{ target, datasetRepo }` is the floor; below it the answer is `not enough history`, and it says so instead of guessing.
- **Step 21, the expectation.** A run carries three typed columns stated before launch, checked against the dataset the run will read at entry, and compared against the result on return. Unconfirmed becomes overdue after seven days and is never auto-abandoned: only a person closes it, with a reason from the closed list.
- **Step 22, one verb.** The layer asks the anchor rule before it asks the model, so a refusal is a sentence from the app rather than a guess from a model that was never called, and the card prints the final strings the propose verb produced.
- **Step 23, the action surface.** Four actions exist over the open folder and nothing else can be reached through the registry: `composed-change`, `rescan-audit`, `repin-reference`, `config-repair`. A preview is the action with its writes suppressed, not a description of it, so it returns the same value the real call returns — the same function runs either way, and `wrote` is the record of what actually landed. Preconditions are evaluated before both paths, so a refusal shows before the run and a perform with an unmet precondition runs nothing. The pin preview computes the pin and writes nothing, which is what the first version got wrong: it wrote on the dry path and the perform that followed reported the pin already there.

**The gate at step 23:** `pnpm build` and `pnpm typecheck` clean, `pnpm test` 53 files, 496 passed, 3 skipped.

### Step 26, the launch surface

The train station now carries the launch: the command Kepler would execute, printed in full and wrapped rather than ellipsised, with the working directory and the config it resolves against under it. The bill's five cells and the expectation row sit beside it in the same row, because a person deciding to spend a GPU day should not have to scroll to price it.

Start is two acts, like every other gesture that changes state: the first press opens the confirm step naming the attempt it creates, and the second runs it. The attempt then has four faces, all rendered: `ready`, `running` with the time since it started, `exited` with the exit code it was seen to leave with, and `unknown`.

`unknown` is the state this surface exists to be honest about. An attempt whose process nobody can see may still be alive on a cluster, so it says so in its own words — "Kepler cannot see its process, so it cannot say whether the fit is still alive. It may have exited, and closing it here would be a guess" — and offers no start. Calling that `failed` would be a stale claim wearing the clothes of a fresh one.

### Step 26, the attempt and the launcher

`src/shared/attempt.ts` is the contract the surface renders: `LaunchPlan` (an attempt id, an argv, a working directory and the config it resolves against) in, `AttemptView` out. `commandLine(plan)` quotes the argv only where a shell would and its inverse splits it back, so the line printed on the surface is the line the child is given — proven by a test that runs a child which reports its own argv, including a word with a space, a word with a quote and a `$HOME` that an unquoted string would have expanded.

`AttemptBook` (SQLite, beside the ledger in the profile) writes the row **before** anything is spawned, so an attempt that never recorded itself is an attempt that never ran, and the primary key refuses a second row under the same name rather than quietly replacing the first. States are the surface's own: `ready`, `starting`, `running`, `exited`, `unknown`, `refused`. `reconcile()` runs at startup: a row that says `starting` or `running` whose pid nobody can signal becomes `unknown` with its identity, argv and config intact and a sentence saying why — a lost process is not a lost attempt. A pid that is still alive is left alone, because another window may own it.

`Launcher.submit(plan)` records, spawns, and returns the row without waiting for the exit; callers learn more by reading the attempt. That is the rule the remote target needs: a job in, a record out, nothing that assumes a live process. A child that cannot be started leaves a `refused` row naming the whole command line; a child that dies leaves `exited` with the code it was seen to leave with. Stdout is read as JSON lines, each counted, and the last take-shaped line is kept as the attempt's outcome.

The bill's key and the expectation ids attach to an attempt **by id** (`book.attach(id, …)`), never by shape: two attempts of the same config are two attempts, and a row found by what it looks like would give a price to the wrong run.

**What is not built yet:** the pty and the runner. A local attempt is a pipe today, which is enough for a process that writes JSON lines and not enough for one that wants a terminal; and nothing yet produces the argv for a real command. `node-pty` and the `sim/rollout.py` runner arrive with step 27, on this same launcher.

**The gate at step 26:** `pnpm build`, `pnpm typecheck` and `pnpm tokens:check` clean, `pnpm test` 59 files, 569 passed, 3 skipped, ten renders at both sizes, all distinct, and twelve attempts tests covering identity, the printed command against the child's argv, the take, a refusal, the orphan that reopens as `unknown`, and attachment by id.

### Step 27, the design card and the sample

The Replay station now carries the design of its number, ruled under it in one line: `50 per arm · paired on 40 states · Wilson 95 · strata task 4, rig 2 · resolves 11 pp`. The six fields are the design; the line is how a person checks, at a glance, that the thing they are reading had a design at all. Beside it, membership as the sentence an engineer repeats to their manager: `41/50 scored · 4 quarantined · 5 not run`.

A number with no design renders with a dashed rule and `design unknown`, permanently. That is the feature: a number of unknown provenance must never be able to look like one of ours, however green its interval reads.

Beneath it, the sample: the identity row (`sample/libero-object-r3 · 40 states · rig A · v3 2026-11-14`), then the facts that decide whether the number means anything — how many states, whether they were held out, whether any came from the candidate's own revision, and the task instructions the states were performed under. `held out: no. every state here was trained on` is the sentence the product exists for on day one. A fact the record does not carry is a sentence, never a comfort: `held out: unknown, and nothing in the sample record says which it is`.

The state list is ordered by how often the candidate failed on each state, not by index, because the top of that list is what the policy cannot do. Each excluded episode carries the reason it is out, the row that took it out, and a path back to the recording.

**What is not built yet:** two absences, both stated rather than filled. Nothing in this build reads a sample's frames, so every thumbnail slot says `no frame` instead of showing a blank that would read as a dark room. And no design row exists in the record store yet, so with nothing named the block says `design unknown` with the note that this build records no design, rather than passing a fixture off as fact.

**The gate at step 27:** `pnpm build`, `pnpm typecheck` and `pnpm tokens:check` clean, `pnpm test` 59 files, 574 tests: 571 passed and 3 skipped, with `episode-budget.test.ts` failing inside the concurrent full run at 87.4 ms against its 33 ms ceiling and passing alone at 16.7 ms — the known load-sensitive frame test, green on CI. Ten renders at both sizes across five states, all distinct.

### Green

- `pnpm build` and `pnpm typecheck` clean.
- `pnpm test`: 101 tests. The token registry and its emitted stylesheet, the shell store, E2's reader against the three pinned datasets, and the episode table: 1,693 rows visited across a full scroll, the window arithmetic at its edges, the selection object, the four states, and a frame budget measured in a hidden offscreen Electron window at both sizes.
- The measured budget: 60 frames a second at 1280x800 and 2560x1440 while scrolling the whole list and while holding `J`, with the table's own main thread work at 0.2 to 0.4 ms of a 16.7 ms frame.
- Two renders at exact size, `1280x800` and `2560x1440`, one continuous dark theme, row height 24 and 28, 1,693 rows in the set, no horizontal overflow.
- The application launches unsigned from `electron .` and loads its renderer. Packaging a dmg is step 18.

### Red, and not built

- Everything from step 5 onward. No video decode, no transport, no statistics, no record.
- The episode table shows `unknown` in two columns on purpose: nothing has scored an episode yet, so the success flag is absent, and nothing has hashed a decoded initial state yet, so the digest is absent. The revision comes from the snapshot the files were read from and the index does not carry it yet.
- No open-folder surface. The reader exists and is reachable from the bridge, but nothing in the shell calls it yet.
- No packaging, no notarisation, no installer.
- No Rust sidecar. Nothing in the build hashes or demuxes yet.
- Station content is a slot: the six stations render their empty state, not a surface.

### Step 7, the statistics

`sidecar/` is a Rust binary, about three hundred lines, one JSON request in and one out: Wilson's score interval, McNemar's exact test on the discordant pairs, Newcombe's hybrid score for a difference of two proportions, Fisher's exact for the unpaired case, and a sample size solver that refuses an effect no plausible sample resolves. No scipy and no Python anywhere in the shipping path.

Every function returns the interval with the method name beside it, and the formatter refuses to print one without the other.

Measured, not eyeballed: `wilson(9,10)` 0.5958 to 0.9821, `fisher(9,10,5,10)` 0.1409, the published fixture 65.4 [61.1, 69.4] over 500 and 74.0 [60.4, 84.1] over its first fifty, and all four of Newcombe's Table II rows to 1e-4. Five points costs 1,377 rollouts an arm unpaired, 324 paired at a fifteen percent discordant share.

### Step 8, the pairing audit

Two rates over different seeds are an observation, not a comparison. `src/main/pairing/` intersects the two seed ranges, measures both arms on the intersection alone, counts the pairs that agree and disagree, and runs McNemar's exact test on the disagreement. Three outcomes: candidate better, baseline better, indistinguishable, and the refusal case.

Measured on fixtures: a 50-rollout arm against a 500-rollout arm shares 50 seeds, reports `uneven-coverage` and the same 0.80 on both sides, mcnemar p 1; fifteen discordant pairs all one way give p below 0.001 and a Newcombe interval clear of zero; a pair whose dataset revision differs is refused as `task-set-changed` with both revisions quoted; two ranges that do not overlap are refused as `no-shared-seeds`. An evaluation inherits the dataset identity of the training attempt with its job name, because the launcher writes no config into an eval directory.

Found by E1 and fixed here: `shell.css` read `var(--shell-border)` seven times and the registry emits `--border`, so every pane border in the shell was an invalid declaration and painted nothing. A test now checks that every variable a stylesheet reads is one the registry emits.

### Step 9, the audit

`src/main/audit/` reads each episode's own chunk through the same byte-range parquet reader the episode table uses and returns flags that name the episode and the exact frame: cadence, skew, joint range, duplicate initial state, resolution and stall. Every flag carries the numbers it came from, so a reader can check the audit instead of trusting it.

Measured: five planted defects each found, and nothing at all on the clean recording. An eleven frame stall is located at frame 20 in 2 ms of the 50 allowed. The published `pusht` dataset runs through the real reader: 3 episodes, every flag with its evidence, `byKind` summing to the flag count. `pnpm test` 110 passed, 2 skipped.

### Step 10, the scan

The audit groups into a flagged list: `episodeDigests(report)` hands E1 one row per episode with its flags and the first flag ready to open. The scan takes a budget so a huge folder reports what it has rather than running unbounded.

Measured on the published `pusht`: 200 episodes, 24,892 frames, 113 ms, no flags — inside the ten second budget by a factor of ninety, and no false positives on real data either. `pnpm test` 112 passed, 2 skipped.

### Step 11, the reference set

`src/main/pinning/` pins the episodes a number was measured over: ordered entries, merkle root with the dataset identity in the header, written once to `<dataset>/.kepler/reference/<root>.json` with the exclusive-create flag. Pinning the same episodes twice gives one root and one file; reordering them, changing one, or moving the revision each gives a different root; `checkReferenceSet` reports which ordinal moved.

Measured: 5 pure tests plus a real-bytes pin over three row ranges of the published pusht chunk, pinned twice into one file and one root, then broken deliberately into a new root with one changed ordinal named. The whole-episode pin (with video) is written and skipped until E1's video download lands, because `hashEpisode` refuses to hash an episode whose video is missing rather than hashing half of it. `pnpm test` 118 passed, 3 skipped.

### Step 12, the claim

`src/main/claim/` writes a claim or refuses to. Seven pins: the policy configuration, the checkpoint weights, the reference set root, the evidence file, the design that produced the number, our own recomputation of it, and the rig. A claim missing any of them writes no document and appends an `incomplete` row to `claims.jsonl` naming the pin and why it matters; the ledger always gets a row, because an attempt that vanished without a trace is how a lab cannot say which numbers were never filed.

`assisted_by` is in the schema from the first version, an array of accepted proposals with the model identity inline, or null when no model was involved. A number whose reported value disagrees with our recomputation is recorded and marked `agrees: false`, not hidden and not refused: a divergence is a fact.

Measured: 10 tests. One claim gives one id whatever order the pins arrive in; a reference-set pin missing produces no document, one ledger row, and the sentence naming the pin; nothing pinned names all seven. `pnpm test` 128 passed, 3 skipped.

### Step 13, the bundle and `kepler verify`

`src/main/bundle/` writes the folder that crosses to another person: the claim, its evidence, and a manifest with a merkle root over both. `bin/kepler-verify.mjs` checks one with no application, no network and no Python: five lines, an exit code, and `exit 1` on a flipped byte naming the file, the expected hash and the actual one.

Two refusals in the writer. An incomplete claim is refused rather than bundled. A claim citing a proposal with no egress row is refused, with the sentence that says why: a payload that left the machine without a receipt cannot be part of a claim. And under `KEPLER_AI=off`, a claim carrying a proposal is refused, because a build with the flag on could not have recorded one.

The claim id now hashes every field except itself, status and reason included, so verify recomputes it from the document alone. Measured: 16 tests over the claim and the bundle, including five lines and exit code 0, a flipped byte giving 1, the egress refusal, and `KEPLER_AI=off`. `pnpm test` 134 passed, 3 skipped.

### Step 14, the work surface

`src/main/config/` composes a config the way the launcher would and says where every value came from: the file, the command line, the environment, or an interpolation of another key. `renderChange` prints the line the change panel exists for — `batch_size: 64 → 32 (from --batch_size, not from the file)` — and `changeBands` groups the leaves into the four bands.

Every `_target_` resolves to the file and the line that defines it, through the module path first and a scan of the checkout second. A target whose code is not in reach comes back with `file: null` and a sentence saying so, rather than a line number that would send somebody to the wrong place.

Measured: on the real `diffusion_policy` workspace config, `TrainDiffusionUnetImageWorkspace` resolves to `diffusion_policy/workspace/train_diffusion_unet_image_workspace.py:34` and `DiffusionUnetImagePolicy` to `policy/diffusion_unet_image_policy.py:15`. Nine config tests plus the channel refusal. `yaml` 2.8.1 (ISC) is the one dependency this step adds. `pnpm test` 144 passed, 3 skipped.

### Step 16, the AI floor

`src/main/ai/` is the layer, and it has one socket. `egress.ts` classifies every outbound payload as numeric, redacted or raw, compares it to the project ceiling and refuses rather than downgrading: a silent downgrade is a payload the engineer thinks they sent. A refusal is itself a ledger row with its class and its byte count, so a rejected payload is still visible in the receipt. `tests/ai-sockets.test.ts` walks all four source trees and fails the build on a second socket.

`ledger.ts` holds the four tables: proposal written before the slot renders, disposition with the acting person, egress with bytes and destination, spend. Append only. `not-shown` is its own disposition kind, because a proposal never shown measures the interface and a proposal rejected measures the proposal.

The key lives in the login keychain and nowhere else. `tests/ai-secrets.test.ts` runs a successful action and a failing one against local servers and greps the SQLite file, the receipt, every proposal row, every egress row and both error messages for the key's bytes with the prefix stripped — the test a security review asks for.

Measured: twenty proposals produce twenty rows, eight of them never answered and distinguishable from six rejected and six accepted; a raw payload is refused with the row kept; a redactable payload is refused rather than redacted and sent; a custom base URL on `127.0.0.1` answers one action with the route line `local/qwen2.5-coder:1.5b · numeric · 31 bytes out`. `pnpm test` 158 passed, 3 skipped.

### Step 17, the one action

The repair, end to end. `src/main/ai/` gains the anchor rule, the schema, the validator and the accounting. The anchor rule runs before any model call: a diagnostic that names no key, or names two keys that are not suffixes of each other, produces no proposal at all, because offering nothing is the rule working. The schema is read from the code — Hydra `cfg.` paths, constructor parameters and dataclass fields — so a proposal naming a key nothing reads is refused **before the card renders** and the refusal suggests the key the code does read.

**The accounting is the part that changed after Kep caught a bad denominator.** A refusal by the rule is a success of the rule, not a rejection by an engineer, so the floor is `accepted / offered` with `offered` at least twenty before it can fire, and `closed / accepted` is its own line because an action kept that fixes nothing is worse than one refused.

Measured on the real tree: the correct repair is `training.device → cuda`, a key `train_diffusion_unet_image_workspace.py` reads at line 132, and it closes the CUDA diagnostic. `devcie` is refused before a card exists.

Measured on the twenty-case fixture: ten diagnostics name no key and never reach a model, eight are refused by the validator (seven illegal keys, one unparsable), two render, are kept and close their diagnostic. Offered is 2 of 20, so the fixture cannot retire the action and the line reads `offered 2 of 20, too few to judge`. The demotion sentence itself is proven on twenty offers separately: `2 of 20 offered accepted (10%), under the 15% floor, so it demotes itself`.

Also from E1's report: the governor now has a test for a tile demoted by budget pressure alone with nobody asking for full size, and every such demotion carries a sentence that does not claim a full-size request. `pnpm test` 174 passed, 3 skipped.

### Step 15, the demo, main process half

`fixtures/demo/` is committed and offline: the real `train_diffusion_unet_real_image_workspace.yaml`, its real `real_pusht_image.yaml` default, the workspace class it instantiates, and a real CUDA device-mismatch traceback in a date-stamped log directory, laid out the way a lab leaves a folder. The first canned proposal is **wrong on purpose** — `training.devcie` — because the demo's beat is the product refusing it and naming `training.device`. A fixture that staged the right answer would make the refusal a lie.

`pnpm demo` runs the refusal inside the application's own main process with `KEPLER_AI=off`, prints one JSON line, and asserts four things: the wrong key was refused, the retarget rendered, it closed the diagnostic, and **zero egress rows** were written. Then it times the window. Measured: window ready in 425 ms against a 90 second budget, 0 egress rows.

Not done, and waiting on E1: the proposal slot's rendering and the four minutes timed. The script exists and the fixture is real; what it does not yet prove is the wall.

### Step 18, the packaging half

`pnpm run package` makes an unsigned `Kepler.app` and a 379 MB dmg from the Electron runtime, the built output and the runtime dependencies: no certificate, no build service, no download. `pnpm release:check` then opens the packaged binary from a clean temporary directory in a throwaway profile and asserts both that the window loads and that the database module opens.

That check earned its keep three times. It found a ready listener attached after the load had begun (the app hung forever with no output), a CSP of `font-src 'self'` that blocked every vendored Geist face on a packaged `file://` load, and a bundle that shipped `node_modules` **without `.pnpm`** — pnpm links every package name into `.pnpm`, so the app hung on its first native require with a dialog nobody could see. Final measurement: packaged app opened in 532 ms, database opens, artefact size and mtime printed before launch so a stale bundle cannot pass, packaged CSP asserted rather than inferred from a render.

`INSTALL.md` says the dmg is unsigned and walks the one extra step; `KNOWN-DEFECTS.md` lists eight things I could not measure, each with the reason instead of a guess.

### The checkpoint question, answered in twenty minutes

Nothing in a real LeRobot evaluation identifies the weights it scored. `eval_info.json` holds `per_episode`, `aggregated` and `video_paths` and nothing else; `config.json` beside it is the policy's constructor config; `train_config.json` names the training output directory, not the checkpoint inside it. The only step number in the record is inside a video path's directory name, which is a launcher convention and not an identity. So `FossilEvaluation.checkpointId` exists, is nullable, and is always null for current formats, with the search written down where the next person will find it.

### The model-pass harness, unrun, and the pairing channel

`src/main/ai/model-pass.ts` and `pnpm model-pass` are the harness for the one model pass: it refuses to start below **4 GB free**, refuses beside a resident ollama runner or a running Kepler, pins `num_ctx` 4096 with temperature 0 and seed 42, calls one model at a time, and writes one file with the same breakdown the fixture uses — refused-by-rule with class, offered, accepted, closed, and a wall clock per call. **Anything that stops it running is `unrun`, not `failed`**, with the reason, and the script exits zero: a machine below the floor is not a broken model and reporting it as one is how a harness teaches people to distrust it. Tested with `--dry-run` only; the dry run on this machine read 8.2 GB free and loaded nothing.

`window.kepler.pair({ candidateId, baselineId, indexFile | root })` is now on the bridge, registered as `kepler:pairing:pair`, so E1's comparison view has the paired audit instead of *this build exposes no paired audit*. `tests/channels.test.ts` now guards the whole class of that bug: every channel the preload invokes must have a handler, no handler may exist that nothing invokes, and every bridge method must be implemented in the preload. `pnpm test` 196 passed, 3 skipped.

### Next

Step 3, *Identity survives*: our own ISO BMFF sample table and the BLAKE3 tree hash. Step 2's own acceptance waits on review: `pusht` (206), `aloha_sim_insertion_human` (50) and `libero` (1,693) reproduce `info.json` exactly, and 1,693 rows hold 60fps.

---

## 20-Day Build Plan (Part 7.1 of v2 spec)

No robot, no GPU needed. Uses `lerobot/diffusion_pusht` from HuggingFace (free, public).

| Day | Task | Acceptance |
|-----|------|------------|
| D1 | Scaffold (pnpm, electron-vite, TypeScript, vitest, CI) + tokens + 3-column shell | Build green, app launches |
| D2 | LeRobot v3 reader + episode table (virtualised) | 1,693 rows at 60fps |
| D3 | BLAKE3 hash + ISO BMFF sample table | 4GB hashes in 8s; seek anywhere in 60ms |
| D4 | WebCodecs → three.js texture + camera wall | 480p AV1 at 30fps, zero dropped frames |
| D5 | Governor (600MP budget, proxies, LRU) + transport | 9 tiles inside budget; 1,000 random seeks exact |
| D6 | Fossil reader + rail with context predicates | diffusion_pusht ingests as 500 rollouts |
| D7 | Wilson/McNemar/Fisher/sample size + interval bar | Numbers match LeRobot's to last digit |
| D8 | Pairing audit + comparison view | Seeds pair correctly; changed task set refused |
| D9 | Audit checks + flagged row | 5 planted defects found, no false positives |
| D10 | Stall detection + arrival by hypothesis | 11-frame stall found in 50ms |
| D11 | Iteration strip + reference set pinning | Same set = same root; one episode changed = different root |
| D12 | Claim writer (7 pins, refusal recorded) + brief | Unpinned claim writes nothing, records `incomplete` |
| D13 | Bundle writer + `kepler verify` CLI | No app, no network, 5 lines, exit 1 on tamper |
| D14 | Code station (Monaco + 4 joins) + train station (pty) | Config resolves to file/line; typo underlines before run |
| D15 | Glue pane + command mirror | Copied line runs in Terminal with same exit code |
| D16 | Fixture bundle + demo (offline) | Clone, install, `pnpm demo` opens in 90s |
| D17 | Refusal rehearsal: 6 claims, 4 refused, in CI | 4/4 refused with right reason on every commit |
| D18 | The 4-minute demo, executed and timed | Under 5 minutes, no dead air >4s |
| D19 | 5 datasets end to end + one real user folder | 5 ingests, no unhandled error |
| D20 | Unsigned dmg + install note | Stranger installs from README alone |

---

## What's NOT in the 20 days

Hardware capture, point clouds, remote compute, sweeps. Those are phase 2+.

---

## Key Libraries (from spec)

| What | Library | Licence |
|------|---------|---------|
| Shell | Electron 45.4.1 | MIT |
| UI | React 19.3.1 | MIT |
| Styling | Tailwind 4.3.5 | MIT |
| Panels | dockview 8.9.1 | MIT |
| State | Zustand 5.1.0 | MIT |
| Tables | TanStack Table + Virtual | MIT |
| Charts | uPlot 1.6.32 | MIT |
| 3D | three.js r187 | MIT |
| Code editor | CodeMirror / Monaco | MIT |
| Video | WebCodecs + mp4box.js 2.6.0 | W3C / BSD3 |
| Data | DuckDB 2.0.1 | MIT |
| Parquet | hyparquet | MIT |
| Hashing | BLAKE3 | Apache 2.0 |
| Robot data | LeRobot 0.7.0 | Apache 2.0 |

---

## Marketing Site

- **URL:** kyroslabs.tech
- **Repo:** github.com/020909/kepler-site
- **Local:** ~/Desktop/kepler-site
- **Stack:** Next.js 15, TypeScript, Tailwind, Vercel
- **Tagline:** "The IDE for physical AI"
- **Waitlist:** Supabase (project: nfzqkhhvxaatktumgnth, tables: Waitlist, Contact)

---

## People / Outreach

- 3 waitlist signups (excluding Aly)
- 1 job application (Shehryar Rafiq, founding engineer, Pakistan — no robotics background)
- Reddit user gfromowoo engaged twice on posts — DM sent, no reply yet
- 25+ cold emails sent to researchers/VCs — no replies yet

---

## Rules for Working on This

- Kepler = Cursor for physical AI. Do not redefine this.
- The record/signature is a feature, not the product definition.
- No business model decided yet — don't design around pricing.
- Aly does not write code. He directs AI agents.
- No hyphens in copy. No AI filler words.
- Short answers by default.
- Never invent results or benchmarks.
