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
**Files:** create `src/main/model-test/kaggle-eval.ts` implementing `EvaluatorAdapter` and `ComputeAdapter` from `src/shared/adapters/types.ts` (first real implementations); reuse `KaggleDriver` (new kernel source beside `fitKernelSource`; widen `OUTPUT_FILE`/`takeFiles` to keep `eval_info.json`, `videos/*.mp4`, `audit/*.jsonl`), `quotaPreflight` from `remote/recipes.ts`, `readQuota`; test `tests/model-test-kaggle.test.ts` (kernel text snapshot + `StubDriver`).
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
