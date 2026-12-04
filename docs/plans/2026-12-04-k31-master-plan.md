# Kepler K31 — make the working core great (master plan)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, one session) for Milestone 1; each later milestone gets its own detailed plan (superpowers:writing-plans) when it starts. Steps use `- [ ]`.

**Goal:** Kepler's first ten minutes become "pick any robot model, get an honest, signed score", then the rest of the core (data, fine-tuning, agent, settings, simpler screens, sim teleop) is built on that engine.

**Architecture:** Hugging Face LeRobot becomes the engine under Kepler (it trains and evaluates the policies people actually use). Kepler runs it on a *runner* (free Kaggle GPU now; this Mac on Apple Silicon/Linux; SSH later), lands its standard `outputs/` folder in the project, and reuses Kepler's existing readers, statistics, audit, claim and signing. Kepler stops competing with LeRobot and adds what LeRobot lacks: honest numbers, simulator-fault detection, paired comparison, signed proof, an agent, and a UI.

**Tech stack:** Electron 45, React 19, TypeScript, zustand, vitest; Python 3.10–3.13 via the existing env builder (`src/main/env`); LeRobot (pinned) on Kaggle; Rust stats sidecar (`src/main/stats`).

**Spec:** this file plus `docs/K31-WHAT-IS-MISSING.md` (the research and gap audit). Executors read both.

---

## Context (why)

- The owner rates Kepler 8–8.5/10. Home, chat and Settings are where he wants them. The missing points are the **working core**, not looks.
- **[fact]** Kepler's own training (`sim/train.py`) is a 2-layer MLP (~1,290 params) on one scripted cup task with no cameras. It runs no real policy (ACT, Diffusion, SmolVLA, π0.5, GR00T). `src/main/trial/index.ts` says the `lerobot-eval` harness "is not in this build". So all of Kepler's proof machinery (seal, paired tests, physics audit, signed claims) proves things about a toy.
- **[fact]** LeRobot v0.6–v0.7 (Jul–Nov 2026) ships `lerobot-eval` over 6+ sim benchmarks, reward models, `lerobot-rollout`, HF Jobs training, annotation and remote inference. Re-implementing it is waste.
- Community signal (Reddit/X 2026): eval is the pain ("below 50 rollouts it's hard to trust the numbers"); bad demos waste days; VLAs don't run on laptops; coding agents (Berkeley/NVIDIA "Agentic Data Curation", Cléo) already run the train→fail→fix loop.
- **Owner decision (4 Dec 2026):** the first wow is **"Test any robot model"**. Customers he imagines: Anduril, SpaceX, Tesla, AMI Labs, World Labs, Figure, 1X, YC robotics startups, solo builders, the Hugging Face community.

## Global constraints (every task)

- Prefix shell commands with `export PATH=$HOME/.nvm/versions/node/v24.15.0/bin:$PATH`.
- `pnpm gate` green before every commit. Never weaken a test; rewrite a rule only deliberately with a K31 note.
- Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push only `git push origin HEAD:backup/main`.
- UI text: one line on screen, the full sentence on hover. No generic icons (no sparkle per row); `/` skill rows have no icons.
- Never record secrets. The owner's email/personal data never leave the machine.
- **Money:** free Kaggle only (≈30 GPU h/week; say the hours before a job). Anything that costs money (HF Jobs, Modal, paid GPUs, Apple signing) needs the owner's yes in chat.
- **This dev machine:** Intel MacBook Pro, 16 GB, macOS only. **PyTorch ≥2.7 has no Intel-mac wheel** (checked: `uv pip install torch>=2.7` refuses `macosx_x86_64`), so current LeRobot cannot run locally here. Real runs go to Kaggle; local tests use recorded fixtures. Apple Silicon/Linux users get the local runner.
- macOS build only for now (Linux later, before the first company pilot).
- Antigravity is the visual reference (DevTools port 58943, page 127.0.0.1:58950, scripts in the session scratchpad `cdp.mjs`/`cdpshot.mjs`); Cursor's workbench CSS second.

## Step 0 for the next session (before any code)

1. Copy this file into the repo as `docs/plans/2026-12-04-k31-master-plan.md` and commit it (with `docs/K31-WHAT-IS-MISSING.md`, which is still uncommitted).
2. Run the owner's four reviews on this plan, in this order, at implementation-ready depth **for M1** and strategy depth for M2–M9: `/plan-ceo-review` → `/plan-eng-review` → `/plan-design-review` → `/plan-devex-review`. They were deferred from the planning session only because its context was full. Apply only the changes the owner accepts. Keep the owner's questions short (he reads short answers).
3. Then build M1 task by task (native execution, superpowers:executing-plans), one commit per task, `pnpm gate` before each.

## Review focus (failure modes no task test covers yet — each owning task adds the test)

1. **Gated or private model** (π0/π0.5 need a licence click; private repos need a token) → Task 1.2 refuses before launch. **CEO review (security):** on the Kaggle runner M1 never sends the HF token (kernel source is uploaded text; a token there leaves the machine), so gated/private models are refused on Kaggle with "This model needs your Hugging Face token; Kaggle runs only public models for now". The local runner may use the token from Settings.
2. **Kaggle job dies mid-run or the weekly quota runs out** → Task 1.3 marks the run failed with the log's last lines; partial episodes are never scored as a full run.
3. **The app is closed while a test runs** → Task 1.3 persists runs (`<userData>/model-tests.json`) and resumes polling on launch.
4. **Comparing runs that used different seeds, episode counts or LeRobot versions** → Task 1.5 refuses and names the difference.
5. **Model trained on a newer/older LeRobot than the pinned one** (config keys renamed) → Task 1.2 refuses naming both versions.

## Reuse map (exists today — do not rebuild)

| Need | Already in the repo |
| --- | --- |
| Read LeRobot run folders (`outputs/<kind>/<date>/<time>_<job>/`, `train_config.json`, `eval_info.json` with `per_episode`) | `src/main/fossil/{read,index,outcomes,rollouts}.ts` (`findFossils`, `readFossil`, `summariseEvalInfo`, `readOutcomes`, `ingestFossils`) |
| Statistics | `src/main/stats/index.ts`: `wilson`, `newcombe`, `mcnemar`, `fisher`, `power`, `sampleSize`, **`sequence` / `sequenceSimulation`** (sequential), `holm`, `clusterWilson` |
| Pairing two evaluations on the same seeds | `src/main/pairing` (`pairEvaluations`), `src/main/trial` (`readTrial`, `pairedRows`) |
| Sealed suites | `src/main/suites` (`writeSuite`, `suiteFromDataset`), `src/main/evaluation` (`sealSuite`, `verifySuite`, `runInterleaved`, `reproduceComparison`) |
| Claims and signing | `src/main/claim` (`fileClaim`, `writeClaim`), `src/main/attestation`, `bin/kepler-verify.mjs` |
| Kaggle jobs (script, launch, poll, collect artefacts, quota) | `src/main/remote/kaggle.ts` (artefact manifest `ARTEFACT_RECORD`), `src/main/quota`, Settings `compute.kaggle` |
| Python env builder (staging + marker + pins) | `src/main/env/index.ts` (`usableEnvironment`), `src/shared/environment.ts` (`SIM_PACKAGES`, `backendPins`, `PYTHON_MIN` 3.10, `PYTHON_BELOW` 3.14) |
| Hub datasets | `src/main/hub/{client,download,plan}.ts` (`searchDatasets`, `fetchFiles`, `selectEpisodes`); bridge `hubSearch/hubInspect/hubFetch/hubOpen` (no screen uses them yet); agent tools `search_datasets`, `inspect_dataset`, `fetch_dataset` |
| LeRobot dataset read/write | `src/main/lerobot/{parquet,write,paths}.ts` |
| Agent tools, typed operations, skills, MCP client | `src/main/operation/*`, `src/main/code/tools.ts`, `src/main/ipc/skills.ts` (`run_skill`), `src/main/mcp/*` |
| IPC registration (trusted sender) | `mountIpcRegistrars(guardedIpc(ipcMain), …)` in `src/main/index.ts`; `src/main/ipc/trusted.ts` |
| Evaluate page UI (verdict card, suites) | `src/renderer/src/stations/compare/EvaluateStation.tsx`, `evaluate.css`, `design/antigravity.css` |
| Home composer, tasks, `/` skills | `src/renderer/src/stations/loop/LoopStation.tsx`, `state/loop-run.ts`, `state/loop-actions.ts`, `stations/loop/skill-slash.ts` |
| Simulated robot | `sim/rig.py` + `src/main/rig/*` (gym-pusht 2-DoF PushT, not SO-101; `.venv` has gym-pusht 0.1.8) |
| Capture harness | `npx electron scripts/capture-surface.mjs <dir> <scenes…>` (build first with `npx electron-vite build`) |
| `eval_info.json` reader — **only LeRobot ≤0.5's format** (corrected by the CEO review) | `fossil/read.ts` `summariseEvalInfo` reads `per_episode` (`episode_ix`, `seed`, `success`, `sum_reward`, `max_reward`) and recomputes the rate; `ingestFossils` indexes into SQLite. **LeRobot 0.7.0's `lerobot-eval` writes `{per_task: [{task_group, task_id, metrics: {sum_rewards, max_rewards, successes, video_paths}, n_success, pc_success_ci95…}], per_group: {…}, overall: {…, pc_success_ci95}}` with no seed per episode** (read from the 0.7.0 wheel, `scripts/lerobot_eval.py:1071–1160`). Task 1.0/1.5 must extend the reader, and Kepler's driver must record seeds (see review E-rows). |
| Pair two `eval_info.json` | `trial/index.ts` `readTrial`; `pairing/index.ts` `pairEvaluations` (seed intersection → McNemar, Newcombe, `clusterWilson`) — use these, do not write a new compare |
| Sequential test | `stats.sequence` / `sequenceSimulation` (Rust `sidecar/src/seq.rs`, hedged capital betting); state types `shared/seq.ts` |
| Kaggle driver and checkpoint collection | `remote/kaggle.ts` `KaggleDriver` (`submit` → `/kernels/push`, T4; `poll`; `takeFiles` filters by `OUTPUT_FILE`), `remote/collect.ts` `collectArtefact` (artefact.json manifest, `LEROBOT_LAYOUT`), `remote/checkpoint.ts` `openCheckpoint` (no callers yet) |
| Unused but ready | `remote/recipes.ts` (`ACT_RECIPE`, `SMOLVLA_RECIPE`, `estimateTraining`, `quotaPreflight`, `classifyFailure`, `oomPolicy`); `src/shared/adapters/types.ts` `EvaluatorAdapter`, `ComputeAdapter`, `PolicyAdapter`, `TrainerAdapter` (defined, unimplemented) |
| Fit runner to generalise | `fit/index.ts` `FitRunner.submit` hardcodes `env: 'gym_pusht/PushT-v0'`, `policy: 'expert'` |
| Quota | `quota/index.ts` `readQuota(book)` → 30 h/week window (`shared/quota.ts`) |
| Recorder (take → LeRobot v3) | `recorder/{live,session,write}.ts`; operator injectable via `RecorderSessionOptions.operator` (today `pushOperator`, a scripted placeholder); bridge `rigAct` unused |
| Dataset checks | `audit/checks.ts` (cadence, skew, joint-range, duplicate-initial-state, resolution, stall) shown only in Visualise's `AuditStrip`; `data/datasets.ts` `actionOutliers`, `deadCamera`, `jointLimitViolations` (tests only) |
| Dataset diff | `components/DataDiffDrawer.tsx` + `shared/data-diff.ts` `dataDiff` (reference sets) |

**Known honesty bugs found by the audit (fix inside the milestone that touches them):**
- Data station "Audit" always reads an empty list (`components/data-source.ts` sets `findings: []`); Exclude and Save slice do nothing (`StationSurface.tsx:88`). → M2.
- Visualise's 3D view draws `scriptedPose(seconds)`, not the recorded joints; there is no joint plot. → M2.

---

## Milestones (in order)

| # | Milestone | First wow it serves | Detail |
| --- | --- | --- | --- |
| **M1** | **Test any robot model** | the first wow | full tasks below |
| M2 | Fix my data (quality, trim, save, Hub import screen) | feeds M3 | task list below |
| M3 | Fine-tune on a few demos (lerobot-train on Kaggle) and test it | "teach a robot", using M1 | task list below |
| M4 | Agent owns the loop (plan mode, @mentions, rules, compact, rewind, queue/interrupt) | Cursor-level agent | task list below |
| M5 | Settings and providers (OpenRouter, Gemini, LM Studio, provider list, model per task, approvals, HF token, compute targets) | basics | task list below |
| M6 | Simpler screens (hide debug, fold sidebar to 5, no generic icons) | 8.5 → 9.5 look | task list below |
| M7 | Sim teleop + SO-101 real-to-sim twin | data without hardware | task list below |
| M8 | Kepler as an MCP server | other agents call Kepler | task list below |
| M9 | Local profile + org policy file (enterprise controls without a server) | enterprise basics | task list below |
| Later | Linux build; Apple signing ($99, ask); cloud accounts/SSO; audit-label aggregation (moat); PEAR checkpoint serving (needs GPU budget) | — | — |

Checkpoint after each milestone: `pnpm gate` green, capture frames of every touched page, owner review, push.

---

## M1 — Test any robot model (detailed)

**Outcome:** In Evaluate (and from Home: "test lerobot/diffusion_pusht on PushT"), pick a Hub model + a benchmark → Kepler checks the model fits the benchmark → runs `lerobot-eval` on Kaggle (or locally where torch ≥2.7 exists) → lands the run folder → shows **score with a 95% interval**, per-episode list with videos, **simulator-fault episodes separated** (PushT first), **compare two models on the same seeds** with a paired test and sequential early stop, and **Sign** writes a claim that `bin/kepler-verify.mjs` verifies.

New module: `src/main/model-test/` (one responsibility per file). Shared types: `src/shared/model-test.ts`. UI: `src/renderer/src/stations/compare/ModelTest*.tsx`.

### Task 1.0 — Probe: what runs where (spike, kept as evidence)
- [ ] On Kaggle (free T4), run `pip install lerobot==0.7.0` (needs Python ≥3.12; if the image is older, the kernel makes a 3.12 venv with `uv`) + `lerobot-eval --policy.path=lerobot/diffusion_pusht --env.type=pusht --eval.n_episodes=10 --eval.batch_size=10 --seed=1000`; record wall time, GPU hours, the exact `eval_info.json` schema and the output folder layout.
- [ ] **(CEO D1, accepted)** Same kernel: `lerobot/smolvla_libero` on LIBERO (`--env.type=libero --env.task=libero_spatial`, a small episode count per task) — the headline result, since the Hub shows SmolVLA-on-LIBERO is what the community runs (64k downloads vs 4.7k for diffusion_pusht). Record whether MuJoCo renders on the T4 (EGL) and seconds per episode. Budget for the whole probe: about 1.5 free GPU hours, said to the owner before launch.
- [ ] Locally: try a throwaway venv with the newest LeRobot that accepts torch 2.2.2 (Intel mac); record yes/no.
- [ ] Commit `docs/probes-lerobot.md` (numbers, pins, decision) and `fixtures/lerobot-eval/pusht-diffusion-10/` (the real folder minus large videos; keep 2 short mp4s).
- **Acceptance:** fixture exists and `readFossil`/`summariseEvalInfo` read it (add a test if they do not; fix the reader if the schema moved). Pin `LEROBOT_PIN` decided.

### Task 1.1 — Shared types and the benchmark catalogue
**Files:** create `src/shared/model-test.ts`; test `tests/model-test-types.test.ts`.
**Produces:**
- `type BenchmarkId = 'pusht' | 'aloha-insertion' | 'aloha-transfer' | 'libero-spatial' | 'libero-object' | 'metaworld'` (trim to what Task 1.0 proves runs).
- `interface Benchmark { id; title; envType: string; cameras: readonly string[]; stateDim: number; actionDim: number; secondsPerEpisodeT4: number }` and `BENCHMARKS: readonly Benchmark[]`.
- `interface ModelTestRequest { modelId: string; revision: string | null; benchmark: BenchmarkId; episodes: number; seed: number; runner: 'kaggle' | 'local' }`.
- `interface ModelTestRun { id: string; request: ModelTestRequest; state: 'checking' | 'queued' | 'running' | 'collecting' | 'done' | 'refused' | 'failed'; folder: string | null; startedAt: string; finishedAt: string | null; sentence: string }`.
- `function estimateGpuMinutes(b: Benchmark, episodes: number): number`.
- **Tests:** catalogue ids unique; `estimateGpuMinutes(pusht, 50)` matches Task 1.0's measured rate ±20%.

### Task 1.2 — Will this model run on this benchmark?
Hub code handles datasets only today (`hub/client.ts` never calls `/api/models`).
**Files:** modify `src/main/hub/client.ts` (add `searchModels`, `inspectModel`, reusing `readRevision`, `listTree`, `readHubToken`); create `src/main/model-test/compat.ts`; test `tests/model-test-compat.test.ts` with recorded `config.json` fixtures (diffusion_pusht, act_aloha, smolvla_base, pi05_base).
**Produces:** `inspectModel(id, revision) → { policyType: string; inputFeatures: Record<string, {shape:number[]}>; outputFeatures: …; sizeMb: number; licence: string | null }`; `checkCompat(model, benchmark) → { ok: true } | { ok: false; sentence: string }`.
**Tests:** diffusion_pusht + pusht → ok; act_aloha + pusht → refused naming the camera/state mismatch in one sentence; a model over 16 GB on a T4 → refused with the size.

### Task 1.3 — Kaggle runner for `lerobot-eval`
**Files:** create `src/main/model-test/kaggle-eval.ts` (ENG-A3: `EvaluatorAdapter` only, over `compareModelTests`; no `ComputeAdapter`) and `sim/kepler_lerobot_eval.py` (ENG-A1 driver); reuse `KaggleDriver` (new kernel source beside `fitKernelSource`; widen `OUTPUT_FILE`/`takeFiles` to keep `eval_info.json`, `videos/*.mp4`, `audit/*.jsonl`), `quotaPreflight` from `remote/recipes.ts`, `readQuota`; test `tests/model-test-kaggle.test.ts` (kernel text snapshot + `StubDriver`).
**Produces:** `buildEvalKernel(req, pin) → string` (pip install pinned lerobot + the env extra; run `lerobot-eval` with `--seed`, `--eval.n_episodes`; write the artefact manifest; cap videos to failures + 3 successes); `launchModelTest(req) → ModelTestRun`; `pollModelTest(id)`; `collectModelTest(id) → folder` landing at `<project>/outputs/eval/<date>/<time>_kepler-<id>/`.
**Rules:** say estimated GPU minutes and remaining weekly quota before launch (reuse `src/main/quota`); refuse when quota is short; a failed job keeps its log and names the last lines.

### Task 1.4 — Local runner (Apple Silicon / Linux / any machine with torch ≥2.7)
**Files:** modify `src/shared/environment.ts` (add `LEROBOT_PACKAGES`, a second folder `lerobot-venv`); modify `src/main/env/index.ts` to build either env by name; create `src/main/model-test/local-eval.ts`; tests with a fake spawn.
**Rule:** on a machine where torch ≥2.7 cannot install (this Intel mac), the option is shown disabled with the sentence "This Mac can't run current LeRobot (needs PyTorch 2.7+); use Kaggle".

### Task 1.5 — The honest score
**Files:** create `src/main/model-test/score.ts`; test `tests/model-test-score.test.ts` on the Task 1.0 fixture.
**Produces:** `scoreRun(folder) → { successes; episodes; rate; interval: [lo, hi] (wilson 95%); perEpisode: {episode, seed, success, video|null}[]; sentence }`.
Built on `summariseEvalInfo` (fossil) + `stats.wilson`; no new reader.
**Paired:** `compareModelTests(a, b)` = a thin wrapper over `pairEvaluations` / `readTrial` (seed intersection, McNemar, Newcombe) that refuses unless both runs share benchmark, seeds and episode count, and returns `{ deltaPp; interval; p; discordant; sentence }`.
**Sequential:** `planStop(a, b)` calls `stats.sequence({ wins, losses, ties, budget })` so the UI can say "stop now: B is better" before the budget is spent; budget default 50 episodes. Runs go in batches of 10 so a stop can actually save GPU time.

### Task 1.6 — Simulator faults, separated (PushT first)
**Files:** create `sim/kepler_audit_wrapper.py` (a Gymnasium wrapper installed into the Kaggle job that logs, per step, block pose/velocity and contact flag to `audit/<episode>.jsonl`); create `src/main/model-test/sim-faults.ts` (reads the logs; flags **teleport** = block speed jump above a threshold with no agent contact, and **spawn-overlap** at reset); tests on synthetic logs.
**Produces:** score printed twice when faults exist: as scored, and with simulator-fault episodes removed — "31% (4 failures were the simulator, not the model)". Reuse the wording and grouping of `src/main/audit/physics.ts`.

### Task 1.7 — IPC, bridge and the agent tool
**Files:** create `src/main/ipc/model-test.ts` (channels `kepler:model-test:{search,inspect,check,start,status,cancel,score,compare}` mounted via the trusted registrar); add bridge methods in `src/shared/bridge.ts` + `src/preload/index.ts`; register agent tool `test_model({ model, benchmark, episodes? })` and a built-in skill `test-model`; tests for refusal on an untrusted sender and for the tool's argument validation.

### Task 1.8 — The screen
**Files:** create `src/renderer/src/stations/compare/ModelTestSheet.tsx` (pick model: pill search over Hub models with size + licence one line; benchmark auto-chosen from compat, others listed disabled with the reason on hover; episodes 10/50/100 with the interval width it buys from `sampleSize`; runner Kaggle/This Mac; Run), `ModelTestResult.tsx` (featured verdict card reused from Evaluate: rate, [interval], N; per-episode grid with failure videos first; "Compare with…" → paired card; "Sign"); hook in `EvaluateStation.tsx` header ("Test a model" pill on the right, as Visualise's Filter). The running test is a row in the sidebar Tasks with its stage. Antigravity values only (see `design/antigravity.css`).
**Capture scenes:** `model-test-sheet`, `model-test-result` (fixture-backed), `model-test-compare`.
**Tests:** sheet refuses an incompatible pick with the one-line reason; result renders the fixture's numbers exactly.

### Task 1.9 — Sign it
**Files:** modify `src/main/claim/*` to accept a `model-test` number kind (model id + revision + benchmark + seeds + episodes + lerobot pin + folder hashes); test that `bin/kepler-verify.mjs` verifies a claim built from the fixture and fails when one `eval_info.json` byte changes.

### Checkpoint M1
- [ ] On Kaggle: `lerobot/diffusion_pusht` on PushT, 50 episodes → score + interval in the app; failure videos play; one simulator-fault check ran.
- [ ] Two checkpoints compared on the same seeds → paired verdict; sequential stop shown.
- [ ] Claim signed and verified offline.
- [ ] From Home: "test lerobot/diffusion_pusht on pusht" runs the same flow through the agent.
- [ ] `pnpm gate` green; frames captured and reviewed; owner sees it.

---

## M2 — Fix my data (task list; detail when started)
0. Honesty first: wire Data's Audit to the real `auditDataset` findings (today `data-source.ts` returns `findings: []`); make Exclude write to the existing exclusions ledger (`src/main/exclusions`) and Save slice call `writeSlice`; make Visualise draw the **recorded** joints (not `scriptedPose`) with a joint/action plot under the video (uPlot, MIT).
1. Quality metrics over LeRobot v3 parquet (`src/main/data/quality/`): idle time, frozen joints, jerk/smoothness (SAL), spectral (PSD), timestamp gaps, frame/video count mismatch, action clipping, too-short episodes. Ranked worst-first; each row names the metric that put it there.
2. Data table: quality column + filter "worst first"; episode detail shows the metric over the timeline.
3. Trim idle ends / drop episodes → write a **new dataset version** via `src/main/lerobot/write.ts`; never edit in place.
4. Dataset diff (two versions or two datasets): episodes added/removed, distribution shift per feature.
5. "Import from Hugging Face" screen using the existing `hubSearch/hubInspect/hubFetch` (size said before download).

## M3 — Fine-tune on a few demos, then test
1. `lerobot-train` on Kaggle (ACT, Diffusion, SmolVLA fine-tune) using the unused `ACT_RECIPE`/`SMOLVLA_RECIPE`/`estimateTraining`/`classifyFailure`/`oomPolicy` in `remote/recipes.ts`; generalise `FitRunner.submit` (drop the hardcoded PushT/expert); checkpoints come back through `collectArtefact` → `openCheckpoint`; log parsing into Train's progress.
2. "Test this checkpoint" goes straight into M1 (same seeds as the base model → paired).
3. The Home loop's scripted demos are written as a LeRobot dataset so the sentence→demos→fine-tune→test path uses real policies.
4. The agent writes the train config as a reviewable diff and picks episodes/seed (Kepler's open item).

## M4 — Agent owns the loop
Plan mode; @model/@dataset/@episode/@run/@robot mentions; `AGENTS.md` + `.kepler/rules`; auto-compact; per-turn rewind; queue vs interrupt; Antigravity-style artifacts (plan, task list, results) the user can comment on.

## M5 — Settings and providers
Provider list with one key each: Anthropic, OpenAI-compatible, **OpenRouter**, **Gemini**, **NVIDIA NIM**, LM Studio/Ollama; model per task (agent / quick edit / judge); approvals (ask / auto for safe tools); queue mode; auto-compact; HF token; compute targets (Kaggle now; HF Jobs/Modal/SSH listed, paid ones disabled until approved). NIM's Cosmos/GR00T as *tools*, not chat models (confirm endpoints first).

## M6 — Simpler screens (owner's ask)
Top bar → project / page only; status bar hidden unless a job runs; Inspector closed by default (right-panel button); sidebar folds to Home, Data, Train, Evaluate, Code (Record under Data or shown when a robot connects; Project merges into Home); hashes and paths behind Details; drop per-row icons in `/` menu and the sparkle in Skills.

## M7 — Data without hardware
A keyboard/gamepad operator injected through `RecorderSessionOptions.operator` (replacing the `pushOperator` placeholder; renderer drives `rigAct`) so takes record as LeRobot v3 today on the PushT rig; then an SO-101 rig over `sim/physics.py`/`DeskSimulator` (step-by-step joint control exists, render does not); SO-101 twin calibration from a short recording (joint friction, sag, limits) when a real arm exists.

## M8 — Kepler as an MCP server
Expose `test_model`, `score`, `compare`, `audit`, `data_quality` over stdio/HTTP so Claude Code/Cursor can call Kepler.

## M9 — Enterprise basics without a server
Local profile (name, optional email, export/delete everything); signed `.kepler/org.json` (allowed models/providers, egress, telemetry, who may arm hardware) enforced by the existing egress gate and arm gate.

---

## Risks
| Risk | Impact | Mitigation |
| --- | --- | --- |
| Kaggle quota (≈30 h/week) and queue times | High | Estimate before launch; default 50 episodes; videos only for failures; sequential stop |
| LeRobot schema drift between versions | Med | Pin `LEROBOT_PIN`; fixture test from Task 1.0 fails loudly on drift |
| Large models (π0.5, GR00T) exceed a T4 | Med | Compat check refuses with size; list them as "needs a bigger GPU" |
| Simulator-fault check gives false positives | Med | Threshold tuned on Task 1.0 runs; show raw and filtered numbers, never only filtered |
| Intel mac cannot run local LeRobot | Known | Kaggle for real runs; fixtures for tests |

## Verification (end to end)
1. `pnpm gate` (typecheck, tokens, all tests incl. new fixture tests).
2. `npx electron-vite build && npx electron scripts/capture-surface.mjs docs/design/sota-frames/kepler/k31 model-test-sheet model-test-result model-test-compare` — look at every frame.
3. Real run: launch PushT/diffusion_pusht from the app on Kaggle; confirm the folder lands under `outputs/eval/…`, the score matches `eval_info.json`, videos play, and `node bin/kepler-verify.mjs <bundle>` prints `verdict ok`.

## Handoff prompt (paste into the fresh session)

```
You're taking over Kepler (/Users/alymaknojiya/Desktop/kepler-app), a desktop IDE for physical AI. I'm the owner. I read short answers only: 2-3 lines unless I ask for more, plain words, no flattery.

Read first, in this order:
1. The master plan: /Users/alymaknojiya/.claude/plans/snoopy-bouncing-fern-of-da49a2db-1598-4da4-bd11-a5136d5d1ec4.md
2. The research and gap audit it builds on: docs/K31-WHAT-IS-MISSING.md
3. Your memory index for this project, and docs/design/OVERNIGHT-K30.md for how the UI work was done.

Where we are: the UI is at Antigravity level (I'm happy with Home, chat and Settings). The core is not: Kepler's own training is a toy and it doesn't run real robot models yet. We decided the first "wow" is "Test any robot model": pick a Hugging Face model, get an honest, signed score. LeRobot is the engine; Kepler adds honesty, proof and the agent. My customers: Anduril, SpaceX, Tesla, AMI Labs, World Labs, Figure, 1X, YC robotics startups, solo builders, the Hugging Face community.

Do this:
1. Plan "Step 0": copy the plan into the repo and commit it with docs/K31-WHAT-IS-MISSING.md.
2. Run /plan-ceo-review, then /plan-eng-review, then /plan-design-review, then /plan-devex-review on the plan (full depth for M1). Ask me only what truly changes the build, one short question at a time.
3. Then build M1 task by task, starting with Task 1.0 (the Kaggle probe). Tell me the GPU hours before any Kaggle job.

Rules: prefix commands with export PATH=$HOME/.nvm/versions/node/v24.15.0/bin:$PATH. pnpm gate before every commit, never weaken tests. Commit trailer: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>. Push only with git push origin HEAD:backup/main. No money spent without my yes (free Kaggle is fine). This Intel Mac can't install PyTorch 2.7+, so real LeRobot runs go to Kaggle. One line on screen, full sentence on hover; no generic icons. Never record secrets.

Stop and show me at the M1 checkpoint.
```

---

## K31 plan reviews (4 Dec 2026)

### CEO review — mode HOLD SCOPE (scope chosen by the owner on 4 Dec; M1 at implementation depth, M2–M9 strategy)

**Decisions**
| ID | Decision | Answer |
| --- | --- | --- |
| CEO-D1 | M1 headline = `lerobot/smolvla_libero` on LIBERO; PushT/diffusion stays the cheap smoke test | Owner, 4 Dec: "Add SmolVLA on LIBERO" |
| CEO-S1 | Kaggle runner never carries the HF token; gated/private models refused on Kaggle in M1 | Security fix applied under the owner's "never record secrets" rule |

**Findings (evidence)**
- **Landscape.** LeRobot 0.7.0's own `lerobot-eval` now logs "Success rate x% (n/N episodes, 95% Wilson interval …)" (`lerobot_eval.py:905–916`). An interval alone is no longer Kepler's edge. What LeRobot still lacks, and what M1 must lead with: same-seed paired comparison, sequential stop, simulator-fault separation, signed proof, and the agent running it. → handed to the design review (what the result screen leads with).
- **Schema drift already happened.** 0.7.0 writes `per_task/per_group/overall`, not `per_episode`, and drops per-episode seeds. Kepler's reader and pairing (seed intersection) would read nothing. Reuse map corrected above; the eng review owns the fix.
- **Python.** LeRobot 0.7.0 requires Python ≥3.12 (`Requires-Python: >=3.12`); `src/shared/environment.ts` allows 3.10–3.13. Kaggle's image version is unknown until the probe.
- **Kaggle quota.** Kepler's attempt book recorded 30.3 of 30 h used on 1 Dec ("0 remaining until 5 December", commit `2a5d083da`). Task 1.0 may have to wait for the reset; build 1.1–1.3 against the 0.7.0 source meanwhile, then run the probe.
- **Kaggle path is proven.** `KaggleDriver` pushes private kernels on a T4 (`machineShape: NvidiaTeslaT4`, `isPrivate` default true, internet on) and earlier rounds ran on it.

**Architecture (M1)**
```
 Evaluate / Home agent ──► ipc/model-test ──► model-test/compat ──► hub/client (models API, anon)
                                   │
                                   ├──► model-test/kaggle-eval ──► remote/kaggle KaggleDriver ──► Kaggle T4
                                   │        (kernel = pip lerobot==PIN + kepler driver around lerobot-eval)
                                   │                         │ eval_info.json, videos, audit/*.jsonl, seeds
                                   │◄──── remote/collect ◄───┘ lands in <project>/outputs/eval/<date>/<time>_kepler-<id>/
                                   ├──► model-test/score  ──► fossil/read (extended for 0.7) + stats (wilson, pairing, sequence)
                                   ├──► model-test/sim-faults (audit logs)
                                   └──► claim/* + attestation ──► bin/kepler-verify.mjs
 state: <userData>/model-tests.json  (checking → queued → running → collecting → done | refused | failed)
```

**Error & rescue map (capability level; eng review makes it method level)**
| Where | What fails | User sees |
| --- | --- | --- |
| compat | model gated/private on Kaggle | refused, one line (CEO-S1) |
| compat | model built on another LeRobot version (config keys) | refused naming both versions |
| kaggle-eval | quota short | refused before push, hours left named |
| kernel | Python <3.12 on image | kernel makes a 3.12 venv; if that fails, run failed with the log's last lines |
| kernel | LIBERO cannot render (no EGL) | run failed naming EGL; PushT still usable |
| kernel | OOM / killed / 12 h limit | failed, partial episodes never scored |
| collect | eval_info schema unknown | refused to score, names the missing keys (no silent zero) |
| app | closed mid-run | resumes polling from `model-tests.json` |
| UI | Run clicked twice | one kernel per request (idempotent id) — **added by this review** |

**Security.** New surface: Hub model metadata (untrusted JSON → validated), kernel text (model id and benchmark are interpolated → must be validated against `^[\w.-]+/[\w.-]+$` and the catalogue, never free text), downloaded artefacts (treated as data; videos served from the project folder only). Token never leaves (CEO-S1).

**Edge cases added:** double Run (idempotent), second test while one runs (queued, not parallel, quota is shared), model deleted from the Hub between check and run (failed with the Hub's answer), LIBERO videos (0.7 renders 10 per task → up to 100 for one suite; the driver caps them).

**Long term.** Pin `LEROBOT_PIN = 0.7.0`; the Task 1.0 fixture is the drift alarm. Reversibility 4/5 (new module, no migration). Deferred idea (not in scope): a public page of signed scores per Hub model (a leaderboard) — strong for the Hugging Face community, after M1.

### Eng review — M1 at implementation depth

**Decisions**
| ID | Decision | Answer |
| --- | --- | --- |
| ENG-D2 | Comparison runs both models in **one** Kaggle job, 10 episodes per model per round, and the job stops itself when the sequential rule decides (saves GPU hours). The rule is ported to Python (`sim/kepler_seq.py`, ~80 lines) and a test checks it against `stats.sequence` (Rust `sidecar/src/seq.rs`) on the same win/loss streams, so the two can never disagree silently. | Owner, 4 Dec: "Stop inside the job" |
| ENG-A1 | Kepler runs LeRobot through its own driver `sim/kepler_lerobot_eval.py` (imports `lerobot==0.7.0`, calls `eval_main`), not the bare CLI. The driver adds exactly what 0.7.0 drops: per-episode `{task_group, task_id, episode, seed, success, sum_reward, video}` rows in `kepler_episodes.json`, the video cap, the sim-audit wrapper (Task 1.6) and the in-job stop (ENG-D2). LeRobot's own `eval_info.json` is kept untouched beside it, so a reader can always check Kepler against LeRobot. | Engineering call (smallest way to get seeds without forking LeRobot) |
| ENG-A2 | Seeds are not unique across LIBERO tasks (every task starts at `--seed`). The episode key is `(task_group, task_id, seed)`; pairing keys on it, and the task is the cluster for `clusterWilson` (LIBERO's 10 tasks are the natural clusters). | Engineering call |
| ENG-A3 | Do not force `ComputeAdapter` (its `submit(target, {command})` takes a shell line; a Kaggle job is kernel text). Implement `EvaluatorAdapter` over `compareModelTests` only. Plan text for Task 1.3 amended accordingly. | Engineering call (no premature abstraction) |
| ENG-A4 | `LEROBOT_PIN = '0.7.0'` and `LEROBOT_PYTHON_MIN = '3.12'` live in `src/shared/model-test.ts`; the kernel refuses to run any other version it finds installed. | Engineering call |

**Code paths and how each fails (method level)**
| Method | Fails when | Handling | Test |
| --- | --- | --- | --- |
| `hub/client.inspectModel` | 401/403 (gated), 404, network down, `config.json` missing or not LeRobot | gated → refused (CEO-S1); 404 → "No model called X on the Hub"; offline → "Can't reach huggingface.co"; not LeRobot → "This isn't a LeRobot policy (no `type` in config.json)" | recorded fixtures per case |
| `compat.checkCompat` | camera names/state dim/action dim differ; size > T4 budget; `lerobot_version`-style keys unknown | one sentence naming the first mismatch | 4 fixture configs + synthetic |
| `kaggle-eval.buildEvalKernel` | model id or benchmark not in the allowed shape | throws before any network (ids matched against `^[A-Za-z0-9][\w.-]*/[\w.-]+$`, benchmark against the catalogue; values passed as JSON, never spliced into Python) | snapshot + injection test |
| `kaggle-eval.launchModelTest` | quota short; push 4xx/5xx; duplicate request | refused naming hours left; Kaggle's status + first 300 chars (existing redaction); same request id returns the existing run | `StubDriver` |
| `kaggle-eval.pollModelTest` | job error/cancel; app closed; Kaggle unreachable | failed with last 20 log lines; resume from `model-tests.json` on launch; keep last state, retry with backoff, say "Kaggle unreachable since 12:04" | fake clock |
| `collectModelTest` | missing `eval_info.json`/`kepler_episodes.json`; hash mismatch vs manifest | failed, names the missing file; partial runs never scored | collect fixtures |
| `score.scoreRun` | schema unknown; `kepler_episodes` and `eval_info` disagree on success count | refuses, names both counts (honesty check) | fixture + tampered fixture |
| `score.compareModelTests` | different benchmark/seeds/episodes/LeRobot pin | refuses naming the difference | 4 refusals |
| `sim-faults` | no audit logs (older run or LIBERO) | says "Simulator check not run for this benchmark", never "0 faults" | synthetic logs |
| `claim` model-test kind | folder file changed after signing | verify fails naming the file | one-byte flip test |

**State machine (`ModelTestRun.state`)**
```
checking ──ok──► queued ──pushed──► running ──job complete──► collecting ──files ok──► done
   │                │                  │                          │
   └─refused        └─push failed      └─job error/cancel         └─missing/corrupt files
      (terminal)       → failed           → failed (log tail)        → failed
cancel allowed from queued/running (Kaggle has no kernel delete via API: Kepler stops polling and marks cancelled, and says the job may still use quota until Kaggle ends it).
No transition out of done/refused/failed; a retry is a new run id.
```

**Tests added to M1 (beyond each task's own list)**
- Python driver: `tests/python/test_kepler_driver.py` run in CI-less mode against a fake `lerobot` module (this Mac can't import real LeRobot), checking the episode rows, key uniqueness, the video cap and the stop.
- `tests/model-test-seq-agreement.test.ts`: Python port vs Rust on 200 random streams, identical stop points.
- Fixture from Task 1.0 is the schema-drift alarm: if LeRobot's keys move, `scoreRun` refuses and the test fails.

**Performance.** Kernel time is pip install (~3–6 min, measured in Task 1.0) + episodes. Videos: cap at failures + 3 successes per model (LIBERO otherwise renders 10 per task, up to 100). Artefact size budget 200 MB per run; above it, videos dropped first and said.

**Not in scope (M1):** HF token on Kaggle (CEO-S1), parallel Kaggle jobs, non-binary metrics, real-robot evaluation.

### Design review — Task 1.8 (rated 6/10 before, 9/10 after)

Mockups skipped: the gstack designer calls a paid image API (owner's no-money rule), and the owner's confirmed method is reference values from Antigravity, not generated pictures. All choices below follow DESIGN.md (owner-approved), so none needed a new question.

**Hierarchy (what the person sees first, second, third)**
1. *Single test:* the rate as the headline number, its 95% interval beside it in the secondary ink (`62% · 48–74`), N under it; one sentence under that ("SmolVLA on LIBERO Spatial, 50 episodes, seeds 1000–1049"). If simulator faults were found, a second line: "31% without 4 simulator faults" with the full explanation on hover. Never only the filtered number.
2. *Comparison:* the **verdict** is the headline (CEO finding: an interval is table stakes, the paired verdict is Kepler's edge): "B is better by 12 points" / "No clear difference yet" / "Stopped at 30 episodes: B is better", the paired interval and McNemar p in one facts row, discordant pairs under it.
3. Then the episodes, failures first; then actions (Compare with…, Sign) in the header row on the right.

**Screens and states** (one 896 px column, Evaluate's page template, featured verdict card reused from `EvaluateStation.tsx`)
| Surface | Empty | Checking | Running | Done | Refused | Failed | Partial |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Picker (floating panel from a "Test a model" pill in Evaluate's header row, as Visualise's Filter) | search box focused, the three most-downloaded LeRobot models as rows (real Hub data, no placeholders) | row shows a quiet spinner dot | — | — | the pick stays, one line in the danger ink with the reason, full sentence on hover; Run disabled | — | — |
| Result page | Evaluate's existing left-aligned empty state gains one action "Test a model" | stage line under the title: "Checking the model" | stage line "Running on Kaggle · 12 of 50 episodes · about 14 min left" (episodes only when the driver reports them; otherwise "Running on Kaggle · started 12:04"); sidebar Tasks row with the same stage | as hierarchy above | the one-line reason as the headline, hover for the sentence | headline "The run failed", the last log lines folded under Details | stopped early (ENG-D2): headline says so and how many episodes it saved |

**Picker rows:** model id (14/20), then one secondary line "SmolVLA · 0.9 GB · Apache-2.0 · 64k downloads". Benchmarks as text rows: compatible ones enabled; incompatible ones disabled with the one-line reason on hover. Episodes as a 10 / 50 / 100 switch with the interval width each buys from `sampleSize` ("±14 points"). Runner as a Kaggle | This Mac switch; This Mac disabled here with the exact sentence on hover. Before Run, one line: "About 40 GPU minutes of your 30 h week (21 h left)". No icons on rows.

**Episodes:** a grid of 160×120 video tiles, failures first, each with a dot (success/fail/simulator fault) and "Task 3 · seed 1004" on hover; for LIBERO a per-task row above the grid ("Task 3: 2 of 5"), since tasks are the clusters (ENG-A2). Tiles without a video show the outcome dot only, never a fake frame. Video plays inline on click; ←/→ moves between failures.

**Signing:** Sign in the header row; while signing the pill shows "Signing"; done shows "Signed · verify" with the verifier command copyable under Details. Hashes only under Details.

**Accessibility:** every switch and row reachable by keyboard (Tab, arrows in the grid, Enter plays), focus ring from `kit.css`, dots carry text for screen readers ("failed"), contrast from tokens in both themes.

**Capture scenes (Task 1.8):** `model-test-sheet`, `model-test-running`, `model-test-result` (fixture), `model-test-compare`, `model-test-refused`, light theme for the result.

### DevEx review — mode DX POLISH (the "developer" is a robotics builder testing a Hub model)

Persona (from the owner's customer list, not re-asked): a robotics engineer or solo builder who already uses LeRobot, wants a number they can trust and show, and will not read docs. Tolerance: a few minutes before they see something real.

**Decision**
| ID | Decision | Answer |
| --- | --- | --- |
| DX-D3 | Ship one **real** example result from the Task 1.0 probe (SmolVLA on LIBERO), labelled "Example", signed, verifiable offline; it opens in Evaluate on first visit while the user's own test runs. Videos ≤5 MB. Not a placeholder: it is a recorded run with its claim, and the label says whose run it is and when. | Owner, 4 Dec: "Ship the real example" |

**Journey (time to first useful result)**
| Stage | Today (planned) | After this review |
| --- | --- | --- |
| Discover | "Test a model" pill in Evaluate; "test X on Y" in Home | same, plus the Example result on Evaluate's first open (DX-D3) |
| Set up | Kaggle key needed; plan silent on it | the picker's Kaggle row checks `~/.kaggle/kaggle.json` / the keychain first and, if missing, says "Add your Kaggle key" with the one-step link to Settings › Compute; phone verification (internet on kernels) named in the refusal sentence when Kaggle answers 403 |
| First result | 15–40 min after Run, no sense of progress | estimate before Run (minutes + quota left), stage line while running, the Example to read meanwhile |
| Debug | failed run = "failed" | every refusal/failure = what happened + why + the fix, one line on screen, full sentence on hover, last log lines under Details |
| Escape hatch | none | "Copy command" under Details gives the exact `lerobot-eval` line (pinned version, seed, episodes) so anyone can reproduce without Kepler; the signed claim names the same values |
| Upgrade | LeRobot pin silent | the result names its LeRobot version; a future pin bump refuses to pair runs across versions (failure mode 4) |

**Docs:** `docs/model-test.md` (one page: what it runs, what the numbers mean, how to verify a claim, how to reproduce by hand). Linked from the picker's hover, not shown on screen.

**Mode:** DX POLISH (no new scope beyond DX-D3).

### Outside voice (Codex, read-only) — 8 findings, all accepted

| # | Finding | Disposition |
| --- | --- | --- |
| O1 | Bare `lerobot` cannot run either probe; extras are needed | Kernel installs `lerobot[evaluation,diffusion,pusht]` / `lerobot[evaluation,smolvla,libero]==0.7.0` and records the resolved lock (`pip freeze`) |
| O2 | The driver cannot add per-episode rows or stop early by calling `eval_main` (returns `None`, runs everything) | **ENG-A1 amended:** the driver repeats `eval_main`'s setup (pinned to 0.7.0) and calls the lower-level `eval_policy` per task, in rounds, which returns `per_episode` with seeds; it is tested against the real wheel on Kaggle, not only a fake module |
| O3 | Shape checks do not prove action semantics | **Owner D4 (4 Dec): run it, label it Unverified.** Only pairs on Kepler's verified list (probe-proven, pinned by Hub commit) are "Verified"; others run with "Unverified setup: action format not checked" and cannot be signed |
| O4 | Existing pairing keys by seed alone; fossil rollouts have no task column | Model tests pair from their own episode rows keyed `(task_group, task_id, seed)`, not the fossil index; test asserts 10 tasks × N rows survive |
| O5 | Plain Wilson is miscalibrated for a 10-task suite | Headline interval for multi-task suites is task-clustered (`clusterWilson`, tasks as clusters), per-task rows shown; single-task suites keep Wilson |
| O6 | `newcombe` is an unpaired interval, used on paired outcomes (pre-existing in `pairing/index.ts:212`) | Paired delta uses a paired interval (Tango score interval for matched pairs, added to the Rust sidecar with tests), McNemar kept for the test; Evaluate's existing verdict gets the same fix |
| O7 | Kepler only knows its own recorded quota | Wording "about 21 h left by Kepler's count"; Kaggle's own refusal is authoritative and shown verbatim |
| O8 | "Signed" must not overstate | The claim signs a run receipt: Hub commit + file digests, driver hash, package lock, Kaggle runtime (image, GPU, driver), exact command, seed/task manifest, all artefact hashes; labelled "proves these files and this record were not changed", not "proves Kaggle ran it" |

---

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
| --- | --- | --- | --- | --- | --- |
| CEO (`/plan-ceo-review`) | owner request | strategy + scope | 1 | DONE | 1 decision (CEO-D1 LIBERO headline), 1 security fix (CEO-S1), schema drift, Python 3.12, quota timing |
| Eng (`/plan-eng-review`) | owner request | architecture, failure modes, tests | 1 | DONE | 1 decision (ENG-D2 in-job stop), 4 engineering calls (driver, task+seed key, no ComputeAdapter, pins) |
| Design (`/plan-design-review`) | owner request | Task 1.8 screens | 1 | DONE | hierarchy, all states, picker rows, episodes grid, signing, a11y; mockups skipped (paid API) |
| DevEx (`/plan-devex-review`) | owner request | first-run journey | 1 | DONE | 1 decision (DX-D3 real example), Kaggle setup, errors, escape hatch, docs |

VERDICT: M1 is ready to build. Task 1.0 (the Kaggle probe) waits only on the owner's go for about 1.5 free GPU hours and on Kaggle's weekly quota.

OUTSIDE COVERAGE / CROSS-MODEL: Codex (read-only) completed; 8 findings, all accepted (O1–O8), one decided by the owner (D4).

NO UNRESOLVED DECISIONS
