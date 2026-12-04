# What is missing from Kepler (K31 audit, 4 Dec 2026)

Read-only audit: the code at `4e94d0657`, Kepler's own research and status files, the 24 final frames
(`docs/design/sota-frames/kepler/r20`), Antigravity's live window, Reddit and X (via agent-reach), and
2025–2026 papers. Nothing was built for this audit.

Labels used below: **[fact]** = checked in the code or a source today. **[my read]** = judgement.

---

## 1. The verdict

The owner rates Kepler 8 to 8.5. Agreed, and the remaining points are mostly not visual.

| Layer | Score [my read] | Why |
| --- | --- | --- |
| Home, composer, chat | 9 | Matches Antigravity's values, read from its live window. |
| Settings | 8.5 | Clean, but basic options are missing (section 6). |
| Other pages (look) | 7.5 | Too much on screen. See section 5. |
| Evaluation maths | 8 | Seals, paired tests (McNemar, Newcombe), Wilson intervals, signed claims. Stronger than any tool found. |
| Data | 6 | Identity, splits and 3 checks exist. No ranked quality metrics, no editing, no Hub import screen. |
| **Training** | **3** | **The core gap.** See section 2. |
| Recording and hardware | 3 | Only the simulated rig works. No teleoperation, no calibration, no real arm driver. |
| Simulation | 6 | MuJoCo with a physics audit. Only four models and one cup scene. |
| Deploy | 4 | Mock controller with an envelope and a watchdog. No ONNX on a robot, no ROS 2. |
| Agent depth | 6.5 | About 30 tools, MCP client, skills. Missing: plan mode, @-mentions, rules files, rewind, auto-compact. It cannot compose the loop itself (Kepler's own docs say so). |
| Accounts, teams, enterprise | 1 | None. |
| Platforms | 3 | macOS only, unsigned. Most robotics developers are on Ubuntu. |

---

## 2. The core problem: Kepler does not train real robot policies yet

**[fact]** `sim/train.py` fits a two-layer network: Linear, ReLU, Linear. The plan calls it 1,290
parameters. It learns from joint states on Kepler's own scripted cup task, and it has no cameras and no
language. `src/main/trial/index.ts` says in its own words that the `lerobot-eval` harness "is not in
this build". `src/main/adoption` only *recognises* `lerobot-train`, `lerobot-record` and
`lerobot-eval` in a user's shell history. Kepler does not run them.

Meanwhile the field moved:

- **LeRobot v0.6 (July 2026)** already ships:
  - `lerobot-eval` over six or more simulation benchmarks (LIBERO-plus, RoboTwin 2.0, RoboCasa365)
  - reward models
  - `lerobot-rollout` with DAgger-style human corrections
  - cloud training on HF Jobs
  - language annotation (`lerobot-annotate`)
  - depth cameras
- **LeRobot v0.7 (Nov 2026)** adds remote policy inference, and more world-action models and VLAs.
- **The policies people train today** are ACT, Diffusion Policy, SmolVLA, π0.5 and GR00T N1.7.

**What this means [my read]:** Kepler's value is the layer *around* training. That means honest
evaluation, physics audits, data quality and signed proof. Kepler should not compete with LeRobot.
It should **drive** LeRobot. Today it does neither:

- It does not run LeRobot policies.
- It does not read LeRobot's training logs or checkpoints.
- It cannot evaluate a LeRobot checkpoint on LIBERO or Meta-World.

Until it does, the sealed A/B, the Wilson intervals and the signed claims apply only to a toy policy.

**Buildable now, without a robot and without a paid GPU:**

1. **Run `lerobot-train` as the fit engine.** ACT and Diffusion on CPU for small sim datasets.
   SmolVLA and π0.5 on Kaggle's free GPU, which Kepler already drives. Parse its logs and checkpoints
   into Kepler's run records.
2. **Run `lerobot-eval` as the evaluation engine.** Wrap it in Kepler's seal, pairing, statistics and
   claim. LIBERO and Meta-World run on MuJoCo on a CPU.
3. **Read and run any Hub checkpoint.** This is Kepler's "evaluate a policy you did not train" path,
   and the one that will be used most.
4. **Let the agent compose the loop.** It should choose mode, episodes, seed and recipe, and write the
   config as a reviewable diff. Kepler's own docs list this as open.

---

## 3. What the community says (Reddit and X, 2025–2026)

Reddit search returned post bodies. Full threads with comments are blocked without a login, so the
comments are partial. X search worked.

1. **Evaluation is the pain.**
   - "Anything below 50 rollouts, and its hard to trust the numbers, and above its so hard to test all
     the checkpoints." (r/robotics "Evals for robotics", Aug 2026)
   - The fix people use: run a cheap proxy, then take the top 5 checkpoints to the real robot.
   - People are looking at RoboColiseum and SIMPLER as filters before hardware.
   - On X, RoboColosseum released **26,472 real-world evaluation trials, failures included**.
   - **Gap:** Kepler has no checkpoint triage and no sequential early-stop.
2. **Bad demonstrations waste days.** Everyone is building one small tool for this:
   - lerobot-doctor (10 checks)
   - Calibra
   - a FiftyOne plugin that "ranks episodes worst-first"
   - an episode-level dataset diff CLI
   - a LeRobot editor for trimming idle time
   - **Gap:** Kepler has the Data page these tools lack, but not their checks or the edit-and-save step.
3. **VLAs do not run on a laptop.** π0.5 on an M1 Pro "maxed out my computer memory and ultimately
   forced it to restart". SmolVLA runs but does nothing until it is fine-tuned.
   **Gap:** Kepler needs remote inference and remote fits as a first-class path, not only Kaggle.
4. **Hardware chores:**
   - servo calibration
   - eye-to-hand camera calibration
   - USB bandwidth for several cameras
   - a "dead elbow servo, diagnosed by feel"

   Kepler's nine rig checks are the right idea. They need a real LeRobot bus driver and a calibration
   flow.
5. **Real-to-sim is wanted.**
   - "the validation loss is not to be trusted… instead of sim2real, I'm trying real2sim to evaluate
     trained policies faster. I ported our setup to MuJoCo" (X, 2 Dec 2026).
   - "codex built a calibrated digital twin of my actual SO-101 arm in MuJoCo" (X, Aug 2026).
   - Kepler already has an SO-101 desk sim. A calibrate-the-twin flow is the missing step.
6. **"Every embodied AI project rebuilds the same loop"** (SimRig, Aug 2026): env, task, smoke test,
   train, evaluate, preview. That is Kepler's pitch. Small tools are appearing for each piece.
7. **Direct competitors seen on X:**
   - **Kite ML:** "the evaluation layer for physical AI… digital twin… from a single huggingface
     dataset. All from your IDE."
   - **Voxel51:** plain-English search over MCAP and LeRobot data. This is Enterprise-only at Voxel51.
   - **EmbodiVerse:** 143 embodiments, 1,000 tasks, including "missing URDFs and broken sensors".
   - **"Robotics Agent Skills":** skills for coding agents.
8. **Coding agents are already doing Kepler's job:**
   - **"Agentic Data Curation"** (UC Berkeley and NVIDIA, X, 3 Dec 2026): Claude Opus 5.5 "trains the
     policy, studies its failures and rewrites the script that makes the demonstrations". Another
     researcher reports an agent training a policy "from scratch to a 99% success rate overnight".
   - **Cléo** (X, 1 Dec 2026) is a "robot-dev agent" for "frontier agents controlling the entire
     stack".
   - This is exactly Kepler's loop. **Kepler's agent needs to own that loop now**, or these will.
9. **Few-shot fine-tuning is the real workflow.** GR00T 2 (CoRL 2026, as reported on X): 40% with
   zero demos, 95% after 5 demos and a 30-minute fine-tune on one RTX 5090. RoboColosseum: 93% of
   25,000 real runs did not fully complete the task. The market is "fine-tune a foundation policy on
   a few demos, then prove it works", not "train from scratch".
10. **World models are the new simulator, and the new gap.** "the world model is your simulator now,
   and its mistakes are the new gap" (X, Nov 2026). Kepler's physics audit is
   a natural fit for auditing world-model rollouts too.

---

## 4. What the papers say

- **Sequential evaluation** saves most of the robot time.
  - N-SCORE (RSS 2026): up to 70% fewer trials than batch testing, with no loss of rigour, and it
    handles non-binary metrics.
  - AnyRank: anytime ranking of policies.
  - Active factor-based evaluation: saves 20–40 trials per 100.
  - **Kepler's evaluator is batch-only and binary-only.**
- **Data curation is solved cheaply.**
  - RINSE: smoothness metrics give +16% success with one sixth of the data (RoboMimic).
  - PSD: a spectral quality score that needs no training.
  - FAKTUAL: a diversity subset that needs no model.
  - DemInf: mutual information.
  - All of these are CPU signal maths Kepler can run locally.
- **Verifiers.** "No Free Checker" surveys about 150 verifiers and finds credibility falls as
  availability rises. It proposes nine metrics that make verifier claims comparable.
  - Kepler's signed, auditable claims answer this directly.
  - Kepler should report those nine metrics for its own audits.
- **World models as evaluators:** WorldEval, GigaWorld-1, Cosmos-Surg, and NVIDIA's Cosmos 3 and
  Cosmos Policy. These are early and fragile (a 2026 audit questions their integrity), which is a
  Kepler-shaped job.
- **Failure data:** "Beyond Successful Robot Demonstrations" (Oct 2026) models failure dynamics. This
  supports the moat. Kepler's per-run audit labels are still not aggregated into one dataset
  (Kepler's own docs say so).

---

## 5. Page by page against Antigravity, and what to remove

Antigravity's whole frame is:
- two nav items
- a project list
- the conversation
- one composer
- a right panel that stays closed until opened

Kepler adds a lot on top.

| Element | Today | Recommendation [my read] |
| --- | --- | --- |
| Top bar | `demo / so101 / Local · MuJoCo 3.4.0 │ Take Fit │ #2/1 · 20 rollouts · diffusion…` | Show project / page only. The robot and simulator already appear as pills in the composer. Move the Take/Fit tempo switch into Replay. Show the run chip only while a run is open. |
| Status bar | Timeline, Jobs, Diagnostics, Logs, branch, MuJoCo version, Local, jobs, fps, "Simulation only" | Hide it by default (Antigravity has none). Show a slim bar only while a job runs. Move fps and the MuJoCo version to Settings › About. |
| Inspector (right) | Station, Tempo, Object, Position, Length, Cameras, Iteration, version | Closed by default. Open from a right-panel button, as Antigravity does. "Station: Data" is debug information. |
| Sidebar | 8 Workbench items, Recent runs, Getting started | Fold to 5: **Home, Data** (Data, Visualise and Replay as tabs), **Train** (Fit and Deploy), **Evaluate, Code**. Record appears under Data, or on its own once a robot connects. Project merges into Home's project view. |
| Replay | Lists of `blake3-…` hashes on the page | Hide hashes behind "Details". Show the episode, its outcome and its video. |
| Project | Paths beside every finding (`robot.urdf / *.xml`, `meta/info.json`) | Show the path on hover only. |
| Deploy | Six-step boxed list | Fine for an expert. Collapse steps that are done. |
| Skills (Settings) | The same sparkle icon on every skill | Drop the icon, or give each skill a monogram tile. |
| `/` menu | Sparkle icon per row | **No icons**, as the owner asked. Show `/id` and the description only. |
| Data inspector | "4 keys not recorded · Protocol card72f7" | Move under Details. |

---

## 6. Settings that should exist (Cursor and Antigravity have them)

- **Models:**
  - a list of providers, each with its own key
  - OpenRouter, which is one OpenAI-compatible endpoint, so cheap to add
  - Google Gemini
  - NVIDIA NIM (exists, but language models only)
  - LM Studio
  - a model per task: agent, quick edits, judge
- **NVIDIA NIM for physical AI:** Cosmos (world models) is in NVIDIA's API catalog in preview. GR00T
  is open weights. Kepler should offer them as *tools*, for example "imagine this scene" or "evaluate
  in a world model", not as chat models. Exact NIM endpoint details were not confirmed today.
- **Agent:**
  - queue mode (queue or interrupt)
  - auto-compact long conversations (Kepler has nothing for this today)
  - approval mode (ask every time / auto for safe tools)
  - AGENTS.md and `.kepler/rules`
  - web search on/off
  - a default skill set
- **Data:**
  - Hugging Face account and token
  - default dataset folder
  - "Import from the Hub" — the backend exists (`hubSearch`, `hubInspect`, `hubFetch`) but no screen
    uses it, and the agent has `search_datasets` and `fetch_dataset`
- **Compute:** Kaggle (exists), HF Jobs, Modal, RunPod and Lambda, SSH to your own GPU box, and a
  remote inference server.
- **General:** keybindings editor, import and export settings, reset.
- **Account** (see section 7).

---

## 7. Accounts, organisations, enterprise

How Cursor splits it, from Cursor's docs and forum:

| Tier | What it adds |
| --- | --- |
| Pro | individual; privacy mode is the user's choice |
| Teams (~$40/user/mo) | org-wide privacy mode, SSO (SAML/OIDC), admin dashboard, usage analytics, RBAC, central billing |
| Enterprise | SCIM provisioning, MDM device policies, audit logs, pooled usage, invoicing |

Cursor's official comparison table truncated the audit-log row, so treat that one as unconfirmed.

**What physical-AI enterprises need on top [my read]:**
- on-prem or air-gapped operation (sensor data is terabytes and is IP)
- data that never leaves the machine (Kepler's egress gate already does this)
- a shared, sealed eval suite per team
- role-based approval before anything touches hardware (Kepler's arm gate is the seed)
- an audit trail (Kepler's signed claims fit)
- safety documentation: ISO 10218 for industrial arms, ISO 13482 for service robots
- lab hardware scheduling

**Path that fits a $0 budget:**
1. **Local profile now:** name (done), optional email, export and delete everything. "Delete account"
   on a local-first app means wiping the profile and keys.
2. **Org policy file:** a signed `.kepler/org.json` that sets allowed models, egress, telemetry, and
   who may arm hardware. This is enterprise control with no server, and it is honest for a beta.
3. **Cloud later:** sign-in, orgs, org ID, seats, SSO, SCIM. This needs a backend. Supabase's free
   tier could carry auth and orgs; the owner has an account. Build it when a real team asks.

---

## 8. Platform

- **[fact]** `scripts/package.mjs` builds a macOS dmg only and refuses on any other system. The dmg is
  unsigned.
- ROS, CUDA and Jetson users are overwhelmingly on Ubuntu [my read, consistent with every simulator
  thread above]. A Linux AppImage or deb is needed before any serious robotics user can try Kepler.
- Kepler is not an MCP server yet. The Dec 2 gap audit called this the differentiator: other agents
  (Claude Code, Cursor) would call Kepler's physics checks and evaluations. Rerun and Foxglove both
  ship one.

---

## 9. Order of work (each item buildable with a laptop, free Kaggle and no robot)

1. **LeRobot as the engine:** `lerobot-train` and `lerobot-eval` behind Kepler's seal, pairing, audit
   and claim. Any Hub checkpoint can be evaluated. *(Core; largest gap.)*
2. **Data quality:**
   - ranked episode metrics: smoothness, PSD, idle time, frozen joints, sync gaps
   - trim and drop, writing a new LeRobot v3 version
   - dataset diff
   - a screen to import from the Hub
3. **Evaluation:**
   - sequential early stop (N-SCORE-style)
   - checkpoint triage: cheap sim proxy first, then the top k
   - non-binary metrics
   - import RoboColosseum's real trials as a reference
4. **Agent:**
   - plan mode
   - @robot, @episode, @run
   - AGENTS.md and rules
   - auto-compact
   - rewind
   - the agent composes the loop and writes configs as diffs
5. **Simplify the frame:** section 5.
6. **Settings:** section 6 (OpenRouter, provider list, queue mode, compact, approvals).
7. **Real-to-sim:** an SO-101 twin calibration flow (fit joint friction, sag and limits from a short
   recording). Teleoperation in the simulator with keyboard or gamepad, so data can be recorded today.
8. **Kepler as an MCP server.**
9. **Linux build.** Signing (Apple Developer, $99) when there is money.
10. **Org policy file**, then cloud accounts.
11. **Aggregate the audit labels across runs** into the failure dataset (the moat).

Waits for hardware or money: the real arm driver, the camera bus, ROS 2 deploy, Isaac/Genesis
backends (MCP servers exist for both), and GPU world models.

---

## Sources

Community: [Evals for robotics](https://www.reddit.com/r/robotics/comments/1vfyf2n/evals_for_robotics/), [checkpoint filtering](https://www.reddit.com/r/robotics/), [VLAs on SO-101](https://www.reddit.com/r/robotics/comments/1qljzmh/experience_with_running_vla_models_pi05_smolvla/), [bad demonstrations](https://www.reddit.com/r/AskRobotics/comments/1xhbwm3/how_do_you_deal_with_bad_demonstrations_in_your/), [LeRobot dataset metrics](https://www.reddit.com/r/lerobot/comments/1x0somm/the_metrics_worth_computing_on_a_lerobot_dataset/), [lerobot-doctor](https://www.reddit.com/r/ROS/comments/1sej9r6/lerobotdoctor_a_dataset_sanity_checker_i_made_for/), [one real data point](https://www.reddit.com/r/robotics/comments/1vsfwgl/the_gap_between_collecting_one_real_data_point/), [same RL tooling](https://www.reddit.com/r/reinforcementlearning/), X posts quoted inline (Kite ML, RoboColosseum, EmbodiVerse, real2sim MuJoCo).

Papers and docs: [N-SCORE](https://arxiv.org/html/2603.13616), [AnyRank](https://arxiv.org/pdf/2610.14603), [No Free Checker](https://arxiv.org/pdf/2609.09250), [RINSE](https://arxiv.org/pdf/2604.23000), [PSD metric](https://arxiv.org/html/2605.01544v1), [FAKTUAL](https://arxiv.org/html/2603.11634v1), [DemInf](https://arxiv.org/pdf/2502.08623), [TUCO](https://arxiv.org/pdf/2610.05407), [World models survey](https://arxiv.org/html/2605.00080v1), [GigaWorld-1](https://arxiv.org/pdf/2607.02642), [Cosmos 3](https://arxiv.org/pdf/2606.02800), [Failure dynamics](https://arxiv.org/pdf/2610.13522), [LeRobot v0.6](https://huggingface.co/blog/lerobot-release-v060), [LeRobot v0.7](https://www.seeedstudio.com/blog/2026/11/25/lerobot-v070-update-robot-learning-rebot-b601-rs-support/), [Voxel51 for VLA data](https://voxel51.com/blog/fiftyone-supports-multimodal-data), [Cursor enterprise](https://cursor.com/docs/enterprise), [Cursor Team vs Enterprise](https://forum.cursor.com/t/what-features-are-included-in-team-vs-enterprise/149536), [Antigravity](https://developers.googleblog.com/en/build-with-google-antigravity-our-new-agentic-development-platform/), [NVIDIA Cosmos release](https://nvidianews.nvidia.com/news/nvidia-announces-major-release-of-cosmos-world-foundation-models-and-physical-ai-data-tools).
