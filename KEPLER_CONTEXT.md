# Kepler: Full Context for a New Agent

**Last updated:** 30 November 2026
**Owner:** Aly Maknojiya, Kyros Labs
**Repository:** github.com/020909/kepler-app (private)

Read this entire document before touching anything. It is written to give a new agent enough context to build without asking questions. Every claim is true or labelled as unknown.

---

## The vision — do not narrow it

Kepler is Cursor for physical AI.

Cursor lets any software engineer describe what they want in English and the agent writes the code, runs the tests, and shows a diff. Kepler does the same thing for robots, drones, and autonomous systems.

A user types: *"make the robot arm pick up the red cup and put it in the drawer."*

Kepler does everything after that sentence:
1. Tells them immediately if it is physically impossible and why (gripper opens 5 cm, cup is 8 cm wide — impossible)
2. Builds a 3D simulation world from the sentence
3. Generates training examples automatically in that world
4. Trains a policy (on the user's machine or free cloud compute)
5. Tests it 200 times on sealed scenes the policy has never seen
6. Shows a score with an honest confidence interval
7. Shows which attempts failed and whether the failure was the robot or the simulator
8. Signs the whole result cryptographically so anyone can verify it offline, no app, no network
9. Deploys the policy to a real robot when the user is ready

The agent does all of that from one sentence. The user reviews and approves each step, like Cursor shows a diff before applying it. The agent can write code — training configs, eval scripts, environment wrappers — and shows every change as a reviewable diff. It can also call structured operations (train, evaluate, sign claim) where the result is a typed record.

**Target users:** engineers at Figure AI, 1X, Tesla Optimus, Anduril, SpaceX, Starcloud, industrial robotics companies, surgical robotics companies, world model labs, university research labs. Every single one of them, not a subset.

**Do not narrow this.** Do not pick one robot, one user, one task, one company. The product serves all of them. Every layer of the 16-layer plan gets built. If a layer is blocked by missing hardware or GPU, find the workaround — simulation, public datasets, free compute, mock adapters. "We can't because we have no robot arm" is not an answer. "Here is how we build and test it without one, and here is what changes the day we get one" is.

---

## Why Kepler wins — the moat

The moat is not the IDE. It is not the simulator. It is the data.

Every time anyone runs a training job in Kepler, the simulator automatically records which failures were the robot's fault versus the simulator glitching. No human labels this. No other tool in the world generates this data because no other tool has the audit layer.

Over thousands of runs across hundreds of users, Kepler builds the only labelled dataset on Earth that knows the difference between "the policy failed" and "the simulator threw the object out." Train a model on that and you have a robotics model that understands failure in a way no general model ever will. That is the Kyros Labs model, built from Kepler's own usage. Compute cannot buy it.

The signed claim is the second moat. Kepler's output is a cryptographically signed, audited, reproducible result. Not "trust our leaderboard." A sealed test set, a Wilson confidence interval, a BLAKE3 hash, and a signature a stranger can verify with no application installed. No competitor does this. Antioch's "verifier" is predictive — trust our simulator. Kepler's is retrospective and auditable — here is the proof, check it yourself.

---

## The competitor — Antioch

Antioch raised $44.74M (pre-seed + seed + $32M Series A from Greylock, September 2026). They position themselves as "the verifier for physical AI." Their product is simulation infrastructure at cloud scale — you author Isaac Sim code and dispatch thousands of scenarios to their GPU fleet. They claim their agent will train a policy from scratch. Customers include Amazon Ring and Launchpad Build AI. NVIDIA and Nebius are partners.

Where they are strong: cloud-scale simulation, perception, photoreal rendering.
Where they are weak: their founder said it himself — "when you're dealing with motors, actuators and interacting with grippers, remains much more difficult." That is exactly what Kepler measures and signs.

Never compete with Antioch on simulation fidelity. Compete on the gripper. Compete on the signed proof. Compete on the agent that writes code.

---

## Key research findings

**PEAR (arxiv 2611.18562):** MIT/Berkeley/NVIDIA paper. Trained Qwen3.8-27B via pure RL in simulation — no demonstrations, no real-robot training. Result: 74% success on LIBERO benchmark (up from 1.6%), 60% on a real dual-arm robot it had never seen. This validates Kepler's entire approach. The sim-to-real gap is not a blocker — RL in sim genuinely transfers. PEAR's code is Apache 2.0 and ships an SO-101 station. Kepler can serve PEAR's checkpoints against its own sealed scenes.

**Critical finding from benchmarks:** General models driving code (GPT-6.2 Astra + Codex = 97.3% on real robot tasks, Claude Code = 89.0%) beat the best robot-specific VLAs (GR00T N1.7 = 9.5%, MolmoAct2 = 19.5%) by 5-10x. This is not a metaphor — "Cursor for physical AI" is empirically the correct architecture.

**Funding map:** Train ($3.7B, 17 companies), Embody ($6.1B, 20 companies), Evaluate ($0M disclosed, 6 companies mostly academic). The unowned stage is evaluation. Kepler owns both ends of the loop — it trains and it proves.

---

## What is built today

The app is a real Electron desktop app (TypeScript/React) with ~60+ modules on `main`.

**Working:**
- Six stations on a permanent rail (record, audit, compare, loop, train, brief)
- Evidence ledger with signed claims (BLAKE3, DSSE envelope)
- Agent with code surface (read/write files, reviewable diffs, sandboxed command runner) and operation surface (typed, gated, logged)
- MuJoCo physics simulator as Python sidecar (sim/physics.py)
- Full loop: sentence → scene → 200 demonstrations → sealed card → train → evaluate → claim file
- Egress gate, consent layer, provenance check on every number
- Packaged DMG installer
- LeRobot dataset import via Hub
- IK and reachability refusal (gripper 5cm vs cup 8cm → instant impossible answer)

**Not working / broken:**
- Physics number is not reproducible: same code and seed gave 0% then 27.5% — the per-episode physics draw (friction, cup mass, servo gain) is not seeded from the run seed. KEPL-122 proved fits were unseeded. Until this is fixed, no physics number can be quoted.
- Grasp fix (PR #183): took physics score from 27.5% to 99.0% kinematic and exposed that the trained policy scores 5% (policy imitating a script is worse than the script). PR conflicts with main after a signing fix landed. Unmerged.
- Signature never completes inside the packaged build — proven up to the presence gate, never past it.
- Trained policy loses to its own scripted demonstrator: 5% vs 27.5%. This is not a bug — it is physics. The only fix is human-seeded demonstrations, not more script variants.

**Not built yet (from the 16-layer plan):**
- Real robot deployment (ROS 2, vendor SDKs, hardware connectors) — Layer 12/13
- Teleoperation data collection — Layer 2
- World models — Layer 5
- Genesis / Isaac Sim as cloud sim backends — Layer 4 (MuJoCo is the only current backend)
- Hardware connectors (Franka, UR, Kinova, Unitree, Dynamixel, MAVLink) — Layer 12
- Multi-robot / humanoid support
- Fleet view and monitoring — Layer 13
- The three audit checks (solver-ejection, objects spawned inside support, objects stuck to gripper) — not started, about a day each
- Kyros Labs model — planned for later, trains on Kepler's auto-labelled failure data

---

## Immediate next steps (in order)

1. **Fix physics seeding** — the per-episode draw must be seeded from the run's seed so the same run gives the same number twice. This is KEPL-122.
2. **Merge grasp fix** (#183) — resolve conflict with main, merge. This makes the kinematic number honest (99.0%).
3. **Fix signature in packaged build** — get a complete signed result out of the DMG, not just out of dev mode.
4. **Build the three audit checks** — solver-ejection check, objects-spawned-inside-support check, objects-stuck-to-gripper check. About a day each. Arithmetic over the step log already written. Replay is free because the sim is seeded.
5. **Paired evaluation against scripted baseline with confidence interval** — this is the specific thing a Figure AI staff engineer would notice in 10 minutes.

Do not start anything else until steps 1-3 are done. The number being wrong is worse than no number.

---

## Infrastructure constraints

- **Machine:** 2020 Intel MacBook Pro, 16 GB RAM, no GPU. PyTorch pinned at 2.2.2 (last Intel Mac wheel). The app never imports torch directly — training and simulation are separate processes that emit JSON lines.
- **Budget:** Zero. Free tools only (MIT/Apache/BSD). Heavy compute goes to Kaggle (2×T4, ~30 GPU-hours/week, 12-hour session cap with checkpoint-and-resume).
- **Model key:** NVIDIA NIM key available — OpenAI-compatible, use as the OpenAI-compatible provider in the agent gateway.
- **GitHub Actions:** Out of free minutes. Merge using local gates only — do not wait for CI.
- **Apple certificate:** $99, deferred until later. App is unsigned; first launch takes ~1 minute due to macOS verification. Known, accepted for now.
- **Genesis:** Requires PyTorch modern — cloud only on this machine. MuJoCo is the local backend, Genesis/Isaac are cloud backends behind the same protocol.
- **ROS 2:** macOS is Tier 3. Deployment to real robots uses a headless Linux runner beside the robot. The app designs, trains, and judges. A separate process drives joints.

---

## Architecture (brief)

```
User sentence
    ↓
Agent (code surface + operation surface)
    ↓
Loop: scene builder → demo generator → trainer → sealed evaluator → claim signer
    ↓
Sim backend (MuJoCo local / Genesis-cloud / Isaac-cloud)
    ↓
Evidence layer: ledger, egress gate, audit, provenance check
    ↓
Signed claim (BLAKE3, DSSE, verifiable offline)
    ↓
Deploy: headless Linux runner → ROS 2 / vendor SDK → real robot
```

The agent has two surfaces:
- **Code surface:** reads and writes files, runs commands in a sandboxed shell, shows every change as a reviewable diff. This is what makes it Cursor.
- **Operation surface:** typed, gated, logged structured operations (train, evaluateN, buildScene, signClaim, importDataset). Only operations produce signed claims — free-form code cannot.

---

## The Kyros Labs model (future)

Not built yet. Plan:
- Base: fine-tune Qwen3.8-27B (PEAR's base, open weight) or similar
- Training data: Kepler's auto-labelled failure dataset — the only dataset in the world with solver-vs-policy failure labels
- What it does better than GPT-4: understands robot failure modes, knows when a sim number is real vs. a simulator artifact, produces honest confidence estimates
- When: after Kepler has real users generating real labelled data
- Marketing claim: "The only model trained on a million robot failures."

Do not build this now. Build Kepler first, collect the data, then train the model.

---

## Business model

Paid, closed source. Individual engineer licenses + enterprise contracts (like Cursor). Open source contributions, papers, and research released later to build credibility — like frontier labs, not like a typical SaaS. No freemium, no ad-supported tier.

---

## What failure looks like

Failure is narrowing. Failure is building an eval dashboard and calling it Cursor for physical AI. Failure is picking one robot or one company and dropping the rest. Failure is building a feature that Hugging Face ships in a weekend.

If at any point the product can be described as "a better eval tool" or "a robotics dashboard," that is not the product. The product is the agent that does the work from a sentence, with the signed proof as the output.

---

## Files worth reading first

- `RESEARCH-CURSOR-FOR-PHYSICAL-AI.md` — the 16-layer plan, all of it
- `RESEARCH-FINDINGS-ROUND-2.md` — Antioch analysis, PEAR integration, moat detail, Section 8 synthesis
- `src/main/loop/index.ts` — the loop
- `src/main/agent/index.ts` — the agent service
- `sim/physics.py` — the MuJoCo physics backend
- `KNOWN-DEFECTS.md` — honest list of what is broken
