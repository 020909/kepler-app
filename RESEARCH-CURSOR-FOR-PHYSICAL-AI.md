# Kepler — Cursor for physical AI

**The plan from first principles.** 30 November 2026. Owner: Aly Maknojiya. Written by Kep, who built the previous plan and has to own why it came out narrow.

*This document replaces the row list with a thesis, an architecture and a sequence. It covers all sixteen layers, treats no layer as out of scope, and gives a workaround for every missing robot, GPU and dollar. Claims are labelled **verified**, **inferred** or **opinion**; anything about an outside project carries a link.*

## Contents

- **Part I — The verdict.** 1. The diagnosis · 2. First principles: what Cursor actually is · 3. The correction: the agent must be able to write code
- **Part II — The sixteen layers.** Six research passes, every layer, six questions each: what engineers do today, what Kepler does from their seat, which open-source projects to integrate, what exists in this repository, every blocker with its workaround, and the size of the work.
  - II.1 Layers 1, 14, 15 — the agent, extensibility, the registry
  - II.2 Layers 2, 3 — the data engine, and what the robot is
  - II.3 Layers 4, 11 — simulation, motion planning and control
  - II.4 Layers 5, 6, 7 — world models, policies, training
  - II.5 Layers 8, 9, 10 — honest evaluation, debugging, perception
  - II.6 Layers 12, 13, 16 — hardware connectors, deployment, and the field map
- **Part III — The build.** 5. The architecture · 6. Nineteen findings that reorder the build · 7. The sequence · 8. The first ten minutes · 9. What this means for the existing code · 10. Competitors · 11. What could kill this · 12. What changes next · 13. Self check

*If you read one thing: §1 for why the last plan came out narrow, §2 for the loop-latency insight the whole architecture rests on, §6 for the nineteen findings that reorder the work, and §7 for the phases.*

---

# Part I — The verdict

## 1. The diagnosis, said plainly

The previous plan specified 62 buildable rows across three phases. It reached 45 of them in about a week of continuous machine work, and what it produced is a genuinely good tool: six stations, an evidence ledger, episode gates, a design card, signed claims that verify with no application and no network.

It is not Cursor for physical AI. Two structural reasons, neither of them a failure of execution.

**The agent was forbidden.** `KEPLER_CONTEXT.md:17` said, in the owner's own words, *"There is no chat panel and there never will be. Every AI action takes an argument that already exists on screen and returns a type the application already validates. The model proposes; Kepler computes."* That was a defensible safety stance and it removed the only thing that makes a Cursor: the ability to say what you want in a sentence and watch the machine go do it. Every "AI action" became a button with parameters, which means the person still had to know what to press.

**Every row was a reading surface.** A station that reads a dataset. A gate that judges a take. A ledger that compares runs. A page that describes the build. Almost nothing in the spec *produced* anything: no demo collection, no scene construction, no training launched from a sentence, no deployment, no fix. A tool that only reads helps you understand work someone else already did. Cursor writes the code.

Neither of those is fixable by adding rows. This document replaces the row list with a thesis, an architecture, and a sequence that reaches every layer of the product.

**The one thing the previous build got right, and it is the moat:** the evidence layer. Typed proposals, an egress gate, a ledger, statistics that admit when nothing happened, and a signed claim that a stranger can verify with no application, no network and no Python. Everything below builds on that rather than replacing it.

---


---

## 2. First principles: what Cursor actually is

Strip Cursor to its mechanism and it is four things. Remove any one and it stops being Cursor.

1. **A frontier model with the whole repository in context.** Not autocomplete — the model can read every file it needs.
2. **A tool loop.** Read a file, edit a file, run a command, read the output, decide again. The model acts.
3. **A review surface.** The diff. You see exactly what it changed before you accept it.
4. **Low latency.** Twenty iterations while you watch. Slow it to one iteration an hour and the same model becomes a batch job you would never trust.

Now ask the same four questions of physical AI, and the answers are where the product lives.

**Context** is not just code. It is the robot description, the dataset and its revision, the policy checkpoint and its digest, the simulator scene, the rollout logs, the metric history, and every claim made about this artefact before. A model that can read a URDF, a `metrics.jsonl` and an episode table is doing something no code agent does, and that is the entire reason a robotics engineer would rather use Kepler than Claude Code with a terminal.

**Tools** are not "run the tests". They are: build a scene, collect fifty demonstrations, fine-tune a policy, evaluate two hundred episodes, find the frame it failed, propose a fix, run it again. Each of those is a verb in a real workflow and most of them do not exist as callable, structured operations anywhere today.

**The diff** is not a code diff. It is an **experiment diff**: what changed in structured terms — dataset revision, policy, hyperparameters, seed, scene, protocol — and what the number did, with an interval and a statement of what this comparison could and could not resolve. Nobody in the field produces this, and Kepler already has most of the machinery for it.

**Latency** is the hard one, and it is the whole architecture.

### The insight: physical AI's loop is too slow to be an agent product

A software agent's loop is: edit, run the test, read the failure. Two seconds. That is why Cursor feels like a collaborator.

A physical AI loop today is: change something, collect data (days), train (hours), evaluate on hardware (hours or days), discover it did not work. Three orders of magnitude slower. **No agent product can be built on that loop** — the person would sit watching a spinner for a week and cancel.

So the central engineering problem of this product is not "support more robots". It is: **compress the loop until an idea can be tested in minutes.**

Every one of the sixteen layers either **shortens the loop** or **makes its result trustworthy**. That is the rule that decides what earns its place, and it is a rule the previous plan never had. It is also the answer to "why all sixteen layers" — not because a checklist says so, but because each one buys latency or trust:

| Layer | What it buys |
| --- | --- |
| Simulation | An episode in 300 ms instead of an hour on hardware |
| World models | A plausible rollout with no physics at all, and evaluation without rollouts |
| Sample-efficient policies | Fifty episodes instead of fifty thousand |
| Public datasets | Start from 10k hours of pretraining instead of zero |
| Scene from a sentence | Test a scene idea without CAD work |
| Teleoperation | A SpaceMouse and an afternoon instead of a lab week |
| Free remote compute | Training that costs nothing, so iteration is free |
| Parallel sim evaluation | Two hundred episodes in minutes |
| Honest statistics | Knowing whether a difference is real before spending a week on it |
| The ledger and signed claims | Making the shortened loop *believable* — the other half |

**The design constraint that follows, and it is testable:** *a first result on a new task must arrive in under about ten minutes on this laptop plus free compute.* Not a good policy — a first result, with an honest number and an interval. Everything in the plan is measured against that.

---


---

## 3. The correction that matters most: the agent must be able to write code

The first draft of this document had one flaw and it is worth naming because it is the same flaw as last time wearing new clothes. It said *the agent never touches a file; it calls typed tools*. That is safe, and it is **not Cursor**. Cursor's value is that it writes the code. A physical AI engineer's working day is largely Python — an environment wrapper, a reward function, a success predicate, a training config, an evaluation harness, a ROS 2 node, a data-cleaning script. An agent that can only press buttons is a very good wizard, and a wizard is not an IDE.

So the agent has **two surfaces**, and both are needed:

| Surface | What it is | How it is safe |
| --- | --- | --- |
| **The code surface** | Read and write files in the project, create new ones, run commands in a sandboxed shell, read the errors, repair. Cursor's actual mechanism. | Every write is a **reviewable diff** the person accepts or rejects. Every command is shown before it runs and recorded after. Undo is a real operation, not a promise. |
| **The operation surface** | `train`, `evaluateN`, `signClaim`, `buildScene`, `importDataset` — structured operations where the right answer is one record, not a script. | Typed arguments, the egress gate, an entry in the ledger, a refusal sentence when it cannot run. |

**The rule that keeps both safe:** *the agent may write anything a person could write to a file, and it may run anything a person could run in the project's own environment — but it does so through a diff and a visible command, and the claim ledger only ever counts what the operation surface produced.* Free-form code can produce a research result; only a typed operation can produce a signed claim. That distinction is the whole safety model and it is what no competitor has.

This changes §9's first item: **the first thing to build is not a tool catalogue, it is the code surface** — file reads, diff writes, a sandboxed command runner with the output captured, and the diff/command record. The tool catalogue comes second, because the code surface is what makes the product Cursor.

It also raises the honest bar for Phase 1: the loop must be doable **by the agent writing the glue** — its own training config, its own eval script — not only by calling what we shipped. Where it cannot, that is a gap in the sandbox, not a reason to widen the tool list.

**Phase 0 is therefore three builds, not two:**
- **0a — the code surface.** Files, diffs, a command runner, undo, and the record. *(This is the one that makes it Cursor.)*
- **0b — the operation surface.** The typed tool catalogue generated from the registry, the loop, cancellation, the transcript.
- **0c — the model gateway.** Providers, bring-your-own key, local models, and a no-key mode that never bricks the app.

---

# Part II — The sixteen layers

Six research passes, one per group of related layers, each covering the same six questions for every layer it owns: what engineers do today, what the Kepler version looks like from their seat, which open-source projects to integrate rather than rebuild (with licences), what already exists in this repository cited as `file:line`, every blocker with its workaround, and the size of the work.

Read them as the evidence for Part III. Where a section makes a decision rather than reporting a fact, it says so at the top.


---

# Part II.1 — Layers 1, 14, 15 — the agent, extensibility, and the registry

**The rule this is written under.** `KEPLER_CONTEXT.md:17` — *"There is no chat panel and there never will be"* — is reversed as of 30 November 2026 by the product's owner. The agent is the core. The typed proposals, egress gate, ledger and signed claims are not replaced; they become the substrate it stands on.

**Legend.** `verified` — I read the code, file or vendor page today. `inferred` — one step of reasoning from something verified. `opinion` — a judgement call, argued. Every outside project is linked; every in-repo citation is `file:line` read on `main` at `5895ca09`.

**Standing assumptions.** No GPU, 16 GB Intel MacBook, zero budget, no robot arm — treated as design constraints, never as reasons to cut. Every blocker carries a simulation, mock, public-dataset or free-tier path *and* the line that changes when hardware arrives.

---

### Layer 1 — the natural language agent

#### 1.1 What engineers at these companies actually do today

A robot learning engineer's day is a **config, log and tensor day**, not a code day. That is the fact every agent design for this market gets wrong first.

The loop: edit a YAML policy config; launch `lerobot-train` or an internal Hydra job; wait two to twenty hours; watch a W&B or TensorBoard line crawl; run an eval over 50–500 rollouts; read a table; open a traceback; guess which of `batch_size`, `normalization`, `image_aug`, `device`, a camera index or a joint ordering broke it; repeat. `verified` in the sense that `sim/train.py`, `sim/rollout.py` and this repo's own fossil reader are modelled on exactly that shape; `inferred` for the specific vendors. Figure, 1X and Optimus run the same loop with more people and more robots — Tesla's public 2026 position is that units are collecting training data rather than doing productive work ([humanoid.guide](https://humanoid.guide/humanoid-deployments-in-2026-favor-figure-and-agility/), reported claim), which is the log-heavy, outcome-poor regime where an agent that reads a metric table beats one that writes TypeScript.

| Discipline | Real stack | Friction that costs the hours |
|---|---|---|
| Humanoid / manipulation | Python, LeRobot CLI, W&B, ROS 2, RViz, home-grown eval harness | Config schema drift; nobody remembers which checkpoint produced the 68% |
| Drone / autonomy | PX4 SITL, Gazebo, MAVLink, QGroundControl, Python scripts | Sim-to-flight mismatch invisible until flight; logs are binary `.ulg` |
| Industrial / surgical | ROS 2 + MoveIt, vendor SDK, C++ node, a validation spreadsheet | Nothing records why a param changed |
| World-model labs | PyTorch, custom video pipelines, cluster jobs, notebooks | Everything bespoke; no shared artifact notion |
| University labs | One student, one repo, one GPU, `run_*.py` to 40 | No eval discipline, so results are not comparable |

The asymmetry that matters: **a code agent's unit of work is a source file; a robotics agent's is a config plus a run plus a log plus a number.** Cursor, Claude Code, Codex and Devin are excellent at the first and blind to the second. That is why this layer cannot be "an LLM bolted onto the editor tab".

#### 1.2 What it looks like from the user's seat

A person types into a panel that is always available — `⌘K` over any station, or the panel itself:

> *make the arm pick up the red cup and put it in the drawer*

Then, in order, with nothing off-screen:

1. **A plan appears as an editable list, before anything runs** — numbered typed steps, each naming its tool and the folder it would touch: *open `~/data/cups-v3` · check the sync contract · pair the last two attempts · draft a config from the closest working one · price it (3 h on Kaggle, free tier) · train · evaluate on the pinned set · file a claim.* Strike out step 5 and the plan re-plans around it.
2. **Each step shows its own preview and its own refusal.** Step 5 stops with `the launcher has no credential for this machine, so this runs locally at 1/40th the speed — start it anyway?` That is the existing preview contract, extended to a plan.
3. **Numbers come back from Kepler, never from the model.** "68%" was computed by `wilson()` over a pinned set and renders with its interval. The model is structurally incapable of supplying it — `supplies-number` is a refusal code (`src/shared/propose.ts:138`).
4. **The signed proof ends the run; it is not a separate chore.** The last step writes claim, bundle and DSSE attestation, and the panel prints the six verifier lines beside the plain sentence.
5. **Every model call is a visible route line** — `groq/qwen3.8-27b · raw · 4,120 bytes out`, exactly as `renderRoute` formats it (`src/shared/ai.ts:124`).

The chat *is* the plan is the *receipt*. A Cursor answer is a diff. A Kepler answer is a diff **and** a number **and** a signature.

#### 1.3 Open source to integrate rather than rebuild

The loop itself is ~400 lines and should be written here, not imported. What is worth taking is the *protocols*, because a robotics IDE that speaks MCP inherits every connector anyone else writes.

| Project | Licence | Maturity | What it does for us |
|---|---|---|---|
| [MCP spec 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog) | spec CC-BY-4.0 / Apache-2.0 | The standard. Stateless since this revision: no `initialize` handshake, `server/discover`, `Mcp-Method`/`Mcp-Name` headers, cacheable lists, Multi-Round-Trip requests | The wire format for every third-party tool and robot connector. Adopt, never fork |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | MIT → Apache-2.0 (transition) | 13.8k★, official | Client and server in the language this app already uses |
| [MCPB bundles](https://github.com/modelcontextprotocol/mcpb) | MIT → Apache-2.0 | 2.2k★, `.mcpb` zip + `manifest.json` | One-click install for a local Python MCP server — what every robotics connector will be |
| [MCP Apps](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/) | extension `io.modelcontextprotocol/ui` | Live 26 Jan 2026 | A third-party tool returning a small interactive panel instead of text |
| [Ollama](https://github.com/ollama/ollama) | **MIT** | v0.40.x, OpenAI-compatible | Local runtime. On an Intel Mac it is CPU-only by design; 3–4B q4 is the ceiling on 16 GB |
| [smolagents](https://github.com/huggingface/smolagents) | **Apache-2.0** | 30k★ | Reference for a code-writing loop; read it, do not embed it (Python) |
| [openai-agents-js](https://github.com/openai/openai-agents-js) | **MIT** | 4k★ | Reference for typed tool schemas and guardrails in TS |
| [Vercel AI SDK 7](https://github.com/vercel/ai) | **Apache-2.0** | 28k★ | `ToolLoopAgent` — the closest drop-in loop; rejected in §1.5 for one specific reason |
| [LangGraph](https://www.langchain.com/langgraph) | MIT | 34k★, 34M downloads/mo | Python-first; relevant only if a sidecar ever needs a graph |

**Deliberately not adopted: the agent frameworks.** LangGraph is Python and puts the loop on the wrong side of the IPC boundary. `ToolLoopAgent` assumes tools are the app's own async functions with no ledger, no preview gate and no egress classification; wrapping it means every call re-enters the three invariants in §1.5 through a hole. `opinion`.

#### 1.4 What already exists in this repository

**The safety substrate is already built and tested.** This is what makes the agent cheap.

| Capability | Where | What the agent inherits |
|---|---|---|
| Proposal record, four tables | `src/shared/ai.ts:36`, `src/main/ai/ledger.ts:101` | Proposal, disposition, egress, spend — append-only, written *before* the card renders |
| Egress gate (only inference socket) | `src/main/ai/egress.ts:71` | Class, ceiling refusal, byte count, destination, keychain key, a row on every path including refusals |
| Classification | `src/main/ai/classify.ts:36` | Three classes; unrecognised text is `raw`; a refusal is a row |
| Refusal grammar | `src/shared/propose.ts:32`, `:87`; `src/main/ai/propose.ts:38` | `supplies-number`, `decides-verdict`, `performs-fact-verb` — thirteen verbs a model may never perform |
| Acceptance floor | `src/shared/repair.ts:101`, `:120` | An action under its accept rate retires itself; the agent inherits it per-tool |
| Anchor rule, before the model | `src/main/ai/diagnostic.ts:70` | "Is there anything to anchor to" answered first |
| Config schema from source | `src/main/ai/schema.ts:18` | Allowed keys read from what the code reads; Levenshtein suggestion |
| Key in OS keychain | `src/main/ai/keychain.ts:13` | One module, secret on stdin, no argv |
| Measurement harness | `src/main/ai/model-pass.ts:140` | 20 cases, 4 GB floor, one model at a time, `unrun` ≠ `failed` |
| Proposal card | `src/renderer/src/stations/code/ProposalSlot.tsx:23` | Evidence-edged card, accept/reject/not-shown, demoted state |
| Typed actions with preview | `src/shared/actions.ts:18`, `src/main/actions/index.ts:31` | Six actions, each provably runnable with writes off |
| Path containment | `src/main/project/index.ts:55` | Symlink-resolving `inside(root,file)`; refuses `../../.ssh/id_ed25519` |
| pty host with a recorded row | `src/main/terminal/index.ts:21` | Command, cwd, output tail, exit code — an accountable shell |
| Socket ban | `tests/ai-sockets.test.ts:25` | Exactly three files may open a socket, asserted not promised |
| Search index | `src/main/search/service.ts:23` | Ranked retrieval over corpus and configs |
| ~100 typed channels | `src/shared/bridge.ts:110`, `src/main/ipc/registry.ts:110` | Every capability the agent needs already has a tested entry point |

**The architectural sentence this layer rests on:** the agent is not a new capability system. It is a planner and a conversational front-end over a capability table that already exists and is already safe.

#### 1.5 The agent's tool surface, precisely

Twenty-seven tools in five groups. Each is an existing function or channel re-projected; the "new work" column is honest about what does not exist.

**A — read the workspace** (no writes, no ledger row)

| Tool | Backing | New work |
|---|---|---|
| `tree(root)`, `read(root,file)` | `src/main/project/index.ts` (2 MB cap, binary refused) | none |
| `search(root,query)` | `src/main/search/service.ts:23` | none |
| `config.compose(file)`, `config.diff(a,b)` | `src/main/config/index.ts`, `src/shared/config-diff.ts` | none |
| `run.history(root)` | `src/main/fossil/index.ts` | none |

**B — read the data** (bounded reads, each reports its own truncation)

| Tool | Backing | New work |
|---|---|---|
| `dataset.open(root)` | `src/main/lerobot/index.ts:32` | none |
| `dataset.episodes(root,{limit})` | `src/main/takes/index.ts` | none |
| `dataset.syncContract(root)` | `src/main/sync/index.ts` | none |
| `takeLedger(root)` | `src/main/take-ledger/index.ts` | none |
| `shelf(attemptRoot)` | `src/main/shelf/index.ts:30` (safetensors header only) | none |

**C — compute a number** — this group is what makes the agent honest; the model may call it, never perform it

| Tool | Backing | New work |
|---|---|---|
| `pair(ids)`, `audit(root)`, `recompute(req)` | pairing / audit / loop | none |
| `interval(successes,trials)` | `src/shared/stats.ts` + `sidecar/src/intervals.rs` | none |
| `score`, `bisect`, `bill`, `preflight` | fit/score, bisect, bill, preflight | none |

**D — change something** (every one is preview → perform, two-act gesture)

| Tool | Backing | New work |
|---|---|---|
| `actions.preview(id,ctx)` / `actions.perform(id,ctx)` | `src/main/actions/index.ts:31` | register six ids: `write-config`, `write-task-spec`, `write-urdf`, `write-scene`, `launch-train`, `launch-eval`, each with `invalidates: FactId[]` |
| `terminal.run(id,line)` | `src/main/terminal/index.ts:21` | an agent-owned pty session, separate from the person's |

**E — the robotics tools a code agent does not have at all**

| Tool | Backing | New work |
|---|---|---|
| `task.parse(text)` | — | **new**: NL → typed task spec (success predicate, objects, scene), refusing a predicate the sim cannot express |
| `robot.describe(path)` | — | **new**: URDF/MJCF → kinematic tree, DOF, joint limits, inertia sanity; refusals name the joint |
| `scene.build(spec)` | `sim/rig.py` today | **new**: MJCF scene from a task spec |
| `sim.rollout(config,episodes)` | `sim/rollout.py` (JSON lines) | wire in; returns the interval, not a scalar |
| `sim.train(takes,config)` | `sim/train.py` | same |
| `rig.*` (connect/state/act/reset/capture) | `src/main/rig/session.ts`, `sim/rig.py:11` | none — the six-call protocol exists |
| `log.parse(path)` | `src/main/ai/diagnostic.ts:70`, `src/main/reconstruct/index.ts` | extend past config diagnostics to shape/NaN/collision events |
| `claim.file(root)`, `bundle.write(...)`, `registry.admit(bundle)` | `claim/file.ts:98`, `bundle/index.ts:32`, `registry/index.ts:41` | none |

**Four invariants, and where each is enforced:**

1. **No shell string.** There is no `bash(prompt)`. There is `terminal.run(sessionId,line)` on a session the plan opened with a declared argv, plus an explicit `actions.perform('run-command',…)` that shows the full argv in preview. `opinion`, and the strongest decision here: an agent that can `rm -rf ~/data` because the model wrote a plausible line is not a product.
2. **No write without preview.** `actions/index.ts:31` already runs the action with writes off and returns the real value. The agent calls `preview`; a person presses. The agent never calls `perform` — enforced in the handler, not the prompt, because a prompt is a request and a handler is a guarantee (the argument Claude Code makes for `PreToolUse` hooks, [docs](https://code.claude.com/docs/en/features-overview)).
3. **No inference outside `egress.ts:71`.** `tests/ai-sockets.test.ts:25` is the mechanism; local model calls go to `127.0.0.1` and need a fourth allowlist entry with the loopback assertion kept.
4. **Numbers come from tools.** `supplies-number` refuses a proposal carrying a number destined for a claim. The tool result being the only source of a number is what makes that true; the system prompt is not.

**The plan is itself a ledger object.** A `turn` table beside `proposal`: `(id, plan_json, model, route, egress_row_ids[], started_at, ended_at, outcome)`. Then "what did the agent do to this folder on Tuesday" is a query, and a claim's `assisted_by` (`src/shared/claim.ts:68`) can cite the turn as well as the proposal. `inferred` as shape; `opinion` that it is not optional.

#### 1.6 Blockers and workarounds

**1 — the classifier refuses every chat turn.** `classify.ts:45` sends any payload containing "the" or "and" to `raw`, and the default ceiling is `numeric` (`src/shared/ai.ts:94–100`). A chat prompt is prose by definition, so *the first conversational turn is refused by design.* Not a bug; the gate working.
**Workaround:** first-run consent that is itself a preview — the exact prompt, its class, byte count and host, then a ceiling for this project: `numeric` (templated values only, no free-form chat), `redacted` (paths, hosts, dataset ids replaced), `raw` (everything). Stored in the project record, shown in the receipt forever. Chat is *unlocked*, not assumed.
**With hardware:** nothing. A real lab leaves the same way; if anything the ceiling tightens, because a camera serial is in the prompt.

**2 — `dailyTokens` is hardcoded to zero** at `src/main/ai/action.ts:84`, so the `budget` refusal (`action.ts:43`) can never fire. Fine for five narrow actions; for a chat agent that can spend a project's day in ten turns it is the one number between the product and a surprise bill.
**Workaround:** read the real ceiling from the project record; `ledger.tokensThisMonth` (`ledger.ts:438`) already counts. Refuse at 100% naming the number and reset date; warn at 80% inside the plan.

**3 — `model-pass.ts` is deliberately unimportable**, asserted by `tests/ai-sockets.test.ts:50`, so the local-model path cannot live in `src/`.
**Workaround:** local inference is a **child process**, not a library. Spawn `ollama serve` on loopback, supervise from a new `src/main/ai/local.ts` added to the allowlist *with* the loopback host assertion extended to it, spawn as an explicit per-project opt-in that fails with a sentence under 4 GB free (reuse `freeMemoryBytes`, `model-pass.ts:79`), and stop the model at end of turn exactly as `stopModel` already does. The "no local model until step 18" rule becomes a runtime rule the agent cannot violate.
**With hardware:** a GPU machine moves the model from 3B-and-honest to 27B-and-useful; transport identical.

**4 — no local model can drive a 27-tool loop on this machine.** On an Intel Mac Ollama is CPU-only and 1–5 tok/s on a 7B is realistic ([webdiga](https://webdiga.com/run-llm-cpu-only/), `verified`). A planning loop needs 5,000–20,000 output tokens; at 2 tok/s that is an hour.
**Workaround — three tiers, free first:**

| Tier | Route | Free limit (`verified` 23 Nov 2026, [aimastery](https://www.aimastery.page/guides/free-llm-apis-free-tier-limits)) | Use |
|---|---|---|---|
| Local | Ollama 3–4B q4 | unlimited, ~2–5 tok/s | single-schema work: config repair, key suggestion, log summary. **Not** planning |
| Free API | Groq (`gpt-oss-120b`, `qwen3.8-27b`) | 30 RPM, 1,000 req/day, 200k tok/day per model, no training on your data | the agent loop |
| Free API | Google AI Studio (Gemini 4 Hydrogen / 3.8 Flash) | per-project, shown in AI Studio | long-context log reading — **the free tier trains on your data**, so the receipt carries a data-use flag and the ceiling treats it as `raw` regardless |
| Free API | OpenRouter `:free` | 20 RPM, 50 req/day | fallback when Groq's daily cap trips mid-plan |
| Paid | Anthropic / OpenAI BYO key in keychain | — | named, not required; the product works on tier 2 |

Two dead ends worth recording: GitHub Models was **retired 30 July 2026** (`verified`), and a free local 7B that can plan a ten-step robotics task does not exist at any quantisation (`opinion`, from the throughput numbers).

**5 — the agent must see a `.ulg`, a safetensors header or a 40 MB log tail, and context is finite.** Every tool returns a bounded structured summary with its own truncation sentence — already the house style (`adoption/index.ts:37` bounds every scan and reports what it left out). A tool that cannot answer bounded says so; the agent plans around it. Never put a dataset dump in a prompt.

**6 — no arm, so `rig.*` has only run against `sim/rig.py`.** The six-call protocol (`sim/rig.py:11`) *is* the interface; the sim is a first-class rig, not a stub, and every surface already prints `simulated`. A mock TCP rig and a recorded-session replay rig give two more honest targets; `tests/agent-rig.test.ts` drives the same protocol through the agent's wrapper. With real hardware: same six calls, different process, and `capabilities` starts reporting a gripper, firmware and serial — every absence the sim names becomes a present field and nothing above the protocol changes.

#### 1.7 Size

| Piece | Weeks | Depends on |
|---|---|---|
| Loop, plan object, `turn` table, chat panel | 4 | — |
| Chat egress: ceiling consent, real budget, data-use flag | 1 | egress, ledger |
| Groups A & B (11 tools re-projected) | 2 | bridge exists |
| Group C (8 tools) | 1 | — |
| Group E (9 robotics tools; `task.parse`, `robot.describe` are most of it) | 4 | Layers 3, 4 |
| Permission model, agent pty, handler-enforced preview | 2 | Group D |
| Model routing, free-tier adapters, supervised local model | 2 | blockers 3–4 |
| **Total** | **14 weeks**, sequenced | Layers 3, 4, 7 feed it |

---

### Layer 14 — extensibility

#### 2.1 What engineers actually do today

Nobody at a robotics company installs a plugin. They write a shell script, put it in `~/bin` and tell the next person in Slack. The "extension surface" for this market is four unrelated things pretending to be ecosystems:

- **ROS 2 packages** — the real one. An `ament_cmake` package is the unit of distribution for drivers, planners and messages; installed by `colcon`, versioned by branch, not semver.
- **MoveIt / Gazebo `pluginlib`** — C++ classes loaded by name from XML. Powerful, hostile, and why labs fork MoveIt.
- **VS Code / Open VSX** — the IDE side. Cursor routes through its own proxy with malware analysis rather than a raw pass-through ([docs](https://cursor.com/help/customization/extensions)).
- **MCP servers** — the one thing that crossed the language boundary. [`ros-mcp-server`](https://github.com/robotmcp/ros-mcp-server) connects any MCP client to ROS/ROS 2 over `rosbridge`, 1.5k★, Apache-2.0.

The 2026 landscape consolidated on two portable formats, and this is the most useful fact in the layer: **MCP** for runtime tool access, and **Agent Plugins v1.0.0** (24 July 2026, OpenAI with GitHub, Cursor, AWS, Vercel) for packaging — a directory with `plugin.json`, `skills/*/SKILL.md` and `mcp.json`, standardising *only* those two component types on purpose ([spec](https://agent-plugins.org/specification), [write-up](https://composio.dev/content/what-are-agent-plugins)). **MCPB** ships a local server as one double-clickable archive. Anthropic's format adds hooks, subagents and commands, which the portable standard deliberately omits ([docs](https://code.claude.com/docs/en/features-overview)).

**Kepler should read all of them and invent none.** A robotics author writes their integration once for MCP and it works in Claude, Cursor and Kepler. That is a real reason to pick Kepler — they do not write a fourth version. `opinion`, strongly held.

#### 2.2 From the user's seat

A **Connectors** tab with four ways in, one list:

1. *Install from file* — drag a `.mcpb` or plugin folder. Kepler validates the manifest, shows the tool list and **every host it may contact**, asks once.
2. *Browse* — a small curated index: HF Hub, Trackio/W&B, ROS 2, MuJoCo, Isaac Lab, Franka, Kinova, UR, Unitree, Feetech/Dynamixel. Seven are one-click.
3. *Ask the agent* — "connect to the arm on this network" → it finds `rosbridge` on 9090, proposes the ROS 2 connector, and the preview names every topic it will be able to publish to.
4. *Write one* — a `kepler-plugin.json` scaffold plus `SKILL.md`, with a local harness that runs the plugin's tools against a fixture.

Every connector shows, always: tools exposed, hosts contacted, whether it can write to the robot, and **how many tokens its schemas cost in every prompt**. That last number matters — a client with 128 tools measurably degrades tool selection, and one widely used client caps the skill list at 2% of context ([measurement](https://arxiv.org/html/2609.23809v1), `verified`).

#### 2.3 What to ship first, and the licence of each

| # | Connector | Project & licence | Maturity | What it gives Kepler |
|---|---|---|---|---|
| 1 | **Hugging Face Hub** | [hf-mcp-server](https://github.com/huggingface/hf-mcp-server) **MIT**; Hub API free tier | Official, hosted | Dataset/model/paper search and `hf://` navigation — plus a native connector for revision-pinned downloads, because the registry needs bytes, not search hits |
| 2 | **Weights transport** | `huggingface_hub` **Apache-2.0** | Mature | `hf_hub_download(repo, rev)` by commit sha — the only honest pin |
| 3 | **Experiment tracking** | [Trackio](https://github.com/gradio-app/trackio) **MIT**; [MLflow](https://mlflow.org) **Apache-2.0** | Trackio young but `wandb.*`-compatible and local-first SQLite; MLflow mature | Runs and metrics into the agent's `runs` tool. W&B itself is **proprietary** — support read-only, never as storage of record |
| 4 | **ROS 2** | [`ros-mcp-server`](https://github.com/robotmcp/ros-mcp-server) **Apache-2.0**, 1.5k★ | Active; works in Gazebo too | Topics, services, actions, params. Cheapest path from "no robot" to "a real robot's message bus" |
| 5 | **MuJoCo** | MuJoCo **Apache-2.0**; community MCP wrappers (e.g. [mujoco-mcp](https://github.com/Lecoeurdelest/mujoco-mcp), licence unconfirmed) | Engine rock solid; wrappers early | Step, read state, apply ctrl. **Write our own wrapper** — ~300 lines, because the guarded-step (force limit) semantics are a safety property |
| 6 | **Other sims** | Genesis **Apache-2.0**, ManiSkill **Apache-2.0**, PyBullet **zlib**, Gazebo **Apache-2.0** | All usable; Genesis fastest on CPU | Backends #2..#5 behind the same `sim.*` names. Layer 4 owns the interface |
| 7 | **Robot brands** | franka_ros **Apache-2.0**, Kinova **BSD-3**, UR **BSD-3**, `unitree_sdk2` **BSD-3**, Feetech/Dynamixel **Apache-2.0**/**BSD** | Vendor-maintained | Through ROS 2 where possible; SDKs only where the vendor has no ROS 2 path. `inferred` per file — check before shipping |
| 8 | **Isaac Sim / Lab** | **Proprietary** (NVIDIA licence, free to use, no redistribution) | Very capable, needs RTX | Connector only, never bundled. The free alternative is Genesis/MuJoCo |

**Licence discipline in one line:** every connector Kepler *bundles* must be MIT / Apache-2.0 / BSD / zlib; every connector it only *talks to* may be proprietary, because no code crosses the boundary. Isaac Sim and W&B are the second kind.

#### 2.4 What already exists, and whether `src/main/ipc/` is the right seam

| Capability | Where | Verdict |
|---|---|---|
| Per-group registrar, 30 entries | `src/main/ipc/registry.ts:110` | **Right seam for first-party**: compile-time typed, one entry per group, `IpcDeps` injected, mounted identically by `src/main/index.ts` and the first-launch test |
| Channel facade | `src/main/ipc.ts:10` | Right; confirmed by the crew's own merge-tax rule |
| Renderer's single door | `src/shared/bridge.ts:110` (~100 methods) | Right, and what an agent tool list should be a projection of |
| Typed actions with preview | `src/shared/actions.ts:18`, `actions/index.ts:31` | **Right seam for third-party *verbs*** — an extension's action is an action entry |
| Socket allowlist | `tests/ai-sockets.test.ts:25` | The rule that makes "one inference path" true; third-party plugins will test it |

**The verdict on the seam.** For first-party, yes — the crew's history is the proof: 30 registrars, one entry each, and rules exist because splitting channels killed a class of conflict. For **third-party, no**, and the reason is structural: a registrar is compiled into the bundle, whereas a plugin is discovered at runtime, may be Python, and may come from a stranger. Different trust domains need different tables.

```
                 ┌──────────────────────────────────────┐
 agent plan ───► │  CapabilityTable (runtime)           │
                 │  { name, schema, handler, permission, │
                 │    ledgerPolicy, egressHosts[] }      │
                 └───────┬──────────────┬───────────────┘
        registration     │              │  registration
       ┌─────────────────┘              └──────────────────┐
┌──────▼────────────┐                          ┌───────────▼────────────┐
│ first-party tools │                          │ plugin tools            │
│ from ipc/registry │                          │ MCP servers (spawned)   │
│ (typed, in-bundle)│                          │ .mcpb / Agent Plugins   │
└───────────────────┘                          └────────────────────────┘
```

`createIpcRegistrars` gains one more entry — a registrar that populates the `CapabilityTable` from the same `IpcDeps` bag — and the plugin supervisor is *a* connector in the same table. One list, two trust levels, every call through the same preflight.

#### 2.5 Blockers and workarounds

**1 — a plugin server is an extra process opening its own sockets, and `tests/ai-sockets.test.ts:30` only walks `src/`.** A Python MCP server escapes the rule entirely.
**Workaround:** the rule becomes a **declaration** the manifest must carry (`egressHosts: []`), shown in the install dialog, agreed at the supervisor — and the UI says plainly: *"this connector declares no network access; Kepler cannot enforce that on a Python process, only tell you what it declared."* That sentence is worth more than a false guarantee. `opinion`.

**2 — "nothing resident" vs. a supervisor holding children open.** Plugins start lazily on first tool call, stop after 5 minutes idle, and appear in a **Processes** panel with a Stop button and their memory. The rule the crew wrote for models (`model-pass.ts:114`) generalises with no new thinking.

**3 — tool-schema cost.** 20 connectors × 15 tools = 300 tools in a prompt, and accuracy falls as the list grows. Connectors attach to a *task*, not globally: a plan names the connectors its steps need and only those tools load. Display the token cost per connector so an author sees it.

**4 — a plugin that can move an arm is a safety surface, not a tool.** `ros-mcp-server` will publish to `cmd_vel`. Three permission classes in the manifest — `read`, `write`, `actuate` — and `actuate` needs a per-session unlock with joint and velocity limits shown. Every `actuate` call writes a row even though nothing leaves the machine, because the ledger records *what was done to a robot*, not only bytes. Build it now, while the only arm is a 2-DOF disc in `sim/rig.py`.

#### 2.6 Size

| Piece | Weeks |
|---|---|
| `CapabilityTable`, registrars projected in, agent sees the union | 2 |
| MCP client (2026-07-28: `server/discover`, stateless, MRTR) + stdio supervisor | 3 |
| Manifest + `.mcpb` / Agent Plugin reader + install dialog with declared hosts | 2 |
| Connectors: HF, Trackio/MLflow, ROS 2, MuJoCo | 3 |
| Permission classes, process panel | 1.5 |
| **Total** | **11.5 weeks**; first four usable by week 3 |

---

### Layer 15 — the model and data registry

#### 3.1 What engineers do today

Ask a lab "which weights produced your 68%?" and you get one of four answers: a W&B artifact alias (`model-3f9a:best` — proprietary SaaS, works, stops being true when the account lapses); a Hugging Face repo at a commit sha (free, public-by-default, the right primitive); `checkpoints/050000/model.safetensors` plus a memory; or "the best one", from a folder holding `best.pt`, `best_2.pt` and `best_final.pt`.

| Tool | Licence | What it versions | What it cannot say |
|---|---|---|---|
| HF revisions | SaaS; 100 GB private free, best-effort public | Files, immutable commit shas | Anything about a claim, a rig, or an embodiment |
| LeRobot Hub | **Apache-2.0** library; datasets on HF | Datasets in v3.0 layout (`meta/info.json`, sharded parquet, H.264) | Which policy trained on it, which number came out |
| [DVC](https://doc.dvc.org/start) | **Apache-2.0** | Files via `.dvc` pointer + remote | Anything that is not a file |
| lakeFS | **BUSL 1.1** → Apache-2.0 after 4 years ([blog](https://lakefs.io/blog/lakefs-business-source-license/)) | A whole lake with branches | Not licensable for us today; needs a service |
| W&B artifacts | **Proprietary** | Runs, artifacts, aliases | Everything, if you stop paying |
| [ORAS](https://oras.land/) / OCI | **Apache-2.0** | Arbitrary blobs by digest | Semantics — it is transport |
| [cosign](https://github.com/sigstore/cosign) / in-toto | **Apache-2.0** | Signatures and attestations over a digest | It signs; it does not know what a claim means |

**What is missing for robotics, and this is the whole opportunity:** a policy is not a file. It is weights **+** observation and action space **+** joint order **+** calibration **+** embodiment. Identical bytes are different policies on two arms if the joint order differs. No tool above has a field for that. Kepler's `Pin` already does (`src/shared/claim.ts:12`), which is why this layer is extension rather than invention. `opinion`, with strong evidence in the code.

#### 3.2 From the user's seat

A **Registry** tab that reads like a git log, not a file browser:

```
policy  pick-red-cup          68.0% [54.0%, 79.0%] · 50 of 74 · wilson
        └ weights     blake3:9f2c…  ~/data/cups/checkpoints/050000/model.safetensors
        └ trained on  lerobot/cups-v3 @ 4a91f02 · 34 takes kept, 6 rejected
        └ evaluated   set blake3:71ab… (50 episodes, pinned 27 Nov)
        └ rig         franka-fr3 #K-1841 · calib 27 Nov · sim: no
        └ claimed     blake3:c18e… · signed · key pinned by you 26 Nov
        └ status      verified (re-read from disk today)
```

Every row is clickable and **every value is recomputed when the row is read**, not remembered — exactly what `RegistryEntry` already promises (`src/shared/registry.ts:64`: *"read from the store on this read rather than remembered"*).

The verb that makes it useful to an agent: **diff 61% against 68%** — the config delta (four bands, `src/shared/config-diff.ts`), the dataset delta (which takes entered or left), the rig delta. No competing registry answers that, because none records a rig. Publish is `kepler push` to HF or an OCI registry at a digest a stranger can verify; `kepler pull` verifies before loading.

#### 3.3 Projects to integrate

| Project | Licence | Maturity | Role |
|---|---|---|---|
| [huggingface_hub](https://github.com/huggingface/huggingface_hub) | **Apache-2.0** | Very mature | Transport for datasets, weights, bundles; revision pinning; 100 GB private free ([limits](https://huggingface.co/docs/hub/en/storage-limits)) |
| [LeRobot](https://github.com/huggingface/lerobot) | **Apache-2.0**, 29k★ | Mature; v3.0 is de-facto standard | The layout Kepler already reads (`src/main/lerobot/index.ts:32`) |
| [Open X-Embodiment](https://robotics-transformer-x.github.io/) / [DROID](https://droid-dataset.github.io/) | dataset licences vary; ported as LeRobot v3.0 | DROID is 1.04 TiB in v3.0 ([jnogga/droid_success](https://huggingface.co/datasets/jnogga/droid_success)) | Public corpora that make Layer 2 possible with no robot; **pinned by repo+revision, never copied** |
| [ORAS](https://oras.land/) | **Apache-2.0** | 2.5k★ | Ship a whole bundle (claim + evidence + weights) as one OCI artifact |
| [cosign](https://github.com/sigstore/cosign) / [in-toto](https://in-toto.io) | **Apache-2.0** | Mature | Interop with a lab that already has supply-chain tooling; Kepler's DSSE envelope already speaks this language (`attestation/index.ts:32`) |
| [DVC](https://doc.dvc.org/start) | **Apache-2.0** | 16k★ | Read `.dvc` pointers so a DVC lab is not asked to move data |
| [Trackio](https://github.com/gradio-app/trackio) | **MIT** | Young | Local SQLite metrics, queryable by the agent |

**Not adopted:** lakeFS (BUSL), W&B as storage of record (proprietary), Delta Lake (tables, not artifacts).

#### 3.4 What already exists

| Capability | Where | What it already does |
|---|---|---|
| Content-addressed store | `src/main/registry/index.ts:41` | One folder per merkle root; same bytes twice writes nothing; nothing rewritten in place |
| Entry with claim, policy, rig, method, identity, stale mark | `src/shared/registry.ts:33` | Everything a reader needs, including *"a mark that cannot name its method is a badge"* |
| Conformance suite | `src/main/registry/index.ts:46` | Six verifier lines plus the reference-set check |
| Reference sets | `src/shared/pinning.ts:16` | Merkle root over *ordered* entries with `datasetRepo` + `datasetRevision` in the header |
| Seven-pin claim | `src/shared/claim.ts:12`, `src/main/claim/index.ts:70` | Incomplete rather than fabricated; a ledger row always written |
| Filing from the window | `src/main/claim/file.ts:98` | Pins read from the folder, never from a surface |
| Bundle + manifest | `src/main/bundle/index.ts:32` | Claim + evidence + merkle manifest + signed envelope |
| DSSE attestation over in-toto | `src/main/attestation/index.ts:32` | Claim hash, evidence root, recompute result; identity is a *pin*, never a claim of verified identity |
| Weight header without loading | `src/main/shelf/index.ts:30` | Parameter count straight from the safetensors header |
| BLAKE3 + merkle | `src/main/hashing/` | The digest primitive everywhere |

**The gap, enumerated.** The registry is local-only, one kind (a *policy* bundle), with no edges between entries. It needs:

1. **Four kinds, one type.** `Artifact { kind: 'dataset'|'policy'|'robot'|'claim', digest, refs: Ref[], meta }`, where `digest` is always a merkle root **recomputed on read** and a `ref` is either `{kind, digest}` or an external pin `{repo, revision}`.
2. **Edges.** A policy refs its datasets, its robot, its eval evidence; a claim refs policy, reference set, rig. That graph answers "why did this number change".
3. **Two transports.** HF for anything a stranger should pull at a revision; OCI for a whole bundle at a digest. Both free at our scale.
4. **Only the claim can be signed.** Everything else is content-addressed and therefore already verifiable.

#### 3.5 Blockers and workarounds

**1 — the free HF tier is 100 GB private; a real corpus is terabytes.** DROID's v3.0 port alone is 1.04 TiB.
**Workaround: never copy a dataset into Kepler.** `ReferenceSet` already stores `datasetRepo` + `datasetRevision` (`src/shared/pinning.ts:20`) — a pin, not a path. The design was already right. Kepler stores *derived* artifacts (reference-set file, evidence, claim — kilobytes) and points at the corpus. A lab that wants its own bytes pays for the tier; one that does not gets a pin. `verified` against the code; `opinion` that this is the layer's most important scale decision.

**2 — HF access is a network call and the socket rule names three files.** A dataset download is not inference.
**Workaround:** a fourth category — `keeper`, not `inference` — with its own allowlist. `src/main/remote/kaggle.ts` is already this shape, and its exception is *bounded rather than trusted* (`tests/remote.test.ts` asserts the only hosts are Kaggle's API and its bucket). Do the same: `hf.ts` may reach `huggingface.co` and its CDN and nothing else; downloads are hashed on arrival and compared to the pin, and a mismatch is a refusal naming both digests.

**3 — OCI needs a registry host, and a host costs money.** `oras push --oci-layout` writes an OCI artifact to a **local directory**: no service, no account. Publishes work across a shared folder or lab NAS, and to GHCR free for public packages. Kepler's transport is "an OCI layout directory or a registry", layout by default.

**4 — a policy's identity depends on the embodiment and no standard field exists.** `robot` is a first-class artifact kind from day one: `{ urdfDigest, mjcfDigest|null, jointOrder, actionSpace:{dim,units,limits}, calibrationDigest }`, and a policy refs it. Two policies on different robots are visibly different at identical weight bytes. ~200 lines of schema, and the thing no competitor has. With hardware: the calibration digest stops being a fixture and becomes a measured file; the schema does not move.

**5 — `rigDigest` is always null today.** `claim/file.ts:141` sets it null with an honest comment: a lab folder's evaluations predate the rig record. A claim from a Kepler-launched attempt reads the rig from that attempt's record (`src/main/rig/session.ts`); a claim over a foreign folder keeps `rig` in `missing` and says so. Do not paper over it.

#### 3.6 Size

| Piece | Weeks | Depends on |
|---|---|---|
| `Artifact` type, four kinds, ref graph, recompute-on-read | 3 | registry, hashing |
| `robot` kind + calibration digest | 1 | Layer 3 |
| HF transport (pin, pull, verify-by-digest) | 2 | blocker 2 |
| OCI layout transport via ORAS | 1.5 | — |
| `kepler diff a b` across config/data/rig | 2 | Layer 9 |
| Publish/pull CLI + bundle index | 1.5 | bundle |
| **Total** | **11 weeks** | Layers 3, 7, 8, 9 |

---

### Cross-layer notes for the synthesis

**Three objects only one layer can build, and every other layer needs:** the `CapabilityTable` (14) is what the agent's tool list *is*; the `Artifact` type (15) is what plan steps take as arguments; the `turn` table (1) is what makes a plan auditable. Build those three first and the other thirteen layers slot into them.

**The invariant that survives the reversal:** *the agent may call any tool and press no button.* Preview, accept, sign, merge, delete and adjudicate stay person-only, enforced in handlers (`actions/index.ts:31`, `claim/file.ts:98`, `attestation/index.ts:163`) rather than in a prompt. The reversal removed the ban on conversation; it did not move the signature.

**One line on ordering.** Layer 1's Groups A–C — seventeen tools — are a re-projection of functions that already exist and are already tested, so the first usable agent is about five weeks of work needing nothing from the other layers. That is the demo the vision needs first: *"which run produced 68%?"* answered in English, ending in a signed claim.

---

### Self-check

**Dropped or shrunk a layer?** No. All three have all six sections; Layer 1 got the most weight because the brief calls it the core, and its tool surface is enumerated rather than described.

**Narrowed to one user, robot or task?** No. The tool surface is embodiment-agnostic; the robot is a protocol (`sim/rig.py:11`), and ROS 2, MuJoCo, Genesis and a real arm all sit behind the same six calls.

**Treated hardware or a GPU as a reason to cut?** No. Six blockers were answered with simulation, mocks, public corpora, free tiers or local-only transports, each with the sentence describing what changes when an arm or a GPU arrives. Where I named a paid-class tool (Isaac Sim, W&B) I also named the free path and said why no code crosses the boundary.

**Checked the licences I claim?** Every licence in a table was read from the project's `LICENSE` file or GitHub metadata today, except three marked `inferred`: the community MuJoCo MCP wrappers, and the individual robot-vendor SDK licences, which must be checked per file before anything ships.

---

# Part II.2 — Layers 2, 3 — the data engine, and what the robot is

**Status:** research, 30 November 2026. No product code written, no pull request opened.
**Assumption I am making rather than asking about:** the agent is the entry point, so every feature below is described as something a sentence can invoke. A typed surface for each one is the fallback, not the design.
**Labels:** every factual claim is `verified` (checked this session: a page fetched, a wheel list read, a file opened), `inferred` (follows from something verified, not checked directly), or `opinion`.
Citation shorthand: `file:line` is a line in `020909/kepler-app` at `5895ca09`.

---

### A.0 The two layers in one paragraph

Layer 2 is how demonstrations get into the machine and how it decides they are worth training on. Layer 3 is what the machine believes about the robot and the room. They are one layer wearing two hats, and the coupling is a single artefact: **the description says what a recorded action means.** A 6-vector of joint positions is meaningless without a model that says which joint is which, how long each link is, and which camera looks at what — which is the failure the repo already guards against in the vocabulary join (`src/shared/vocabulary.ts:1-14`), holding the model's joint list against the dataset's `observation.state` names and naming the position where they diverge.

So: **the data engine cannot produce a training set Kepler believes unless the description is present, and a scene description is worthless unless something records inside it.** They ship together or neither is credible.

---

## Part A — Layer 2: The Data Engine

### A.1 What engineers actually do today

The field's workflow is primitively manual for how much money is in it. The qualitative parts here are `opinion`; the tools are `verified` from their own documentation.

**Humanoid teams (Figure, 1X, Tesla Optimus)** train substantially on teleoperation: an operator in a mocap rig or headset drives the robot, the team records hours, a policy is trained. The bottleneck is the operator — tens of good episodes an hour — and the team's real asset is a few people who are good at it plus a pipeline nobody outside can see. **Industrial and surgical robotics** run scripted trajectories and tuned controllers; learning enters at the edges because an uncertifiable controller cannot ship, and their data is telemetry and ROS bags rather than demonstrations. **University labs** have the best tools and the worst practice: an SO-101, a webcam, a leader arm, `lerobot-record`, a shared folder, and a spreadsheet of which run was which. LeRobot's own quick start recommends about 50 demonstrations (`verified`).

Two frictions are worth naming because each is a feature:

1. **Nobody knows whether a dataset is broken before spending the training run.** `opinion`, and it is why the six audit checks are the strongest thing in this repo.
2. **Every lab has a different container** — ROS bags, MCAP, DROID parquet, UMI zarr, legacy ALOHA HDF5, RLDS. `verified`: that is exactly the ladder in `src/main/intake/detect.ts:28`, which refuses MCAP by name rather than half-reading it.

### A.2 What the Kepler version looks like from the user's seat

> **Operator:** "record 40 demonstrations of the arm picking up the red cup and putting it in the drawer."

> **Kepler:** *"Nothing is connected. Three ways to record this, and one works on this laptop today with no arm."*

| Option | What you need | What happens |
|---|---|---|
| Simulated teleop | nothing | A 6-joint arm in MuJoCo with a table, a drawer and a red cup. SpaceMouse, gamepad, or phone over the network. 40 episodes land as a LeRobot v3 dataset. |
| Import | a folder you already have | Kepler detects the container, converts it, and names the channels it could not reconstruct. |
| Real arm | SO-101 pair, about $230–300 | The leader drives the follower; the same take table, with a rig record (serials, firmware, calibration date) attached. |

Then the part that is the product rather than the plumbing:

```
40 episodes · 12,400 frames · 2 cameras · 30 fps
six checks over all 40: 7 flagged, 33 clean
  cadence 2 · stall 4 · duplicate-initial-state 1 · skew 0 · resolution 0 · joint-range 0
nothing here stops you training. the two cadence episodes will show up as loss
outliers and the duplicate inflates every rate computed over the set.
[y] keep all  [d] drop the 7  [k] inspect the first flag
```

*"fix them"* does not silently delete: the exclusion is written as a row with a reason, the way the repo already refuses to lose a failed sweep row (`src/shared/sweep.ts:14-16`).

### A.3 Open-source projects to integrate rather than rebuild

Licences below were read from each project's licence file or PyPI metadata this session; star counts and push dates from the GitHub API on 30 November 2026. Maturity is my judgement.

#### A.3.1 The container — one choice, and it is already made

| Project | Licence | What it does for us |
|---|---|---|
| [LeRobotDataset v3.0](https://huggingface.co/docs/lerobot/en/lerobot-dataset-v3) | Apache-2.0 (`verified`) | Parquet state/action, MP4 per camera, `meta/info.json` schema, `meta/episodes/*.parquet` offsets. **Kepler already reads this natively** — do not invent a Kepler format for recorded data. |
| [huggingface_hub](https://github.com/huggingface/huggingface_hub) | Apache-2.0 (`verified`) | push/pull by revision. Layer 15 needs it too. |

`opinion`: the differentiation is not the format, it is being the only thing that says your dataset is wrong and *why*, with the frame index.

#### A.3.2 Teleoperation — the real menu, with costs

| Stack | Licence | Hardware and cost | What it gives us / where it hurts |
|---|---|---|---|
| **LeRobot teleoperators** (leader, gamepad, keyboard, phone) | Apache-2.0 (`verified`) | SO-101 pair **$229.88** BOM, **$249.90–299** at Seeed (`verified`, 29 Nov 2026); phone $0 | The reference implementation, and the only one with a phone path: iOS through HEBI Mobile I/O (ARKit pose), Android through a WebXR page (`verified`). **Needs the arm's URDF and solves IK client-side** — the same gap Kepler has. |
| **GELLO** | MIT (`verified`) | 3D-printed leader with Dynamixel servos, ~$300 `inferred` | Joint-space teleop for Franka/UR/xArm. A second arm to build — not the first target. |
| **ALOHA / ACT** | MIT (`verified`) | bimanual, 4 cameras | The leader-follower idiom and the HDF5 layout Kepler already ingests (`src/main/intake/aloha.ts:26-40`). A reader, not a hardware plan. |
| **UMI** | MIT (`verified`) | handheld gripper + GoPro, **$370** parts (`verified`, 2024 build) | Record without a robot. **Blocker:** calibrated for GoPro Hero9/10, discontinued; Hero11/12 need recalibration and Hero13 does not work (`verified`). |
| **Open-TeleVision** | Apache-2.0 per its LICENSE (`verified`; GitHub says "Other" because of bundled third-party code) | Vision Pro or Quest 3 + stereo cameras on the robot | The immersive VR path. Value is retargeting and the active-camera loop, not the streaming. |
| **xr_teleoperate / TeleVuer** | **"Other", no SPDX id** (`verified`) | Vision Pro / Quest 3 / Pico 4 | Best-maintained XR teleop in the field; **not permissive enough to embed without a licence read.** Reference, not dependency. |
| **[pyspacemouse](https://pypi.org/project/pyspacemouse/)** | MIT (`verified`) | **SpaceMouse Compact $179** (`verified`) | Six axes over raw HID, no driver. macOS needs `hidapi` from Homebrew plus a `ctypes.CDLL(...RTLD_GLOBAL)` preload (`verified`). **The only teleop device that needs no other hardware.** |

Three findings that change the plan:

1. **The phone is the zero-cost teleop device that exists**, and its reference implementation is Apache-2.0. It writes *absolute end-effector* poses (`verified`), so it forces a proper IK step — work we need anyway.
2. **SpaceMouse is the best first device for a desk with no arm.** Its documented limitation is honest: roll and pitch are confusing to drive, so practitioners constrain to 4-DoF (x, y, z, yaw) for pick-and-place (`verified`). Ship that as the default, not as a caveat in a doc.
3. **The arm path and the phone path share one IK requirement** (`verified`), which the repo does not have (A.4).

#### A.3.3 Sim-generated demonstrations

| Project | Licence | What it does |
|---|---|---|
| [robosuite](https://github.com/ARISE-Initiative/robosuite) | MIT (`verified`) | the Franka sims every imitation benchmark uses |
| [RoboCasa](https://github.com/robocasa/robocasa) | MIT (`verified`) | kitchen scenes, 100+ tasks — the best everyday-room assets under a permissive licence |
| [ManiSkill3](https://github.com/mani-skill/ManiSkill) | Apache-2.0 code, **assets CC BY-NC 4.0** (`verified`) | GPU-parallel manipulation; **assets forbid commercial use** — reference, not a redistribution source |
| [Genesis World](https://github.com/Genesis-Embodied-AI/genesis-world) | Apache-2.0 (`verified`) | multi-physics, imports URDF/MJCF/USD, claims an Apple-Metal compiler path |
| **[MimicGen](https://github.com/NVlabs/mimicgen)** | **NVIDIA licence: "non-commercially", research or evaluation only** (`verified`, §3.3) | The best synthetic-demo generator in the field and **we cannot ship it.** Read it, reimplement the idea, do not vendor it |

That reimplementation is cheap: MimicGen's insight is that a demonstration is a sequence of *object-relative* segments, and once you have segmentation you can replay each segment from a new initial state. Kepler already records rollouts (`sim/rollout.py`) and takes land as objects (`src/shared/take.ts:19-45`). `opinion`: about 300 lines once a scene can be reset with a sampled initial state — permissive by construction.

#### A.3.4 Public datasets

| Dataset | Licence (`verified`) | Size | How it arrives |
|---|---|---|---|
| **LeRobot Hub** | per-dataset; format Apache-2.0. LeRobot's paper reports **SO-101: 58,299 episodes across 3,965 repos** (`verified` table; which column is repos is `inferred`) | hundreds of GB | **native** — already readable |
| **DROID** | **CC BY 4.0** | RLDS 1.7 TB, raw 8.7 TB, **`droid_100` = 100 episodes, ~2 GB** (`verified`) | `droid_100` must be the shipped demo corpus: the only in-the-wild dataset small enough for a laptop |
| **Open X-Embodiment** | code Apache-2.0, materials **CC BY 4.0**, per-dataset terms differ (`verified`) | 1M+ trajectories, 22 embodiments | RLDS — needs offline conversion (A.5) |
| **BridgeData V2** | **CC BY 4.0** per project page, repo MIT, the top LeRobot mirror says apache-2.0 (`verified` — three strings on one corpus) | ~400 GB | via a LeRobot mirror |
| **LIBERO** | code MIT, **datasets CC BY 4.0** (`verified`) | ~100 tasks | already the repo's fixture lineage (`KNOWN-DEFECTS.md:586`) |
| **RoboMimic** | **MIT** (`verified`) | 5 tasks, HDF5, small | ideal second fixture: exercises the ALOHA reader shape |
| RoboSet / RoboHive | could not confirm (`inferred`: historically research-oriented) | large | unavailable until checked |

Viewing is integration, not build: [Rerun](https://github.com/rerun-io/rerun), Apache-2.0 (`verified`), is the field's viewer for video + joints + point clouds on one timeline. Export a `.rrd` from a take and hand off rather than rebuilding a timeline. Layer 16 owns that call.

### A.4 What already exists in this repository

The strongest part of the report: much of the data engine is here, and it is the good kind of code — it refuses rather than guesses.

| Capability | Where | What it actually does |
|---|---|---|
| LeRobot v3 reader | `src/main/lerobot/index.ts`; types `src/shared/lerobot.ts:10-61` | reads `meta/info.json`, per-episode offsets, video spans; computes rather than trusting the dataset's own summary |
| Structural verify | `src/main/lerobot/index.ts:325-400` | ~12 checks: episode/frame/task counts, fps > 0, every episode names a task, dense indices, **row ranges tile with no gap**, chunk and video files exist |
| **Six quality checks** | `src/main/audit/checks.ts:34,51,87,131,161,191` | `cadence` (±20% of declared rate, `:10`), `skew`, `joint-range`, `resolution`, `stall` (same state *and* action ≥3 frames, `:146-160`), `duplicate-initial-state` (across the set, `:183-199`) |
| **Nine at-the-wrist checks** | `src/renderer/src/stations/record/wrist-gate.ts:1-20` | run before the arm is released; **never blocks**; a check with no input reads `none` with a reason, never `pass` |
| The intake ladder | `src/shared/intake.ts:28`, `src/main/intake/detect.ts:28` | detects LeRobot, rosbag2, MCAP, ROS1 bag, DROID, UMI zarr, ALOHA HDF5 from markers on disk **and reports the evidence** |
| **Holes are named, never filled** | `src/shared/intake.ts:15,51` | `IntakeHole` carries a sentence: a zero for a missing action column is later indistinguishable from a robot that did not move |
| ALOHA / UMI readers | `src/main/intake/aloha.ts:26-60`, `umi.ts:1-30` | HDF5 through the provisioned venv so h5py is a known absence; a zstd chunk is a **named hole**, the mp4s beside the arrays are a hole that says the corpus carries no pixels |
| Writes a v3 table | `src/main/intake/corpus.ts:112-190` | an imported corpus is written **as LeRobot v3** into `.kepler/intake` — a conversion produces something the app already reads |
| Content-hash dataset diff | `src/shared/data-diff.ts:1-40` | diffs **by episode content hash, not filename**; distinguishes moved, changed, added |
| Checkpoint shelf | `src/shared/shelf.ts:1-20` | reads safetensors headers without loading weights; knows a `resume` cell from `weights-only` |
| Fossil ingest | `src/shared/fossil.ts:1-30` | reads a lab's existing `outputs/train/<date>/<time>_<job>` and says which files it could not read |
| Vocabulary join | `src/shared/vocabulary.ts:22,234` | model joints (URDF **or MJCF**) × state names × policy width |
| The rig protocol | `sim/rig.py:11-19`; `src/main/rig/agent.ts:122-134` | six calls: `connect`, `capabilities`, `record`, `state`, `act`, `reset`, `capture`. **A real arm plugs in behind the same six** (`sim/rig.py:3-8`) |

**What is genuinely missing:**

1. **No inverse kinematics.** `grep -riE "inverse kinematics|jacobian|solveIk"` over `src/` and `sim/` returns nothing (`verified`). The spatial station has forward kinematics only — `linkFrames`, `segmentsFor`, `toolPoint` at `src/renderer/src/stations/spatial/kinematics.ts:117-156`. Every non-joint-space device needs IK, so this is the layer's first work item.
2. **No recorder.** The rig can `act` and `capture`, takes exist, corpora can be written — but nothing turns a live session into a dataset (`verified` by absence of `addFrame`/`saveEpisode`/`writeDataset`).
3. **No Hub client**, and **no RLDS rung** (DROID is read in parquet form only).
4. **No action↔state consistency check.** The six checks cover clock, range, resolution, stalls and duplicates. None asks whether the action at frame *t* predicts the state at *t+1* — the single most valuable check a demonstration set can get, and the one that catches a mis-signed joint or an off-by-one alignment.
5. **No success field on a demonstration.** `Take.success` is three-valued and honest (`src/shared/take.ts:31-37`), but a demo is assumed good because a human made it — exactly the assumption that produces a bad dataset.

### A.5 Blockers and the workaround for each

| Blocker | Workaround today, at $0 | What changes when it is real |
|---|---|---|
| **No robot arm** | The sim rig *is* an arm behind the same six calls (`sim/rig.py:3-8`). Record teleop on a simulated SO-101. Every artefact is real; only the physics is synthetic. | A $230–300 pair is a *device driver*, not a redesign: new `capabilities`, new `record` payload, same session. The rig record's device half already has slots for serials, firmware, limits and calibration dates (`src/shared/rig.ts:53-120`). |
| **No GPU** | Collection needs none. The 20 Hz loop leaves headroom on 8 threads (`sim/rig.py:63`); 40 × 300 frames of 340×340 is what the PNG ring already does. | Nothing. GPU changes training (Layer 7), not collection. |
| **No teleop hardware** | Keyboard (inadequate: 2 axes at a time), **phone over WebXR/ARKit ($0)**, **SpaceMouse ($179) if owned**. Start with the phone: absolute 6-DoF is the right signal. | SpaceMouse adds precision on translation and wrist yaw; VR adds a head-coupled view, an ergonomics win rather than a capability win. |
| **UMI's camera is discontinued** | Do not build UMI (`verified`: Hero9/10 hard to buy, Hero13 unsupported). | The phone gives the same "record without a robot" property for $0. |
| **OXE/DROID arrive as RLDS** | **Convert on free compute**: a Kaggle notebook (the build already has a working driver, `scripts/kaggle-train.mjs`) reads RLDS and writes LeRobot v3, which we download and read natively. The laptop never parses a tfrecord. | Nothing structural. |
| **`tensorflow` on Intel macOS** | Avoided entirely by the above. `inferred`: TF dropped macOS x86_64 wheels in the 2.16 era, and the Python window is pinned 3.10–3.13 (`src/shared/environment.ts:37-43`). | — |
| **World-model synthetic data** | **The honest crux:** a video model produces pixels, not actions (`opinion`). The usable version at $0 is *simulator* randomization — same demonstration, lighting, texture, mass and friction resampled in MuJoCo. Real augmentation with real labels. Layer 5 owns the GPU path. | With a GPU and Cosmos-class weights, synthetic video becomes training data whose actions come from the sim that made the frames. Until then the sim *is* the world model. |
| **No operator skill** | Scripted demos first — the app already launches a scripted controller (`sim/rollout.py`) — then teleop. A scripted demo with randomized initial states is legitimate and repeatable, which a human operator is not. | A trained operator is the asset; the software does not change. |

### A.6 Rough size of work

| Work item | Weeks | Depends on |
|---|---|---|
| IK for a 6-joint chain (damped least squares on the existing FK) with a reachability refusal, not a clamped pose | 1.0 | `kinematics.ts` |
| One `TeleopSource` interface over keyboard / SpaceMouse / phone / leader arm, on a clock, with a dead-man switch | 1.0 | IK |
| The recorder: live session → LeRobot v3 incrementally, attempt id per session, rig record beside it | 1.5 | LeRobot writer (`corpus.ts`), rig session |
| Wrist gate wired to the live buffer (nine checks already written) | 0.5 | recorder |
| Hub client: fetch by repo id, cache, resolve `dataFilePath` against the dataset root (CREW.md has the rule) | 1.0 | — |
| RLDS → v3 conversion kernel on Kaggle, plus a `--from-file` import | 1.0 | Kaggle driver |
| Two new checks: action/state consistency, camera-camera colour agreement | 1.0 | — |
| Demo generator: subtask segmentation + object-relative replay | 2.0 | a resettable scene → **Layer 3** |
| **Total** | **≈ 8 weeks** | |

---

## Part B — Layer 3: Robot And Scene Description

### B.1 What engineers actually do today

**URDF is the interchange format and everyone hates it.** `opinion`, and the evidence is the ecosystem: no closed loops, no actuator model, no sensor model, no scene semantics, no units declaration.

The real workflow, `opinion` informed by the tools:

1. A mechanical engineer models the robot in **CAD** — SolidWorks in industrial shops, Onshape in startups because it runs in a browser and has an API, Fusion in between (`inferred` from the tools' own docs).
2. Someone runs an **exporter plugin**: `sw_urdf_exporter` (Windows only), `fusion2urdf` (a Fusion script), or `onshape-to-robot` (headless, hits the Onshape API). All are lossy on units, inertia, axis sign, mesh scale, and which mate became which joint.
3. **A human hand-fixes the URDF.** Nobody budgets for this and everybody does it.
4. The sim team maintains a **second model** — MJCF for MuJoCo, USD for Isaac — that drifts from the URDF, with no test saying the two robots are the same robot.
5. The **scene** is not described at all. It is authored in a GUI, in Blender, or by hand in a `<worldbody>`.

The failure this produces is the one the vocabulary join exists to catch: **six names in the dataset, seven joints in the model, seven inputs in the policy, the mismatch completes, the loss looks plausible, nothing raises** (`src/shared/vocabulary.ts:1-11`).

### B.2 What the Kepler version looks like from the user's seat

> **Operator:** "make the arm pick up the red cup and put it in the drawer."

Kepler does not start training. It establishes what "the arm", "the cup" and "the drawer" are, and shows the answer as facts before asking for anything.

```
The sentence names four things. Three are here, one is not.

robot    SO-101, 6 joints, from fixtures/so101/so101_new_calib.urdf
         6 of 6 commands match the policy's input width. no divergence.
table    built from a box. 1.20 × 0.60 × 0.04 m at 0.75 m.
drawer   a box on a slider joint, 0.40 m travel, on the table's right apron.
red cup  two cylinders (no mesh needed). radius 0.04 m, height 0.10 m, red.
         mass 0.12 kg — assumed, not measured, and marked as assumed.
         ⚠ "pick up" needs a grasp. this gripper opens 0.05 m; the cup is
           0.08 m across. it will not fit.

three assumed numbers are in this scene. [show] [accept] [change one]
```

That warning is the product: the sentence was physically impossible before a single training run, and chasing it would have cost two days and a GPU quota. Then *"build it"*: Kepler writes an MJCF scene beside the task spec, opens it, and the person watches the arm reach for a cup it cannot hold.

The other direction matters as much — "this URDF is from my CAD":

```
imported robot.urdf — 9 links, 8 joints, 0.00 kg total mass
⚠ every link's inertia is zero. MuJoCo will refuse, or the robot will fly.
  fix: [uniform density 800 kg/m³] or [kinematic-only, accept no dynamics]
mesh scale: assimp says millimetres, the URDF says metres → ×0.001 applied.
  this changes the arm's length by 1000×, so it is printed, not hidden.
```

### B.3 Open-source projects to integrate rather than rebuild

#### B.3.1 The formats

| Format | Licence of the implementation | Verdict |
|---|---|---|
| **URDF** | ROS spec; connectors MIT/BSD | input format, never the internal one: no units, no closed loops, no actuators, no sensors |
| **MJCF** ([MuJoCo](https://github.com/google-deepmind/mujoco)) | **Apache-2.0** (`verified`) | **canonical**: actuators, sensors, contact parameters, materials, keyframes, and a compiler that validates at load |
| **USD** ([usd-core](https://pypi.org/project/usd-core/)) | **LicenseRef-TOST-1.0, not an OSI licence** (`verified` from PyPI) | **export target only**; y-up, metres-per-unit, layer composition. Do not make the product depend on it |

`opinion`: MJCF is the right hub because it is the only one of the three where an actuator and a sensor are part of the description rather than a parallel file.

A verified consequence nobody mentions: **MuJoCo 4.0.1 ships no macOS x86_64 wheel.** PyPI lists `mujoco-core` 4.0.1 for `macosx_11_0_arm64` only, while `mujoco` 3.4.0 publishes `macosx_10_16_x86_64` for cp310–cp313 (`verified`). On this Intel Mac the pin is **MuJoCo 3.4.0**; 4.0 (speculative contacts, native deformables) lives in a Linux container or a Kaggle kernel. `inferred` that this holds until the machine changes — and it is a reason to keep every MuJoCo call behind one file, which is already this build's habit (`src/main/sim/index.ts:1-25`).

#### B.3.2 Conversion tooling — and exactly where it breaks

| Tool | Licence (`verified`) | Breaks where |
|---|---|---|
| [urdf2mjcf](https://github.com/kscalelabs/urdf2mjcf) | **MIT** | best of the three; still guesses inertials, does not fix mesh units |
| [urdf-to-mjcf](https://github.com/discoverse-dev/urdf-to-mjcf) | **MIT** | new (2026); drags in coacd + pymeshlab — bad for a laptop |
| [ipa320/urdf2mjcf](https://github.com/ipa320/urdf2mjcf) | **BSD-3-Clause** | minimal: no mesh post-processing, no inertia repair |
| [mujoco-usd-converter](https://github.com/newton-physics/mujoco-usd-converter) | **Apache-2.0** | needs `usd-core` (TOST-1.0) |
| MuJoCo's **own** URDF loader | Apache-2.0 | docs: extensions are "still limited", and "in practice it is usually sufficient to convert the URDF to MJCF once" (`verified`) |
| MuJoCo's **native USD import** | Apache-2.0 | **"experimental and subject to frequent change"** (`verified`) — never the only path |

**The break list:**

- **Units.** URDF's metre is a convention, not a field, and exporters write whatever the CAD document used. A mesh 1000× too large does not error — it produces a robot that reaches nothing. **The most expensive silent error in the layer**, and it must be a printed fact rather than a fix.
- **Inertia.** Exporters emit zero or garbage `<inertial>`. MuJoCo rejects zero mass; a garbage tensor vibrates. Workaround, made explicit: uniform density, or kinematic-only.
- **`<transmission>`** is not simulation, and both MuJoCo and Isaac must strip it (`verified`). The repo's reader already does (`src/renderer/src/stations/spatial/urdf.ts:73-79`).
- **Mimic joints** are dropped by nearly every converter, silently turning a two-finger gripper into one that cannot close. `inferred`.
- **Non-convex meshes.** MuJoCo needs convex collision geometry; every importer either decomposes (slow) or hulls (wrong for a cup). That is why one converter depends on coacd.
- **Up-axis.** URDF and MJCF are **z-up**, USD is **y-up**. Every round trip needs a rotation; getting it wrong lies the robot on its side, which at least fails visibly.
- **Closed loops.** URDF is a tree, so a four-bar or delta cannot be represented; MuJoCo can (`<equality>`, tendons). `inferred` from both specs.

#### B.3.3 Model libraries

| Source | Licence | What it gives |
|---|---|---|
| **[mujoco_menagerie](https://github.com/google-deepmind/mujoco_menagerie)** | **mixed per model: Apache-2.0, BSD-2, BSD-3, MIT** (`verified`) | Franka FR3/v2, UR5e/UR10e, xArm7, Robotiq 2F-85, Allegro, Shadow, Unitree G1/H1/Go1/Go2, Booster T1, Apptronik Apollo, FANUC CRX-5iA, **and `robotstudio_so101` (Apache-2.0)** — the exact arm this repo already models |
| [ArtVIP](https://huggingface.co/datasets/X-Humanoid/ArtVIP) | **Apache-2.0** (`verified`, HF card) | **476 digital-twin articulated objects** — drawers, cabinets, fridges, taps. The permissive answer to "I need a drawer with a real hinge" |
| [SO-ARM100](https://github.com/TheRobotStudio/SO-ARM100) | **Apache-2.0** (`verified`) | the URDF already in the repo, plus siblings |
| PartNet-Mobility | research-oriented, `inferred`, unverified | ~2k articulated objects; check first |
| Objaverse | **mixed; a substantial subset CC BY-NC** (`verified` in the sense that commercial-safe filters exist for it) | every rigid object imaginable, at a licence risk |

#### B.3.4 Scene from a sentence

Three 2026 systems do exactly this, and their designs agree — which is the useful part.

| System | Licence | Design | Blocker for us |
|---|---|---|---|
| [**SR-Platform**](https://arxiv.org/abs/2605.14700) | paper only | LLM orchestrator → structured scene plan; asset forge; layout architect; **deterministic MJCF bridge**. **5-object scenes, median ~50 s, 30–40 s cached** (`verified`) | none for the design; no code |
| [**SceneSmith**](https://github.com/nepfaff/scenesmith) | **MIT** (`verified`) | agentic, retrieval (HSSD) or generated assets (SAM3D) | **needs a 32 GB GPU and an OpenAI key** (`verified`) — unusable here |
| [**EmbodiedGen**](https://horizonrobotics.github.io/EmbodiedGen/) | **Apache-2.0** (`verified`) | one **URDF intermediate → URDF / USD / MJCF**, VLM-inferred scale, mass, friction | GPU pipeline |

The converged architecture is also the cheap one: **the language model writes a plan, deterministic code writes the scene.** SR-Platform's slowest stage was asset generation, not planning (`verified`). If the plan is the object and the assets are primitives plus a library, the whole thing runs in milliseconds on this laptop and the model never emits XML it could get wrong.

The worked example the brief asks for, needing **zero downloads**:

```jsonc
// what the model emits — intent, not geometry code
{
  "units": "m", "up": "z", "origin": "robot base",
  "robot": { "ref": "menagerie:robotstudio_so101", "base": [0, 0, 0.75] },
  "objects": [
    { "id": "table",  "prim": "box", "size": [1.20, 0.60, 0.04], "at": [0, 0, 0.75], "static": true },
    { "id": "drawer", "prim": "box", "size": [0.36, 0.06, 0.12], "at": [0.30, 0.26, 0.71],
      "joint": { "type": "slide", "axis": [0, 1, 0], "range": [0, 0.40] }, "parent": "table" },
    { "id": "cup",    "prim": "cylinder", "radius": 0.04, "half_height": 0.05,
      "at": [0.18, -0.10, 0.85], "mass_kg": 0.12, "material": { "rgba": [0.8, 0.05, 0.05, 1] } }
  ],
  "task": { "instruction": "pick the red cup and put it in the drawer",
            "success": "cup centroid inside drawer interior AABB AND gripper open",
            "assumed": ["cup mass", "drawer friction", "table height"] }
}
```

Four things make that plan honest, and each is a rule the repo already holds:

1. **`assumed` is a list, not a footnote**, so the surface prints `three assumed numbers are in this scene` the way `rig.ts:240` prints a device absence.
2. **A cup is two cylinders**, because MuJoCo has no boolean subtract (`inferred` from MJCF's primitive set). One cylinder for the wall, one for the cavity — or a mesh. Getting this wrong ships a "cup" that is a solid plug and a policy that knocks it over, and nobody notices.
3. **A drawer is a slide joint with a range**, and the success predicate reads the joint, not the object's position.
4. **The robot's base sits at table height**, and a reachability check fails the plan before the scene is built — the same "refuse, do not clamp" rule the reconstruction already follows (`src/shared/reconstruction.ts:1-14`).

### B.4 What already exists in this repository

| Capability | Where | What it does |
|---|---|---|
| **URDF parser** | `src/renderer/src/stations/spatial/urdf.ts:1-156` | joints, parent/child, `<origin xyz rpy>`, `<axis>`, `<limit>`; strips `<transmission>` and `<gazebo>`; **refuses a joint with no parent rather than placing it at the origin** (`:5-10`, `:73-79`) |
| **Forward kinematics** | `src/renderer/src/stations/spatial/kinematics.ts:22-156` | matrix ops, `originTransform`, `axisAngle`, `linkFrames`, `segmentsFor`, `toolPoint`, `clampPose` |
| **A real arm, checked against its file** | `so101.ts:16-87`; `fixtures/so101/so101_new_calib.urdf`; `fixtures/so101/PROVENANCE.md` | the published SO-101 URDF **copied byte for byte** at a named commit, Apache-2.0 with the licence beside it. `tests/so101-urdf.test.ts` fails if the shipped joint table disagrees **by any digit** |
| **MJCF reading** | `src/shared/vocabulary.ts:228-234`, `src/main/vocabulary/index.ts:113-158` | reads a `<mujoco>` element's actuated joints; **refuses arbitrary XML by name** (`:154`) rather than mistaking a config for a model |
| **The vocabulary join** | `src/shared/vocabulary.ts:1-286` | model joints × state names × `modality.json` slices × policy width, and where they diverge |
| **Rig record v2, the device half** | `src/shared/rig.ts:36-181` | serials, firmware, zero offsets, encoder resolution, gear ratios, declared vs observed limits, intrinsics **with the date taken**, extrinsics, loop period and tail, clock domain. **With no arm these are null with a reason that says the arm is simulated** (`:8-16`) |
| **Rig diff** | `src/shared/rig.ts:503-562` | two attempts differing in a joint zero offset are two changes at once |
| **Kinematic reconstruction** | `src/shared/reconstruction.ts:1-304` | drives the *commanded* stream through the model and measures where it and the recorded pose stop agreeing, naming the worst link — explicitly not playback |
| **The sim rig as a device** | `sim/rig.py:1-588` | 2-DoF effector, real PNGs 340×340 decimated from 680, **measured** intrinsics (`:60-64`), 12-frame ring, 20 Hz loop |
| **The viewport's arm** | `SpatialViewport.tsx`, `render.ts`, `lidar.ts` | capsule proxies, ray casting — a real 3D view with no GPU |

**What is missing:**

1. **No scene.** No `<worldbody>`, no table, no object, no scene file, and no MJCF compiler call anywhere (`verified`). The spatial station draws one arm in space.
2. **No MuJoCo in the environment.** Exactly three pins — `gymnasium 1.0.0`, `numpy<2`, `gym-pusht 0.1.8` (`src/shared/environment.ts:25-30`) — and Python 3.10 to below 3.14 (`:37-43`). Adding `mujoco==3.4.0` is one line and one decision.
3. **No conversion of any kind.** Nothing reads USD, nothing writes MJCF; the URDF parser is explicitly a reader for a kinematic view, not a compiler (`urdf.ts:1-8`).
4. **No IK** (A.4) and **no model library** — menagerie covers dozens of robots; we have one, vendored for a test.

### B.5 Blockers and the workaround for each

| Blocker | Workaround today, at $0 | What changes when it is real |
|---|---|---|
| **No real robot's CAD** | Every arm we can name has a published MJCF in **mujoco_menagerie** with a readable per-model licence, including the SO-101 (`verified`). That is a robot library for the price of a clone. | A customer's CAD: `onshape-to-robot` (MIT) works headlessly through the Onshape API — **the only exporter of the three that runs on a Mac with no paid app** (`verified`) |
| **No paid CAD** | **Onshape free tier** (public documents) or **FreeCAD** (LGPL) → STEP → exporter. `inferred` on Onshape's current free terms; the exporter itself is verified MIT. | SolidWorks/Fusion exporters stay a customer-side step: they are plugins inside a paid app on Windows, never part of our pipeline |
| **No USD** | **Do not depend on USD.** `usd-core` is TOST-1.0, MuJoCo's USD support is experimental, and nothing we need today requires it. MJCF in, MJCF out; USD is an export run in a container. | Isaac/Sima deployment: export in the container, or run `mujoco-usd-converter` (Apache-2.0) in a Kaggle kernel |
| **MuJoCo 4.x has no Intel-Mac wheel** | Pin **3.4.0**; keep the import behind one file so a 4.x move is one diff; run 4.0-only checks in the Kaggle kernel. | A Linux runner or a new machine; the pin moves. |
| **No GPU for Isaac Lab / Genesis / SceneSmith** | MuJoCo on CPU is the whole rendering story we need — it already renders 680×680 at 20 Hz here (`sim/rig.py:55-64`). Isaac Lab 3.0 is BSD-3 and ships 17 browser demos that run Newton on the visitor's CPU through WebAssembly (`verified`), but training at scale still wants an NVIDIA GPU (`verified`). | Layer 4 owns it. |
| **No articulated assets** | **ArtVIP: 476 articulated objects, Apache-2.0** (`verified`) covers drawers, doors, fridges, taps. | Customer scenes; the plan schema does not change. |
| **No GPU for photorealism** | Say it plainly: on CPU MuJoCo materials and colours work and photorealism does not. `opinion`: for pick-and-place, the sim-to-real gap is dominated by camera calibration, not by PBR. | Domain-randomized GPU rendering becomes the lever. |

### B.6 Rough size of work

| Work item | Weeks | Depends on |
|---|---|---|
| MJCF as canonical: a writer emitting `<body>/<joint>/<geom>/<actuator>` from a joint tree, with a compile check that **fails loudly with MuJoCo's own error text** | 1.0 | MuJoCo 3.4.0 pinned |
| Model importer with the three repairs as *printed facts*: units, zero inertia, hulled meshes named | 1.0 | writer; `urdf2mjcf` (MIT) wrapped so its guesses are visible |
| Cross-check: URDF and MJCF must produce the same 6 link frames at 20 poses, asserted — generalising `tests/so101-urdf.test.ts` | 0.5 | both importers |
| The **plan schema** (JSON above) with a JSON-Schema and a deterministic plan→MJCF compiler | 1.5 | writer |
| Reachability and fitability checks — the two warnings in B.2 | 0.5 | IK + schema |
| Primitive and library asset resolution, each asset carrying its licence into the scene's provenance | 1.0 | schema |
| URDF export, and USD export **in a container** | 0.5 | writer |
| CAD: `onshape-to-robot` wrapper with an explicit "this needs an API key you own" step | 0.5 | importer |
| **Total** | **≈ 6.5 weeks** | |

---

## Part C — the seam, and what other layers owe these two

1. **Layer 3 → Layer 2.** An action vector means nothing without the model that fixes its order, so the vocabulary join must run at *record* time, not at train time — a dataset recorded against the wrong joint order is unrecoverable, and the check is already written. **Layer 4** owes a resettable scene with sampled initial states (that is what makes demo generation possible). **Layer 6** owes the action convention — absolute joints versus delta end-effector — recorded in the plan, or a phone dataset and a leader-arm dataset are not the same dataset.
2. **Layer 2 → Layer 8.** A dataset carrying its audit flags and exclusions can be *cited*; one that does not, cannot. Exclusions as rows are what make a claim checkable after the fact.
3. **Layer 2 → Layer 15.** Datasets need versions with content hashes, and the repo already diffs by content, not filename (`src/shared/data-diff.ts:1-20`).

One thing I would not build, said now so it is not quietly built later: **a Kepler-native recording format.** LeRobot v3 is the field's container, it is Apache-2.0, the repo already reads and writes it, and a private format would make every public dataset require a conversion we maintain forever.

---

## Part D — the sequence inside these two layers

| Phase | Ships | Weeks | Why this order |
|---|---|---|---|
| **D1** | IK on the existing FK; SpaceMouse or phone teleop of the *simulated* SO-101 | 2.0 | The one missing primitive under every device, and it unlocks teleop, demo generation and the reachability check at once |
| **D2** | The recorder: teleop → LeRobot v3 → six checks → an exclusion row | 2.0 | Closes the loop with no hardware; the first version a lab could use |
| **D3** | MJCF canonical model; URDF→MJCF with the three printed repairs; the URDF-vs-MJCF cross-check | 2.5 | Without it, D4's scenes are hand-written XML and the vocabulary join has nothing to join |
| **D4** | Plan schema and plan→scene compiler; primitives; reachability and fitability warnings | 2.0 | "A table, a drawer and a red cup" — the vision's sentence, true on this laptop |
| **D5** | Real-arm path behind the rig protocol, rig record v2 populated | 1.5 | Needs money for arms, not new architecture; the protocol already anticipates it |
| **D6** | Hub client, RLDS→v3 conversion kernel, menagerie + ArtVIP library | 2.0 | Turns a laptop lab into one that can compare against a thousand datasets |
| **D7** | Demo generation (MimicGen's idea, reimplemented, permissive) | 2.0 | Needs D3+D4; produces the data a GPU-less lab can actually train on |

**≈ 14 weeks** for both layers, of which roughly **4 are shared with Layer 4** (the scene, the resettable environment) and should be built once, by whichever layer reaches it first.

---

### Self check

- **Narrowed to one device?** No — four teleop paths with licences and prices. The desk path is *first* because it works today, not because the others are out.
- **Treated "no arm" as a cut?** No: it is why the sim rig is the primary device, and why the SO-101 pair is a Phase 5 stop rather than a Phase 1 blocker.
- **Dropped a dataset for being big?** No — DROID's 1.7 TB is handled by shipping `droid_100` (2 GB) and converting the rest in a kernel.
- **Dropped part of the layer?** No: the world-model synthetic path is cross-referenced to Layer 5 with the reason the $0 version is simulator randomization — sequencing, not a cut.
- **Weakest claim in the document:** that OXE/DROID RLDS → LeRobot v3 runs in a Kaggle kernel. `inferred` — I did not run it. It is the one step in D6 that could surprise us and should be timeboxed to a day before it is scheduled.

---

# Part II.3 — Layers 4, 11 — simulation, motion planning and control

*Section 03 of `RESEARCH-CURSOR-FOR-PHYSICAL-AI.md`. Written 30 November 2026. Two layers, six sections each, then the seam between them, because on this product they are one thing wearing two names: a planner needs a world to plan in and a simulator needs a controller to be worth running.*

**Two decisions I made rather than asking.** First, the simulator is treated as a **swappable backend behind one protocol**, not as "MuJoCo, eventually Isaac". Second, the planner is treated as a **first-class station in Kepler, not a library call inside the training loop** — because the planner pane is where a robotics engineer will decide whether Kepler is a toy. Both are in the brief's spirit; both change what gets built in weeks 1–8, so I am stating them here rather than burying them.

Assumption stated once: **the Intel Mac can run MuJoCo on the CPU and almost nothing else.** Everything GPU-shaped in this section is designed to run on free Kaggle or Colab compute, shipped there as a notebook the app writes, and read back as JSON lines — the same discipline the app already uses for training (`KEPLER_CONTEXT.md:311`). I verified the wheel situation on this machine rather than guessing it, and the result is sharper than expected; see §A3.

---

## Part A — Layer 4: Simulation

### A1. What engineers at these companies actually do today

**Humanoid teams (Figure, 1X).** Simulation is not where they validate; it is where they *pretrain*. Figure's Helix 02 ships a whole-body prior, S0, trained "entirely in simulation across more than 200,000 parallel environments with extensive domain randomisation", a 10M-parameter network emitting joint commands at 1 kHz, trained on 1,000+ hours of retargeted human motion (`verified`, [figure.ai/news/helix-02](https://www.figure.ai/news/helix-02)). 1X says the same thing in its own words: Isaac Sim and Isaac Lab "generate photorealistic environments where our robots can train and evaluate tasks", with locomotion RL trained at scale in the cloud on Blackwell B200s (`verified`, [1x.tech/discover/nvidia-gtc-2026](https://www.1x.tech/discover/nvidia-gtc-2026)). What that means for a tool builder: at these companies the simulator is a *training factory*, and its output is judged by one number — did the policy transfer to the real robot. Nobody in that building can tell you which of two sim configs produced the better policy without a week of real-robot trials (`inferred` from how the pipelines are described; none of them publish an A/B over sim parameters).

**The drone and defence side (Anduril, drone companies, autonomy teams).** The unit of work is not a scene, it is a SITL session: PX4 or ArduPilot firmware, software-in-the-loop against a physics model, then hardware-in-the-loop with the real autopilot on a bench, then flight test. PX4 1.17.0 is the stable release (13 May 2026, BSD-3-Clause) and ships a headless simulator, **SIH**, that has no external dependencies at all, plus a Gazebo Harmonic package and Docker images (`verified`, [docs.px4.io — prebuilt SITL packages](https://docs.px4.io/main/en/simulation/px4_sitl_prebuilt_packages)). ArduPilot is the other half and is **GPL-3.0** (`verified`, [software matrix](https://www.roboticsfieldguide.com/reference/software/)) — which matters enormously for a product that ships code, see §A3.

**Industrial robotics.** Offline programming: a cell model in the vendor's tool, a program generated against it, a slow verification run on the real cell at reduced speed. The model and the cell drift, and nothing records *which version of the model the program was generated against*. The free stack is MoveIt 2 + Gazebo, and it is what every startup here builds on first (`inferred`; MoveIt's docs position it that way and I found no survey).

**Surgical robotics.** A genuinely different shape: research groups get a decommissioned da Vinci through the Intuitive Foundation's dVRK programme, more than 40–50 institutions across 10 countries, and build on `sawIntuitiveResearchKit` and cisst (`verified`, [intuitive-foundation.org/dvrk](https://www.intuitive-foundation.org/dvrk/), [dvrk paper](https://dvrk.readthedocs.io/main/_downloads/9683617c64441c859ce00aa9adc0c6d1/xu-wu-deguet-kazanzides-dVRK-Si-ISMR-2025.pdf)). The licence is the JHU CISST Software License 1.0 with MIT robot models (`verified`, [growbotics dVRK page](https://robotics.growbotics.ai/projects/hardware/dvrk)). These teams care about *millimetres and contact forces*, which is a simulator-fidelity problem MuJoCo is unusually good at and a rendering problem nobody is.

**World-model labs and university labs.** Simulation is now used both as a data source and as the *judge* of a video model's physical plausibility — a generated rollout that violates contact is worthless, and the only automated check is to step the same initial state in a rigid-body engine and compare (`opinion`; I found no canonical paper stating this as a pipeline). Labs run MuJoCo, PyBullet, ManiSkill or Isaac Lab plus ROS 2 and W&B, and the everyday cost is that **six tools have six notions of what an environment is**, so moving one result between them is a week that produces no paper (`opinion`, which is why `gymnasium` exists).

**The friction that is actually a product opportunity.** Across all of them, four things are consistently bad:

1. **Nobody records which simulator version, which contact solver settings, and which timestep produced a number.** A policy evaluated at dt=2 ms in MuJoCo and dt=16 ms in Isaac is not the same policy, and no tool in the stack makes that visible on the claim.
2. **Reset is never the same twice.** The arm's start pose, the object's pose, the lighting — in sim these are all seeds, and in the tools they are all implicit.
3. **The sim-to-real gap is measured once, by hand, in a spreadsheet.**
4. **A scene takes days.** Building "a kitchen counter with a red cup and a drawer" is CAD plus MJCF plus material tuning.

Kepler's angle on all four is the same angle it already takes on datasets: **make the provenance a first-class hashed record, and make the absence of a measurement say so in a sentence.** That instinct is already in this repository (`src/shared/rig.ts:10-21`) and it generalises to simulators cleanly.

### A2. What the Kepler version looks like from the user's seat

The user types: **"make the arm pick up the red cup and put it in the drawer."**

What Kepler does, in order, visibly:

- **It writes a scene file and shows it to them.** A MJCF (or USD, if Isaac is the chosen backend) generated from the sentence, with the objects named in the sentence as named bodies in the file. The file is editable in the code pane and belongs to the project, like every other artefact here.
- **It picks a backend and says why, in one line.** Something like: `MuJoCo 3.3.7 · CPU · chosen because this machine has no GPU and the contact model is the one that matters for a grasp`. Not a dropdown that defaults to whatever installed — a *decision with a reason*, and a dropdown to overrule it, and the overrule recorded.
- **It shows the run sheet before it runs.** Episodes, seed, dt, solver iterations, domain randomisation ranges, and an expected wall-clock estimate on this machine. This mirrors the Train station's existing launch panel (`src/renderer/src/stations/train/LaunchPanel.tsx`).
- **It runs.** A live strip, the same shape as the existing capture strip: frames from the sim camera at their real rate, joint traces, and the environment's own success predicate per episode rather than a pass mark Kepler invented.
- **It gives them a claim, and the claim names the simulator.** Not "83% success" but "83% success, 40 episodes, ±8.7 pp at 95%, MuJoCo 3.3.7, dt 2 ms, seed 41, scene hash `blake3:…`, solver `Newton, 100 iters`". Change any of those and the claim is a different claim, which is the whole point.

What they *don't* see: no `conda activate`, no `pip install isaacsim`, no 4 GB download before the first useful second, no Python traceback in a terminal.

The second thing they can type is the thing that makes it Cursor rather than a viewer: **"the grasp keeps slipping at the wrist, try the other fingertip material and tell me if it actually helped."** That is a two-episode-count question answerable in sim in four minutes, and Kepler answers it with an interval and a `not a difference` verdict if the interval straddles zero — the arithmetic the sequential stop rule in `sidecar/src/seq.rs` already gives us.

### A3. Open-source projects to integrate rather than rebuild

#### The backends

| Project | Licence | Version / maturity | What it does for us | On this Mac? |
|---|---|---|---|---|
| **MuJoCo** | Apache-2.0 (`verified`, [release page](https://github.com/google-deepmind/mujoco/releases)) | 4.0.1, 11 Nov 2026; mature, the default for contact-rich manipulation research | The reference backend. MJCF, fast contacts, CPU-only stepping, good soft-body and tendon models | **Only 3.3.7 by pip.** See the finding below. |
| **mujoco-menagerie** | Apache-2.0 models (`verified`, [PyPI 2026.11.4](https://pypi.org/project/mujoco-menagerie/)) | Actively updated; ~70 robot models | The robot library. Frankas, Kinovas, UR5e, Unitree quadrupeds, Shadow hands — this is what makes "the arm" mean a real arm | Yes, pure Python wheel |
| **MuJoCo Warp / MJX** | Apache-2.0 / Apache-2.0 (`verified`) | `mujoco-warp` 4.0.1; MJX mature | Thousands of parallel envs on GPU. The thing Isaac Lab competes with, now that it is a Newton solver | **No.** No macOS wheel for `mujoco-warp`; MJX's `jaxlib` stopped shipping x86_64 macOS wheels after 0.4.38 (`verified` by PyPI query). Cloud only. |
| **MuJoCo Playground** | Apache-2.0 (`verified`) | RSS 2025 paper, actively developed | Ready-made locomotion/manipulation RL envs with sim-to-real workflows; a shortcut to "our policies are competitive" demos | Via MJX, so no |
| **Newton** | Apache-2.0 (`verified`, [newton-physics/newton](https://github.com/newton-physics/newton)) | Linux Foundation project, Disney Research + DeepMind + NVIDIA; Isaac Lab 3.0's backend alongside PhysX | The direction the ecosystem is moving. Integrating it via Isaac Lab means we inherit it for free | **No**, Warp is CUDA |
| **Isaac Sim** | Apache-2.0 source **plus** NVIDIA's additional licence for Omniverse Kit and assets (`verified`, [LICENSE](https://github.com/isaac-sim/IsaacSim/blob/main/LICENSE), [licence FAQ](https://docs.isaacsim.omniverse.nvidia.com/latest/common/license-faq.html)) | 6.2.0 GA, 14 Oct 2026 | Photoreal rendering, PhysX, ROS 2 bridge. The backend whose numbers humanoid companies trust | **No macOS at all** (`verified`, two sources). Cloud/Kaggle-hosted only. |
| **Isaac Lab** | BSD-3-Clause, `isaaclab_mimic` Apache-2.0, and **cuRobo is proprietary** (`verified`, [docs.nvidia.com/isaaclab/references/license](https://docs.nvidia.com/isaaclab/references/license)) | 3.0.0 GA, 20 Oct 2026 (`verified`, [NVIDIA newsroom](https://nvidianews.nvidia.com/news/nvidia-advances-isaac-platform-for-general-purpose-robotics-with-new-reference-humanoid-frameworks-simulation-pipelines-and-data)) | GPU-parallel RL/IL. Newton or Isaac Sim backend | No. Linux/Windows + NVIDIA GPU |
| **Genesis World** | Apache-2.0 (`verified`, [repo](https://github.com/Genesis-Embodied-AI/genesis-world)) | 1.5.0; Python ≥3.12,<3.15; "single laptop kernel to datacenter GPUs" | The interesting one: a real CPU backend, URDF/MJCF/USD/OBJ/GLB import, its own renderer (Nyx), built-in GUI | **Blocked on torch.** Genesis requires PyTorch; torch's last Intel-mac wheel is 2.2.2 (`verified` by PyPI) and Genesis wants modern torch. Cloud only. |
| **ManiSkill 3 / SAPIEN** | Apache-2.0 code, **assets CC BY-NC 4.0** (`verified`, [repo](https://github.com/mani-skill/ManiSkill/)) | Mature, manipulation-focused, big task library | Its system-support table says the quiet part: **MacOS — CPU sim ✅, GPU sim ❌, rendering ✅** (`verified`, [install docs](https://maniskill.readthedocs.io/en/latest/user_guide/getting_started/installation.html)). The only GPU-era stack that admits it runs on a Mac. | CPU sim yes; the demo assets are non-commercial, so ship the *framework*, never the assets |
| **PyBullet** | zlib (`verified`) | 3.2.7 on PyPI (30 Jan 2025), last GitHub release 3.25 (Apr 2022) — **slowing** (`verified`, [software matrix](https://www.roboticsfieldguide.com/reference/software/)) | Legacy URDF loading, `p.DIRECT` headless, a thousand papers' worth of envs | PyPI wheel is Linux-x86_64 only; conda-forge covers macOS (`verified`) |
| **Gazebo (Jetty)** | Apache-2.0 (`verified`) | gz-sim 10.7.0, LTS to May 2031 | The ROS 2 default; SDF worlds; the only realistic path to "runs in the same world as your ROS 2 stack" | Best-effort on macOS, arm64 Homebrew (`verified`). Use it in the Linux sidecar path, not on the laptop. |
| **PX4 SITL (+ SIH)** | BSD-3-Clause (`verified`) | 1.17.0 stable (13 May 2026); 1.18.0-rc2 in test | Drones. SIH is headless and dependency-free; Gazebo Harmonic for sensors | **Yes.** The macOS dev env installs Gazebo via pixi/conda-forge and PX4 CI runs it on Apple Silicon; Intel is not in CI (`verified`, [docs.px4.io — macOS dev env](https://docs.px4.io/main/en/dev_setup/dev_env_mac)) |
| **Project AirSim** | MIT (`verified`, [iamaisim/ProjectAirSim](https://github.com/iamaisim/ProjectAirSim/)) | Microsoft discontinued it in 2025; former MS engineers run it at IAMAI; v0.2.0 (Jun 2026), UE 5.2/5.7 only, PX4 pinned to 1.12.3 | Unreal-grade drone scenes, sensors, JSBSim fixed-wing | No (Unreal + Linux/Windows) |
| **Cosys-AirSim** | MIT (`verified`-secondary, [drone-sim reference doc](https://github.com/teapotlaboratories/drone-sim/blob/main/docs/history/reference/04_ue5_stack_architecture.md)) | Actively maintained, UE5.4/5.5 | The strongest live Unreal option; GPU-LiDAR, radar, event cameras | No |
| **Flightmare** | MIT (`inferred`, [uzh-rpg/flightmare](https://github.com/uzh-rpg/flightmare/)) | Research release, last real update 2020 — do not build on | Quadrotor RL at scale, decoupled render/physics | No |
| **Webots** | Apache-2.0 (`verified`) | R2025a (Feb 2025); nightly only since | Teaching, huge built-in robot library | macOS 12–14 (`verified`) — an old-OS risk on 26.5 |

#### The finding that changes the plan

I ran the resolver rather than trusting the changelog, and this is the most useful paragraph in this section:

> **MuJoCo 4.x does not install on this Mac.** `pip install mujoco==4.0.1` resolves to a `py3-none-any` shim that depends on `mujoco-core==4.0.1`, and **every** macOS wheel of `mujoco-core` 4.0.1 is `macosx_11_0_arm64`. An explicit `pip download mujoco-core==4.0.1 --platform macosx_11_0_x86_64` returns *no matching distribution* (`verified`, run on this machine, 30 Nov 2026). `mujoco==3.3.7` downloads fine as `mujoco-3.3.7-cp312-cp312-macosx_10_16_x86_64.whl` (`verified`, same run).

So: **pin `mujoco==3.3.7` on the laptop and `mujoco-core==4.0.1` on cloud/Jetson-class Linux.** That is one line in `SIM_PACKAGES` (`src/shared/environment.ts:25`) and it must be a *per-platform* pin, not a global one — the first time a backend pin has to be conditional, which is itself a small design decision worth taking now. The alternative, building MuJoCo 4 from source with CMake on the Intel Mac, is real work and buys nothing that 3.3.7 does not already do for a 5-DoF arm.

A second measurement: this machine's `python3` is **3.15.2**, outside the app's own supported window of 3.10–3.14 (`src/shared/environment.ts:42-43`). The simulator vault must therefore be built from a `uv`-managed 3.12, not from `python3` on `PATH`. That is a real blocker with a one-line fix, and it will bite anyone who tries the app on a fresh Mac in 2027.

#### What the abstraction has to model

This is the heart of the layer, and the answer is not "step". A backend-agnostic interface has to model **eight** things, and I list them because each one is a place where two simulators disagree in a way that quietly changes a claim:

1. **The model** — a robot description plus a scene, with a *hash*, so the claim can name it. Format is per-backend (MJCF/USD/URDF+world); the hash is universal.
2. **State** — joint positions, joint velocities, plus whatever base pose and object poses the backend exposes. Not "the observation": state is ground truth, observation is what the policy sees, and conflating them is how a policy gets credit for reading the simulator.
3. **Action** — the space, its units, and its rate. `src/main/rig/agent.ts:71` already says "one number per joint, in the rig's own units", which is the right shape and the wrong specificity: a sim backend also has to declare whether the action is a *position target*, a *velocity*, or a *torque*, because those are three different controllers wearing one array.
4. **Step** — fixed dt, sub-steps, and whether the step is deterministic given a seed.
5. **Reset** — to a seed, to a named state, or to a sampled distribution. The seed must be returned, not just accepted.
6. **Render** — a camera by name, intrinsics the backend actually used, and whether the frame is raytraced or rasterised. The existing rig already gets this right by deriving focal length from the arena rather than inventing it (`sim/rig.py:66-73`).
7. **Contacts** — this is the one everybody leaves out and it is the one that decides whether a grasp is real. Per-step contact list: two body names, a point, a normal, a normal force. Without it, "the grasp slipped" is unfalsifiable.
8. **Sensors** — named sensors with a declared model: RGB, depth, IMU with noise, lidar. The repo already builds a simulated 128-beam lidar with a hard point cap (`src/renderer/src/stations/spatial/lidar.ts:20,143`), so the vocabulary exists.

Plus two protocol-level facts: **capabilities** (does this backend have contacts? sensors? rendering?) and **provenance** (version string, solver settings, and the hash of all of it). The pattern for both is already in the repo, and I go through it next.

### A4. What already exists in this repository

#### The rig is already a backend interface — for the *actor*, not the *world*

`src/main/rig/agent.ts:2-23` states the design in its own words: "the six calls every arm has to answer", `connect`, `state`, `act`, `reset`, `capture`, `capabilities`, and "nothing above this layer knows whether the arm behind it is a python environment with a 2D effector or a Dynamixel bus". `RigCapabilities` (`src/main/rig/agent.ts:30-38`) declares `joints`, `gripper`, `cameras`, `reset`, `capture`, `sendAction`, `simulation`. `RigState` (`:48-69`) carries `joints`, `gripper`, `episode`, `frame`, `framesProduced`, `framesDropped`, `periods`, `coverage`, `succeeded`. `RigAction` (`:71-74`) is one number per joint.

The transport is a child process speaking JSON lines on stdin/stdout, spawned at `spawnRigTransport` (`:159`), with a 20 s default call timeout (`:239`). The simulator's implementation of all six calls is `sim/rig.py`: the class at `sim/rig.py:107`, the loop at `:544` at 20 Hz, `capabilities()` at `:151`, the one-thread `tick()` at `:325` (which measures the period it *kept*, not the work it did — the right measurement), `render()` at `:369`, and the command dispatcher at `:407`. The session that owns one connection and writes two records is `src/main/rig/session.ts:109`, and the simulator opener is `simulatorRig` at `:43` — which already refuses rather than guesses an interpreter (`:59-65`).

#### The record is the real asset, and it generalises directly

`src/shared/rig.ts:94-117` is `RigDevice`: serials, firmware, joint zero offsets, encoder resolution, gear ratios, declared-vs-observed limits, cameras with intrinsics **and the date they were taken**, control-loop median and p99 period, clock domain, kernel, real-time posture. `RIG_VERSION = 2` (`:28`), with version-1 records upgraded on read (`:23-25`). Every row is hashed and the record carries the hash of its rows (`src/main/rig/index.ts:12-16`, `hashBytes` from `../hashing/blake3.ts`). `RigKind` is `'simulated' | 'device' | 'host'` (`:38`) — simulation is a *field*, not a footnote, and it survives into the file.

**This is exactly the shape a simulator record needs**, and it already knows how to say "this field is null and here is why" rather than inventing a value. A `SimRecord` with `backend`, `backendVersion`, `dt`, `solver`, `iterations`, `sceneHash`, `contactModel`, `gravity`, `determinism`, and `renderer` drops straight into the same `factRows` machinery and compares through the same panel as `RigEquivalence.tsx`.

#### Kinematics, URDF and collision geometry are already here

- **URDF parsing:** `parseUrdf` at `src/renderer/src/stations/spatial/urdf.ts:60`, handling `revolute | continuous | prismatic | fixed` (`:18`), refusing a joint with no parent rather than placing it at the origin (`:8-10`).
- **Forward kinematics:** `linkFrames(pose)` at `kinematics.ts:117-130`, `originTransform` at `:41`, `axisAngle` at `:71`, `transformPoint` at `:90`, `clampPose` honouring joint limits at `:105`, and `toolPoint` at `:152`. Column-major 4×4 matrices, the same layout three.js uses, and the file says why the arithmetic lives outside the renderer.
- **The robot:** `SO101_JOINTS` at `so101.ts:29` is the parsed SO-101 follower, with `SO101_SOURCE` recording the upstream repository, commit and Apache-2.0 licence (`:16-26`), and `tests/so101-urdf.test.ts` re-parses the fixture and fails if the table drifts. There is a private copy of the URDF at `fixtures/so101/so101_new_calib.urdf` with its `LICENSE` and `PROVENANCE.md`.
- **Collision proxies:** `segmentsFor(pose)` at `kinematics.ts:133-149` returns capsules per link. `kinematics.ts:10-11` says why: "the sweep and the drawn arm must be the same poses: two implementations of one chain is two arms." **A planner needs a collision model, and this is it, already correct.**
- **A simulated range sensor:** `createSweep` at `lidar.ts:143` ray-casts 128×16,384 rays against the arm capsules plus a table plane plus a backboard, with a hard 900,000-point cap (`:20`) and a `thin` function that reports kept-vs-raw (`:530`).
- **Replay:** `armLinkPoints` at `src/renderer/src/stations/compare/reconstruct.ts:21` walks the same frames to produce per-frame link points, and `reconstructionOf` (`:30`) holds a command stream against recorded joints.

#### The plumbing that a new backend plugs into

- `SIM_SCRIPTS = ['rollout.py', 'train.py', 'rig.py']` at `src/main/sim/index.ts:16`, `simScript()` refusing by name when one is missing (`:37-46`). A fourth script joins this list.
- `SIM_PACKAGES` at `src/shared/environment.ts:25-29`; `PYTHON_MIN`/`PYTHON_BELOW` at `:42-43`; `usableEnvironment` at `src/main/env/index.ts:59` requires *both* interpreter and completion marker, so a half-built env is never trusted.
- `sim/rollout.py`: `ENV_ID` at `:43`, the hand-written expert at `:98`, tuned constants at `:52`, and a checkpoint reader that applies observation scale in exactly one place because "a policy fed unscaled observations produces plausible garbage with no error at all" (`:126-133`).
- The recompute graph: `COMPUTE` at `src/main/loop/index.ts:35` maps a `DerivedId` to a function of the inputs, so "the plan" and "the sim result" become derived facts that recompute when the pin changes, rather than caches to invalidate.
- `tasks/index.yaml` is a real task card with `variations` and a `success` key — the seed of the task spec a user's sentence becomes.

#### Verdict: does `Rig` generalise?

**Partly, and the part that does not is the important part.**

`Rig` is an interface for **an actor in a world someone else built**: connect, look, move, go back, take a picture, ask what you can do. That is exactly right for a real arm and it is why the hardware story will work. But it has no concept of a *world*: there is no `load`, no scene, no contacts, no sensors beyond one camera, no dt, no seed, and no way to ask "what happened when these two bodies touched". `sim/rig.py:24-27` is honest about it — "there is one 2 degree of freedom effector in a flat arena" — and `sim/rig.py:54` hardcodes `ENV_ID = "gym_pusht/PushT-v0"`.

So the answer is **not to widen `Rig`**. It is to put a `SimBackend` protocol *beneath* it, and keep `Rig` as the thing the record station talks to. Concretely:

```
SimBackend: load(model, scene, options) → handle
            reset(handle, seed|state) → { state, seed }
            step(handle, action, n) → { state, done, truncated, info }
            observe(handle) → observation the policy sees
            contacts(handle) → [{ bodyA, bodyB, point, normal, force }]
            sensors(handle, name) → declared sensor reading
            render(handle, camera) → { path, intrinsics, size }
            close(handle) → {}
            capabilities(), provenance()

Rig:        unchanged. A "rigged backend" is a SimBackend wrapped in connect/act/capture.
```

Then `sim/rig.py` becomes `sim/backends/mujoco.py` implementing `SimBackend`, plus a thin `sim/rig.py` adapter, and a real arm becomes another `Rig` implementation with no `SimBackend` at all (capabilities report `simulation: false`). The `simulation` boolean at `agent.ts:37` already distinguishes them cleanly.

### A5. Blockers, and the workaround for each

| Blocker | Workaround now | What changes when it lifts |
|---|---|---|
| **No GPU** | MuJoCo 3.3.7 CPU on the laptop: a SO-101-scale scene at 2 ms steps runs a few hundred Hz, which is enough for grasp episodes and a 40-episode evaluation in minutes. Anything needing ≥1,000 parallel envs goes to **Kaggle: 2×T4, ~30 GPU-hours/week, 12-hour sessions** (`verified`, [Kaggle limits](https://fastero.com/blog/kaggle-gpu)) | Nothing structural. The backend list gains Isaac Sim/Lab, Genesis GPU, MJX; the same protocol and the same records |
| **Isaac Sim does not run on macOS at all** | Ship Isaac as a **notebook the app generates** and runs on Kaggle/Colab, emitting the same JSON lines the local backend does (`sim/rollout.py:8-19` is already this protocol). The app reads a remote episode exactly the way it reads a local one — `KEPLER_CONTEXT.md:311` says the app already treats training this way | Locally-installed Isaac becomes an option on Linux workstations; the record's `backend` field is the only thing that changes |
| **MuJoCo 4 has no Intel-mac wheel** (measured) | Pin `mujoco==3.3.7` locally, `mujoco-core==4.0.1` on Linux. `SIM_PACKAGES` becomes platform-keyed | Drop the pin when either 4.x ships x86_64 macOS wheels or Aly's machine changes |
| **torch has no Intel-mac wheel past 2.2.2** (measured) | Keep the existing rule: **the app never imports torch** (`sim/rollout.py:4-6`). Every learned policy is a checkpoint read by a separate process, or a remote call. Genesis and MJX are cloud-only | A GPU machine in the fleet directly enables Genesis-on-GPU and MJX |
| **ROS 2 is Tier 3 on macOS** (`verified`) | Two routes, and I recommend the second: (a) RoboStack via pixi, which explicitly supports `osx-64` on macOS 14+ (`verified`, [RoboStack getting started](https://robostack.github.io/GettingStarted.html)); (b) **skip ROS entirely for the planner** — OMPL and Pinocchio have native macOS x86_64 wheels (measured), so the planning sidecar needs no ROS at all. ROS 2 becomes a *connector* for hardware, which is where it belongs anyway | Real hardware arrives with a ROS 2 driver, and then ROS 2 is needed on the robot's sidecar machine, not on the user's laptop |
| **No robot arm** | The SO-101 is already in the repo as a real URDF at a pinned upstream commit (`so101.ts:16-26`), and it is the arm the whole telescope of tools (LeRobot, datasets, teleop) is built around. Sim it, plan for it, evaluate on it. **Recorded** SO-101 demos substitute for hardware behaviour | The `Rig` interface is already the hardware interface (`agent.ts:2-23`); a driver implements it and every surface keeps working. Nothing above this layer changes, which is the point of having built it |
| **No drone** | **PX4 SITL — this actually works on this Mac.** SIH is headless and dependency-free; the macOS toolchain installs Gazebo through pixi (`verified`). A full flight-control loop on a laptop with no GPU | Real hardware: MAVLink to ArduPilot/PX4, the same SITL test becomes a bench check, then flight |
| **Nobody measures the sim-to-real gap** | Build it into the product as a **paired comparison**: the same policy on the sim backend and on recorded hardware episodes, with the divergence surfaced as a claim of its own. The reconstruction panel (`reconstruct.ts:21`) already does the kinematic half of this for a real arm | The gap number becomes real instead of a guess, and it becomes Kepler's strongest honest-evaluation asset |
| **Determinism differs per backend** | Each backend declares its determinism in `provenance()` and returns the seed it used. A claim from a non-deterministic backend carries a larger interval — the statistics already exist (`sidecar/src/seq.rs`) | Nothing |
| **Downloads are big and the connection may be metered** | The environment builder already states the size before download (`src/shared/environment.ts:76-77`), and `mujoco==3.3.7` is a 6.8 MB wheel versus Isaac's multiple GB. Ship MuJoCo as the default precisely because it is small | Unchanged |

### A6. Rough size of work

Weeks of one focused engineer, and the dependency.

| Piece | Weeks | Depends on |
|---|---|---|
| `SimBackend` protocol + JSON-lines process + `SimRecord` with hashed rows | 1.5 | Nothing; the record shape is `src/shared/rig.ts` |
| MuJoCo backend: load MJCF/scene, step, reset-by-seed, render, contacts, sensors | 3 | The protocol |
| Scene generation from a sentence (agent writes MJCF; validated by stepping it) | 2.5 | The MuJoCo backend + layer 3 (robot/scene description) + layer 1 (agent) |
| `Rig` adapter on top of `SimBackend` so the Record station works unchanged | 0.5 | MuJoCo backend |
| Per-platform `SIM_PACKAGES`, `uv` 3.12 vault, refusal messages | 0.5 | Nothing |
| PX4 SITL / SIH backend (drone) | 2.5 | The protocol; MAVLink work belongs to layer 12 |
| Kaggle/Colab remote backend (notebook generation, result ingest) | 2 | The protocol + layer 7 (training orchestration) |
| Isaac Sim / Isaac Lab backend | 3 | The remote backend. Cannot be tested locally, so a cloud runner is mandatory |
| Genesis backend | 2 | The remote backend (torch) |
| ManiSkill backend | 1.5 | The protocol |
| Gazebo backend | 2 | ROS 2 connector (layer 12) |
| Backend-parity harness: same scene, same policy, every backend, one comparison table | 2 | At least two backends |
| Sim-to-real paired comparison on the rig | 2.5 | Hardware connectors (layer 12) + honest evaluation (layer 8) |

**Total for Layer 4 to a state a real engineer would use: ~9 weeks** (protocol, MuJoCo, scene generation, adapter, pins, one remote backend, parity harness). Every additional backend is 1.5–3 weeks on top, and the marginal cost falls because the protocol absorbs the differences.

---

## Part B — Layer 11: Motion Planning and Control

### B1. What engineers at these companies actually do today

**The arm people.** MoveIt 2 is the default and has been for a decade: 2.15.2 for ROS 2 Lyrical, 2.12.4 for Jazzy, **BSD-3-Clause**, with OMPL, Pilz, CHOMP and STOMP planners, collision checking, and **MoveIt Servo** for real-time servoing (`verified`, [software matrix](https://www.roboticsfieldguide.com/reference/software/)). Underneath is `ros2_control` (Apache-2.0) as the hardware abstraction and real-time controller manager. The workflow is: define a planning group, set a goal in RViz, watch a ghost arm move, hit execute, watch the real arm not quite do that.

The friction is not that planning is hard. It is that **a planned path and a learned policy never share a timeline** (the planner emits two seconds of joint trajectory, the policy emits a 7-D action at 10 Hz, and the merge is bespoke glue whose failure mode — the policy's first action fighting the controller's last — is a jerk spike nobody instruments); that **controller gains are not recorded**, so two runs with different PID values compare as if they were the same experiment; and that **collision checking is against a stale object list** somebody typed, not against the world.

**The legged and whole-body people** have moved past classical planning at the low level — Figure's S0 is a learned prior over human motion at 1 kHz (`verified`, figure.ai) — but the *high* level is still a plan: a waypoint, a contact schedule, a base pose. So the composition is a slow planner over a fast learned tracker, and Crocoddyl (3.2.1, May 2026, `verified`, [releases](https://github.com/loco-3d/crocoddyl/releases)) is the standard middle layer: DDP over a contact sequence giving optimal trajectories *and* feedback gains, on Pinocchio (4.1.0, BSD-2-Clause, `verified`, [ROS index](https://index.ros.org/p/pinocchio/)).

**Drake people.** Model-based design: multibody dynamics, mathematical programs, trajectory optimisation, contact-rich planning (1.59.0, BSD-3-Clause, `verified`). Note for us: **Drake's macOS builds are arm64 only** (`verified`, [software matrix](https://www.roboticsfieldguide.com/reference/software/)), which is a hard block on this Intel Mac.

**Drone people.** Cascade PID or INDI on attitude, a position controller on top, and increasingly an RL policy replacing the position loop with the attitude loop kept classical. PX4 and ArduPilot provide the classical stack out of the box; the research question is always which loop to learn.

**What they all want from a tool, in one sentence:** *show me the plan, show me the tracking error, and tell me which of the two is why it failed.*

### B2. What the Kepler version looks like from the user's seat

The user types: **"make the arm pick up the red cup and put it in the drawer."**

Kepler answers with **a plan on the left and a policy on the right**, and a sentence explaining which one is doing what:

> `Plan: reach → approach → grasp → lift → transport → place · 7 waypoints · 41 cm · 2.8 s`
> `Executor: the learned grasp policy runs the approach and grasp (10 Hz); the planner's waypoints drive everything else through a 100 Hz tracking controller.`

Then, the panel a robotics engineer will actually judge us on — **the tracking view**: planned joint trajectory as a solid line, actual joints as a dashed line, the error per joint per frame, and a single number, `worst tracking error 8.3 mm at the wrist at 1.42 s`. The repo already draws exactly this comparison for a recorded arm (`reconstruct.ts:21`, `src/renderer/src/stations/compare/ReconstructionPanel.tsx`), and its own note is the honest limit: "no dynamics, no contact, no slip". With a simulator behind it, that note goes away.

The debug question is the one that makes it a tool rather than a viewer:

> **"why did it stop at 1.42 s?"**
> `the gripper closed on air: contact force at the fingertip was 0.0 N for 40 ms from 1.38 s. The cup was 14 mm further left than the plan's target, because the scene's cup pose was sampled from ±20 mm and this episode drew −14 mm.`

That answer is built from three things we will have recorded: the plan, the contacts, and the scene seed. No robotics tool in 2026 stitches those three into one sentence for you (`opinion`, but it is why I am confident this is the wedge for layer 11 rather than a nicer RViz).

And a user who wants the other composition types it: **"plan the whole thing, no policy"** or **"forget the planner, let the policy do it end to end"**. Both are legal, both record which one they were, and both produce a different claim — because a plan-execute run and an end-to-end policy run are not the same experiment and must never average together.

### B3. Open-source projects to integrate rather than rebuild

| Project | Licence | Version / maturity | What it does for us | On this Mac? |
|---|---|---|---|---|
| **OMPL** | BSD-3-Clause (`verified`) | 2.0.2 (14 Aug 2026) (`verified`) | The sampling-based planners everything else wraps: RRT-Connect, PRM, BIT*, with goal-region support | **Yes.** `ompl==2.0.1` downloads as `ompl-2.0.1-cp312-cp312-macosx_15_0_x86_64.whl` (`verified`, pip download on this machine). Requires macOS 15+, and this machine is 26.5 |
| **Pinocchio** | BSD-2-Clause (`verified`) | 4.1.0 (`verified`) | Rigid-body dynamics, analytic derivatives, Jacobians at real-time speed. The engine under Crocoddyl. PyPI package name is **`pin`**, not `pinocchio` (the latter is an unrelated MIT package) | **Yes.** `pin-4.1.0-0-cp311-cp311-macosx_10_9_x86_64.whl` (`verified`, downloaded) |
| **Crocoddyl** | BSD-3-Clause (`inferred` — the repo and ROS index both describe it as BSD; I did not open the LICENSE file) | 3.2.1 (10 May 2026) | DDP over contact sequences: optimal trajectory **and** feedback gains. The right tool for MPC on a legged or whole-body system | **Yes.** `crocoddyl-3.2.1.1-cp311-cp311-macosx_10_9_x86_64.whl` (`verified`, downloaded) |
| **Coal / hpp-fcl** | BSD-2/BSD-3-Clause (`inferred`) | `coal` 3.0.3, `hpp-fcl` superseded by it | The actual collision-detection library — GJK/EPA, BVH, mesh-mesh. What Pinocchio uses for its collision model | **Yes.** `coal-3.0.3-0-cp311-cp311-macosx_10_9_x86_64.whl` (`verified`, downloaded). **This is the single most important "integrate, don't rebuild" item in layer 11** |
| **MoveIt 2** | BSD-3-Clause (`verified`) | 2.15.2 (Lyrical) / 2.12.4 (Jazzy) | Complete arm planning stack: planners, collision world, kinematics plugins, Servo | **Not directly.** No macOS instructions; needs ROS 2. Reachable via RoboStack pixi `osx-64`, or skip it (see B4) |
| **ros2_control** | Apache-2.0 (`verified`) | 6.13.0 (Lyrical) / 4.50.0 (Jazzy) | Hardware abstraction + real-time controller manager: position, velocity, effort, and an update loop you can reason about | With ROS 2 only; on the robot's side of a connector |
| **Ruckig** | MIT (`verified`, PyPI licence string) | 0.19.4 | **Online trajectory generation** — jerk-limited, time-optimal, reacts to new input in microseconds. The right thing for "the plan just got invalidated, replan to the new target without stopping" | **No wheel.** macOS wheels are `arm64` only; the two available x86 versions are 0.12.x (`verified`). Build from source (small CMake/MIT) or use case (b) below |
| **toppra** | MIT (`verified`, PyPI) | 0.6.11 | Time-optimal path parameterisation subject to joint velocity/acceleration limits. Pure Python + numpy | Yes (source only, no wheels) |
| **CasADi** | **LGPL-3.0** (`verified`, PyPI licence string) | 3.8.2 | Symbolic/numeric optimisation, the standard for direct-collocation MPC and trajectory optimisation | Yes, x86_64 wheels (`verified`). **LGPL is a licence constraint to respect, not a blocker** — use it as an optional dynamically-loaded dependency, never vendor its source into the app |
| **OSQP** | Apache-2.0 (`inferred`) | 1.1.3 | The QP solver for the tracking-controller layer and any MPC small enough to fit a quadratic program | Yes, x86_64 wheel (`verified`) |
| **quadprog** | **GPL-2.0** (`verified`, PyPI) | 0.1.14 | — | **Avoid.** GPL in a shipped product is exactly the licence trap the brief warns about; OSQP covers the same need permissively |
| **ikpy** | Apache-2.0 (`inferred`) | 4.5.1 | Simple URDF-based inverse kinematics, pure Python, good enough for a 5-DoF arm and for teaching the pane | Yes, pure-Python wheel (`verified`, downloaded) |
| **Drake** | BSD-3-Clause (`verified`) | 1.59.0 | Model-based design: trajectory optimisation, contact-rich planning, the cleanest multibody API in the field | **Blocked:** macOS builds are arm64 only (`verified`) |
| **MuJoCo MPC (MJPC)** | Apache-2.0 (`verified`, [repo](https://github.com/google-deepmind/mujoco_mpc)) | Active; Predictive Sampling is the headline planner | Real-time predictive control; MPC that needs no gradients. Ships its own GUI we would not use | Yes, it is MuJoCo + C++/Python, CPU |
| **mink / pink** | Apache-2.0 / BSD-2-Clause (`inferred`) | Active | Differential-IK in a few lines on top of MuJoCo (mink) or Pinocchio (pink) — the fastest route to "reach this pose" | Yes |
| **ArduPilot** | **GPL-3.0** (`verified`) | Copter/Plane/Rover 4.7.3, Nov 2026 | The other autopilot. Wide vehicle support | Buildable on macOS. **Licence: GPL-3.0 means if we ship modified firmware, we publish it.** PX4's BSD-3-Clause is the safer default for a product |

**The licence conclusion for layer 11 is unusually clean:** the entire core of it — Pinocchio, Crocoddyl, Coal, OMPL, OSQP, ikpy — is BSD or Apache and installs from PyPI wheels on this exact Intel Mac. The two notable exceptions are CasADi (LGPL, fine if dynamically linked and optional) and quadprog (GPL, avoid).

### B4. What already exists in this repository

Layer 11 has **more foundation than any other layer except the data engine**, and almost none of it is labelled as planning.

- **Forward kinematics, done properly.** `linkFrames` (`kinematics.ts:117`) walks the joint tree in the URDF's own convention; `originTransform` (`:41`) is fixed-axis RPY; `axisAngle` (`:71`) is Rodrigues. `clampPose` (`:105`) enforces joint limits, and its comment is a safety rule — "a pose that arrives from anywhere else still describes an arm that exists".
- **Joint limits are read, not invented.** `SO101_JOINTS` (`so101.ts:29`) carries `limit: { lower, upper }` per joint from the published file, verified against the fixture by `tests/so101-urdf.test.ts`.
- **The end-effector query a planner's goal needs.** `toolPoint(pose)` (`kinematics.ts:152`) returns the last segment's tip in world coordinates.
- **A collision model.** `segmentsFor` (`kinematics.ts:133`) returns capsules with radii per link, and `lidar.ts:61` `cellFor` builds a `Cell` from them with a table plane and a board. `createSweep` (`lidar.ts:143`) then ray-casts against exactly those surfaces. **A planner's collision checker and the visualisation are already the same geometry**, which is the property that prevents "the picture says clear and the planner says collide".
- **A kinematic replay against recorded joints.** `reconstruct.ts:21` and `src/shared/reconstruction.ts` compare a command stream to recorded joints and report the widest divergence in millimetres — `KEPLER_CONTEXT.md:105` records the live result: "widest 25.0 mm at `moving_jaw_so101_v1_link` · first past 5.0 mm at 0.10 s · 1.7 degrees per tick · kinematic reconstruction", with the honest caveat "no dynamics, no contact, no slip".
- **The one existing controller is a real one.** `expert_action` at `sim/rollout.py:98-123` is a geometry-aware push controller with tunable constants at `:52`. `KEPLER_CONTEXT.md:257` reports what it measured: 0.1395 final coverage, 0.3012 best, and that the torque gain "is a lever that moves the number and then stops" — with the fix named as "a push-primitive planner over the measured torque map, or a small learned policy". **That sentence is layer 11's charter and it is already in the repo.**
- **The seam where a plan becomes a fact.** `src/main/loop/index.ts:35` (`COMPUTE`) is the derived-fact graph: a plan, a tracking error, and a sim result belong there, so repinning a dataset recomputes them rather than leaving a stale panel.
- **The action vocabulary.** `src/main/rig/agent.ts:71-74` — `RigAction` is one number per joint in the rig's own units — is already the shape a controller emits.
- **The task card.** `tasks/index.yaml` names the goal, the objects, the variations and a `success` key, which is what a plan is *for*.

**What is missing, named precisely:**

| Missing | Why it matters | Where it goes |
|---|---|---|
| **No inverse kinematics** | A planner goal is a pose; nothing in the repo maps a pose to joint angles | New: `spatial/ik.ts` using the existing FK + `clampPose`, or `ikpy` in the Python sidecar |
| **No Jacobian** | Needed for IK, for singularity detection, and for the tracking-error attribution. `kinematics.ts` computes no derivatives | New: `spatial/jacobian.ts`, numerical first, analytic later |
| **No time parameterisation** | A waypoint list has no velocities or timing; `begin_reset` (`sim/rig.py:257`) is a *linear* advance with a clip, which is exactly the "slow move that looks like a hung one" problem it solved for resets | `toppra` or `ruckig` in the sidecar |
| **No collision-aware planning** | Capsules exist (`kinematics.ts:133`), nothing queries them for interference along a path | OMPL with a `StateValidityChecker` over `segmentsFor`; or `coal` if meshes are needed |
| **No controller** | Nothing but the PushT expert assigns joint commands at a rate | A `Controller` interface beside `Rig`: `step(plan, state, dt) → action` |
| **No gains in the record** | `RigDevice` (`src/shared/rig.ts:94`) has limits and periods but no controller configuration, so two runs with different gains compare as the same experiment | Add `controller: { kind, gains, rate }` to the rig record — one row, and the drift ledger picks it up free |
| **No plan/actual overlay for a *simulated* run** | The reconstruction is kinematic-only and hardware-oriented | The same panel, fed by the backend's state instead of a recording |

### B5. Blockers, and the workaround for each

| Blocker | Workaround now | What changes with hardware |
|---|---|---|
| **No arm to plan for** | Plan for the SO-101 already in the repo (`so101.ts:29`), and for the MuJoCo Menagerie arms (Franka, UR5e, Kinova) which are one MJCF file each. A plan is validated by executing it in the simulator and measuring tracking error — which is the same validation a real arm would give, one contact model less | Nothing about the planner. The `Rig` interface accepts a driver (`agent.ts:2-23`), so execute-on-hardware is a connector, not a rewrite |
| **No GPU** | Every planner and controller in the table above is CPU code. OMPL, Pinocchio, Crocoddyl, Coal all run on one core. Planning a 7-DoF arm through clutter is milliseconds to seconds on a laptop | GPU only matters for cuRobo-style batched planning (proprietary, avoid) and for RL training, which is layer 7 |
| **No MoveIt 2 on macOS** | **Skip MoveIt.** Its value is the planners (OMPL — we have it), collision checking (Coal — we have it), and Servo (a few hundred lines of our own). Its cost is ROS 2, which is Tier 3 on macOS. Build the planner sidecar in Python on OMPL + Pinocchio + Coal, all of which have native x86_64 wheels (`verified` by download) | On a ROS 2 robot, MoveIt becomes an *optional* connector: Kepler writes the plan, and either executes it through our controller or hands a `JointTrajectory` to `ros2_control`. That is a plugin, not a prerequisite |
| **Drake is arm64-only on macOS** | Use Pinocchio/Crocoddyl, which are the same mathematics for our purposes and have Intel wheels. Keep Drake as a cloud-only backend for trajectory-optimisation experiments | Nothing |
| **Ruckig has no Intel-mac wheel** | Use `toppra` (MIT, pure Python) for time parameterisation now; build Ruckig from source if online replanning latency becomes the binding constraint | Nothing |
| **LGPL (CasADi) and GPL (quadprog, ArduPilot)** | CasADi stays an optional, dynamically-loaded extra and is never vendored. quadprog is replaced by OSQP (Apache-2.0). ArduPilot is supported as a *connector target* (we talk MAVLink to it) rather than as code we embed; PX4 (BSD-3) is the default | If a customer requires ArduPilot firmware modifications, that is their GPL obligation, and the product architecture keeps us out of it |
| **A learned policy and a plan disagree on rate** | Define the seam explicitly: **policy at 10–30 Hz, controller at 100–1000 Hz, plan as waypoints with timestamps**. The controller interpolates the plan between policy actions and blends the two with a declared mode (`policy | plan | blend`). Record which mode ran | Nothing |
| **Tracking error needs a controller before it means anything** | Start with a joint-space PD on the simulator's actuator model, which is enough to show a real tracking trace, then upgrade to Computed Torque from Pinocchio when the claim needs it | Real actuators have friction and backlash the sim lacks; the sim-to-real gap becomes the tracked quantity |

### B6. Rough size of work

| Piece | Weeks | Depends on |
|---|---|---|
| Jacobian + numerical IK over the existing FK chain, with limit handling | 1 | `kinematics.ts` |
| `Plan` / `Waypoint` / `Controller` types and a `Controller` interface beside `Rig` | 0.5 | Nothing |
| Collision checking over the existing capsules (path sampling + interference) | 1 | `kinematics.ts:133` |
| OMPL planner sidecar (RRT-Connect + goal region), executed against the MuJoCo backend | 3 | Layer 4's `SimBackend` |
| Time parameterisation (`toppra`) producing a timed trajectory | 1 | Planner |
| Joint-space PD + Computed-Torque controller implementing `Controller` | 2 | Pinocchio in the sidecar |
| Plan/actual overlay + tracking error in the existing reconstruction panel, fed by sim state | 1.5 | Controller + layer 9 (debugging) |
| Contact-based failure attribution ("closed on air") | 1.5 | Layer 4 contacts + layer 9 |
| Blend modes (policy / plan / blend) with the rate seam | 2 | Layer 6 (policies) |
| MPC via Crocoddyl (legged / whole-body) | 3 | Pinocchio controller |
| Drone position/attitude control loop against SIH | 2.5 | PX4 backend + layer 12 |
| MoveIt 2 / `ros2_control` connector (ROS 2 side) | 2 | Layer 12 |

**Total for Layer 11 to a planner pane an engineer would use: ~8 weeks**, and ~16 with MPC and the drone loop. Roughly a third of that is the *panel and the attribution*, not the algorithms, which is where the product value is.

---

## Part C — The seam, which is the actual architecture

The two layers are one process, and the diagram is the deliverable:

```mermaid
flowchart TB
  NL["User: 'pick up the red cup'"] --> AG["Agent (layer 1)"]
  AG --> TS["Task spec + scene (layer 3)"]
  TS --> BR{"Backend choice<br/>with a reason"}
  BR --> MJ["MuJoCo 3.3.7<br/>CPU · this Mac"]
  BR --> RM["Kaggle/Colab: Isaac Lab,<br/>Genesis, MJX"]
  BR --> PX["PX4 SIH · this Mac"]
  BR --> GA["Gazebo · Linux sidecar"]

  SUB["SimBackend protocol<br/>load · reset · step · observe<br/>contacts · sensors · render · provenance"]

  MJ --> SUB
  RM --> SUB
  PX --> SUB
  GA --> SUB

  SUB --> SB["SimRecord<br/>(hashed rows, like RigDevice)"]
  SUB --> PL["Planner sidecar<br/>OMPL · Coal · Pinocchio"]
  PL --> TP["Timed trajectory"]
  TP --> CT["Controller<br/>PD / Computed Torque · 100–1000 Hz"]
  SB --> CT
  CT --> REC["Run record + contacts + tracking error"]
  REC --> CL["Signed claim<br/>backend named, scene hash, dt, seed"]
  CL --> DBG["Debugger (layer 9):<br/>'closed on air at 1.42 s'"]
```

Three properties this design buys, each of which is a reason the layers must be built together rather than sequentially:

1. **The claim names the backend, so two claims from different simulators never silently average.** This is the single most important honesty property in the whole product, and it comes free from extending `RigDevice`'s null-with-a-sentence discipline (`src/shared/rig.ts:9-21`).
2. **The planner is not inside the training loop.** A plan can be inspected, edited, replayed, and diffed — which is what makes it a station and not a library.
3. **Remote compute is the same protocol.** A Kaggle notebook emitting `{"kind": "take", …}` lines (`sim/rollout.py:8-19`) is indistinguishable to the app from a local process, and `KEPLER_CONTEXT.md:311` already establishes "the application never imports torch: simulation and training are separate processes that emit JSON lines the app reads". The GPU constraint is routed around architecturally, not by cutting features.

---

## Part D — What I could not verify, and one-line dependencies

- **Crocoddyl, Coal/hpp-fcl, OSQP, ikpy, mink/pink and Flightmare licences** are `inferred` from repository badges and secondary indexes; each needs its `LICENSE` opened before a pin enters `SIM_PACKAGES`. Everything I read directly — MuJoCo, Isaac Sim, Isaac Lab, ManiSkill, Genesis, Newton, PX4, MoveIt 2, Pinocchio, OMPL, Drake, Ruckig, CasADi, quadprog — is `verified` with a link.
- **Whether MuJoCo 3.3.7's offscreen renderer works headlessly on this Intel Mac** is untested. `sim/rig.py:582` already sets `SDL_VIDEODRIVER=dummy` for gym-pusht, which is a different rendering path. Measure it before assuming, exactly as this build already insists (`CREW.md`, "a PNG from a hidden window on this Mac is not evidence").
- **PX4 on Intel macOS** is stated as not covered by PX4's CI (`verified` from the docs, which covers Apple Silicon). It may work and be unsupported; treat it as an experiment, not a commitment.
- **Kaggle's 30 GPU-hours** is a published floor, not a guarantee, and users report availability degradation (`verified`-secondary). Do not design a step that only works if the quota is there on a given day.
- **Depends on layer 3** for the scene and robot description that `load()` consumes; **on layer 6** for the policy the `blend` mode composes with; **on layer 7** for the remote runner; **on layer 8** for the interval arithmetic that turns episode counts into an honest claim; **on layer 12** for the real `Rig` driver. None of them blocks building the protocol, the MuJoCo backend, or the planner pane, which is why those are the first nine weeks.

**The thing I would say to a stranger about this pair of layers:** the simulator is the cheap part — MuJoCo is 6.8 MB, CPU-only, Apache-2.0, and already installable on this exact machine. The expensive part, and the part nobody else has built, is **recording which simulator, which scene, which seed and which controller produced a number, and being able to say so in one sentence when the number is bad.** That is layer 4 and layer 11 meeting layer 8, and it is the product.

---

# Part II.4 — Layers 5, 6, 7 — world models, policies, training

Research section for `RESEARCH-CURSOR-FOR-PHYSICAL-AI.md`. Written 30 November 2026.

**Assumption stated once, up front:** every claim about an outside project below was read off its own repository, model card, docs page or announcement during this research, and carries a **verified** label with a link. Where I could not check something the label says **inferred**, and where the claim is a judgement about what Kepler should do the label says **opinion**. The machine is an Intel MacBook Pro, 16 GB, no GPU, $0 budget; nothing here is sized down to fit it.

**The test these three layers have to pass.** A person types *"make the arm pick up the red cup and put it in the drawer"* and gets back a policy that has been trained, evaluated honestly, and shipped with a signed claim about what it does. Layers 5, 6 and 7 are the part where that sentence becomes weights. If any of these three layers is a viewer, a picker, or a display of somebody else's results, the product has collapsed back into the failure mode this document exists to prevent. So: layer 5 must *produce and judge synthetic data*, layer 6 must *train and fine-tune real policies*, and layer 7 must *actually run the training somewhere and prove what it cost*.

---

## Layer 5 — World models

### 5.1 What engineers at these companies actually do today

There are four distinct jobs hiding under "world model", and the companies in the brief do different ones. **(opinion, from the shape of their published work)**

| Company type | The job the world model does | The tool they reach for | The friction |
|---|---|---|---|
| Figure, 1X, Tesla Optimus teams | **Synthetic data generation.** A handful of real teleop demos are re-rendered into thousands of visual variants — new lighting, new textures, new camera poses — to cover the tail the demos missed. | Cosmos, internal neural-rendering stacks, Isaac Sim with domain randomisation | Every generated frame is a hypothesis about physics. Nobody currently prices that hypothesis. Teams eyeball a grid of samples and argue. |
| Anduril, drone companies, SpaceX-style autonomy teams | **Closed-loop simulation for a policy that must survive distribution shift.** A learned model of the world stands in for a scene the team cannot fly 10,000 times. | Cosmos (driving/AV variants are the mature ones), internal differentiable sims | The model's errors are silent and correlated. A rollout looks plausible and is wrong in the one way that matters. |
| World-model labs (DeepMind, NVIDIA research, academic groups) | **The model *is* the product.** Predicting the future in latent space, then planning inside it. | Genie, Dreamer, V-JEPA, Cosmos | Compute. These are trained on hundreds of GPUs and evaluated on benchmarks, not deployed on a robot. |
| University labs | **Whatever fits the grant.** Usually a leave-one-out ablation of a pretrained model. | V-JEPA 2-AC, Dreamer 4 reimplementations, Wan/LTX as a video backbone | A single A100 shared across a lab, and a reviewer who wants a number on a standard benchmark. |

Two things follow, and they matter more than any individual model. **(opinion)**

**The friction is evaluation, not generation.** Generating a thousand plausible clips takes an afternoon on rented compute; deciding whether they are *physically right* is the part nobody has a product for. DeepMind built **Physics-IQ** precisely because generative video fails obvious physical tests while looking convincing **(verified — [Physics-IQ](https://github.com/google-deepmind/physics-IQ-benchmark), Apache-2.0 code, CC-BY-4.0 materials)**. That is a benchmark, not a workflow. No engineer has a tool that says *"this clip of my drawer is wrong: the gripper passes through the handle at frame 14."*

**The usable models are small and the impressive ones are not.** Genie 3 and Cosmos3-Super run on H200s and B200s; what a lab without a cluster can run is 110M to 2B. That gap is the opportunity: own the *small, honest, evaluable* end, and call the big models as a service.

### 5.2 What the Kepler version looks like from the user's seat

**Typed:** `Kepler, generate 200 variants of this drawer scene so the policy sees the drawer not quite closed.` The agent reads the scene you have open, finds the episode folder and the camera intrinsics, and hands you a **generation plan** before it spends anything: *"200 clips · Cosmos-Predict2.5-2B robot/action-cond · 480×640 · 49 frames · est. 34 min on an L4 · 1 GPU session."* You press go. It comes back with the clips **plus a physical-fidelity report** — Physics-IQ style probes run on your own scene, not a leaderboard, so it says *"187 of 200 clips pass the object-permanence probe; 13 lose the drawer handle between frames 8 and 12"* — and refuses to attribute the 13 into your training set unless you say so.

**Why the report is the product and not a nicety:** the repository's whole thesis is that a number needs a pin. A synthetic clip that goes into a training set is evidence, and evidence that nobody probed is a claim with no pin. The 13 bad clips are exactly the kind of thing that silently makes a policy worse, and the only defence is to measure them before they reach the dataset. **(opinion)**

**Second typed use:** `Use this policy's last 40 failures to tell me what the world model thinks will happen next.` You get a scrub where the top half is what the robot did and the bottom half is what the learned dynamics model predicted from the same state — divergence per frame, clickable. That is the Replay station's existing divergence scrub with a learned predictor behind it instead of a kinematic replay.

**Third:** `Pick a world-model checkpoint for evaluation` — a shelf, same shape as the checkpoint shelf the app already has, listing each admitted model with its licence, parameter count, benchmark, and what it is *not* allowed to back (a CC-BY-NC model cannot underwrite a claim that ships).

### 5.3 Open source to integrate rather than rebuild

| Project | Licence | Maturity | What exactly it does for us |
|---|---|---|---|
| **NVIDIA Cosmos 3** — Super 64B, Nano 16B, Edge 4B | **OpenMDW-1.1** (code and weights) | Released 31 May 2026; Edge July 2026; 11 releases on the Predict2.5 line before it **(verified — [NVIDIA/cosmos](https://github.com/NVIDIA/Cosmos), [newsroom](https://nvidianews.nvidia.com/news/nvidia-launches-cosmos-3-the-open-frontier-foundation-model-for-physical-ai))** | The reference world model and the one with a *policy* checkpoint attached: `Cosmos3-Nano-Policy-DROID` and `Cosmos3-Edge-Policy-DROID` are post-trained robot policies, not just generators. Its Generator tower takes **action** as an input and emits vision — i.e. an action-conditioned forward model, which is what layer 5 needs for planning. Runs through Diffusers, so no exotic runtime. **OpenMDW-1.1 is not MIT but it is permissive enough for commercial use; read the terms before shipping, and treat "open weights" as a licence question every time.** |
| **Cosmos-Predict2.5** — 2B and 14B | Repo **Apache-2.0**, weights **NVIDIA Open Model License** **(verified — [repo](https://github.com/nvidia-cosmos/cosmos-predict2.5))** | Predecessor line, still maintained, and the one with the published numbers we can plan against | The **2B robot/action-cond** variant is the practical one: NVIDIA's own card states **32.54 GB of GPU VRAM** for 720p 16 fps video-to-world at 2B **(verified — [model card](https://huggingface.co/nvidia/Cosmos-Predict2.5-2B))**. That number is the whole reason this is a *remote* dependency and never a local one. |
| **Dreamer 4 — `nicklashansen/dreamer4`** | **MIT** **(verified — [repo](https://github.com/nicklashansen/dreamer4))** | Unofficial PyTorch port of Hafner's Dreamer 4; 420 stars; **released checkpoints**: 400M tokenizer and 110M dynamics at 256×256 for **PushT** and SOAR **(verified — [model card](https://huggingface.co/nicklashansen/dreamer4))** | This is the single most important row in the layer. **It ships a trained dynamics model for PushT** — the exact environment this repository already runs (`sim/rollout.py:43`) — and the dynamics model is 110M parameters, which fits comfortably on a free T4. A learned dynamics model for our own arena, on free compute, today. |
| **DreamerV3 — `danijar/dreamerv3`** | **MIT** **(verified — [repo](https://github.com/danijar/dreamerv3))** | Mature, 4k stars, JAX, fixed hyperparameters across domains | The *reference implementation* to check our own dynamics model against. Use it to answer "did we implement this correctly", never to ship. |
| **`machines-in-motion/dreamer-v4`** | **GPL-3.0** **(verified — [repo](https://github.com/machines-in-motion/dreamer-v4))** | Newer, real robot datasets (SOAR, MiM PushT), KV-cached real-time envs | **Integrate with the licence in mind or not at all.** GPL-3.0 in-process would bind Kepler's distribution. Read it for the KV-cache trick; do not link it. This is exactly the kind of row that a "just pip install it" decision gets wrong. |
| **V-JEPA 2 / V-JEPA 2-AC — `facebookresearch/vjepa2`** | **MIT** for the majority; three files Apache-2.0 **(verified — [repo](https://github.com/facebookresearch/vjepa2))** | Published June 2025, code and the action-conditioned ViT-g checkpoint public | **The best fit for evaluation and planning at our compute level.** V-JEPA 2-AC is a *latent* action-conditioned world model post-trained on **62 hours of unlabeled DROID video**, and it plans by cross-entropy method against a **goal image** — no reward, no task-specific training, deployed zero-shot on Franka arms in two labs **(verified — [paper](https://arxiv.org/abs/2506.09985))**. Planning against a goal image is precisely the interface "put the red cup in the drawer" can be compiled into. Note: the successor **`robo_jepa` is CC BY-NC-SA 4.0 — non-commercial** **(verified)** — so it cannot back a signed claim. |
| **Matrix-Game 2.0 / 4.0 — `SkyworkAI/Matrix-Game`** | **MIT** **(verified)** | 2.0 is the real-time streaming interactive model (25 fps, minute-scale), open weights; 4.0 is the 2026 successor | The honest open answer to Genie. A single 40–48 GB GPU runs it **(verified — [NVIDIA/flashdreams issue #728](https://github.com/NVIDIA/flashdreams/issues/728))**, so it is remote-only for us — but it is the demo that makes "interactive world" real, and its action interface (keyboard/mouse) maps cleanly onto a teleop stream. |
| **Wan 2.2 — `Wan-Video/Wan2.2`** | **Apache-2.0** **(verified)** | Widely used video backbone; TI2V-5B is the small one | Not a world model by itself, but the backbone most open world models are built on (ReWorld, ActWorld both start from Wan2.2/Wan2.1). Integrating it once gives us the substrate for the next two years of open world models. |
| **Physics-IQ** | Code **Apache-2.0**, materials **CC-BY-4.0** **(verified)** | DeepMind, 2025; Physics-IQ *Verified* variant is the recommended one | **The scoring function for synthetic data.** Splits a real 8-second clip into 3 s conditioning + 5 s ground truth and asks whether the model predicted the physics. This becomes the fidelity probe that gates a clip's entry into the training set. |
| **WorldScore** | **MIT** **(verified — [repo](https://github.com/haoyi-duan/WorldScore))** | 3,000 test examples, 20 models benchmarked | The second axis: controllability, quality, dynamics for generated *worlds* rather than clips. Use it to compare two world-model checkpoints on the shelf, not to judge one clip. |
| **Genie 3** | **Closed. No weights, no API, no licence to use.** **(verified — [DeepMind blog](https://deepmind.google/blog/genie-3-a-new-frontier-for-world-models/), [Project Genie](https://blog.google/innovation-and-ai/models-and-research/google-deepmind/project-genie/))** | Production preview only | Integrate as a **reference point in the UI**, not a dependency: the Kepler panel says "Matrix-Game 4.0 at 25 fps, Genie 3 comparable quality, Cosmos3-Nano for fidelity" so a person choosing a world model knows what the ceiling looks like. Never build a workflow that depends on it. |

**What this table buys:** not "we will use Cosmos", but a **world-model registry on three axes** — fidelity (probed, not claimed), cost (VRAM and sessions), and licence (what it may back) — with Cosmos, Dreamer 4, V-JEPA 2-AC and Matrix-Game as interchangeable entries behind one interface. Same pattern the repo already uses for policies and launchers, and the only version that survives 2027.

### 5.4 What already exists in this repository

There is **no** world-model code in this tree today. `grep -rn "cosmos\|genie\|dreamer"` across `src/`, `sim/`, `scripts/` and `tests/` returns nothing **(verified — ran it)**. So this layer is genuinely new. What it builds on is substantial, though, and it is the reason this layer is weeks and not months:

| Foundation | Where | What it gives layer 5 |
|---|---|---|
| The JSONL process protocol | `sim/rollout.py:1-30` — one object per line, `start`/`take`/`done`/`refused`/`failed`, **the application never imports torch** | A world-model runner is the same shape as a rollout runner. Generate a clip: emit `{"kind":"clip", ...}`. Probe it: emit `{"kind":"probe", "pass": false, "at": 14}`. No new architecture. |
| The fitter's dual backend | `sim/train.py:61` (`fit_torch`), `sim/train.py:104` (`fit_numpy`), `sim/train.py:145` (`main`) | The pattern that makes a model trainable on a T4 *and* on the laptop. A Dreamer-4 dynamics model gets the same treatment: torch when there is a GPU, a numpy floor for the shape check. |
| The simulated rig's six ops | `sim/rig.py:1-25` — `connect, state, act, reset, capture, capabilities` | `capture` already writes frames to a directory. A world-model rollout is `reset` → `act` → learned-predicted `capture`. The rig interface *is* the world-model interface if the model stands in for physics. |
| The checkpoint shelf and its safetensors header read | `src/main/shelf/index.ts:30` (`parameterCount`) reads the safetensors header — 8 bytes of length, then that many bytes of JSON — **without loading weights** | World models ship as safetensors. The shelf already knows how to size one from its header alone. A 16B Cosmos checkpoint and a 110M Dreamer dynamics model both land in the same cell. |
| The vocabulary join | `src/main/vocabulary/index.ts:29` (`VocabularyJoinRequest`), read through `kepler:vocabulary:join` | A world model that predicts **actions** has to agree with the dataset's action slices and the model's joint names. That disagreement is already detected and already prints a sentence with the position in it. This is the single hardest bug in wiring a foreign policy/world model into a robot, and it is built. |
| The divergence/reconstruction view | `src/main/reconstruct/index.ts`, `V2` in context | The scrub target and the per-frame marks exist. Replacing the kinematic replay with a learned predictor is a data-source change, not a UI change. |
| The claim and its seven pins | `src/main/claim/index.ts` — every pin is a way for a number to stop being about what the reader thinks | A synthetic-data claim pins the generator, its version, the probe, the pass rate. That is the honest form of "we trained on 200 generated clips". |
| The attempt record and its rig file | `src/main/rig/index.ts:111-112` — `torch` and `gpu` are recorded as **null with the reason** | A world-model run records the same rig. When it ran on somebody's L4 the *null with a reason* rule keeps it honest. |

### 5.5 Blockers, and the workaround for each

| Blocker | Workaround | What changes when real hardware arrives |
|---|---|---|
| **No GPU, and the smallest Cosmos that can generate a usable clip needs 32.5 GB** **(verified — Predict2.5-2B card)**. A T4 has 16 GB. | **Three paths, none of them "skip it".** **(1) Use published synthetic data.** NVIDIA released open SDG datasets alongside Cosmos 3 **(verified — [HF blog](https://huggingface.co/blog/nvidia/cosmos-3-for-physical-ai))**: download them, convert through the existing intake ladder (`src/main/intake/*`), and the *ingestion* half of this layer is real today at zero compute. **(2) Run the generation remote.** The Kaggle driver already submits a kernel and collects files; a Cosmos kernel is a different source string in `fitKernelSource` (`src/main/remote/kaggle.ts:136`), not a new subsystem — and a 2B model at 480p on an L4 is minutes, not hours. **(3) Host the small models.** Cosmos3-Edge at 4B and Dreamer 4's 110M dynamics fit free-tier cards; the Edge tier is explicitly for Jetson-class hardware **(verified)**. | Nothing about the architecture changes. A local 24 GB card turns path (2) into path (3): the same download-and-probe path runs on the laptop, and the panel's cost line drops from "1 GPU session" to "local, 14 minutes". The workaround is the product; the GPU is a latency improvement. |
| **Cosmos 3 Super/Nano cannot be fine-tuned by us at all** — 16B needs an RTX Pro 6000-class card at minimum **(verified)**; NIM's own requirements state **>100 GB combined and ≥48 GB per GPU** **(verified — [NIM prerequisites](https://docs.nvidia.com/nim/cosmos/latest/prerequisites.html))**. | **Do not fine-tune a world model; fine-tune its downstream consumer.** The repository's own GPU proof is a *policy* fit, not a generator fit. Layer 6 fine-tunes 52M–450M policies on T4s. The world model enters as a **frozen evaluator** (V-JEPA 2-AC planning, Physics-IQ probing) and as a **published dataset**, both of which cost nothing. | A partner lab or a single rented 80 GB hour makes Cosmos LoRA post-training possible. The panel already has the concept — "what this run cost" — so it becomes one more row in the sweep's GPU-session count, not a new product. |
| **Nobody can tell whether a generated clip is physically right**, and the wrong ones silently poison the policy. | **Probe before ingest, and make the probe a gate with a signed record.** Physics-IQ's protocol is the scoring function **(verified)**; run it on *our* scene rather than the leaderboard, and refuse clips below a threshold with a closed reason list the way `VerdictTarget` already refuses episode reasons on claims. The clip that fails gets a frame number, so the user can look at it. | The threshold gets a calibration set — real footage from the actual robot — and the probe stops being a proxy. The mechanism doesn't move. |
| **A world model used for planning is a safety surface nobody has a story for.** If V-JEPA 2-AC picks the action by CEM over imagined futures, and the imagination is wrong, the robot does the wrong thing confidently. | **Plan in sim, execute nothing.** Phase 1 runs the model-predictive loop entirely inside the simulator (`sim/rollout.py`'s PushT), where being wrong costs a reset. The plan is shown to the person as a scrub before it is ever sent to a rig, and the rig interface's `act` returns `{"accepted": true}` — which is where a future safety supervisor sits. | Real hardware turns the last step into a real one. The rule stays: **no world-model plan reaches an actuator without a person's click or a claim that permits it.** |
| **Every good world model will relicense.** Genie is closed; `robo_jepa` is non-commercial; LTX-2 is described by its own users as "shared weights" not open **(verified — [HF discussion](https://huggingface.co/Lightricks/LTX-2/discussions/21))**. | **Licence is a field on the registry row, not a footnote.** A model whose licence forbids commercial use can be used to *look* and cannot be used to *back a claim*; the shelf says which. This is the same discipline as the licence table in Part 5 of the spec. | Nothing. Licences are the one thing hardware never fixes. |

### 5.6 Size of work

**≈ 10 weeks of one focused engineer**, split as:

- **3 weeks** — the world-model runner (a `sim/` script that speaks the existing JSONL protocol), generation-plan pricing, and remote submission through the existing Kaggle driver.
- **2 weeks** — the SDG intake path: Cosmos/NVIDIA synthetic datasets → the v3 take table, through `src/main/intake/` and the six audit checks.
- **3 weeks** — the fidelity probe: Physics-IQ protocol ported onto our own scenes, per-clip pass/fail with a closed reason list, feeding the claim's pins.
- **2 weeks** — Dreamer 4 dynamics model on PushT end to end: checkpoints from HF, rollout filmstrip against the real sim, divergence scrub wired into Reconstruct.

**Depends on:** layer 4 (simulation — the environment registry and the eval harness), layer 2 (data engine — the intake ladder and dataset writes), layer 8 (honest evaluation — the statistics and the claim's pins), layer 15 (registry — where a world-model checkpoint is versioned). **Blocked today by nothing;** the Kaggle path is already proven with a real GPU fit (`scripts/kaggle-train.mjs`, and `KNOWN-DEFECTS.md:523` records torch on `cuda` over 1440 training steps).

---

## Layer 6 — Policies

### 6.1 What engineers at these companies actually do today

**The single most consistent fact about this layer is that everyone fine-tunes, almost nobody trains from scratch, and the model choice is driven by the GPU budget rather than the task. (verified across the model cards below)**

| Team | What they actually run | Why |
|---|---|---|
| Figure, 1X, Optimus-style humanoid | A large VLA fine-tuned on their own teleop corpus — the GR00T/π0 class — plus RL for the locomotion half | Humanoids are multi-task by definition; a single-task policy per behaviour doesn't survive contact with a factory. |
| Anduril, drone companies | RL trained in simulation, transferred. Rarely a VLA. | A drone's action space is continuous and its dynamics are well modelled; sim-to-real for flight has a 30-year head start over sim-to-real for manipulation. |
| Industrial robotics (welding, bin picking, palletising) | **ACT or Diffusion Policy**, trained on 50–500 demos, per cell, per task. | The cheapest thing that works. A 52M-parameter ACT trains in a couple of hours and hits 80%+ on a constrained task. Nobody needs a 3.6B VLA to pick the same part 40,000 times. |
| Surgical robotics | Learned components inside a classical controller. Never an end-to-end policy. | Certification. |
| University labs | Whatever the shared A100 fits: Dreamer, a V-JEPA ablation, SmolVLA on a low-cost arm. | Sample efficiency and a benchmark number. |

The friction, in one sentence: **policy choice is a spreadsheet problem people solve by hand, and they get it wrong.** A team picks π0.5 because it is SOTA, discovers their card cannot LoRA it (>22.5 GB *just* for LoRA, >70 GB full **— verified, [openpi](https://github.com/Physical-Intelligence/openpi)**), falls back to ACT, and then cannot tell whether the drop was the model or their data. **(opinion)** That is a decision Kepler should answer before a single GPU hour is spent.

### 6.2 What the Kepler version looks like from the user's seat

**The typed sentence, resolved into a policy plan:**

> *"make the arm pick up the red cup and put it in the drawer"*

The agent answers with a **policy proposal**, not a run: *"SO-101 · 6 joints + gripper · 1 camera · 84 takes in this folder · 4,100 transitions. Three policies fit your hardware and your data: **ACT (52M, ~0.8 GB, 2 h on a T4, wants ≥50 demos — you have 84)**, **Diffusion Policy (263M, 1.2 GB, 4 h)**, **SmolVLA fine-tune (450M, fits a T4 at bf16)**. π0.5 and GR00T will not fit a 16 GB card — here is what they'd need. Recommend ACT first: your data is at the low end and ACT is the strongest thing at that scale."*

That is not a chat window with a table in it. It is the **preflight** the repo already runs, extended from *"can this run start"* to *"which policy should this person choose"*. The seven rows already exist — dataset, launcher config, checkpoint, interpreter, torch, policy shape, target — each answered by looking and each naming the field that failed (`src/main/preflight/index.ts:48`; the shape row checks the config's declared inputs against the dataset's `info.json`). The policy layer adds **two rows to an existing mechanism**: *does the policy's action space agree with the rig's vocabulary* (already built — `src/main/vocabulary/index.ts:29`), and *does this policy fit the target's hardware* (new, and it is a lookup).

**After the run:** the checkpoint on the shelf with its parameter count read from the header (`src/main/shelf/index.ts:30`), the score against the baseline controller from `scoreFit` (`src/main/fit/score.ts:56`) with a Welch interval, and the promotion the book already supports if the sweep found a better config. **The signed claim names the policy by hash, not by name.**

**Three modes reachable from the same sentence:** *fine-tune* a pretrained policy (the default when the task resembles the base model's data); *train from scratch* for a single-task cell or an ablation; and *RL* for locomotion and flight, where there is no demo to imitate — MuJoCo Playground trains an `SO101PickCube` PPO policy **on CPU** **(verified — [README](https://github.com/google-deepmind/mujoco_playground))**, which is not a typo: `nworld 64` on the CPU with JAX.

### 6.3 Open source to integrate rather than rebuild

| Policy | Parameters | Licence | VRAM floor (inference / fine-tune) | What it does for us |
|---|---|---|---|---|
| **ACT** (Action Chunking with Transformers) | ~52M in LeRobot's default ResNet-18 config; docs quote ~80M **(verified — [LeRobot ACT docs](https://huggingface.co/docs/lerobot/en/act), [LeRobot paper](https://arxiv.org/html/2602.22818v1))** | **Apache-2.0** in LeRobot; original MIT **(verified)** | **817 MB peak** measured, per the LeRobot paper **(verified)** | **The default first policy.** Trains in 2–4 h on one GPU, 50–200 demos per task **(inferred — from two secondary guides concurring)**, and it is the thing a 16 GB free card can definitely do. This is the policy that makes the loop demonstrable end to end this month. |
| **Diffusion Policy** | 263M | **Apache-2.0** in LeRobot; original MIT | **1.22 GB peak** measured **(verified)** | The multi-modal-task policy: when a drawer can be opened two ways and ACT averages them into a wall. Slightly more data-hungry (100–200 demos, **inferred**). |
| **SmolVLA** | 450M | **Apache-2.0** **(verified — [HF blog](https://huggingface.co/blog/smolvla))** | Consumer GPU **or CPU** for inference; async inference gives 30% faster response and 2× throughput **(verified)** | **The CPU demo path, and the honest answer to "show me it working on this laptop".** 450M at bf16 is ~1 GB of weights; a slow but real inference loop on this Mac is the proof that the product isn't a headline. |
| **π0 / π0.5 (openpi)** | 3.6B (π0.5) | **Apache-2.0** repo — **with a separate Gemma licence file attached to the weights** **(verified — [openpi](https://github.com/Physical-Intelligence/openpi), [VLA comparison](https://voxel51.com/blog/vla-models-compared))** | **>8 GB inference; >22.5 GB LoRA; >70 GB full** **(verified)** | The research baseline with the best public LIBERO numbers (96.85 avg, **verified via secondary source**). **Not reachable on a T4.** It belongs on the shelf as a target, gated by the hardware row. The Gemma terms are a real licence obligation — flag it on the registry row, don't discover it at shipping. |
| **GR00T N1.7** | 3B | Code **Apache-2.0**; weights **NVIDIA Open Model License** **(verified — [Isaac-GR00T](https://github.com/NVIDIA/Isaac-GR00T))** | **16 GB+ inference; 48 GB+ fine-tune** **(verified — [NVIDIA docs](https://docs.nvidia.com/learning/physical-ai/gr00t-e2e-workflow/latest/simulation-workflow/groot-fine-tuning-sim.html))** | The humanoid branch. Needed because the brief names humanoid teams. Inference at 16 GB is *exactly* a T4 — treat that as "may OOM, must be measured" rather than "fits" **(opinion)**. |
| **OpenVLA / OpenVLA-OFT** | 7B / 7.5B | Code **MIT**; **weights derive from Llama-2 and are subject to the Llama Community Licence** **(verified — [openvla](https://github.com/openvla/openvla))** | OpenVLA-OFT: **15.9–18.0 GB inference**; training 25.6–44.1 GB depending on batch **(verified — [OFT FAQ](https://openvla-oft.github.io/))** | The historical baseline every paper compares against. Worth having for exactly one reason: reviewing a claim that says "we beat OpenVLA" requires being able to run OpenVLA. |
| **MuJoCo Playground + RSL-RL** | — | Playground **Apache-2.0**; **RSL-RL is BSD-3-Clause per the Isaac Lab docs — the GitHub licence field reads "Other", so verify the file before shipping** **(verified/I-label: mixed)** | **CPU** training works (`nworld 64`) | **The RL half, including a low-cost arm.** `SO101PickCube` is the same SO-101 the app already draws from its published URDF — so an RL policy and the spatial view are the same robot. |
| **gym-pybullet-drones** | — | **MIT** **(verified)** | CPU | Drone RL with Stable-Baselines3 PPO, single and multi-agent, quadcopters. The drone branch of the product needs no new physics engine for phase 1. |
| **LeRobot** (the umbrella) | — | **Apache-2.0** **(verified)** | — | The trainer everything above is expressed in: `lerobot-train --policy.type=act`. Kepler should **call it**, not reimplement it, and read back its checkpoint format. |

**Where Kepler's own trainer fits, and where it doesn't.** `sim/train.py` is a two-layer MLP — a toy that proves the *loop* (JSONL in, checkpoint out, score against baseline). It must not become the policy layer. **(opinion)** The right split is: keep `sim/train.py` as the **shape check and the numpy floor** (it runs anywhere, it validates that a checkpoint is loadable, and it is what makes the loop testable in CI on a laptop), and route real policy training to LeRobot on remote compute with the checkpoint coming back through the same collector.

### 6.4 What already exists in this repository

This is the strongest layer in the tree — most of the scaffolding is already built and working:

| Foundation | Where | What it gives layer 6 |
|---|---|---|
| **The Kaggle fit path, proven on a real GPU** | `src/main/remote/kaggle.ts:163` (`KaggleDriver`), `:136` (`fitKernelSource`), `:116` (`kernelSource`); proof at `scripts/kaggle-train.mjs` and `KNOWN-DEFECTS.md:523` (torch on `cuda`, 1440 training steps) | Submitting a kernel, polling it, and collecting the checkpoint **already works against the live API.** Every VLA fine-tune is a different source string in an existing function. |
| **The fit runner and its bill** | `src/main/fit/index.ts:53` (`FitRunner`), `:39` (`FitBill` — *"what a fit costs, stated before it is submitted"*), `:18` (`FitRequest` with `resumeFrom`) | The "cost before launch" requirement of layer 7 is already the interface shape. |
| **`resume_from` as a recorded request, not a claim** | `src/main/fit/index.ts:27-35` | The honest version of resuming: it records the request and refuses to assert the weights loaded. That discipline is what a VLA fine-tune from a base checkpoint needs. |
| **The checkpoint shelf, reading safetensors headers** | `src/main/shelf/index.ts:30`, and the resume refusal in `KEPLER_CONTEXT` (2.10) — a weights-only cell *"offers an export and refuses a resume in a sentence"* | A LeRobot checkpoint (`model.safetensors` + `optimizer.pt` + `training_state.pt` + `train_config.json`) is **exactly** the layout the shelf already reads (`src/main/shelf/index.ts:18-21`). This layer is already half-built for real checkpoints. |
| **The seven-row preflight** | `src/main/preflight/index.ts` (rows: dataset, config, checkpoint, interpreter, torch, shape, target), with `:48` the checkpoint row and `:117-150` the shape row | Adding a hardware-fit row and a vocabulary row is additive, not a rewrite. |
| **The vocabulary join** | `src/main/vocabulary/index.ts:29`, through `kepler:vocabulary:join` | Detects the exact bug that ruins a policy port: the dataset's six positions, the model's seven joints, the config's five inputs. |
| **Scoring a checkpoint against the baseline** | `src/main/fit/score.ts:56` (`scoreFit`) + `src/main/rollout/compare.ts` (Welch interval, `meanDifference`) | A policy without a paired comparison is a file. This already produces the interval. |
| **The sweep and its GPU-session count** | `src/main/sweep/index.ts:318` (`runSweep`), `:332` (`expand`/`runLimit`), `src/shared/sweep.ts:16,183,334,363` — *"3 runs, each a submit … 3 GPU sessions of your quota, spent without being asked again"* | Hyperparameter search **with the spend stated first**, which is the layer-7 requirement satisfied by code that exists. |
| **The interpreter provisioning** | `src/main/env/index.ts:72` (`resolveInterpreter`), `:130` (`findBase`) — builds a venv from nothing in 21.5 s from the installed bundle | A policy trainer needs a python with torch. The app already builds one and knows how to refuse. |
| **The rig's honesty about its own hardware** | `src/main/rig/index.ts:111-112` — `torch: null, gpu: null` **with the reason recorded** | When a policy is trained on somebody's T4, the attempt carries that. Two runs that differ only by GPU are distinguishable. |
| **The torch wall, documented** | `KEPLER_CONTEXT.md:311` — torch stopped shipping Intel wheels at 2.2.2, so `lerobot>=0.2` is unsatisfiable here; `KNOWN-DEFECTS.md:480` | **This is the reason the policy layer is remote-first and it is already written down.** The app never imports torch; the trainer is a separate process. Nothing to redesign. |

### 6.5 Blockers, and the workaround for each

| Blocker | Workaround | What changes when real hardware arrives |
|---|---|---|
| **`lerobot>=0.2` cannot install on this Mac** — torch has no Intel wheel past 2.2.2 **(verified — `KEPLER_CONTEXT.md:311`)**. | **Run the trainer where torch works, and keep the laptop as the *orchestrator and the reader*.** That is already the architecture. Concretely: (a) Kaggle T4×2 for ACT/DP/SmolVLA fine-tunes; (b) the numpy path in `sim/train.py:104` for shape-level CI on the laptop; (c) SmolVLA inference in a *pinned* CPU-only torch 2.2.2 venv for the local demo — 450M at fp32 is ~1.8 GB, which fits 16 GB of RAM **(inferred — arithmetic from parameter count; must be measured)**. | The Mac is never going to train a 450M model, and it doesn't need to. An Apple Silicon machine would make CPU inference 5–10× faster; nothing in the architecture changes. |
| **π0.5 LoRA needs >22.5 GB and GR00T fine-tune needs 48 GB; free cards are 16 GB.** | **The hardware-fit row on preflight, with a named alternative.** The panel doesn't say "unsupported" — it says *"π0.5 needs 22.5 GB to LoRA and this target has 16 GB; ACT fits and your 84 demos are in its range."* A refusal with the alternative beside it is a product; a greyed-out button is not. | One 24 GB card (L4, A10, 4090) unlocks π0.5 LoRA and SmolVLA comfortably, and one 48 GB card unlocks GR00T. Both become one more row the fit row can say *yes* to. |
| **No robot arm, so no demonstrations of our own to fine-tune on.** | **Public data, converted through the intake ladder that already exists.** The repo already converts rosbag2, DROID (RLDS parquet), UMI (zarr/mp4) and legacy ALOHA HDF5 into the same v3 take table (`src/main/intake/` — `rosbag.ts`, `droid.ts`, `umi.ts`, `aloha.ts`) **(verified — R4 in `KEPLER_CONTEXT`)**. DROID is 76k trajectories on a Franka; Libero and ALOHA are in `fixtures/` already. **Train a real ACT on a real public dataset, on a free T4, this month.** | Real demos replace public ones, and the *same* pipeline runs. The one thing that genuinely changes is the vocabulary join becoming load-bearing — with real hardware a mismatch stops the robot rather than a plot. |
| **A policy that is only ever measured in sim is a claim about the sim.** | **The evaluation layer's existing rule: a claim pins its reference set, its design and its recompute.** A sim-only policy gets a claim that says sim-only, pinned to the dataset and the seed set. The moment hardware exists, the *same* claim is measured on real takes and the two numbers sit side by side in the ladder, which is what the release ladder was built for. | Hardware eval adds a *third* number rather than replacing the sim number. Never overwrite the sim result with a real one; the gap between them is the most valuable measurement the product can produce. |
| **Fine-tuning a VLA pulls a licence obligation** — OpenVLA's weights inherit Llama-2's community licence; π0.5's carry a Gemma licence alongside Apache-2.0. | **The licence is a column on the shelf row and a pin on the claim.** A policy whose licence is not commercial cannot back a shipped claim; the registry row (`R1`, `Cmd Shift G`) already shows each admitted bundle under the hash of its bytes. Add the licence string to that card. | Nothing. This is a permanent obligation. |
| **Nobody knows how many demos a task needs until they've wasted a GPU session.** | **Make it a fact on the dataset, not a guess.** ACT wants 50–200, DP 100–200, VLA fine-tune 20–50 **(inferred — three secondary guides agree, no primary source checked)**. Put the count against the recommendation in the proposal, and let the person override it with a named risk. | After ten real projects the numbers become the lab's own empirical table, which is a competitive asset. |

### 6.6 Size of work

**≈ 15 weeks of one focused engineer**, split as:

- **5 weeks** — the **policy registry and shape adapter**: ACT and Diffusion Policy through LeRobot on remote compute, checkpoint collected into the shelf, scored against baseline, claim written. This is the smallest end-to-end slice that produces a *signed result about a trained policy*.
- **3 weeks** — the **hardware-fit and vocabulary rows** in preflight, and the policy proposal from a typed sentence. Cheap, and it is the difference between a tool and a console.
- **4 weeks** — the **VLA fine-tune path** (π0.5 / GR00T / OpenVLA / SmolVLA), each gated by the hardware row, each with its licence on the card. This is where the cloud-on-someone-else's-card problem is solved once for four models.
- **3 weeks** — the **RL path**: MuJoCo Playground for `SO101PickCube` on CPU, gym-pybullet-drones for the drone branch, checkpoint shape reconciled with the shelf.

**Depends on:** layer 7 (a training backend that isn't only Kaggle), layer 4 (the eval environment a policy is scored in), layer 8 (paired statistics and the claim), layer 15 (dataset and checkpoint versioning). **Nothing here waits on hardware.**

---

## Layer 7 — Training orchestration

### 7.1 What engineers at these companies actually do today

Three regimes, and the regime is decided by who pays for the GPU. **(opinion, from the shape of the public docs below)**

- **Frontier teams (Figure, 1X, world-model labs)** — an internal Slurm or Kubernetes cluster, Ray for the multi-node sweeps, W&B or an internal equivalent for tracking. Nobody thinks about quota; they think about queue position.
- **Startups and industrial robotics** — a couple of rented A100s, a Slack channel where somebody asks "is anyone on the 8× node", and a spreadsheet of runs. Modal and Lambda are the usual answers. Tracking is W&B until the bill arrives.
- **University labs** — a shared cluster with Slurm, a `sbatch` script copied between students, TensorBoard on a shared filesystem, and a group meeting where results are compared by eye.

The friction is uniform across all three and it is **not** "we can't get compute". It is: *the run is submitted, and then nobody knows what it cost, whether it was comparable to the last one, or whether it is even still running.* **That is a layer-7 product problem, and this repository has already started solving it:** the queue states *when a remote job was last seen* rather than pretending silence is progress (`src/main/queue/index.ts:51`, and the `lastSeenAt` field at `:23`), and the sweep states its GPU sessions before it spends them.

### 7.2 What the Kepler version looks like from the user's seat

**Typed:** `Train this on the biggest GPU we can afford.` The agent answers with a **launch card** — not a form:

> *ACT fine-tune · 84 takes · 4,100 transitions · 30,000 steps · bf16*
> *Est. 2 h 10 m on T4 ×2 · 2.1 GPU-hours of your 30 weekly · 2 GPU sessions*
> *Alternatives: Colab T4 (no quota guarantee) · Modal A10 at $0.31 of your $30 credit · local CPU, ~19 h*
> *This run will be comparable to run 4021 (same dataset, same seed, same policy).*

That last line is the one nobody else has. **The run sheet already prints five keys** — `policy diffusion@9f3c · set lerobot/pusht@v3.1 · rig <device> c186 · serving 375a+1 · protocol card4f2a` — each read from the record and each opening the attempts that share it, joined on the whole value so two checkpoints of one policy stay two experiments. **A "comparable to" statement is a join on those keys, and it exists.**

**While it runs:** the queue shows one list across every backend with each job's last-seen time. **When it finishes:** the run's own progress curve, the checkpoint on the shelf, and a cost line that says *"2.1 GPU-hours, 1 session, this week's Kaggle quota now 2.1 of 30"*.

**Experiment tracking is built in, not bolted on.** Per-run metrics already exist in the attempt record (the JSONL `epoch` lines from `sim/train.py:84` land as attempt lines) and the shelf reads `metrics.json` beside a step (`src/main/shelf/index.ts:57-60`). The missing piece is a **curve you can compare across runs and across backends** — a local dashboard, not a W&B account.

### 7.3 Open source to integrate rather than rebuild

| Project | Licence | Maturity | What it does for us |
|---|---|---|---|
| **LeRobot** trainer | **Apache-2.0** **(verified)** | v0.7.0 documented, 29k stars | The actual training command for every policy in layer 6. Kepler wraps it; it does not replace it. |
| **Trackio** (Hugging Face) | **MIT** **(verified — [repo](https://github.com/gradio-app/trackio), [PyPI](https://pypi.org/project/trackio/))** | v0.45.1, Nov 2026; 1.8k stars; **still labelled beta, DB schema may change** (verified) | **The W&B replacement, at zero cost, local-first.** Drop-in `wandb` API, SQLite locally, optional sync to a HF Space for a dashboard. Runs on the laptop; runs inside a Kaggle kernel; costs nothing. The beta warning is why Kepler reads *its own* attempt record as the source of truth rather than Trackio's database. |
| **MLflow** | **Apache-2.0** **(inferred)** | Very mature | The fallback if Trackio's beta bites. Heavier — needs a server — but its run/params/artifacts semantics map almost one-to-one onto Kepler's attempt record. |
| **Ray / Slurm** | Ray **Apache-2.0**, Slurm **GPL-2.0** **(both inferred — not re-fetched)** | Mature; Ray ships an official **Slurm deployment guide** **(verified — [docs.ray.io](https://docs.ray.io/en/latest/cluster/vms/user-guides/community/slurm.html))** | **Name them, do not integrate them now.** Their value is multi-node fanout and we have one laptop. A Slurm backend is `sbatch` + `squeue` polling — the same submit/poll shape as the Kaggle driver, kept out of process so GPL-2.0 never touches Kepler's distribution. |
| **Kaggle API** | Proprietary service, free tier | Live-verified in this repo (`src/main/remote/kaggle.ts` documents two endpoints that disagreed with the docs) | **The primary backend.** Free, real GPUs, an API that works. |
| **HF Jobs** | Proprietary service; **billed per minute, no free credits without PRO, and PRO gives $2/month** **(verified — [jobs pricing](https://huggingface.co/docs/hub/jobs-pricing), [billing](https://huggingface.co/docs/hub/billing))** | Live | **A backend to implement and not to depend on.** T4-small $0.40/h, L4 (24 GB) $0.80/h, L40S (48 GB) $1.80/h. Those are the *cheapest* paths to a card that fits π0.5 LoRA — worth having as an adapter the day there is $5. |

#### What each free tier actually gives — verified, not guessed

| Backend | GPU | VRAM | Weekly/monthly quota | Session cap | Other limits | Source |
|---|---|---|---|---|---|---|
| **Kaggle** | **T4 ×2** (P100 **retired 15 Sep 2026**) | 16 GB **each** | **~30 h/week**, "sometimes higher depending on demand"; resets **Saturday 00:00 UTC** | **12 h** per session | 4 CPU cores, **29 GB RAM**, 20 GB auto-saved `/kaggle/working`; **quota burns while the session is open, not while a cell runs**; phone verification required; TPU v5e-8 ~20 h/week | **(verified — [Kaggle GPU docs](https://www.kaggle.com/docs/efficient-gpu-usage), [P100 retirement](https://www.kaggle.com/discussions/product-announcements/735239))** |
| **Google Colab (free)** | T4 **"subject to quota restrictions and availability"** | 16 GB | **Not published** — Google does not state free GPU hours | "at most 12 hours, depending on availability" | **No guarantee of a GPU at all**; VM deleted when the browser closes | **(verified — [Colab FAQ](https://research.google.com/colaboratory/faq.html))** |
| **Modal (Starter)** | T4 $0.59/h, A10 $1.10/h, A100-80 $2.50/h | 16–80 GB | **$30/month free credit** → ~27 h on an A10, ~12 h on an A100-80 | serverless | **Requires a payment method on file** — this is the one free tier the $0 rule forbids | **(verified — [modal.com/pricing](https://modal.com/pricing))** |
| **HF Jobs** | T4-small $0.40/h … H200 $5.00/h | 16–141 GB | **No free credit**; PRO = **$2/month** | — | Billed per minute, only while starting/running | **(verified — [pricing](https://huggingface.co/docs/hub/jobs-pricing))** |
| **HF Spaces ZeroGPU** | H200-class, dynamic | — | **~3.5–5 min/day** for a free account; PRO gets x8 | per-request budget (default 60 s) | For **hosted demos only** — not for training | **(verified — [ZeroGPU docs](https://huggingface.co/docs/hub/en/spaces-zerogpu), [forum](https://discuss.huggingface.co/t/it-seems-use-60-sec-gpu-quota-instead-of-real-time-usage/175130))** |
| **Lambda** | A10 $1.29/h, A100-40 $1.99/h, A100-80 $3.19/h | 24–80 GB | **No free tier** | — | Billed per minute; running regardless of use | **(verified — [price index](https://computeprices.com/providers/lambda))** |
| **Aly's MacBook** | none | — | ∞ | — | 8 threads, 16 GB; **torch ≥2.3 unavailable (Intel wheel wall)**; heavy runs behind the machine mutex | **(verified — `KEPLER_CONTEXT.md:311`, `CREW.md`)** |

**The arithmetic that follows, and it is the most important table in this section:**

- **Kaggle's ~30 h/week is the entire training budget** — 4.3 h/day of T4×2. One ACT fine-tune is 2–4 h, so **~8–15 policy fits a week**, or one overnight sweep of 3–4 runs a night. That is exactly the shape the sweep was built for.
- **Quota burns while the session is open, not while a cell runs.** An interactive notebook left open overnight destroys the week. **Kepler should submit with a realistic session and stop it** — the sweep's `runLimit` (`src/shared/sweep.ts:334`) is the guard, and this is product behaviour, not user discipline. **(opinion — and a real differentiator: nobody's notebook prevents this.)**
- **π0.5 LoRA (22.5 GB) and GR00T fine-tune (48 GB) are unreachable on Kaggle.** The cheapest cards that fit are **L4 24 GB at $0.80/h (HF Jobs)** and **A10 24 GB at $1.10/h (Modal, $30 credit)**. One π0.5 LoRA run at 30k steps is plausibly 6–10 h → **$5–11**: the entire cost of a first VLA fine-tune, and the one number worth putting in front of Aly as a decision. **(inferred — openpi publishes steps and VRAM, not hours; this is arithmetic.)**

### 7.4 What already exists in this repository

| Foundation | Where | What it gives layer 7 |
|---|---|---|
| **The remote driver interface** | `src/shared/remote.ts:68` (`RemoteDriver`: `name`, `submit`, …), `:37` (`RemoteJob`), `:54` (`RemoteReport`), `:22` (`RemoteState`: queued/running/complete/failed/**lost**) | **The seam for every backend.** Colab, Modal, HF Jobs, Slurm are each one implementation. `lost` as a first-class state is the honest one. |
| **The launcher** | `src/main/remote/index.ts:38` (`RemoteLauncher`), `:59` submit, `:81` poll, `:121` apply | Submit / poll / collect, written once. |
| **The Kaggle driver, live-verified** | `src/main/remote/kaggle.ts:163`; host allowlist `:70` (asserted by a test, not retyped); credential resolution `:83` (env → keychain → `kaggle.json`, and the refusal names all three); redaction of the service's own error text | **The template every other backend copies.** Including the rule that a service's error message is where a key leaks. |
| **Two documented wire surprises** | `kaggle.ts:1-12`, `:44-56` — kernels reject basic auth with 401 while datasets accept it; the status endpoint takes `userName`/`kernelSlug`; **a push creates a kernel named after its title and ignores the slug** | This is the kind of thing a second backend will also have. The `titleFor` function (`:57`) keeps the ref honest. |
| **The bill, before submission** | `src/main/fit/index.ts:39` (`FitBill` + `sentence`), `src/main/bill/index.ts:82` (`computeBill`), `:32` (`readAttempts` → `AttemptTiming`) | "Cost and time estimates before launch" is already an interface. It needs a backend-aware rate card, not a new concept. |
| **The sweep's spend sentence** | `src/main/sweep/index.ts:318` (`runSweep`), `src/shared/sweep.ts:16,363` — *"3 GPU sessions of your quota, spent without being asked again"* | **Quota accounting exists.** It counts sessions; layer 7 extends it to hours and to "this week's remaining". |
| **The queue's honesty about silence** | `src/main/queue/index.ts:51`, `:23` (`lastSeenAt`), `:19-20` (`service` narrowed from the record) | Multi-backend visibility already designed: one list, every service, last-seen per row. |
| **The stop rule** | `scripts/kaggle-train.mjs:8-9` — *"stops on a stall: a status that has not changed in twenty polls is a finding, not patience"* | The behaviour that keeps an orphaned kernel from burning a week's quota. |
| **The attempt book** | `src/main/attempts/index.ts`, `AttemptState` at `src/shared/attempt.ts:27` | Every run is a durable row with an argv, a plan, and an exit code — the substrate for cross-backend comparison. |
| **The run sheet's five keys** | `src/main/run-sheet/index.ts` (H1 in context) | **Comparability across backends.** Two runs on different services still join on policy/set/rig/serving/protocol. |
| **The rig file written where the run happens** | `src/main/rig/index.ts:72-112` | A Kaggle T4 and a local CPU run are distinguishable by name, and `torch: null` with a reason is honest. |

### 7.5 Blockers, and the workaround for each

| Blocker | Workaround | What changes when real hardware arrives |
|---|---|---|
| **A 30 h/week quota is the whole budget, and it silently evaporates** if a session sits open. | **Make quota a first-class number in the product.** The sweep already prints sessions; extend it to *hours this week, hours remaining, and the reset instant*, and refuse a submission that would exceed what's left with a sentence naming the reset. **Never leave a submitted kernel unpolled:** the stall rule at `scripts/kaggle-train.mjs:8` already stops at twenty unchanged polls. | A cluster makes quota a queue position instead. Same panel, different unit. |
| **The collector can only bring back `episode-N.json` or `checkpoint.json`** — `src/shared/remote.ts:31`: `OUTPUT_FILE = /^(episode-\d+|checkpoint)\.json$/`. **A LeRobot checkpoint is `model.safetensors` + `optimizer.pt` + `train_config.json`, and none of those match.** | **This is the one real code blocker in these three layers and it must be fixed first.** It is a regex, but the fix is not a regex: the collector needs a **file manifest** — a JSON list of artifacts the run declares, with sizes and digests — because a 3.6B safetensors is not something to match by name and pull blind. Until then, the fit path can only bring back a JSON checkpoint, which is why the existing library fit works and a real VLA fit does not. | Nothing. It's the same manifest, with bigger files. |
| **Every backend has different wire shapes and different failure modes**, and a second implementation drifts. | **One driver interface, and the protocol travels as source.** The kernel writes `sim/rollout.py` from text the app already has (`kaggle.ts:116-134`) precisely so there is no second opinion about what a take is. Every new backend does the same: ship the runner, don't reimplement it. | More backends, same rule. |
| **No tensorboard/W&B and $0 means no hosted tracking.** | **Trackio, local-first, MIT.** SQLite on the laptop, optional Space for a shared dashboard, `wandb`-compatible call surface. And **the attempt record stays the source of truth** — Trackio is a view, so its beta schema can never rewrite history. | The same, with a team-facing Space. |
| **A campus cluster is a different security and identity story** (SSH, no API key, shared filesystem). | **Adapter, out of process.** `sbatch` a script, poll `squeue`/`sacct`, rsync the artifacts back. The driver interface already has `submit`/`poll`/`lost`. **Do not link Ray or Slurm into the app** — GPL-2.0 and a large dependency for a path we cannot test today **(opinion)**. | A real cluster makes this a tested path rather than a declared one. |
| **A model bigger than the card fails at step 10,000 after 6 hours.** | **Preflight's hardware row runs before the session is opened**, from a static table (params × bytes/param × 1.4 for activations). A refusal costs 300 ms; a late OOM costs a GPU session out of 30 hours this week. | The table becomes a measurement, because now there is a card to measure on. |

### 7.6 Size of work

**≈ 9 weeks of one focused engineer**, split as:

- **2 weeks** — the **artifact manifest** replacing `OUTPUT_FILE` (`src/shared/remote.ts:31`), with digests, so a real checkpoint can come back. **This is the gating item for everything else in layers 6 and 7.**
- **3 weeks** — **two more backends**: a Colab-compatible local/notebook driver (the free fallback when Kaggle quota is spent) and HF Jobs (the only cheap 24 GB card). Each is one `RemoteDriver`.
- **2 weeks** — **quota as a number**: hours this week, remaining, reset instant, per-backend rates from the verified table above, and a refusal with the alternative named.
- **2 weeks** — **built-in tracking**: Trackio emission from the runner, a comparison curve across runs and backends, joined to the run sheet's five keys.

**Depends on:** layer 6 (something worth training), layer 15 (where artifacts are versioned and pinned), layer 8 (the numbers the tracking view compares). **Blocked by nothing external.** Kaggle is live and proven; HF Jobs and Colab are an API and a notebook.

---

## What the three layers add up to

| Layer | Weeks | What ships at the end | What it unlocks for the other layers |
|---|---|---|---|
| **5 — world models** | 10 | Synthetic data generated remotely or ingested from published SDG sets, **probed for physical fidelity before ingest**, plus a Dreamer-4 dynamics model running against our own PushT arena | Layer 2 gets a synthetic-data source; layer 8 gets a probe that can back a claim; layer 9 gets a learned predictor to explain a failure |
| **6 — policies** | 15 | A typed sentence resolves to a *policy proposal* with hardware fit and data sufficiency; ACT/DP train and score end to end; π0.5/GR00T/SmolVLA/OpenVLA on the shelf behind a hardware gate; RL for arm and drone | Layer 8 gets a policy to make claims about; layer 13 gets an artifact to deploy; layer 15 gets a real thing to version |
| **7 — training orchestration** | 9 | Artifact manifests; Kaggle + two more backends; quota as a stated number before submission; built-in local tracking joined to the run sheet | Everything above becomes *reproducible*: a run that costs a stated amount, on a named machine, comparable to the last one |

**Total: ≈ 34 weeks of one focused engineer** for all three, and **no week of it waits on hardware or money.**

### The sequencing, stated plainly

1. **Fix the artifact manifest** (2 w). Nothing in layers 6 or 7 works without it, and it is a file list.
2. **ACT end to end on Kaggle** (5 w). One public dataset → one trained policy → one scored comparison → one claim. This is the slice that proves the product.
3. **The probe and the SDG intake** (5 w). Synthetic data arrives with a fidelity number attached; a bad clip cannot enter a training set silently.
4. **The policy proposal and its hardware row** (3 w). The typed sentence now produces a recommendation instead of a form.
5. **Quota and tracking** (4 w). Cost before, cost after, and a curve you can compare.
6. **The VLA tier and RL tier** (7 w). π0.5/GR00T/SmolVLA behind a gate that says exactly what they need; MuJoCo Playground and pybullet-drones for the locomotion and flight branches.
7. **Dreamer 4 on our own arena** (3 w). A learned world model we trained, evaluated against the real sim, in the same panel as the kinematic reconstruction.
8. **Cosmos generation, remote** (remaining). The last piece, because it needs the most GPU and delivers the least that the other six steps didn't already make possible.

### What changes the day real hardware arrives

Nothing in the architecture. Three things become measurable that are proxies today:

- **The vocabulary join stops being a plot and becomes a safety interlock** — the mismatch that currently prints a sentence is the mismatch that would strip a gear.
- **Every sim claim gets a hardware twin**, and the gap between them becomes the product's most valuable number: the honest sim-to-real distance for a specific robot, task and policy.
- **The synthetic-data probe gets a ground truth** — real frames at the same pose — so the fabulation rate stops being a benchmark score and becomes a measurement of *our* generator on *our* scene.

### What I did not verify, and would not assert

- **The wall-clock cost of an openpi π0.5 LoRA fine-tune.** openpi publishes VRAM (>22.5 GB LoRA) and a 30k-step LIBERO recipe, not hours. The $5–11 figure above is arithmetic, not a measurement — **inferred**.
- **Whether GR00T N1.7 or OpenVLA-OFT actually fits a 16 GB T4 at batch 1.** Their cards say 16 GB and 15.9 GB respectively, which is a card size, not a headroom test. **Marked inferred and must be measured before the hardware row promises it.**
- **SmolVLA inference on this specific Mac under torch 2.2.2.** The parameter count says it should fit in RAM; nobody has run it here. **Inferred.**
- **Ray's and MLflow's and Slurm's licences.** Standard knowledge, not re-fetched this session. **Inferred** — check the `LICENSE` file before integrating any of them.
- **The claim that ACT wants 50–200 demos.** Three secondary guides agree; I did not read a primary ablation. **Inferred**, and the product should show it as a range that a person can override.

---

# Part II.5 — Layers 8, 9, 10 — honest evaluation, debugging, perception

Section for `RESEARCH-CURSOR-FOR-PHYSICAL-AI.md`. Written 30 November 2026 against `main` at `5895ca09`.

**Claims are labelled `verified` (I read the code, the licence text, or the source), `inferred` (consistent with what I read but not directly checked), `opinion` (a judgement call).**

---

### The thesis of this section

Every one of the last three plans for Kepler came out as an eval tool. Layer 8 is where that could happen again, because honest evaluation looks like a niche and is actually the spine the other thirteen layers hang from. So this section is written the other way round: **Layer 8 is the layer that decides what every other layer is allowed to claim**, and Layers 9 and 10 are where a number is most often manufactured without anyone lying.

One idea underneath all of it:

> **The unit of replication changes at every layer, and getting it wrong is the most common way a robot number is inflated.**

A policy success rate counts episodes. A perception false-negative rate counts object instances nested in frame clusters. A deployment reliability figure counts hours of operation with exposure. Kepler already forces a number to travel with its design (`src/shared/design.ts:37`); the extension to layers 5–13 is a *seventh and eighth field on that design card* — what one independent observation is, and what it is nested inside — not a rebuild.

Two assumptions, stated once: the agent is the front door and the typed proposal/egress/ledger/claim stack (`src/main/ai/egress.ts:35`, `src/main/attestation/index.ts:47`, `bin/kepler-verify.mjs:1`) is the safety layer beneath it, unchanged; and every new metric is admitted only if it can be signed, which means every one has to be recomputable by `kepler verify` from files in the bundle.

---

### Layer 8 — Honest evaluation

#### 8.1 What engineers at these companies actually do today

The field's *practice* runs well behind its *statistics*, and the gap is widest where the stakes are highest.

**Humanoid and generalist manipulation labs** (Figure, 1X, Tesla Optimus, Physical Intelligence class): `opinion` — internal evaluation is a spreadsheet and a person with a stopwatch, 20–50 rollouts per task per checkpoint, a tick per rollout, a mean. The public record confirms the shape if not the internals. The most statistically careful published account of this class runs `k(k−1)/2` pairwise tests with a **Bonferroni correction for multiplicity**, a sequential test for binary outcomes, and a Compact Letter Display so two policies sharing a letter are not claimed to differ ([arXiv 2507.05331](https://arxiv.org/html/2507.05331v1)) `verified`. That is mature, and rare — most labs do not correct for multiplicity at all.

**Distributed evaluation.** RoboArena crowdsources double-blind **pairwise** evaluations across seven institutions on DROID, aggregating preference feedback over 600+ real episodes, and shows this ranks generalist policies better than centralised fixed-task benchmarks ([arXiv 2506.18123](https://arxiv.org/abs/2506.18123), [robo-arena.github.io](https://robo-arena.github.io/)) `verified`. The lesson is not "build a leaderboard"; it is that **pairing is the field's own answer to a small sample**, which Kepler already implements.

**Defence and autonomy prime** (Anduril, drone primes, SpaceX-style teams) work inside the DoD's STAT framework, which answers "how much testing is enough" with an **operating characteristic curve** balancing consumer and producer risk, and models reliability growth rather than averaging it ([DOT&E STAT guidance](https://www.dote.osd.mil/Portals/97/docs/TEMPGuide/STAT_Guidance_3.0.pdf), [AFIT reliability planning](https://www.dote.osd.mil/Portals/97/docs/TEMPGuide/Reliability_Test_Planning_Guidance_3.0.pdf)) `verified`. That is *different statistics* — exposure-adjusted rates and sequential tests, not proportions — and it is the vocabulary the people who sign these systems use. `opinion`: a product claiming to serve a defence customer and unable to speak in OC curves will be taken for a demo.

**Simulation-heavy labs.** SIMPLER ran 1,500+ paired sim-and-real evaluations to show sim rank correlates with real rank ([PMLR v270](https://proceedings.mlr.press/v270/li25c.html)) `verified` — the most useful published result here, because a paired sim-and-real design is exactly what a company with no arm can ship honestly.

**World-model labs** are new and unsettled. GAUGE benchmarks 22 task families across Isaac Sim, Genesis and Newton plus six image-to-video models and finds **no uniformly faithful physics engine** — worst at impulsive contact, fabric and volumetric deformation — and that video models "can produce trajectories with the expected equation form while recovering incorrect accelerations, momentum transfer, and oscillation timing" ([GAUGE, arXiv 2608.05948](https://arxiv.org/html/2608.05948)) `verified`. WorldPhy ([2611.34130](https://arxiv.org/abs/2611.34130)), WMEval ([2610.33894](https://arxiv.org/abs/2610.33894)) and CrashTwin ([2606.28757](https://arxiv.org/abs/2606.28757)) argue the same: perceptual quality masks physical violation `verified`.

**University labs** run on LeRobot. `lerobot-eval` now reports a **95% Wilson interval at every level** and says explicitly it "says nothing about variation between training runs of the same recipe" ([docs](https://huggingface.co/docs/lerobot/en/libero), [PR #4628 merged 2026-09-16](https://github.com/huggingface/lerobot/pull/4628)) `verified`.

**The friction, named.** Three failures recur: the interval is computed at the wrong level (episodes when it should be training seeds); the comparison was not designed before the run, so the stopping rule became "when it looked good"; and the number that leaves the lab has no provenance a stranger can check — which is why a 2025 multi-policy benchmark had to publish a §4.1.5 titled *Statistical Analysis*, because nobody could tell real differences from the plots `verified`.

#### 8.2 What the Kepler version looks like from the user's seat

They type:

> "is my new checkpoint better than the one on main, on the forty held-out states, or am I just looking at noise"

Before running anything Kepler names the **sample** — id, version, the rig its states were performed on, and the task instructions (`SampleView`, `src/shared/design.ts:89`); picks the **design** (paired, because both arms can run the same 40 states, which needs roughly an order of magnitude fewer rollouts for the same power: `pairedSampleSize`, `src/shared/stats.ts:225`); and **refuses to start** if the design cannot resolve the effect anybody cares about, naming the pairs it would need instead (`PowerVerdict`, `src/shared/discriminate.ts:50`). It then freezes the six fields plus the two new ones and records them (`DesignRecord`, `src/shared/design.ts:103`).

While it runs: rows labelled `A` and `B`, interleaved, blind until scored (`planOf`, `src/shared/trial.ts:49`).

What they get, one line:

```
better · −17.5 pp [−31.2, −3.8] · 40 pairs, 11 discordant · McNemar exact
paired on 40 states · Wilson 95 · resolves 11 pp · iid at state, nested in 1 training seed
```

and one sentence naming what the run could *not* see: *this interval covers which states were drawn; it covers one training run of each policy, not the recipe.* `opinion` — that sentence is the product. Every competitor shows the first line; none shows the second.

At the end: a **signed claim**, seven pins present (`PIN_NAMES`, `src/shared/claim.ts:12`), and a bundle a stranger checks offline in five lines. `kepler verify` already prints exactly that and imports nothing from the app (`bin/kepler-verify.mjs:1`) `verified`.

#### 8.3 Open-source projects to integrate rather than rebuild

| Project | Licence | Maturity | What it does for us |
|---|---|---|---|
| [confseq](https://github.com/gostevehoward/confseq) | **MIT** `verified` | v0.0.11, last release 2023, authors say "not stable" `verified` | Mixture boundaries and always-valid p-values. **We do not ship it** — `sidecar/src/seq.rs` already implements the betting construction. It is the cross-check oracle for our own numbers. |
| [lerobot](https://github.com/huggingface/lerobot) `lerobot-eval` | Apache-2.0 `inferred` | Production | Both the **competitor on the fixed-horizon interval** and the **import path**: its `eval_info.json` already carries `n_episodes`, `n_success`, `pc_success_ci95`, which the fossil reader already ingests (`src/main/fossil/index.ts:60`) `verified`. Read its intervals; do not trust its design. |
| [bop_toolkit](https://github.com/thodan/bop_toolkit) | **MIT** `verified` | Maintained since 2019 | The 6DoF pose **metric** (ADD/ADD-S, VSD, MSSD/MSPD), so our pose number is comparable to everyone else's. Used by Layer 10. |
| [Perfetto](https://github.com/google/perfetto) / Chrome trace JSON | **Apache-2.0** `verified` | Production, Google-maintained | The **trace interchange format** for Layer 9. Perfetto opens Chrome JSON and parses it into SQL tables ([docs](https://perfetto.dev/docs/getting-started/other-formats)) `verified`. We emit; we do not embed. |
| [VizTracer](https://github.com/gaogaotiantian/viztracer) | **Apache-2.0** `verified` | Mature, v1.x, Linux/Windows/macOS | A *training run's* timeline when the failure is inside the Python process. Shell out and render the summary. |
| PyTorch (CPU) | **BSD-3-Clause** `verified` | Production | The inference floor on a laptop with no GPU. |

**What these tools do NOT do, which is the point** `verified` against their own licences and docs:

| Tool | Logs a rate | Holds the design *before* the run | Interval | Refuses an underpowered run | Multiplicity | Sequential stop | Signed |
|---|---|---|---|---|---|---|---|
| W&B (client MIT, **server proprietary** — [terms](https://wandb.ai/site/terms/) define "Software" as proprietary) `verified` | yes | no | no | no | no | no | no |
| MLflow (**Apache-2.0** `verified`) | yes | tags/params only | no | no | no | no | no |
| Trackio (**MIT** `verified`, ~1.8k stars, SQLite, beta, wandb-API-compatible) | yes | no | no | no | no | no | no |
| Rerun (**MIT OR Apache-2.0** `verified`) | n/a — a timeline, not a metric store | no | no | no | no | no | no |
| `lerobot-eval` | yes | `n_episodes` only | **Wilson 95, fixed horizon** `verified` | no | no | no | no |
| **Kepler today** | yes | **yes** | Wilson / Newcombe / **confidence sequence** | **yes** | **no — verified absent** | **yes** | **yes** (DSSE) |

The honest read: Kepler is ahead on design, sequential stopping and signing; **even on multiplicity** (verified: `grep -rn "Holm\|Bonferroni\|multiplicity" src/ sidecar/ tests/` returns nothing); and only level on intervals, which is a *relative* regression because LeRobot shipped Wilson in September 2026. **A Wilson interval beside a rate is now table stakes. The differentiator moves up a level: design-before-run, pairing enforcement, multiplicity, the nesting statement, the signature.**

Trackio deserves one note: MIT, local-first, SQLite-backed, CLI aimed at agents, API-compatible with `wandb` `verified`. `opinion` — its right role is **import target, never dependency**. A lab logging to Trackio has a SQLite file of every run it ever did, and "Kepler reads your whole history on first launch and tells you which of your published comparisons were underpowered" is a far better wedge than asking anyone to migrate.

#### 8.4 What already exists in this repository

The deepest foundation in the product. Cited, not summarised.

| Thing | Where | What it does |
|---|---|---|
| Wilson score interval, one implementation with a named method | `src/shared/stats.ts:88`, `sidecar/src/intervals.rs:9` | `65.4% [61.1, 69.4] · wilson-score`. A number cannot print without its method (`renderEstimate`, `src/shared/stats.ts:106`). |
| Newcombe hybrid score on a difference | `sidecar/src/intervals.rs:36` | Method 10 of Newcombe 1998, chosen for the small counts a robot lab runs. |
| Mean with a t-interval; Welch's difference | `src/shared/stats.ts:146`, `:171` | Continuous outcomes, and it refuses to compare two intervals instead of a difference. |
| McNemar exact, Fisher exact | `sidecar/src/exact.rs:22`, `:39` | Paired discordant cells in integer arithmetic, no licence question. |
| Power and sample size, with an honest non-resolution | `sidecar/src/power.rs:52`, `src/shared/stats.ts:209`, `:225` | Returns `resolvable: false` with a reason when no plausible n resolves the effect. |
| **Anytime-valid confidence sequence** | `sidecar/src/seq.rs:1` | Hedged-capital betting martingale after Waudby-Smith & Ramdas; the comment records the published 16.5% inflation for naive peeking. Simulation: **3.75% null stop rate at any pair count vs 47.9% for a fixed-horizon interval on the same streams**. |
| The six-field design card | `src/shared/design.ts:37` | `sample, pairing, perArm, statistic, strata, resolvesPoints`, frozen once the run starts; `design unknown` for anything imported (`:124`). |
| Membership: scored / quarantined / not run | `src/shared/design.ts:135` | `41/50 scored · 4 quarantined · 5 not run`. A state nobody scored is `not run`, never a zero. |
| Five verdict words | `src/shared/verdict-words.ts:26` | `better, worse, inside the noise, underpowered, sample broken`; a refusal is a verdict, not an error. |
| Paired, interleaved, blinded trial | `src/shared/trial.ts:49` | Alternating arm order per state, label hidden until scored. |
| Bisect with pairing verified at every member | `src/shared/bisect.ts:62` | Refuses the bisect when a member scored a different episode sequence. |
| Discriminating query with a power refusal | `src/shared/discriminate.ts:50` | `canSeparate`, `needed`, `have`, `unmeasured`. |
| Hypothesis file, four verdicts | `src/shared/hypothesis.ts:19` | `supported / refuted / undecidable / stale`, run by `kepler test` and by the window from one code path. |
| Claim with seven pins | `src/shared/claim.ts:12` | policy, checkpoint, reference-set, evidence, design, recompute, rig — each a hash, never a path. |
| Reported vs recomputed | `src/shared/claim.ts:40` | What the author typed, what our code computed, and `agrees`. |
| DSSE over an in-toto statement | `src/main/attestation/index.ts:47` | Signs claim hash, evidence root, recompute result and signer; refuses to claim *identity* it cannot prove. |
| Offline verifier | `bin/kepler-verify.mjs:1` | No app, no network, no Python; recomputes merkle root, claim id and signature independently. |
| Fossil index over run history | `src/main/fossil/index.ts:22` | SQLite over `train_config.json` / `eval_info.json`; records clock disorder, non-contiguous seeds, stated-vs-computed rate disagreement. |
| Probe bench | `src/shared/bench.ts:30` | Four causal probes: occlude, swap, lag, remove. **Each is an intervention — the seed of Layer 9.** |
| Rig equivalence | `src/shared/rig-drift.ts:1` | Two rigs compared field by field, with `matters` separating what changes what a score *means*. |

**Absence is also a claim, so here is what is missing** — verified by reading and grepping:

- **No multiplicity correction anywhere.** Not one line of Holm, Bonferroni or FDR in `src/`, `sidecar/` or `tests/`. The moment a run reports more than one comparison — 4 LIBERO suites × 4 policies is 12 tests — the family-wise error rate is whatever it happens to be, and nobody is told.
- **No cluster awareness.** The card knows `strata` (a stratification, not a cluster) but nothing knows observations #7 and #8 were adjacent frames of one object. Wilson and McNemar both assume independent units.
- **No nesting statement.** Nothing records whether the interval is over episodes or over training seeds.
- **No non-proportion outcome.** Fields are all proportion-shaped; a trajectory error or an events-per-hour rate has no `unit`.
- **No field statistics** — no exposure, no Poisson rate, no time-to-event.

#### 8.5 The design-card extension and the statistics each new layer needs

Two new fields, in the file's own vocabulary:

```
unit      one independent observation: episode · state · object-instance ·
          trajectory · problem-instance · hour-of-operation
nesting   what the unit is clustered in: training-seed · scene · rig · session ·
          deployment-site
```

And the artefact table, which is the actual content of this layer:

| Layer / artefact | Unit | Nested in | How the number inflates if this is wrong | Statistic that survives it |
|---|---|---|---|---|
| 6/7 Policy in sim | episode | training seed | 200 episodes from one lucky seed printed as 200 independent trials: a ±3 pp interval that describes that seed and nothing else | Cluster-robust Wilson, or seed as the unit (n = 3) with a between-seed variance component |
| 8 Hardware eval | state (paired) | rig, session | pairing breaks silently — already caught by `bisect.ts:62` | McNemar exact (exists) + design effect for repeated states |
| 5 World-model rollouts | trajectory | scene, checkpoint | a video metric says nothing about physics; GAUGE found correct equation form with wrong accelerations `verified` | trajectory error with an interval + physics-violation *rate* + action controllability — never FVD alone |
| 11 Planner success | problem instance | scene family | a timeout dropped from the denominator turns failure into success; abandonment counted as nothing | three outcomes (solved / unsolved / abandoned) reported separately; never a two-cell table |
| 10 Perception FN rate | object instance | frame cluster, scene | 30 frames of one cup enter as 30 trials → interval roughly √30 too narrow | cluster-robust (design-effect) binomial, or a cluster bootstrap |
| 13 Deployment field | one hour of operation | deployment site, operator cohort | no exposure: a fleet with 10× the hours looks 10× worse | Poisson / negative-binomial rate with an **exposure offset**, plus a sequential stop for a fleet rollout |
| 2 Data quality | take | recording session | already handled as counts (`src/shared/take-ledger.ts:22`) | Wilson over takes (exists) |

**Statistics to add, in priority order** (`opinion` on the order):

1. **Holm–Bonferroni over a declared family**, refusing when the family is not declared before the run. Half a week. Holm dominates Bonferroni uniformly, so it is strictly better than what the best published paper in this space does `verified` (LBM uses Bonferroni), and nobody has to learn anything.
2. **A cluster-robust proportion interval** — design effect `1 + (m−1)ρ` on the effective sample size, with `ρ` estimated from the corpus and a refusal rather than a guess when it cannot be. Highest-value addition, because it catches the perception and multi-frame failure modes.
3. **A nested (seeds × episodes) variance component.** "Is B better than A" is almost always a question about *recipes*, and the honest unit is the training seed. One more level plus an ANOVA-style decomposition, and intervals widen in exactly the right direction.
4. **Exposure-adjusted rates** — Poisson/negative-binomial with an offset, plus an SPRT-style stop in the same `seq.rs` idiom. This is what makes Layer 13 signable rather than decorative.
5. **Power for non-proportions** — a difference in a rate, and a difference in a mean with a known design effect. `sample_size_two_proportions` covers neither.

**The one genuinely novel artefact: the transfer ratio.** When a policy scores 92% in sim and 0.31 successes per hour in the field, nothing in the ecosystem reconciles them. The honest object is a **stated transfer relationship with its own interval**, *refused* when the field sample is too small to estimate. `opinion`: shipping this one object, even crudely, would be the most defensible thing Kepler could offer a defence or industrial customer, because right now every one of those teams does that arithmetic in a slide deck.

For a world model the honest claim shape is: *"policies trained with 2,000 synthetic rollouts from model M score +4.2 pp [−1.1, +9.5] on the held-out real set versus the same recipe without them, paired on 40 states"* — a **paired downstream comparison with a control arm**, never a fidelity score. GAUGE's finding that video models get the equation form right and the acceleration wrong `verified` is the direct argument for why.

#### 8.6 Blockers and the workaround

| Blocker | Workaround | What changes with hardware |
|---|---|---|
| No GPU | Every statistic here is arithmetic over counts and runs in the sidecar in milliseconds, or in TypeScript. Nothing in this layer needs a GPU at any point — the one layer where the constraint costs nothing. | Nothing. |
| No robot arm | Design, pairing, power refusal and signed claim are exercised today against `sim/rollout.py` (PushT, mean coverage with the success flag kept beside it as the environment's own fact) and against a real remote run recorded on `KEPLER_CONTEXT.md` row 29 (−12.6 points, −32.6 to 7.4) `verified`. | The same card gains a real `rig` pin; the paired trial moves from states-in-sim to states-on-the-arm. The statistics do not change. |
| No field data | `opinion`: synthesise a deployment feed from recorded episodes — replay 40 takes through a policy with live timestamps and let the exposure maths run. The surface must say **`replayed`** wherever it draws such a number, as the camera wall says `simulated` (`src/renderer/src/stations/cameras/wall.ts:1`). | Real hours accumulate, `replayed` drops, the transfer ratio becomes estimable. |
| No published field data to calibrate against | DOT&E and AFIT publish the OC-curve method directly `verified`. Nothing here is proprietary. | — |
| LeRobot now ships Wilson intervals, so intervals no longer differentiate | Ship what it does not: design-before-run, multiplicity, the nesting statement, the sequential stop, the signature. | The differentiator widens as customers get audited. |

**Sizing — Layer 8.** Design-card extension and migration 1.5 w · Holm + family declaration 0.5 w · cluster-robust intervals 1.5 w · nested variance component 1.5 w · power for non-proportions 1 w · field/rate statistics + sequence 2.5 w · world-model adapter with a rendered oracle 3 w · planner three-outcome adapter 1 w · claim/bundle/verify extension 1 w. **≈ 13.5 weeks**, no external dependency, entirely on the laptop.

---

### Layer 9 — Debugging

#### 9.1 What engineers do today

`inferred` from the public tooling; `opinion` on the workflow.

They scrub a log in Rerun, Foxglove or RViz until something looks wrong. They read a loss curve in W&B or TensorBoard. They `print` inside the policy and `pdb` into the training loop. They bisect checkpoints by hand, re-running 50 episodes each time. They watch video at 4× and find the frame where the cup slipped. Then they say out loud, to a colleague, "the gripper closed early" — and *that sentence* is where the debugging happens, because it is the only step that produces a cause, and the only step no tool helps with.

**Rerun** is the state of the art for the first step: multi-rate multimodal ingestion, a shared playhead, scrubbing, and — per its own README — LeRobot alongside MCAP and rrd, queryable by dataframe or SQL ([rerun-io/rerun](https://github.com/rerun-io/rerun)) `verified`. **Foxglove** is the equivalent, but the open-source Studio line ended at v1.87.0 in February 2024 under MPL-2.0 and the product is now proprietary; only MCAP (Apache-2.0) and the SDK (MIT) remain open ([Foxglove's own post-mortem](https://foxglove.dev/blog/foxglove-vs-foxglove-studio-two-years-on)) `verified`. **`rr`** is the gold standard for deterministic replay and is **Linux only** — kernel ≥ 4.7 plus an x86 CPU with performance counters; the project's own macOS issue closes the question as "Intel bare-metal Linux should work, macOS no" ([requirements](https://github.com/rr-debugger/rr?tab=readme-ov-file), [issue #3331](https://github.com/rr-debugger/rr/issues/3331)) `verified`.

The gap, plainly: **every tool here shows a timeline; none produces a cause.** The cause is a person, and the person's sentence is unverifiable.

#### 9.2 What the Kepler version looks like

They type:

> "why did episode 88 fail"

What comes back is not a paragraph. It is a **causal evidence bundle**, then a **testable belief**:

```
episode 88 · failed · 3 rollouts, 3 failures
  frame 41 of 210 · commanded action diverges from recorded state
  widest 25.0 mm at moving_jaw_so101_v1_link · first past 5.0 mm at 0.10s
  probe: occlude 48 px → commanded action changed by 0.31 rad
  probe: lag 6 frames → behaviour degrades at k = 6
  bisect: revision 4→5 is the first member where outcome 88 flips
  bench: 3 of 4 probes runnable on this rig
belief 8f2c: fails when the gripper closes before contact · scope takes/*, 41 episodes
  discriminator success · expected lower inside the subset · threshold 10 pp
  kepler test → supported on 41 of 60 takes (held out: 12)
```

The English sentence is the `claim` line. Above it is the evidence the agent was given; below it is the check that proves the agent right or wrong — and `kepler test` already runs that and returns `supported / refuted / undecidable / stale` with an exit code that gates CI (`src/shared/hypothesis.ts:19`, `KEPLER_CONTEXT.md` row H1) `verified`.

That is the answer to "how does the agent get enough evidence to be right rather than plausible": **the agent is not trusted to be right, it is required to be falsifiable.** If the belief comes back `refuted`, the surface says so with the counts; if `undecidable`, it says what it would need to measure. A model that cannot produce a testable belief gets no opinion displayed — the same rule `src/main/ai/diagnostic.ts:15` already enforces for config repairs, and that `src/shared/repair.ts:43` enforces by refusing to render a card whose change does not close the diagnostic.

#### 9.3 Open-source projects to integrate

| Project | Licence | Maturity | Role |
|---|---|---|---|
| [Rerun](https://github.com/rerun-io/rerun) | **MIT OR Apache-2.0** `verified` | Production, ~11.8k stars, 0.43.x in Nov 2026 `verified` | **Ideas, not embedding.** Its multi-rate track model and its one-playhead-across-channels interaction is right. Do not link a Rust viewer into Electron on 16 GB. |
| [Perfetto](https://github.com/google/perfetto) / Chrome trace JSON | **Apache-2.0** `verified` | Production | The **export format**. A day's work buys every user a second opinion in a tool we did not write. |
| [rr](https://github.com/rr-debugger/rr) | MIT-style `verified` | Mature | **Unavailable on this platform** `verified`. Useful only as a command handed to a Linux cluster — a `request_terminal` string, not an integration. |
| [VizTracer](https://github.com/gaogaotiantian/viztracer) | **Apache-2.0** `verified` | Mature, macOS-capable | Training-process timelines. |
| [RoboFAC](https://github.com/MINT-SJTU/RoboFAC) + [dataset](https://huggingface.co/datasets/MINT-SJTU/RoboFAC-dataset) | **MIT** for both `verified` | 2025, ~50 stars; 9,440 erroneous trajectories and 78,623 QA pairs `verified` | **Free ground truth for explanation quality.** The only public corpus of annotated robot failures with QA. Use it to measure whether Kepler's beliefs match human-labelled causes — otherwise unfalsifiable. |
| [Foxglove SDK](https://github.com/foxglove/foxglove-sdk) / [MCAP](https://github.com/foxglove/mcap) | SDK **MIT**, MCAP **Apache-2.0** `verified` | Production | MCAP read/write when a customer's logs are already MCAP. Do not build on Studio 1.87 — a two-year-stale fork `verified`. |

#### 9.4 What already exists

Further along than it looks, because two pieces built for evaluation are, structurally, debugging tools.

| Thing | Where | Why it is the debugging layer |
|---|---|---|
| **Bisect with pairing verified** | `src/shared/bisect.ts:62` | "Which change broke it" as arithmetic, refusing a flip when the members did not score the same episodes. 40% of a debugger. |
| **Kinematic reconstruction, per frame** | `src/shared/reconstruction.ts:49`, `src/main/reconstruct/index.ts:49` | Per-frame separation, worst link, first frame past tolerance, at the frame's own separation. **"The frame it went wrong at" is already computed, not eyeballed.** |
| **Probe bench — four interventions** | `src/shared/bench.ts:30` | occlude 48 px · swap cameras · lag 0–12 frames · remove the object, each measuring the change in *commanded action*. A causal experiment as a first-class object, and almost nobody has this. |
| **Diagnostic parsing and the anchor rule** | `src/main/ai/diagnostic.ts:15` | Parses which key a failure names and refuses when there is no anchor. The comment records that roughly half of real diagnostics name no key `verified`. |
| **Repair refuses to render** | `src/shared/repair.ts:43` | `renders: false` with a `RefusalClass` when verdicts fail. The model proposes, the validator decides. |
| **Corpus query with a divergence frame** | `KEPLER_CONTEXT.md` row 2.7 `verified` | A row carries the frame a take goes wrong at; clicking lands the episode station there. Seek-by-divergence already exists. |
| **Evidence ordering** | `src/renderer/src/stations/episode/evidence.ts:29` | The table opens on a failed episode, never episode zero, with the counts behind it. |
| **Hypothesis file and `kepler test`** | `src/shared/hypothesis.ts:19`, `bin/kepler-test.mjs` | The verification half of an explanation, already gating CI. |
| **Egress gate and ledger** | `src/main/ai/egress.ts:35`, `src/main/ai/ledger.ts:10` | Every payload the debugging agent sends is classified, priced and recorded; `tests/ai-sockets.test.ts` fails the build if anything else opens a socket `verified`. |

**Missing** `verified`: no timeline surface at all — no multi-track view, no shared playhead across channels, no trace export. The `spatial` and `episode` stations each have a playhead and they do not share it. No `EvidenceBundle` type. The bench probes are not wired to the debugging question; they are a separate sheet.

#### 9.5 Blockers and the workaround

| Blocker | Workaround | What changes with hardware |
|---|---|---|
| No policy with interesting failures | `sim/rollout.py` steps PushT and prints one JSON line per take with `coverage`, `bestCoverage`, `success`, `ms`, `steps` `verified`. The gap between `coverage` and `bestCoverage` *is* the "block drifted back out" failure this layer exists to explain, generated free. | Real failures arrive with real sensor noise — better material, no new code. |
| No recorded arm to replay | `fixtures/so101` carries the published SO-101 URDF the spatial station already draws `verified`; `sim/rig.py` emits real PNG frames from a real control loop with a stated decimation and derived intrinsics `verified`. | The reconstruction's `kind: 'kinematic'` becomes provably insufficient — its own header says so (`src/shared/reconstruction.ts:1`) — and MuJoCo dynamics become worth adding. |
| `rr` does not exist on macOS | Not needed: the episode *is* the recording. Deterministic replay of a recorded episode is a file read, not a syscall trace. `rr` is only for a hung sidecar or training process, and then it is a Linux command. | Nothing. |
| No human-labelled causes | RoboFAC, MIT, 9,440 erroneous trajectories with 78,623 annotated QA pairs `verified`. The metric is agreement between Kepler's belief and the labelled cause, with Layer 8's interval machinery. | Operators' own words become the labels — a better dataset, so the metric improves rather than changes. |
| The agent could still be confidently wrong | Make the output falsifiable, not persuasive: a belief must survive `kepler test` on held-out takes before the surface prints a cause, and `undecidable` is first-class (`src/shared/verdict-words.ts:26`). | Nothing; this is the permanent design. |

**Sizing — Layer 9.** Episode event log in Chrome trace format 1 w · multi-track timeline with shared playhead and seek-by-divergence 3 w · `EvidenceBundle` and the agent inlet 1.5 w · belief compiler + round trip through `kepler test` 2 w · bench probes wired as the intervention half 2.5 w · bisect driven from a belief 1 w · RoboFAC agreement harness 1.5 w. **≈ 12.5 weeks**, depends on Layer 8's claim extension for the signed-belief path.

---

### Layer 10 — Perception

#### 10.1 What engineers do today

Calibration is a separate ritual with its own scripts. Intrinsics from a checkerboard or ChArUco in OpenCV; extrinsics from a hand-eye solve (AX = XB) or, for a camera-IMU rig, from Kalibr. The result is a YAML that goes somewhere and is then trusted forever. Then the stack: a depth source (structured light, stereo, or a monocular foundation model), a detector fine-tuned on a few hundred labelled frames, SAM for segmentation when a prompt is enough, and a 6DoF estimator — FoundationPose for a novel object, a trained pose net for a known one — with ICP in Open3D to clean up a cloud.

The friction is not any one step. It is that **the calibration is unvalidated and the metric is the wrong one.** Nobody checks that today's intrinsics still explain today's pixels, and everybody quotes mAP or ADD-S when the number that decides whether the policy works is *the false-negative rate at the operating threshold, in the frames where the grasp happens.* A detector that misses the cup in 3% of frames, only during approach, looks excellent on mAP and destroys the policy.

#### 10.2 What the Kepler version looks like

> "calibrate the wrist camera"

Kepler opens a capture that says hold the board at this distance, counts accepted views, and refuses to finish under 12 `opinion` on the number. It writes intrinsics, distortion, serial and `intrinsicsAt` into the record with a reprojection error that is a **number with an interval**, not a green tick. Then:

> "how often does perception miss the red cup during a grasp"

and the answer is a cluster-robust false-negative rate with its design card filled in — unit `object-instance`, nested in `frame-cluster` — plus refusals where they apply: `not measured on any real frame`, or `31 instances is not enough to resolve a 5 pp difference`.

The record station already knows how to be honest about a missing calibration: `no camera has intrinsics on this record` and `calibrate overhead again: an intrinsics set older than 30 days is a fact about the number, not about the camera` (`src/renderer/src/stations/record/rig-cells.ts:35`, `:142`) `verified`. **The layer's job is to make that warning stop being permanent**, then make the perception metric something a claim can carry.

#### 10.3 Open-source projects to integrate — the licence is the point

| Project | Licence | Maturity | Runs here? | What it does for us |
|---|---|---|---|---|
| [OpenCV](https://github.com/opencv/opencv) (`opencv-contrib` for ChArUco) | **Apache-2.0** since 4.5.0 `verified` | Decades | **Yes**, CPU | Intrinsics, distortion, ChArUco, solvePnP, `calibrateHandEye`. This is the calibration engine and it costs nothing. |
| [Kalibr](https://github.com/ethz-asl/kalibr) | **BSD-3-Clause with an advertising clause** `verified` (full text: "All advertising materials mentioning features… must display the following acknowledgement") | ROS1-era C++, slow to build | Painful | Camera-IMU and multi-camera extrinsics. **Not first choice**: the advertising clause is a real redistribution obligation and the build is a ROS tax. Use only when a rig is IMU-bearing and OpenCV's hand-eye is not enough. |
| [SAM 2](https://github.com/facebookresearch/sam2) | **Apache-2.0**, code *and* checkpoints `verified` | Production-grade | Yes, slowly on CPU | Promptable segmentation and video propagation. The safe default. |
| [SAM 3](https://github.com/facebookresearch/sam3) / 3.1 | **Custom "SAM License", NOT Apache-2.0** `verified` (LICENSE fetched) | Nov 2025 → 3.1 in 2026 | With difficulty (torch; ~17.7 GB at 5 objects on an H100 per its own release note `verified`) | Concept prompts and multiplex video tracking. **Licence blocker for our stated customers**: §1.b.v forbids use "related to military or warfare purposes" and ITAR-regulated end uses; §1.b.i requires derivatives under the same agreement. For an Anduril-class user this is disqualifying. Ship **off by default, behind an explicit acceptance**, never as the only path. |
| [EfficientSAM](https://github.com/yformer/EfficientSAM) | **Apache-2.0** `verified` | ~2.5k stars, weights in-repo | **Yes**, CPU (ViT-Tiny/Small) | The right default on a 16 GB Intel Mac. |
| [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) | Code **Apache-2.0**; **Small** weights Apache-2.0; Base/Large/Giant **CC-BY-NC-4.0**; metric-depth variants Apache-2.0 `verified` (maintainer's clarification, issue #81) | Mature | Yes (Small) | Relative depth. **Only Small is commercially usable** — a real quality ceiling to state, not hide. |
| [Open3D](https://github.com/isl-org/Open3D) | **MIT** `verified` | Production, 2018–2026 | Yes, CPU | Point clouds, ICP, registration, normals. |
| [MegaPose](https://github.com/megapose6d/megapose6d) | **Apache-2.0** per README; `setup.cfg` says MIT — inconsistent, treat as Apache-2.0 `verified` | Research, CoRL 2022 | CPU-slow | Model-free 6DoF pose from mesh + bbox. **The commercially usable answer to FoundationPose.** |
| [GDR-Net](https://github.com/THU-DA-6D-Pose-Group/GDR-Net) | **Apache-2.0** `verified` | Research, 2021 | torch | Monocular 6D pose for *known* objects. |
| [FoundationPose](https://github.com/NVlabs/FoundationPose) | **NVIDIA Source Code License — non-commercial only** `verified` (§3.3: "only may be used or intended for use non-commercially") | Strongest public model | GPU in practice | **Cannot be shipped.** Name it to users as *"the tool your lab uses; we will run your local install under its licence, we cannot bundle it."* |
| [Any6D](https://github.com/taeyeopl/Any6D) | **"academic and personal use only… Commercial use is strictly prohibited"** `verified` | CVPR 2025, 512 stars | No | Research-only, unusable in a sold product. |
| [Ultralytics YOLO](https://github.com/ultralytics/ultralytics) | **AGPL-3.0** with a paid commercial alternative `verified` | Very widely used | Yes | **Poison pill for a proprietary desktop app** — AGPL on a linked dependency owes the whole app's source. Workaround: DETR/RT-DETR or OWLv2 through `transformers` (Apache-2.0 `inferred`). |
| [MuJoCo](https://github.com/google-deepmind/mujoco) | **Apache-2.0** `verified` | Production | Yes, CPU rendering | **The ground-truth factory** — RGB, depth, exact camera poses and instance masks, which is how a perception metric gets a denominator without a lab. |
| [bop_toolkit](https://github.com/thodan/bop_toolkit) | **MIT** `verified` | Mature | Yes (10 parallel processes with no GPU `verified`) | ADD/ADD-S/VSD metrics, so our pose number is comparable. |
| ONNX Runtime | MIT `inferred` | — | — | **Flagged risk**: the GitHub repo was reportedly taken down in 2026 `inferred`. Do not make it the only inference path; PyTorch CPU (**BSD-3-Clause** `verified`) is the floor. |
| ~~OpenVINO~~ | Apache-2.0, but **macOS x86_64 validation discontinued**, and "Full support will be removed later in 2025" `verified` | — | **No** here | Explicitly not a dependency. The Intel-Mac inference optimiser left the building — a concrete reason on-device perception must be plain PyTorch CPU or ONNX. |

The layer's real finding: **the two best 6DoF pose models in the world are non-commercial, the most popular detector is AGPL, and the newest segmentation model carries a use restriction that excludes our stated defence customers.** The commercially clean stack — OpenCV + EfficientSAM + Depth-Anything-Small + MegaPose/GDR-Net + Open3D + MuJoCo — is genuinely weaker than the research stack. That is a product decision to be made deliberately, not a footnote.

#### 10.4 What already exists

| Thing | Where | State |
|---|---|---|
| Camera record: serial, intrinsics, distortion, `intrinsicsAt`, extrinsic | `src/shared/rig.ts:53`, `:56`, `:69` | **Reads only.** Verified: `grep -rn "intrinsicsAt" src/` returns six reads and no writes anywhere in the tree. |
| Calibration staleness as a judgement, at 30 days | `src/renderer/src/stations/record/rig-cells.ts:35`, `:142` | The rule exists and has nothing to act on. |
| Camera serial as what a calibration belongs to | `src/shared/rig-drift.ts:64` | Correct model already: a calibration belongs to a body, not a port. |
| Rig-drift: two rigs, field by field, `matters` separated | `src/shared/rig-drift.ts:1` | Per-field `same / differs / unknown` with a `matters` flag. |
| Simulated lidar, hard point cap, stated absence | `src/renderer/src/stations/spatial/lidar.ts:20` | 128×16,384 rays, `POINT_CAP` 900,000, prints `885k/913k`, and says there is no lidar on this machine. |
| URDF reader for the kinematic chain | `src/renderer/src/stations/spatial/urdf.ts:30` | Refuses a joint with no parent rather than placing it at the origin. |
| three.js viewport, token colours only | `src/renderer/src/stations/spatial/render.ts:1` | Colour by range, size by depth, `stats()` reporting the calls actually made. |
| Camera wall: frames-behind, floored not rounded | `src/renderer/src/stations/cameras/wall.ts:60` | The metric that catches a decoder lying about sync, already reasoned about correctly. |
| The sim rig's own intrinsics derivation | `sim/rig.py:1` | Decimation 2, 340×340 from 680×680, focal from arena units per pixel. The **only** place intrinsics are derived, and the file says so. |
| Pipeline frame reader | `src/main/mp4/samples.ts`, `src/main/mp4/index.ts` | ISO BMFF sample table, so a frame is addressable by index without decoding the file. |

**Missing** `verified`: no calibration capture, no reprojection error, no depth channel, no colour-space handling, no detection or segmentation anywhere, no pose estimation, no perception metric in the design card. Everything in this layer reads a record; nothing measures one.

#### 10.5 Blockers and the workaround

| Blocker | Workaround | What changes with hardware |
|---|---|---|
| No GPU | Every model in the clean stack has a CPU path: EfficientSAM-Ti, Depth-Anything-Small, GDR-Net at low resolution, OpenCV everywhere; MuJoCo renders on CPU. `opinion`: 2–5 s/frame is fine for an evaluation loop and unacceptable for a live one — so offline metric now, live overlay later, and the surface must say which it is. | The same models move to a GPU; only latency changes. |
| No depth sensor | Two paths, both free: MuJoCo renders true depth with exact ground truth; Depth-Anything-Small predicts relative depth, scaled against a known distance in the scene and *labelled predicted*. Both honest; only one may be called measured. | A RealSense or iPhone LiDAR gives metric depth; predicted becomes a fallback. |
| No camera to calibrate | The calibration **estimator** can be validated against a camera whose answer is known: take `sim/rig.py` frames with known intrinsics, perturb them, run the estimator, and check it recovers what you perturbed. A real test of the code with no hardware. | The same estimator runs on a real board and writes `intrinsicsAt` for the first time. |
| No meshes or poses for a 6DoF benchmark | MuJoCo scenes have exact poses by construction; YCB-class meshes are freely available; BOP datasets are the standard and `bop_toolkit` scores them on CPU `verified`. | Real scenes join the same metric as an extra column, with the rig named. |
| The best pose models are non-commercial | Ship the clean stack (MegaPose, GDR-Net, both Apache-2.0). For a lab already using FoundationPose, provide a **local-only adapter**: Kepler runs *their* install under *their* licence and records that the number came from a non-commercial tool, exactly as `design unknown` marks an imported number (`src/shared/design.ts:124`). That is honest and legal; bundling is neither. | A paid licence or a home-grown model replaces the adapter — a config change, not a rewrite. |
| The FN metric needs labelled objects | The rendered oracle gives labels free; RoboFAC (MIT) gives real annotated footage `verified`; the sim arena has one object with a known goal, enough to exercise the metric end to end. | Human labels, and the cluster count rises. |
| Intel-Mac inference optimisation is gone | OpenVINO discontinued macOS x86_64 validation then support `verified`. PyTorch CPU, with ONNX Runtime as an optional path whose repo availability became a live risk in 2026 `inferred`. | — |

**Sizing — Layer 10.** Calibration capture in the record station (ChArUco, accepted views, writes the record) 2.5 w · estimator validated against known sim intrinsics + reprojection error as an interval 1.5 w · depth and point-cloud channel in the existing viewport 2 w · segmentation/detection runner as a sidecar job 2 w · 6DoF adapter behind a licence gate with the local-only path 3 w · clustered FN rate plus the rendered oracle 2.5 w. **≈ 13.5 weeks.** The metric work is shared with Layer 8's cluster-robust interval: one implementation, two consumers.

---

### How the three layers interlock

```
                    agent (natural language)
                            │  proposes, never asserts
        ┌───────────────────┼───────────────────┐
        ▼                   ▼                   ▼
  LAYER 9 debug        LAYER 8 evaluate     LAYER 10 perceive
  bisect ────────┐     design card  ◄────── unit + cluster
  reconstruction │     unit, nesting        calibration record
  probe bench ───┤          │                    │
  belief → kepler test      ▼                    ▼
        │            sidecar: Wilson ·      FN rate at threshold,
        │            Newcombe · McNemar ·   clustered, with an oracle
        │            Holm · power ·         rendered by MuJoCo
        │            confidence sequence
        └────────────┴──────────┬────────────────┘
                                ▼
                    claim (7 pins) → bundle → DSSE → kepler verify
```

Three decisions follow from that picture.

**The design card is the interface between 8 and 10, and the cheapest possible coupling.** Perception does not get its own statistics; it produces a unit, a nesting and counts, and the existing card carries them. That is the difference between a plan that ships and one that grows a second statistics library.

**The debugging agent's output type is disposable; the hypothesis file is permanent.** An explanation that cannot be written as a predicate over the corpus is one Kepler will not print — the discipline of `src/shared/repair.ts:43`, at no cost and not gameable.

**The licence table is a product decision nobody has written down.** Three of the six most-cited perception models cannot be shipped to the customers named in the brief, and the most popular detector would force the whole application to AGPL. `opinion`: default to the clean stack, put restricted models behind a named acceptance step, and record in the claim which stack produced the number — a customer who learns afterwards that their benchmark came from a research-licence model will not care that the number was correct.

### Sequencing

**Phase A (weeks 1–4):** Holm, the cluster-robust interval, `unit`/`nesting` on the design card, the nesting statement in the claim. Small, closes the largest verified hole, improves every existing surface without adding one. **Phase B (5–16):** Layer 9's timeline and the belief round trip — debugging is what makes the agent feel like Cursor rather than a charter. **Phase C (17–30):** Layer 10's calibration and clustered FN metric — the layer that most needs hardware, so it gains most from being built last. **Phase D (31–40):** field statistics, the transfer ratio, the world-model adapter — the three artefacts nobody else has, on a stack that is already honest.

### Self-check

Nothing dropped or shrunk: Layer 8 covers six artefact types plus field data and world models; Layer 9 covers the full replay-to-fix loop; Layer 10 covers calibration, depth, clouds, segmentation, detection and 6DoF pose, with the licence cost stated rather than smoothed over.

Not narrowed to one robot or user, but one asymmetry to declare: **the field-statistics and transfer-ratio work is written for the defence and industrial customer**, because that is who needs it and who already speaks in OC curves. That is not a narrowing — it is the part a humanoid lab will skip and a compliance engineer will not.

No hardware or GPU limit was treated as a reason to cut: every blocker has a mechanism that runs today, and a stated change for the day hardware lands.

The claim I am least sure of: that Phase A before Phase B is right. A debugging timeline is more visible and sells the vision faster. I would still put the statistics first, because the product's whole claim is that its numbers are checkable, and one of them currently is not.

---

# Part II.6 — Layers 12, 13, 16 — hardware connectors, deployment and monitoring, and the field map

**Layers covered:** 12 (hardware connectors), 13 (deployment and monitoring), 16 (the scattered tools).

**One assumption, stated once and then not repeated:** every connector in this document is a *process that speaks Kepler's existing rig protocol*, not a new subsystem inside Electron. The repo already draws that boundary (`src/main/rig/agent.ts:130`, `sim/rig.py:9-19`), and the whole design of layer 12 follows from reusing it rather than inventing a ROS plugin host. If that boundary is wrong, everything below is wrong, so it is the first thing the synthesis should check.

**The second assumption:** the machine has no GPU and no robot. Nothing here requires either to *build* — only to *validate against real silicon*, and every validation step has a $0 substitute. Prices below were read on 30 November 2026 and are labelled with the seller.

**Labelling.** `verified` = I read the licence, the price or the API from the source linked in the text. `inferred` = it follows from something verified but I did not read it directly. `opinion` = my judgement.

---

## Part A — Layer 12: hardware connectors

### A.1 What engineers at these companies actually do today

A robot learning engineer's day is three processes on one robot and a fourth that records them.

**At an arm company** — Franka FR3, Kinova Gen3, UR3e — three processes: one holds a socket to the arm (`libfranka` over FCI at 1 kHz, `ur_rtde` at 500 Hz, or the Kortex API over gRPC), one runs the policy, one records. The two hardest bugs are the policy and control processes drifting apart in time, and the arm's real limits not matching the URDF's declared limits, so a trajectory that validates in sim throws a reflex or a protective stop on hardware. `verified` for the interfaces ([franka.de](https://franka.de/franka-research-3), [libfranka](https://github.com/frankarobotics/libfranka), [ur_rtde](https://sdurobotics.gitlab.io/ur_rtde/)).

**At a humanoid company** — Figure, 1X, Tesla Optimus — the stack is proprietary end to end and the problem is inverted: they own the whole robot, so they need *internal truth*, not a connector. 1X publishes that its pipeline runs on Isaac Sim and Isaac Lab with a learned world model as NEO's cognitive core `verified` ([1x.tech](https://www.1x.tech/discover/nvidia-gtc-2026), [1x.tech/ai](https://www.1x.tech/ai)); Tesla describes one world simulator shared between FSD and Optimus `verified` ([humanoidsdaily](https://www.humanoidsdaily.com/news/tesla-ai-chief-details-unified-world-simulator-for-fsd-and-optimus)). **These are not Kepler customers in year one.** Their engineers build tools with thirty people, they do not buy one. `opinion`

**At a drone company** — PX4 or ArduPilot on a Pixhawk, MAVLink over serial or UDP, offboard control as a MAVSDK program streaming setpoints. Anduril's Lattice is the opposite of open: a proprietary SDK agreement restricting use to Lattice products `verified` ([developer.anduril.com/license](https://developer.anduril.com/license)). The position that follows: **be the tool that talks MAVLink, not Lattice.**

**At a university lab** — the real target — a Franka or SO-101, ROS 2 on Ubuntu, `rosbag2` recording, RViz, one script per experiment. Its genuine pain is that **nothing it owns produces a number it can defend in a paper**: the eval is a for-loop, the rig is nobody's job, and the reproducibility section is prose. That is the gap the claim layer already fills, and the reason the lab is the beachhead for these two layers even though the humanoids are in the vision statement.

**Four frictions, in the order they cost time.** (1) **A different transport per vendor** — a 1 kHz C++ callback, RTDE over TCP, gRPC, a half-duplex TTL bus at 1 Mbps, a different register map for every servo family, MAVLink over UDP `verified` ([DynamixelSDK](https://github.com/ROBOTIS-GIT/DynamixelSDK), [MAVSDK](https://mavsdk.mavlink.io/)); anyone who has worked three arms has written the same reset/read/act loop three times and got it wrong differently each time. (2) **The declared/observed gap** — URDF limits are the CAD team's belief, the encoder is the fact, and the gap is where robots break. (3) **Three clocks and one playhead.** (4) **No vendored simulator** — UR ships URSim `verified` and Unitree ships `unitree_mujoco` `verified`; Franka ships no simulator at all, so half a lab's tooling goes to standing up a mock, badly.

### A.2 What it looks like from the user's seat

Plain English, one sentence per step:

> I type *"connect to my arm"*. Kepler shows a list of the connectors it has, each with a sentence saying what it needs: `ROS 2 · rosbridge on ws://192.168.1.20:9090 · found`, `Feetech bus · /dev/cu.usbserial-1410 · found`, `Franka · no controller on this network`, `MAVLink · none listening`. I pick one.
>
> It asks the rig what it is, and prints the answer as a board of cells, not a green tick: `6 joints`, `gripper: yes`, `cameras: 1 (OVERHEAD, serial OV9782-0417)`, `firmware: STS3215 v3.9`, `declared ±1.92 rad`, `observed −1.87 … +1.90 rad`, `loop 20 Hz median, 54 ms p99`, `clock: the bus's own`.
>
> Then it says, in one line, what it cannot do: `this rig has no wrist camera, so the occlusion probe cannot run on it`, and `two joints are within 5% of their declared limit, which is where a fast policy will throw`.
>
> I type *"record ten demos of picking the red cup"* and move the arm. The strip counts frames, skew and drops. When I stop, it tells me which of the nine checks went amber before I let go.

The thing that is new here is not the connection. It is that **the connection produces a record a stranger can read**, and that the record says what the machine could not tell it.

### A.3 What to integrate rather than rebuild

The rule I applied: rebuild nothing that already has a licence and a maintainer; write *only* the adapter between that library's world and the JSON-lines rig protocol.

| Connector | Upstream SDK / protocol | Licence | Maturity | Works from macOS? | What Kepler writes |
|---|---|---|---|---|---|
| **ROS 2 (any robot)** | `rosbridge_suite` + `roslib` over WebSocket | **BSD-3-Clause** `verified` ([LICENSE](https://github.com/RobotWebTools/rosbridge_suite/blob/master/LICENSE)) | 1k stars, in the ROS 2 index, actively released | **Yes** — nothing to compile, a WebSocket client in Node | A ~400-line bridge: `state` from `/joint_states`, `capture` from `sensor_msgs/Image`, `act` to a topic or an action. `rclnodejs` (Apache-2.0 `verified`, [npm](https://www.npmjs.com/package/rclnodejs)) is the in-process fallback and is painful — it needs a matching native ROS 2 install and node-gyp against `rcl`, on a macOS that is Tier 3 |
| **Feetech serial bus (SO-101)** | `FTServo_Python` (official) | **MIT** `verified` ([repo](https://github.com/ftservo/FTServo_Python)) | 37 stars, official, thin | **Yes** — pure Python over USB serial | The SO-101 shim: sync-read positions, sync-write goals, torque enable, encoder→radians using the URDF offsets |
| **Dynamixel** | `DynamixelSDK` (Python) | **Apache-2.0** `verified` ([LICENSE](https://github.com/ROBOTIS-GIT/DynamixelSDK/blob/main/LICENSE)) | v4.1.0, Sep 2026, added macOS high-baud support `verified` | **Yes** — the 4.1.0 release explicitly adds macOS `IOSSIOSPEED` | Same shape as Feetech, different register map. One Python module with a `Bus` protocol both implement |
| **Franka** | `libfranka` + `franka_ros2` | **Apache-2.0** `verified` ([libfranka](https://github.com/frankarobotics/libfranka), [franka_ros2](https://github.com/frankarobotics/franka_ros2)) | 460 stars, tags every FR3 release | **No** — libfranka targets Ubuntu LTS with a PREEMPT_RT kernel `verified` | A **remote** connector: a small program on the robot's own PC speaks FCI, and Kepler talks to *it* over rosbridge or a raw TCP JSON line. Never links libfranka |
| **Kinova** | Kortex API (Python wheel) | **BSD-3-Clause** `verified` ([repo](https://github.com/Kinovarobotics/Kinova-kortex2_Gen3_G3L)) | Maintained by Kinova, protobuf-based | **Likely yes** — pure Python wheel over gRPC `inferred`; not verified on Intel macOS | Same remote pattern as Franka; the wheel installs on the operator's laptop |
| **Universal Robots** | `ur_rtde` / `Universal_Robots_Client_Library` | **BSD-2-Clause** `verified` ([repo](https://github.com/UniversalRobots/Universal_Robots_Client_Library)) | Mature, in ROS 2 index | **Yes** — RTDE is TCP over the network, no USB | The simplest real-arm connector in the set. Validates entirely against URSim |
| **Unitree (Go2, G1)** | `unitree_sdk2` | **BSD-3-Clause** `verified` ([LICENSE](https://github.com/unitreerobotics/unitree_sdk2/blob/main/LICENSE)) | 1.4k stars, DDS-based | **Partly** — the C++ SDK is Linux-first; `unitree_sdk2_python` is the realistic route `inferred` | A DDS-to-JSON bridge in Python, plus `unitree_mujoco` (**BSD-3** `verified`) as the simulator the connector is tested against |
| **Boston Dynamics Spot** | `spot-sdk` | **Proprietary** — Boston Dynamics SDK Licence, restricted to BD products `verified` ([LICENSE](https://github.com/boston-dynamics/spot-sdk/blob/master/LICENSE)) | Mature, gRPC | **Yes** — Python over the network | A connector we can *write* but cannot *ship as a supported path*: the licence forbids use outside BD hardware, so it ships as an opt-in plugin the user enables |
| **PX4 / ArduPilot drones** | `MAVSDK` (C++/Python) or `mavlink2rest` | **BSD-3-Clause** `verified` ([LICENSE.md](https://github.com/mavlink/MAVSDK/blob/main/LICENSE.md)); `mavlink2rest` **MIT** `verified` ([repo](https://github.com/mavlink/mavlink2rest)) | MAVSDK v4 is current; mavlink2rest is small but the simplest possible door | **Yes** — both are network protocols, no USB driver | Prefer `mavlink2rest`: one Rust binary turns MAVLink into a REST+WebSocket JSON API, and Kepler's renderer already speaks JSON over a socket. Avoid `pymavlink` (LGPL-3.0 `verified`) unless a needed message is missing |
| **Tello (cheap drone validation)** | `djitellopy` | **MIT** `verified` ([repo](https://github.com/damiafuentes/DJITelloPy)) | 1.5k stars | **Yes** — UDP over Wi-Fi | A 100-line connector. It is the only drone a $0-budget shop can actually fly indoors |
| **Serial, generic** | `serialport` (Node) | **MIT** `verified` ([LICENSE](https://github.com/serialport/node-serialport/blob/main/LICENSE)) | The standard, 13 years | **Yes** | The fallback transport: any device that prints lines or takes lines |
| **CAN bus** | `python-can` + a `gs_usb` adapter | LGPL-3.0 `inferred` (not read directly) | Mature | **Yes**, via `gs_usb` userspace driver `verified` ([python-can docs](https://python-can.readthedocs.io/en/stable/interfaces/gs_usb.html)) | A thin reader that turns CAN frames into joint/telemetry rows. Needed for ODrive, VESC, most humanoid actuator buses |
| **Embedded / firmware** | `micro-ROS` | **Apache-2.0** `verified` ([micro.vulcanexus.org](https://micro.vulcanexus.org/docs/overview/license/)) | Mature, ESP32/STM32/Teensy targets | **Yes** (toolchain host is macOS-capable) | Not a connector so much as a *shipping option*: a Kepler-generated micro-ROS node for a user's own board. Phase 3 |
| **Depth / vision hardware** | `librealsense` / `depthai` | Apache-2.0 / MIT `inferred` | Mature | **Yes** — USB3 | Owned by layer 10; layer 12 only needs the connector to hand frames to `capture` |

**Deliberately not integrated:** ROS 2 *natively* in Electron. `rclnodejs` (Apache-2.0 `verified` [npm](https://www.npmjs.com/package/rclnodejs)) works, but needs a ROS 2 install matching the distro the library was built against, and every mismatch is a build error on a machine that cannot build it. rosbridge costs one extra process and deletes that entire class of ticket. `opinion`, strongly held.

### A.4 What already exists in this repository

This layer is less empty than it looks. The connector boundary is built, tested, and documented; what is missing is implementations behind it.

**The interface — the single most valuable asset for this layer.**

- `src/main/rig/agent.ts:130` — `export interface Rig`, exactly six calls: `connect`, `capabilities`, `record`, `state`, `act`, `reset`, `capture`, `frame`. The doc comment at `:1-24` says the product is written against this and not against the simulator, and names the rule: *a call that cannot be answered is a refusal with a sentence*.
- `src/main/rig/agent.ts:29` — `RigCapabilities` with `simulation: boolean`. This is how a surface knows to print `simulated`, so a real arm and a mock cannot be confused in a screenshot.
- `src/main/rig/agent.ts:220` — `export class LineRig implements Rig`, and `:159` `spawnRigTransport`. **This is the connector SDK.** Any process that reads JSON lines on stdin and writes them on stdout is a Kepler rig. A ROS 2 connector, a Feetech connector and a MAVLink connector are three programs behind this one class.
- `sim/rig.py:9-19` — the protocol is specified as a comment in the simulator itself, with the refusal shape (`{"kind":"refused","reason":...}`) at `:21-22`.
- `src/main/rig/session.ts:109` — `class RigSession` owns one connection at a time and says why: *a panel that could be looking at two would have to say which one every number came from* (`:1-15`).
- `src/main/rig/session.ts:43` — `simulatorRig`, the only implementation today.

**The record — what makes a connector different from a driver.**

- `src/shared/rig.ts:94` — `RigDevice`: serials (arm/leader/gripper), firmware list, joint zero offsets, encoder resolution, gear ratios, declared-vs-observed limits, camera intrinsics *with the date taken*, control-loop period and p99 tail, clock domain, realtime posture, kernel. Version 2 at `:28`, with v1 upgraded on read at `:38`.
- `src/shared/rig.ts:80` — `RigLimit` with `declared` and `observed` as separate fields. **The gap between them is the connector's most useful output** and nothing in the field currently reports it as a first-class fact.
- `src/shared/rig.ts:74` — `RigFirmware`, which cannot hold a version nobody read (`version: string | null`).
- `src/main/rig/index.ts:63` — `hashedRows`, 24 hashed facts plus a root, so two rigs compare by hash and not by prose.
- `src/main/rig/index.ts:91` — `collectRig`; `:135` `writeRig`; `:148` `writeConnectRig`; `:208` `lastRigFor`.
- `src/renderer/src/stations/record/RigPanel.tsx` and `RigEquivalence.tsx` — the surface: nine cells, a connect button, `what changed since the last connect`.

**The evidence path a connector feeds.**

- `src/main/rig/probe.ts:63` — `runProbe`, which resets, steps and reads the environment's own success predicate, writing a per-step row in the dataset's own schema (`src/shared/probe.ts:50` `PROBE_COLUMNS`).
- `src/renderer/src/stations/record/WristGate.tsx` + `wrist-gate.ts` — nine checks before the arm is released, including joint-limit margin and stall windows. Written against the simulator; every one of them is a function of `RigState`, so a real rig gets them for free.
- `src/main/sync/index.ts` and `src/shared/sync.ts:23` — `SyncBasis = 'measured' | 'assumed' | 'unknown'`. **A real connector's single biggest contribution is moving a dataset from `assumed` to `measured`**, because hardware can stamp per-frame camera and joint times in one clock domain, and a LeRobot export cannot.
- `src/shared/events.ts:19` + `:258` — `Artefact` and `ledgerOf`, the per-frame joint traces and the divergence ledger.

**The transport and process plumbing, already written.**

- `src/main/launch/index.ts:1-17` — the launcher: child stdout read as JSON lines, one line one event, and *no assumption that the job is a live process*.
- `src/main/remote/index.ts:1-16` + `src/shared/remote.ts:68` — `RemoteDriver` with `submit`/`poll`. **A robot is already expressible as a remote driver.**
- `src/main/queue/index.ts` — one list of everything in flight, local and remote, with `lastSeenAt`.
- `src/main/env/index.ts:1-20` — builds its own venv from a checked interpreter, installs pinned packages, refuses by name when it cannot.
- `src/main/terminal/index.ts` — a pty host with a persisted session record, which is how a user runs `ros2 launch` inside Kepler without leaving it.

**The spatial layer, which is where a robot description meets a real arm.**

- `src/renderer/src/stations/spatial/urdf.ts:60` — `parseUrdf`, joints/origins/axes/limits, and it refuses rather than guesses (`:8-10`).
- `src/renderer/src/stations/spatial/so101.ts:16` — `SO101_SOURCE`: the published SO-101 URDF from `TheRobotStudio/SO-ARM100` at a pinned commit, **Apache-2.0**, copied byte-for-byte into `fixtures/so101/`, with a test that re-parses it. The arm Kepler draws is the arm Kepler can connect to. That is not a coincidence to be wasted.
- `src/renderer/src/stations/spatial/lidar.ts:20` — `POINT_CAP = 900_000`, a hard constant, and `thin()` returns kept/given so the surface can print `885k/913k`.

### A.5 Blockers and the workaround for each

| Blocker | Workaround that keeps the layer whole | What changes when hardware arrives |
|---|---|---|
| **No robot arm of any kind** | Every connector is validated against a *simulator that speaks its protocol*: `unitree_mujoco` for Unitree, URSim for UR, MuJoCo Menagerie `franka_emika_panda` for Franka, rosbridge + Gazebo/TurtleBot3 for ROS 2, PX4 SITL for drones. The connector code is identical in both cases because the transport is a parameter (`LineRig` already takes one). | Nothing in the connector changes. What changes is `RigCapabilities.simulation` flipping to `false` and the record's fields filling in — which is exactly the test that proves the connector was honest all along. |
| **No $ for a $28k arm** | Build the *two* connectors a $0 budget validates: Feetech (SO-101, $237) and MAVLink (PX4 SITL + a $73 Tello). Then write the UR connector against URSim, which is $0 and is the same RTDE protocol as a real UR3e. Ship Franka and Kinova as remote connectors that are *written but marked unvalidated*, with the record saying so in the firmware row. | A used UR3e at $23k–$38k `verified` (cobotcost, skyteamlabs) is the cheapest industrial arm that validates a real industrial connector. An FR3 at $28k–$30.5k `verified` (skyteamlabs, vention) is the cheapest that validates the academic default. |
| **libfranka will not build on macOS** | Don't try. The Franka connector is a process that runs *on the robot's PC*; Kepler talks to it over the network. This is also what every real Franka lab already does. | Nothing — this is the correct architecture, not a workaround. |
| **No ROS 2 on the machine** | rosbridge route: the user runs `ros2 launch rosbridge_server rosbridge_websocket_launch.xml` on the robot or in a Docker container; Kepler is a WebSocket client. Docker Desktop for Mac runs the container with `--network host` effectively via port mapping. | Nothing. |
| **No CAN bus** | `python-can`'s `virtual` interface lets a connector be tested frame-for-frame against a scripted bus. A $35 CANable 2.0 `verified` is the cheapest real bus. | The adapter name changes from `virtual` to `gs_usb`. |
| **No clock domain** | The simulator reports its own clock; the record's `clockDomain` is a string it writes honestly. Every dataset without hardware is `sync assumed`, and the badge already says so. | A real connector writes per-frame stamps in one domain, and the badge moves to `sync measured · worst N ms` — the first time the product can make that claim. |
| **Every vendor SDK disagrees about units** | The connector's `capabilities` call declares units and joint count; `shared/rig.ts` records offsets and gear ratios; the vocabulary join already exists for the rename problem (`3.5`). | Nothing. Units are a connector-local fact forever. |
| **Anduril/Lattice is closed** | Skip it. There is no licence-compatible path and no budget for an agreement. Note it as a connector third parties can add through the plugin surface (layer 14). | An Anduril engineer writes their own adapter behind `LineRig`. That is the correct outcome and should be a design goal. |

#### Cheapest real hardware that validates each connector

Prices read 30 November 2026.

| Connector | Cheapest validating hardware | Price | Source |
|---|---|---|---|
| Feetech serial bus | SO-101 servo kit (12 × STS3215) | **$237.41** kit; $249.90 Seeed full servo kit; $284.05 assembled arm | [OpenRobotKits](https://openrobotkits.com/answers/which-robot-kits-work-with-lerobot/), [Seeed](https://www.seeedstudio.com/SO-101-Imitation-Learning-Kit.html) |
| Feetech, a single joint | 1 × STS3215 servo | $15.99 | [WowRobo](https://shop.wowrobo.com/products/feetech-sts3215-servo-12v-30kg-high-torque-servo-for-so-arm100) |
| Dynamixel | 6 × XL330-M288-T (6-DoF micro arm) + controller | **$143.40–$164.94** for six servos | [ROBOTIS](https://en.robotis.com/shop_en/item.php?it_id=902-0163-000) ($23.90), [ROBOTIS America](https://robotis.us/products/dynamixel-xl330-m288-t) ($27.49) |
| Universal Robots | UR3e | **$23,000–$38,000**; a listing at $30,408 | [cobotcost](https://www.cobotcost.com/vendor/ur3e/), [Sky Team Labs](https://skyteamlabs.com/robots/universal-robots-ur3e/) |
| Franka | FR3 + Franka Hand | **$28,132–$30,551** | [Sky Team Labs](https://skyteamlabs.com/robots/franka-fr3/), [Vention](https://vention.com/parts/franka-robotics-fr3-with-franka-hand-3336) |
| Kinova | Gen3 (7-DoF) | **$34,500–$38,697** | [Génération Robots](https://www.generationrobots.com/en/404170-bras-robotique-gen-3-kinova.html), [RobotShop](https://www.robotshop.com/products/kinova-gen3-robot-7dof-l53) |
| Unitree quadruped | Go2 (Air) | **from $1,600**; shop listing $2,800 | [unitree.com/go2](https://www.unitree.com/go2/), [shop.unitree.com](https://shop.unitree.com/products/unitree-go2) |
| Unitree humanoid | G1 | **from $13,500** | [shop.unitree.com humanoids](https://shop.unitree.com/collections/humanoid-robot) |
| Boston Dynamics | Spot | **no public price**; $175k–$300k reported | [Fortune](https://fortune.com/2026/03/17/robot-dog-patrols-data-centers-ai-infrastructure-buildout/) |
| MAVLink, real autopilot | Pixhawk 6C Mini | **$179.00** ($199.00 for the 6C) | [Holybro](https://holybro.com/collections/pixhawk-6c-series) |
| MAVLink, flyable and cheap | DJI Tello EDU | **$72.99–$179.99**, discontinued; used $80–$190 | [kingshobby](https://kingshobby.com/store/tello-edu-dji-cptl0000002601), [Dreaming of Robots](https://dreamingofrobots.com/robot/tello) |
| CAN bus | CANable 2.0 | **$35.00** | [OpenLight Labs](https://openlightlabs.com/products/canable-2-0) |
| Embedded / micro-ROS | ESP32-WROOM module; Waveshare ESP32 servo-driver board | **€3.59** module; **$15.39** board | [Geizhals](https://geizhals.de/esp32-wroom-modul-series-32e-a2403557.html), [Waveshare](https://www.waveshare.com/servo-driver-with-esp32.htm) |
| Embedded, a full kit | Arduino Starter Kit R4 | **$95.00** | [Arduino store](https://store-usa.arduino.cc/products/starter-kit-r4) |
| Depth camera | Intel RealSense D435i; Luxonis OAK-D Lite | **$419.99–$479.99**; **$269.00** | [camelcamelcamel](https://camelcamelcamel.com/product/B07MWR2YJB), [Luxonis](https://shop.com/products/7584540786911/oak-d-lite) |

**The $237.41 arm in one sentence:** a single SO-101 kit, a `FTServo_Python` shim and the URDF already sitting in `fixtures/so101/` turn Kepler from a program that draws a robot into a program that moved one — and the sum of those three is the highest-leverage purchase in the whole plan.

### A.6 Rough size and dependencies

**Python connector shims (Feetech + Dynamixel, one shared bus protocol): 3 weeks.** This is the one that matters, because it is the one a $0 budget can actually validate.

**rosbridge connector (topic read, topic write, action, image capture, TF for the camera frame): 3 weeks.** It is the widest reach in the set.

**ur_rtde connector against URSim: 2 weeks**, because URSim means the whole thing is testable end to end with no hardware.

**MAVLink connector over `mavlink2rest`, plus PX4 SITL: 3 weeks.** Offboard setpoints, telemetry rows, and a safety-envelope check before any setpoint leaves.

**Franka and Kinova as remote connectors: 2 weeks each**, both written but only validated when a lab runs them.

**CAN / serial fallback connectors: 1 week.**

**Vendor-specific declaration tables (firmware register maps, limit extraction): 2 weeks**, spread across the above.

**Total: ~16 weeks** of one focused engineer, plus whatever the real arm costs. It depends on layer 3 (robot description, so a connector knows what joints it is talking about) and layer 1 (the agent needs to *name* a connector in a sentence). It blocks layer 13 entirely, because you cannot deploy to a robot you cannot connect to.

---

## Part B — Layer 13: deployment and monitoring

### B.1 What engineers at these companies actually do today

**Almost nobody deploys a learned policy to a fleet.** They deploy it to one robot, in one cell, with a person standing next to it, for a week. `opinion`, and the most important market fact in this section: a lab does not buy a fleet view; it buys *a defensible single-robot deployment with evidence*.

- **The handoff is a USB stick or an `scp`.** A checkpoint and a YAML land in `/home/user/policy/latest/` on a NUC and a systemd service loads it. Version control is `latest/` and `latest_old/`.
- **Telemetry is `ros2 topic echo` in a tmux pane**, or a `rosbag2` recording nobody watches until something breaks. rosbag2 has written MCAP by default since 2022 `verified` ([rosbag2 PR #1160](https://github.com/ros2/rosbag2/pull/1160)), and **MCAP is MIT** `verified` from its [LICENSE](https://raw.githubusercontent.com/foxglove/mcap/main/LICENSE) — the single most important licence fact in this layer.
- **The dashboard, when there is one, is Foxglove** ($0 plan exists `verified` on the [pricing page](https://foxglove.dev/pricing); third-party summaries disagree on 5 vs 10 devices, so the cap is `inferred`), **or Rerun** (Apache-2.0/MIT dual `verified`), **or a Grafana someone stood up** (core now AGPL-3.0 `verified`).
- **Fleet management, when there is a fleet, is Formant or Greengrass.** Greengrass v2's edge runtime is Apache-2.0 and open `verified`, priced at $0.16 per active core device-month plus IoT Core messages `verified` ([pricing](https://aws.amazon.com/greengrass/pricing/)). Formant sells by fleet size and telemetry volume `verified`; Balena has a $0 tier for 10 devices `verified` ([PricingSaaS](https://pricingsaas.com/companies/balena/diffs/2026W41)).
- **Rollback is "checkout the previous tag on the NUC and restart the service"**, by whoever remembers how.

Four frictions: **no artifact**, only a folder; **no gate** between a good eval and a 3 kg arm next to a human; **telemetry is a recording, not a measurement**, so nobody can say what the policy did over 400 episodes last Tuesday; and **nothing rolls back by itself**.

**What Kepler already owns that nobody in this list does:** a signed claim, and a release gate that refuses. `src/main/releases/index.ts:1-16` describes a gate that will not release a suite unless *every policy it names has a verified claim measured over that suite's own initial states*, naming the policy and the reason. **That is a deployment gate. It was built for releases and has never been pointed at a robot**, which makes it the cheapest real deployment feature in the plan.

### B.2 What it looks like from the user's seat

> I type *"put this on the arm in the lab"*. Kepler asks the thing it always asks: *which claim is this policy carrying?* It lists the claims filed against the checkpoint — `13 of 40 · paired · push the block to target · suite 3 v2 · verified 2 days ago` — and refuses when there is none, by name: `policy act-v7 has no claim over suite 3 v2; the gate will not release an unmeasured policy to hardware`.
>
> I pick one. It shows the deployment sheet: the artifact (policy + config + rig record + claim, one hash), the robot (by rig id, not hostname), and a **safety envelope** derived from the rig record: `joint 2 declared −1.745 … +1.745 rad, observed −1.70 … +1.72, envelope ±1.60 so the policy cannot reach the limit`. I can type a tighter number.
>
> It asks for a **rollback policy** before it will push: `if success over the next 20 episodes falls below 30%, revert to act-v6 and stop` — act-v6 being the previous claim on the same suite.
>
> Push. The robot comes up naming its own state: `loaded act-v7 · claim 3f9c… · envelope ±1.60 · watchdog 200 ms`.
>
> Then the camera wall, pointed at a robot instead of a dataset: joints, envelope margin, loop period, drop count, the last 20 episodes' pass/fail, and a sync badge reading `measured · worst 3.1 ms` because the arm stamps its own frames.
>
> After a week it says, unprompted: *`112 episodes, 74 succeeded (66%), paired against act-v6 on the same 112 initial states: +9, p = 0.03. No envelope breach. Two stalls over 200 ms, both on the first episode after a restart.`*

The last line is the product. Nobody sells that.

### B.3 What to integrate rather than rebuild

| Need | Project | Licence | What it does for us |
|---|---|---|---|
| **On-robot recording** | `rosbag2` writing **MCAP** | Apache-2.0 (rosbag2) `verified`, **MIT** (MCAP) `verified` | The recording format is already the industry's, and Kepler can *read* an MCAP without ROS installed. Do not invent a log format. |
| Reading MCAP | `@mcap/core` (TypeScript) | MIT `inferred` | A pure-TS reader means the renderer opens a robot's log with no Python and no ROS. |
| Live plots and 3D | **Rerun** | **Apache-2.0 / MIT dual** `verified` | Time-aligned multimodal logging (images, joint series, point clouds) into one timeline. If a plot needs to be live and correlated with a camera, Rerun already solved it. |
| Interactive robot UI | **Foxglove** (free tier) | Proprietary, $0 tier `verified` | Do not compete. Export MCAP so a user can open it in Foxglove, and say so on the surface. Competing with a free tier of a funded product is how a small team loses. |
| Panels and alerts | **Grafana** | **AGPL-3.0** `verified` | Embedding it is a licence problem for a proprietary app; *linking out* to a user's own Grafana is not. Kepler does not embed Grafana. |
| Time-series store | **InfluxDB 3 Core** | **MIT / Apache-2.0** `verified` | If fleet telemetry outgrows SQLite. Until then: SQLite, which the app already uses (`better-sqlite3`). |
| Transport from robot to host | **Zenoh** | **EPL-2.0 / Apache-2.0 dual** `verified` | A modern pub/sub that traverses NAT and is already the ROS 2 RMW option. Only if DDS-over-network proves painful. |
| Fleet OTA | **AWS IoT Greengrass v2** | Edge runtime **Apache-2.0** `verified`; service $0.16/device-month | The one paid item in the plan. Named here so the free alternative is explicit: **a signed bundle over SSH with a systemd unit** is 200 lines and costs $0. Ship that. |
| Device images | **balena** | Free tier 10 devices `verified` | Same conclusion: name it, do not depend on it. |
| Signed artifacts | **already in the repo** — DSSE + in-toto | n/a | `src/main/attestation/index.ts` |

**What we build ourselves, because nobody has it:** the *safety envelope derived from the rig record*, the *rollback tied to a claim*, and the *paired comparison of a deployed policy against its predecessor on the same initial states*. The last one already exists as arithmetic (`src/main/pairing/index.ts` — McNemar over the intersection of seed ranges). It has simply never been pointed at a robot.

### B.4 What already exists in this repository

- `src/main/releases/index.ts:54` — `gateRelease`. The refusal names the policy and the reason (`:1-16`). This is the deployment gate, already written, already refusing.
- `src/main/releases/index.ts:147` — `readGate`; `:168` `readLadder`.
- `src/main/bundle/index.ts:85` — `writeBundle`: claim + evidence + manifest, hashed, verifiable by `bin/kepler-verify.mjs` with no application, no network and no Python (`:1-10`). **A deployment artifact is a bundle.** Nothing new is needed.
- `src/main/attestation/index.ts:1-25` — the DSSE envelope over an in-toto statement, carrying the claim hash, the evidence root and the recompute result.
- `src/shared/claim.ts:21` — `PIN_NAMES`: every pin that makes a number mean what the reader thinks.
- `src/main/bundle/index.ts:18` — `EgressRow`: the record of *what crossed out of this machine*, which is precisely the audit trail a deployed robot needs.
- `src/main/machine/index.ts:76` — `sampleMachine` returning `MachineSample` (`:21`) with `hostCpu`, `gpuUtil`, `gpuMemGb` and **`gpuSource`**, so a machine with no accelerator reports no GPU lane rather than a zero (`:1-14`).
- `src/main/lanes/index.ts:18` — `METRICS_FILE`, per-step loss/step-time/dataloader-wait rows; `laneVerdict` decides whether the box is starving the model.
- `src/main/queue/index.ts` — one list of everything in flight with `lastSeenAt`, and the rule that *a job nobody has heard from is a different fact from one that answered a moment ago*.
- `src/main/remote/index.ts` + `src/shared/remote.ts:68` — `RemoteDriver.submit/poll`, and `:75-80` the `unknown` state with the time last seen. **A deployed robot is a remote driver whose job never finishes.**
- `src/shared/sync.ts:23` — `measured | assumed | unknown`. Deployment is where this finally becomes `measured`.
- `src/shared/governor.ts:16` — `BUDGET_MP_PER_SECOND = 600`, `MAX_FULL_TILES = 3`; `src/main/governor/index.ts:63` `allocate`. **The fleet wall is the camera wall with robots instead of datasets**, and the budget arithmetic already exists, including the refusal to silently demote.
- `src/renderer/src/stations/cameras/streams.ts:38` — `streamsForEpisode`, which resolves streams from a dataset root; a live robot stream is the same shape with a different source.
- `src/main/preflight/index.ts:1-16` — a seven-row, forty-second rehearsal with `unknown` and `absent` as distinct outcomes. **A pre-deployment rehearsal is the same object**: seven rows, forty seconds, no verdict.
- `src/main/pairing/index.ts:1-14` — McNemar over the intersection of two seed ranges, refusing to compare disjoint samples.
- `src/main/credentials/index.ts:1-15` — a secret in the login keychain, never in the profile, never in a record, never returned to a surface. A robot's API token goes here.
- `src/main/terminal/index.ts` — the pty host, so `systemctl restart policy` is a recorded command inside the app rather than a terminal somewhere else.

What is **missing** and has no code: a telemetry ingest path (there is no reader for a live stream, only for files), a watchdog, an envelope type, and any notion of a *deployment* as a record with a state machine.

### B.5 Blockers and the workaround for each

| Blocker | Workaround | What changes with hardware |
|---|---|---|
| **No robot to deploy to** | Deploy to the **simulator as if it were a robot**: `sim/rig.py` is a process with a control loop, and the deployment lane started against it is byte-identical to one started against an arm — same artifact, same envelope, same watchdog, same telemetry rows written to MCAP. This is not a demo; it exercises the whole path except the physics. | The connector process is swapped. The lane is unchanged. |
| **No fleet** | The "fleet" is one simulator and one recorded trace replayed as a second robot. The fleet view's real job is the *governor arithmetic*, which is testable with synthesized tiles at zero cost. | Real devices appear as additional `RemoteDriver`s. |
| **No always-on host** | Telemetry is written to disk by the robot (MCAP) and *pulled* when Kepler opens, not streamed to a server. Pull beats push when the budget is $0 and the laptop sleeps. | A cloud relay becomes possible; it is not required. |
| **Safety limits are liability** | Kepler's envelope is a *software* limit, displayed and recorded, and the surface must say in words that it is not a safety-rated control. Anything else is a claim the product cannot defend. Hardware limits on real arms are enforced by the controller, not by us. | The envelope becomes advisory-to-hardware: the connector refuses an action outside it and records the refusal. |
| **Rollback with no orchestration** | `RemoteDriver` gains a `revert` that re-submits the previous bundle. On the simulator, `revert` is loading the previous scripted sampler. | A real robot reverts by the connector reloading the previous artifact and restarting its process; the systemd unit is generated, not hand-written. |
| **No time-series database** | `better-sqlite3`, already in the app. Telemetry rows are a table with `(deployment, episode, t, channel, value)`. InfluxDB 3 Core (MIT/Apache `verified`) is the escape hatch and is not needed at one robot. | A fleet above ~10 robots needs the shape change. That is a real threshold, not a vague one. |
| **Reading MCAP from the renderer** | `@mcap/core` is TypeScript; the main process reads and streams rows over the existing bridge. If a robot only has rosbag2-sqlite3, that reader exists too (`rosbag2` supports both). | Nothing. |
| **A deployed policy is a live process; Kepler assumes attempts are not** | `src/main/launch/index.ts:1-17` already says *no assumption that the job is a live process*. A deployment is the same record with `state: 'deployed'`, polled by the same queue. | Nothing. |

### B.6 Rough size and dependencies

**Deployment record + state machine + envelope type: 2 weeks.** (Deployment as a first-class object: artifact hash, robot rig id, envelope, rollback target, state.)

**Bundle → robot push over SSH/SFTP with a generated systemd unit: 2 weeks.** $0, no Greengrass.

**Telemetry ingest and MCAP write/read: 3 weeks.** This is the biggest chunk and the one worth doing properly, because MCAP is the format that outlives the product.

**Watchdog and automatic rollback: 2 weeks.**

**Fleet view over the governor's budget arithmetic: 2 weeks.**

**Post-deployment claim: paired comparison against the predecessor over the same initial states: 2 weeks** (mostly wiring `pairing` to a live source instead of a dataset).

**Total: ~13 weeks**, of which the last three are what make it a product instead of a dashboard. Depends on layer 12 (a connector), layer 8 (claims), layer 15 (registry, for artifact identity).

---

## Part C — Layer 16: the scattered tools

### C.1 What engineers actually do today — the eighteen tools

A robot learning engineer's machine on a Tuesday has, open at once: a Jupyter notebook computing a normalisation constant, a `tmux` session with four panes (training, `ros2 topic echo`, `nvidia-smi`, and a tail of the eval log), TensorBoard in a browser tab, a W&B tab next to it, an RViz window, a Foxglove or Rerun window, a `lerobot` CLI record session, a MuJoCo viewer, a spreadsheet with the ablation table, a Slack thread with the hardware team, a GitHub PR, a Google Doc of "what we tried", and a folder of `wandb/` and `outputs/train/` directories that nobody has pruned in eight months.

The real cost is not the number of tools. It is **the handoff between them**, and every handoff in that list is a place where a number loses its provenance. Copy a loss curve into a sheet and it stops being about a checkpoint. Screenshot a Foxglove panel into a slide and the rig is gone. The claim layer exists for exactly this reason and it is the one thing in the whole field that nobody else has.

### C.2 What it looks like from the user's seat

> I type *"what's the state of this project"* and get one page, not twelve tabs: the datasets I have, the last five runs with their claims or the reason they have none, the two rigs I have used, and the three things that are red.
>
> When I need to go deep, I don't leave: the terminal is here (a real pty, recorded), the notebook is here (a kernel that can import what the venv installed), the plot is here (Rerun's model, rendered in my own panels), the robot is here (a live stream), and the spreadsheet is a table view over the same rows the eval wrote.
>
> When I do leave, I leave *deliberately*: `open in Foxglove` (because Foxglove is better at what Foxglove does and is free), `export bundle` (because a stranger needs to verify without me), `push to Hub` (because that is where the weights live).

The design rule this implies, stated as a rule: **Kepler replaces the tabs that lose provenance, integrates the ones that are genuinely better than us, and embeds nothing it cannot read back.** Embedding a tool you cannot read back is just a second window with extra steps.

### C.3 The field map — replace, integrate, or embed

Twenty tools, one line of reasoning each. Everything in the "licence" column is `verified` unless marked otherwise.

| Tool | What it is | Licence | Kepler's relationship | Why |
|---|---|---|---|---|
| **Jupyter / notebooks** | Ad-hoc analysis, normalisation constants, one-off plots | BSD-3 `inferred` | **Integrate** | Where a number is invented and then leaves. Keep the kernel, record what it computed, so the constant can be pinned. |
| **`tmux`** | Multiplexed terminals, the de facto run manager | ISC `inferred` | **Replace** | The pty host already exists (`src/main/terminal/index.ts`) with a session record; tmux cannot say which iteration a command belonged to. |
| **TensorBoard** | Loss curves from a run's own logs | Apache-2.0 `inferred` | **Replace** | `src/main/lanes/index.ts` puts the run's numbers above the fold and the machine's below — an argument TensorBoard cannot make. Keep an export. |
| **W&B** | Experiment tracking, sweeps, artifacts | Proprietary; **$0 personal tier, corporate use not allowed** `verified` ([pricing](https://wandb.ai/site/pricing/)) | **Integrate** | A lab that pays will keep paying. Push runs, and *pull them back* so a claim can be filed against a run that started in W&B. Never compete on the dashboard. |
| **MLflow** | Self-hosted tracking | Apache-2.0 `inferred` | **Integrate** | The free path for the labs that will not use W&B. Same adapter shape. |
| **Optuna** | Hyperparameter search | **MIT** `verified` ([LICENSE](https://github.com/optuna/optuna/blob/master/LICENSE)) | **Integrate** | Kepler's sweep is a UI over the same idea; Optuna is better at the sampler. Import a study as a sweep, export a sweep as a study. |
| **MuJoCo** | Physics, the robotics default | Apache-2.0 `inferred` | **Integrate** | Layer 4's backend. Run it as a process behind the rig protocol, never wrapped. |
| **Isaac Sim / Isaac Lab** | GPU sim and RL | Isaac Sim: **free individual licence, not open source** `verified` ([Isaac Lab docs](https://isaac-sim.github.io/IsaacLab/v2.0.2/source/refs/license.html)); Isaac Lab: **BSD-3** `verified` | **Integrate, remote only** | Needs an RTX GPU. On a 16 GB Intel Mac: remote lane or nothing. The largest GPU reality in the plan. |
| **RViz 2** | ROS 2 visualisation | BSD-3 `inferred` (part of ROS 2) | **Integrate** | The spatial station already draws a URDF arm (`spatial/urdf.ts:60`) and a simulated lidar (`lidar.ts:20`). RViz is better at live TF; ours is better at saying what it does not know. |
| **Foxglove** | Robotics data studio, has a **$0 tier** `verified` | Proprietary, free tier | **Integrate** (one-way) | Export MCAP; do not embed. Competing with a funded free tier is a bad trade. |
| **Rerun** | Multimodal time-aligned visualisation | **Apache-2.0 / MIT dual** `verified` | **Integrate**, optionally embed | The model (entities × timeline) is right and permissive. Use it; do not rebuild a 3D renderer. |
| **`lerobot`** | Recording, datasets, policies, the SO-101 stack | **Apache-2.0** `verified` ([LICENSE](https://github.com/huggingface/lerobot/blob/main/LICENSE)) | **Integrate** | Kepler already reads LeRobot v3 natively. Drive its CLI, read its outputs; a fork is a maintenance tax with no upside. |
| **ROS 2 CLI** | `ros2 topic`, `ros2 bag`, `ros2 launch` | Apache-2.0 | **Embed** (in the terminal) | Already recorded by the pty host. A second UI for `ros2 topic echo` is a UI nobody asked for. |
| **rosbag2 / MCAP** | Recording | Apache-2.0 / **MIT** `verified` | **Integrate, and be able to read it** | The interchange format for the whole layer. |
| **`nvidia-smi` / `powermetrics`** | The machine's own numbers | n/a | **Embed** | `src/main/machine/index.ts:76` samples it, with an honest `null` for no accelerator — the half of the lane argument no tracker supplies. |
| **Google Sheets / Excel** | The ablation table | Proprietary | **Replace** | The highest-value replacement here: a sheet cell has no provenance, a Kepler row is a claim with a hash. Export CSV for the paper. |
| **Slack** | Coordination | Proprietary | **Integrate** (egress only) | A claim in Slack carries its link and verdict, never a screenshot. Never a second conversation. |
| **GitHub** | Code, review | Proprietary service; git itself is GPL-2.0 | **Integrate** | Where the policy config lives. Kepler already composes configs and follows `_target_` symbols (`src/main/config/`). |
| **Kaggle** | Free GPU, ~30 h/week on 2× T4 (since 15 Sep 2026, P100 retired) `verified` ([fastero](https://fastero.com/blog/kaggle-gpu), [Kaggle docs](https://www.kaggle.com/docs/efficient-gpu-usage)) | Proprietary, free | **Integrate** | The credential already lives in the keychain (`src/main/credentials/index.ts:1-15`). The $0 compute answer for layer 7, half-built. |
| **Docker** | Containers for ROS 2, URSim, PX4 SITL | Apache-2.0 (Moby) `inferred` | **Integrate** | The escape hatch for every "only builds on Linux" problem in Part A. A recorded `docker run` is a connector. |
| **CAD (Onshape / Fusion / SolidWorks)** | The geometry the URDF came from | Proprietary | **Integrate** (export only) | Take the URDF export, and record which CAD revision it came from — a field the rig does not carry and should. |

**The count, for the record:** 20 tools; **Kepler replaces 4** (tmux, TensorBoard, Sheets, and the ad-hoc eval script), **integrates 14**, **embeds 2** (`ros2` CLI, `nvidia-smi`). Replacing 4 of 20 is the honest number, and it is the right one: a tool that claims to replace twenty tools replaces none well.

### C.4 What already exists in this repository

This is Kepler's strongest layer, because most of it is already shipped.

- **Terminal** — `src/main/terminal/index.ts`: a pty host with a persisted session record (command, folder, iteration, argv, line tail), which is the tmux replacement and the `ros2` embedding at once.
- **Run lanes** — `src/main/lanes/index.ts:18` (`METRICS_FILE`), `laneVerdict`, `src/main/machine/index.ts:76`. Replaces TensorBoard's useful half and adds the machine's half.
- **Experiment history** — `src/main/fossil/index.ts` + `pnpm fossil:ingest <dir>`, which reads a lab's `outputs/train` and `outputs/eval` into one SQLite index. This is the "twelve old run folders" problem, already solved.
- **Search** — `src/main/search/index.ts:28`, FTS5, with a cosine over the change against the parent and rig equality named as the method (`src/shared/search.ts:90-94`).
- **Config workbench** — `src/main/config/index.ts:1-12`: composes four bands (file, command line, environment, interpolation) and follows Hydra `defaults`, with the file and line for every leaf. No other tool in the list does this.
- **Sweeps** — `src/main/sweep/index.ts`, with `sidecar/src/seq.rs` running a hedged-capital sequential stop.
- **Datasets** — `src/main/lerobot/` (v3 read, parquet), `src/main/intake/` (foreign folder to the take table), `src/main/sync/` (the simultaneity contract).
- **Spatial** — `src/renderer/src/stations/spatial/` (URDF parse, SO-101, simulated lidar with a hard cap).
- **Screens** — the six stations plus the camera wall (`src/renderer/src/stations/cameras/`) with the governor's tile budget.
- **Verification** — `bin/kepler-verify.mjs`, bundle, attestation, registry, ladder, release gate.

The gaps against the field map: no MCAP reader, no W&B/MLflow/Optuna adapters, no notebook, no Rerun bridge, no `ros2` embedding beyond the raw pty (there is no knowledge that a session *is* ROS).

### C.5 Blockers and the workaround for each

| Blocker | Workaround | What changes with hardware |
|---|---|---|
| **Embedding a code editor, terminal and notebook in one Electron app is heavy on 16 GB** | The notebook is the only genuinely heavy piece. Run the kernel as a separate process (same shape as `sim/`), never in the renderer, and cap it at one kernel. The editor already exists (Monaco) and the terminal already exists (node-pty). | Nothing. |
| **Rerun's viewer in Electron** | Start with the Rerun *SDK* writing a `.rrd` file, and open the native viewer as an external app. Embedding a wgpu renderer in Electron on an Intel iGPU is a project, not a feature. `opinion` | A GPU machine makes embedding viable. |
| **W&B and MLflow both need a network and a second identity** | Both adapters are one-way-plus-pull, and both are `nullable`: no credential, no adapter, and the surface says `not connected` rather than failing. | Nothing. |
| **No GPU, so Isaac is not local** | Isaac is a **remote lane**. Locally: MuJoCo on CPU (already the rig's backend), plus Kaggle's 2×T4 for anything that needs a GPU. | A local RTX card changes the sim choice, not the interface. |
| **The Spreadsheet has no free replacement that a non-engineer will accept** | Do not fight it. Export CSV, and make the *export* carry the claim hash in a header row so a pasted table still points back. | Nothing. |
| **Twenty integrations is the same as zero** | Ship four adapters first: **MCAP read**, **W&B**, **Optuna**, **`ros2` in the terminal**. Everything else is a plugin (layer 14). | Nothing. |

### C.6 Rough size and dependencies

**MCAP reader over the bridge (main process): 2 weeks.** The highest-value single integration in the layer.

**Rerun `.rrd` export and an external-viewer button: 1 week.**

**W&B adapter (push and pull): 2 weeks.**

**Optuna import/export: 1 week.**

**`ros2` session awareness (recognise a ROS 2 command, capture the topic list, offer it as a connector): 1 week.**

**CSV/claim export with the hash header: 3 days.**

**Total: ~7 weeks**, and none of it is a rewrite — every one is an adapter onto something that already exists. Depends on layer 14 (the plugin surface) for anything past the first four.

---

## Cross-layer notes

**One fact that touches three layers:** `src/main/rig/agent.ts:220` (`LineRig`) and `sim/rig.py:9-19` mean a "connector", a "robot simulator", a "remote training lane" and a "deployed robot" are the same shape: a process that reads JSON lines and answers them, with refusals that carry a sentence. That is the architectural decision that makes layers 12 and 13 tractable at this size, and it should be stated as a principle in the synthesis: **everything at the edge is a line protocol, and nothing at the edge is an import.**

**Two things that belong to other layers and are assumed here:** the robot description (layer 3) must supply joint names and limits a connector can trust; and the agent (layer 1) must be able to name a connector, a robot and a rollback target in a sentence and have those resolve to typed proposals. Neither exists yet.

**The licence ledger, restated for the budget:** everything in this document is MIT, Apache-2.0, BSD-2/3 or Unlicense **except** Foxglove (free tier), W&B (free personal tier, corporate use forbidden `verified`), Formant, AWS Greengrass (Apache-2.0 runtime, paid service), balena (free tier, partly proprietary), Spot SDK (proprietary, hardware-restricted), Anduril Lattice (proprietary) and Grafana (AGPL-3.0, which is a problem for embedding, not for linking). **Zero of those are required.** The $0 path through all three layers is: rosbridge + Feetech + mavlink2rest + MCAP + Rerun SDK + SQLite + SSH + systemd.

## Self-check

**Did I drop or shrink any layer?** No, but two things are honestly thin and should not be hidden in the synthesis: the **CAN connector** rests on an `inferred` licence for `python-can` that I did not read, and the **Boston Dynamics** path is a connector that cannot be validated, cannot be shipped as a supported path, and probably should not be built at all until someone asks. Saying so is better than a row that implies parity.

**Did I narrow to one user, robot or task?** The *beachhead* is the university lab and the SO-101, because that is what $237 validates. The *layer* covers industrial arms, humanoids, quadrupeds, drones, CAN actuator buses and firmware. The humanoid companies are named and the honest assessment is that they are not customers in year one — which is a market fact, not a scope cut.

**Did I treat a hardware or GPU limit as a reason to cut?** No. Every blocker in both tables has a $0 workaround and an explicit statement of what changes with hardware. The Intel Mac constraint appears twice, both times as "remote lane or nothing", never as "so we don't do it".

**One thing I would flag to the Captain as a decision, not a task:** the SO-101 kit at $237 is the only money in this document that is not optional, and it is the difference between a connector layer that has touched an actuator and one that has not. Everything else can be built for $0.

---

# Part III — The build

## 5. The architecture

An agent on top, a loop underneath, an evidence ledger beside it, connectors at the edges. **The agent never touches a file directly** — it calls typed tools, every call is recorded, and the ledger can prove what the agent did. That preserves the previous build's safety work while letting the agent act, which is the whole point of this revision.

```
                    ┌───────────────────────────────────────────┐
                    │  Agent — the natural language entry point │
                    │  plan · act · read the result · repair    │
                    └──────────────────┬────────────────────────┘
                                       │ typed tool calls, every one recorded
                    ┌──────────────────▼────────────────────────┐
                    │  Tool surface — the sixteen layers as verbs│
                    └───┬────────────────┬────────────┬─────────┘
        ┌───────────────▼──┐  ┌──────────▼─────────┐  ┌▼──────────────────┐
        │  THE LOOP        │  │  THE EVIDENCE      │  │  THE REACH        │
        │  scene → data →  │  │  ledger, design    │  │  hardware,        │
        │  policy → train  │  │  card, statistics, │  │  deployment,      │
        │  → evaluate → fix│  │  signed claims     │  │  telemetry, fleet │
        └───────┬──────────┘  └──────────┬─────────┘  └┬──────────────────┘
        ┌───────▼──────────┐  ┌──────────▼─────────┐  ┌▼──────────────────┐
        │  Backends        │  │  Proof             │  │  Connectors       │
        │  MuJoCo (local)  │  │  BLAKE3 tree root, │  │  ROS 2, MAVLink,  │
        │  Genesis (local) │  │  DSSE + in-toto,   │  │  vendor SDKs,     │
        │  Isaac (remote)  │  │  kepler verify     │  │  serial/CAN       │
        │  world models    │  │  (no app, no net)  │  │                   │
        └──────────────────┘  └────────────────────┘  └───────────────────┘
```

Three decisions inside that picture matter more than the rest:

**The agent is a client of the tool surface, not a shell.** It cannot `rm -rf` your dataset because it does not have a shell — it has `deleteDataset(id)` with an egress gate. This is what lets the product be both agentic and safe, and it is a genuine advantage over "Claude Code with a robot".

**The loop is a value, not a workflow.** `runExperiment(spec) -> Trial` is one call that composes scene, data, policy, training and evaluation, and returns a record. The agent can call the whole thing or any part. That shape is what makes the same product usable by a beginner ("just do it") and an expert ("only re-train, I know the data is right").

**Evidence is produced by the loop, not bolted on.** Every trial writes its design card, its interval, its protocol and its artefacts at the moment it runs. The previous build already does this for one kind of trial; the work is making every new kind inherit it.

---


---

## 6. Nineteen findings that reorder the build

**1. The classifier refuses a chat prompt, by design.** `src/main/ai/classify.ts:45` sends any payload containing "the" or "and" to `raw`, and the default ceiling at `src/shared/ai.ts:94` is `numeric`. A conversational turn is prose by definition, so **the first message a person types is refused by the egress gate that exists to protect them.** The gate is right and the product is wrong: chat has to be *unlocked* by a first-run consent that is itself a payload preview — the person sees what will leave the machine, once, and says yes. Not assumed, not defaulted. This is Phase 0's first real design problem and it is a consent surface, not a code change.

**2. The budget refusal can never fire.** `dailyTokens` is hardcoded to `0` at `src/main/ai/action.ts:84`, so the spend ceiling is dead code. For five narrow actions that was harmless. For an agent that can spend a project's day in ten turns it is the difference between a product and an incident. **An agent without a working budget is not shippable**, and the fix is to make the counter real before the agent is turned on, not after.

**3. A real LeRobot checkpoint cannot come back from Kaggle today.** `src/shared/remote.ts:31` is `OUTPUT_FILE = /^(episode-\d+|checkpoint)\.json$/`. A LeRobot fine-tune produces `model.safetensors`, `optimizer.pt` and `train_config.json` — **none of which that pattern matches.** That is why the existing fit works (it writes `checkpoint.json`) and why a real VLA fine-tune cannot, and it is not a regex edit: the collector needs a **file manifest with digests**, because a multi-gigabyte safetensors is not something to pull blind by name. **Two weeks, and it is step one of the entire sequence** — before the agent, before the loop, before anything that trains.

**4. MuJoCo 4 does not install on this Mac at all.** Verified by running the resolver, not by reading a changelog: `mujoco==4.0.1` pulls `mujoco-core`, whose every macOS wheel is `arm64`; an explicit `--platform macosx_11_0_x86_64` download returns *no matching distribution*. `mujoco==3.3.7` installs as a plain x86_64 wheel. So `SIM_PACKAGES` (`src/shared/environment.ts:25`) needs **per-platform pins** — 3.3.7 here, 4.0.1 on Linux — and that conditional is a design decision to take before anyone writes a backend against it.

**5. This machine's `python3` is 3.15.2 and the app's window is 3.10–3.14** (`src/shared/environment.ts:42`). The simulation environment must be built from a `uv`-managed 3.12 or it fails with a wheel error that reads like a code bug and has already cost this crew a day once.

**6. Kaggle's quota burns while the session is open, not while a cell runs.** Verified: two T4s at 16 GB each, about 30 hours a week, 12-hour session cap, and **P100 retired 15 September 2026**. A notebook left open overnight destroys the week. The sweep's `runLimit` (`src/shared/sweep.ts:334`) is already the right guard; it needs to count **hours**, not sessions.

**7. The best open policies do not fit the free tier, and that is the one money decision in this document.** Verified VRAM: π0.5 LoRA needs more than 22.5 GB and a GR00T fine-tune needs 48 GB. Two T4s give 16 GB. The cheapest cards that fit are an L4 24 GB at about $0.80/hour (HF Jobs) and an A10 at about $1.10/hour (Modal, with a $30 credit) — so **the first π0.5 fine-tune costs roughly $5–11.** Everything before it is free. My call, taken and not asked: **do not spend it yet.** SmolVLA, ACT, Diffusion Policy and Dreamer 4 all fit the free tier, and the loop has to be proved before it is worth buying a better policy. The number is in the document so the decision is his when he wants it.

**8. The connector boundary already exists.** `src/main/rig/agent.ts:130` is a six-call `Rig` interface, `:220` is `LineRig` — any process that reads JSON lines on stdin — and `sim/rig.py:9-19` specifies that protocol inside the simulator itself. **A ROS 2 connector, a Feetech connector, a MAVLink connector, a simulator and a deployed robot are the same shape.** Layer 12 is therefore not "build a ROS plugin host", it is sixteen weeks of adapters behind a boundary that is already tested. That is the single largest de-risking in the plan and it was already paid for.

**9. The planning stack installs natively on this Intel Mac, so MoveIt is not a prerequisite.** Verified by download: `ompl` 2.0.1 (BSD-3), `pin` 4.1.0 (BSD-2), `crocoddyl` 3.2.1 (BSD-3), `coal` 3.0.3 (BSD-2/3), plus `ikpy` and OSQP. MoveIt's value is its planners and its collision checking, and both are available without ROS. **MoveIt becomes a connector on the robot's side, not a dependency of the product.**

**10. MCAP is MIT and is already rosbag2's default.** One licence fact decides the telemetry stack for layer 13: MCAP is the interchange format that outlives the product, costs nothing, and every ROS 2 shop already writes it. And **libfranka cannot build on macOS** (Ubuntu LTS with PREEMPT_RT only) — so the Franka connector is a process on the robot's own PC, which is the correct architecture rather than a workaround, and it is the general pattern for every Linux-only vendor SDK.

**11. The world model that can actually run this month ships a PushT dynamics model.** Dreamer 4 is open and its published checkpoints include a dynamics model for the same PushT task this repository already has data for. That means layer 5 has a **real, runnable, free path on day one** — not a plan to train a world model on a cluster — and it is the cheapest way to prove the synthetic-data and evaluation story before spending anything.


**12. There is no inverse kinematics in this repository, and three layers need it immediately.** `grep` for kinematics, jacobian or `solveIk` over `src/` and `sim/` returns nothing; the spatial station solves forward kinematics only (`src/renderer/src/stations/visualise/kinematics.ts:117-156`). Every teleop device that is not a leader arm — a phone, a SpaceMouse, VR — needs IK, and so does the reachability check that should run *before* anything is trained. It is about a week of damped least squares on the FK that already exists, and it is the first item in both layer 2 and layer 3.

**13. The best product idea in the research is a refusal, and it costs no compute.** "Pick up the red cup" can be answered before a single training run: the SO-101 gripper opens 0.05 m and the cup is 0.08 m across, so the task is impossible with that arm and that object, and Kepler can say so in the first second. The same check catches a reach outside the workspace and a drawer that opens the wrong way. **A tool that tells you your idea cannot work before you spend a week on it is worth more than one that reports a number afterwards**, and it is nearly free once IK exists (12).

**14. MuJoCo's exact Intel pin is disputed by two of the six passes and must be settled by a resolver, not a document.** One verified `3.3.7` installs as an `x86_64` wheel; another verified `3.4.0` carries Intel wheels and `4.0.1` does not. Both agree on the shape: **a 3.x release on this laptop, 4.x only in a Linux container or a Kaggle kernel**, pinned per platform in `src/shared/environment.ts:25`. Build the pin from a resolver run on the day, not from this paragraph.

**15. Four licences constrain what can be vendored, and one of them would have been a lawsuit.** MimicGen is NVIDIA non-commercial (reimplement the idea, do not vendor the code). `usd-core` is `LicenseRef-TOST-1.0`, not an OSI licence, so USD is an export target and never a dependency. ManiSkill's shipped assets are CC BY-NC. Against that, the asset library turns out to be free after all: `mujoco_menagerie` carries `robotstudio_so101` under Apache-2.0 — **the exact arm already in `fixtures/so101`** — and ArtVIP is 476 articulated objects under Apache-2.0 on Hugging Face.


**16. We have no multiplicity correction anywhere, on the axis we claim to own.** Verified by grep: no Holm, Bonferroni or FDR in `src/`, `sidecar/` or `tests/`. A comparison of four suites against four policies is **twelve uncorrected tests**, and the most careful published work in this space uses Bonferroni. This is the cheapest high-value gap in the document — about four weeks including a cluster-robust interval — and it belongs in Phase 1, not Phase 4, because a product whose claim is "our numbers are checkable" cannot ship twelve uncorrected p-values under one heading.

**17. An interval beside a rate became table stakes in September 2026.** LeRobot's own `lerobot-eval` now reports a 95% interval at task, suite and overall level (PR #4628, merged 16 September 2026). That is good news: the field caught up to where Kepler was, which means **the differentiator has to move up** — to design-before-run, pairing, multiplicity, the nesting statement and the signature. Those five are the claim now; an interval alone is no longer an argument.

**18. The perception licence picture is worse than the brief assumed, and one of them is disqualifying for the customer it named.** Read from the licence texts rather than the README badges: FoundationPose is non-commercial (§3.3), Any6D forbids commercial use outright, Ultralytics YOLO is AGPL, and **SAM 3 is not Apache-2.0 — its §1.b.v excludes military and ITAR end uses**, which is precisely the Anduril-class customer in the owner's target list. The commercially clean stack is materially weaker than the demo stack. My call, taken and noted for him rather than asked: **clean stack by default, restricted models behind a named acceptance step, and the producing stack recorded in the claim** — so a customer sees which model made the number before they rely on it. Two smaller ones: OpenVINO has discontinued macOS x86_64 support entirely, so on-device inference here is PyTorch CPU or ONNX; and `rr` is Linux-only, which does not matter because **an episode is already the recording**.

**19. The artefact nobody else has is the transfer ratio.** Sim 92% and field 0.31 successes per hour is reconciled today in a slide deck, by hand, once. A stated transfer relationship with its own interval — and a refusal when the field sample is too small to support it — is the single most defensible thing this product could hand an industrial customer, because it is the question every one of them actually has and nobody answers with a number.

---

**What these do to the order.** They move three things *earlier* than the brief would suggest and one thing *later*:

- **Earlier:** the checkpoint manifest (3), the real budget counter (2), the egress consent surface (1). All three are preconditions of an agent that trains anything.
- **Later:** third-party extensibility, because `src/main/ipc/` is the right seam for first-party registrars and the wrong one for a plugin discovered at runtime — a runtime `CapabilityTable` both registries populate is the answer, and it is worth doing once, after the first-party surface is real.
- **Unchanged but now cheaper:** layer 12, because the boundary exists (8); layer 11, because the planners install (9); layer 5, because the model exists (11).

---

## 7. The sequence

Six phases. Each ships something a real engineer could use end to end, and each adds layers rather than replacing the vision with a smaller one. Nothing here is out of scope; things here are ordered.

### Phase 0 — The switch (days)

Reverse the no-chat rule and build the agent shell: a chat pane that can call the tools this build already has, with every call recorded and gated. The point is not a good agent yet — it is to find out immediately what the existing tool surface is missing when a model tries to use it.

Exit: someone types *"what failed in episode 88?"* and gets a correct answer read from the real record, with the tool calls visible.

### Phase 1 — The Loop (the phase that makes it a product)

The sentence to the signed claim, end to end, for a simulated arm.

Type: *"make the SO-101 pick up the red cup and put it in the drawer."* Kepler chooses a robot from a library, builds the scene, finds or generates demonstrations, chooses a policy, trains it on free compute, evaluates it in MuJoCo, finds what failed, proposes a fix, runs it again, and hands back a signed claim: *this policy, on this scene, over 200 episodes, succeeds 71% [64, 77], and here is what would change the answer.*

Every part of that exists somewhere in open source. Nobody has joined them into one action.

Exit: the ten-minute constraint holds for a first result, and the claim verifies with `kepler verify` on a machine with no Kepler installed. **Phase 1 also carries the multiplicity correction** (§6, finding 16): Holm across the comparisons in a report and a cluster-robust interval, because a product whose promise is *checkable numbers* cannot publish twelve uncorrected tests under one heading.

### Phase 2 — The Data Engine

Where the demonstrations come from. Teleoperation (SpaceMouse, phone, leader arm), scripted demos, sim-generated demos, and every major public dataset. The quality checks already exist; they get pointed at new sources.

Exit: an engineer with a $200 servo arm and a laptop records 50 demos through Kepler and trains from them.

### Phase 3 — The World

Scene from a sentence at real fidelity, more simulation backends, world models for synthetic data and evaluation, and perception: calibration, depth, point clouds, segmentation, 6DoF pose.

Exit: a task the corpus cannot answer is answered by generating the data, and a perception question ("is the cup visible in frame 40?") is answered with a number rather than a guess.

### Phase 4 — The Reach

ROS 2, vendor SDKs, MAVLink for drones, deployment, telemetry, safety limits, rollback, fleet view. This is where Kepler stops being a simulation tool.

Exit: a policy goes from a signed claim to a running robot, and its field performance is compared against its simulated claim with the same statistics.

### Phase 5 — The Platform

Extensibility (MCP, plugins, skills), the registry (datasets, policies, robot descriptions and claims, with HF Hub), and the scattered-tools replacements. Third parties add connectors and simulators.

Exit: someone outside this repository ships a connector without touching Kepler's source.

---


---

## 8. The first ten minutes, concretely

There is a trap in writing this section and I walked into it on the first draft. It went: *type "train something that picks up the red cube", the agent downloads a public dataset of that task, fine-tunes, evaluates.* That is fiction. **No public dataset contains your task.** `lerobot/pusht` is a 2D pushing task; DROID is a Franka in a kitchen; LIBERO is a benchmark suite. The moment the request is about a red cube in a drawer, the data does not exist and never will.

The answer is the thing that makes this product work at all, and it deserves to be stated as a principle:

> **The simulator is not the evaluation environment. It is the data engine.** A scripted motion plan in a scene can generate two hundred demonstrations of a task in minutes, with perfect labels, for free. That is the first dataset for every new task, and it is why the loop can start from zero.

So the honest ten minutes, on this laptop, with no GPU and no robot:

1. Open Kepler. Type: *"train something that picks up the red cube and puts it in the box."*
2. The agent builds the scene in MuJoCo from the sentence — a table, a red cube, a box — and picks the SO-101 from the model library, because it is the arm the repo already has a description and a kinematics path for.
3. It **generates 200 demonstrations** in that scene with a scripted pick-and-place controller, randomised over cube and box poses. It reports what it generated and the variation it covered — this is the design card's membership sentence, before any model exists.
4. It fine-tunes SmolVLA on that dataset through free Kaggle compute, with the run mirrored into the glue pane so nothing runs that cannot be shown. While it trains, it builds the evaluation: 200 held-out scenes, a success predicate fixed **before** the result is seen.
5. It evaluates. It reports `71% [64, 77] over 200 episodes, Wilson 95%, paired on 200 held-out scenes`.
6. It finds the 58 failures, shows the three that share a cause, and says in English what they have in common — with the frame, the joint and the camera that show it.
7. It proposes one change to the scripted generator or the policy's training, runs it, and reports whether the change was real: `consistent, no action` when it was not.
8. It writes the claim and signs it. The file verifies on a machine with no Kepler installed.

**What is honest about that and what is not:** the policy is trained on synthetic demonstrations and evaluated on synthetic scenes, so the claim says exactly that and never implies hardware. Its value is not that it proves the robot works — it is that it proves **the loop works**, in ten minutes, for a task nobody has data for. That is the product's core capability and everything else extends it: real demos replace scripted ones, real scenes replace synthetic ones, hardware evaluation becomes a second claim with its own design card.

**Where a public dataset does earn its place:** as a **pretraining corpus and a sanity check**. If the agent can reproduce a known result on `lerobot/pusht` — a published number, on published data, from a policy it chose and trained — that is the strongest possible statement that the pipeline is correct. Phase 1 should include exactly that as its regression test: *reproduce a known pusht number from scratch.* A product that can reproduce someone else's result is a product whose own results can be believed.


---

## 9. What this means for the code that exists

The 45 built rows are not wasted; they are the substrate. Specifically:

- **The ledger, design card, gates and signed claims** become the evidence layer for every new trial kind. This is the hardest thing to rebuild and it is already built.
- **The IPC registry with one module per group** is the seam for the tool surface. An agent tool is a registrar.
- **The rig interface** generalises to a simulator-backend interface and to a hardware-driver interface. It already has the shape: connect, state, act, reset, capture, capabilities.
- **The episode table, the take ledger, the replay surface and the divergence ledger** are the debugging half of the loop and they are done.
- **The intake ladder** (rosbag2, DROID, UMI, ALOHI-HDF5) is the dataset-import half of Phase 2.

The rows that go quiet: anything that only reads and does not shorten or prove the loop becomes a view inside the agent's answer rather than a station nobody opens.

---


---

## 10. Competitors, and where this wins

The space is not empty and pretending otherwise would be the same mistake as the previous plan. Verified as of 30 November 2026:

**Antioch** is the closest thing to the same idea, and it says so itself — its founders compare the company to Cursor and TechCrunch used the phrase in its headline. It raised $8.5M and then a $32M Series A, and its stated thesis is *"we're building the verifier for physical AI: a development environment that predicts whether a proposed change will improve a physical system before it reaches hardware."* You write Isaac Sim / Isaac Lab code locally with no GPU and dispatch thousands of scenarios to its cloud. (**verified**, antioch.com/blog/series-a, techcrunch.com 16 April 2026.)

**Qualia** is a development platform for robotic foundation models — take a VLA, a reward model or a world model and make it work on your robot. **Moonlake** sells a sim-real matched evaluation and simulation layer. **Wendy** is a whole Linux-based stack for robot applications, deployment and logging. **Nebius Physical AI Workbench** ships agentic workflows for robotics teams. **XDOF** sells robot training data. And NVIDIA sells the substrate all of them run on: Isaac Sim, Isaac Lab, Cosmos, GR00T. (**verified** on the existence and one-line positioning of each; **inferred** on how much of the loop each one covers, since none of them publishes an end-to-end pipeline.)

On the research side the thesis is being tested openly: **ENPIRE** (arXiv 2606.19980) has frontier coding agents autonomously train a policy to 99% success on dexterous manipulation, and **NAUTILUS** at TU Darmstadt is an open harness that turns one instruction into a robot-learning run. (**verified** that both exist as described in their abstracts.)

**Where Kepler wins, and it is one sentence:**

> Antioch is building the verifier as a service. **Kepler builds the verifier as a file you own, and an agent that produces them.**

Three consequences, all of them already true of the code in this repository:

1. **The claim is portable and offline.** `kepler verify` runs with no application, no network and no Python. A signed claim is a file a customer, an auditor or a regulator can check without a subscription. A cloud verifier is the opposite: its authority is the vendor.
2. **Zero cost, local first.** Everything in Phase 1 runs on a laptop and free compute. Antioch's model is cloud simulation, which is a good business and a bad fit for a lab with no budget, a university group, or a company that will not upload its robot.
3. **The agent is not the product; the agent plus the proof is.** Any competitor can add a chat pane. The claim ledger is a year of work that admits what it cannot resolve — `consistent, no action`, `skew unknown`, `not judged`, `unknown is not same` — and that culture is much harder to copy than a UI.

**Where Kepler loses today, stated honestly:** Antioch can dispatch thousands of Isaac scenarios to a GPU fleet and we cannot. NVIDIA's Isaac Lab is Linux-and-CUDA only, so the premier simulator in the field is not the one we run locally. And a competitor with $32M and a team will ship faster than one laptop. The plan's answer is not to out-spend them; it is to own the artefact they cannot sell — a proof that travels without them.


---

## 11. What could kill this, and the mitigation

| Risk | Why it is real | Mitigation |
| --- | --- | --- |
| ISAAC-GR00T and Isaac Lab are CUDA/Linux only, and the best sim is closed to this machine | **verified**: Isaac Lab requires a CUDA GPU and Ubuntu or Windows | MuJoCo and Genesis both run on CPU, and both are Apache-2.0. Isaac is reached through free remote compute, not locally. The backend interface must not assume Isaac. |
| The agent needs a model, and the budget is zero | **verified**: no free frontier API at useful volume | The product ships with a provider abstraction: bring your own key, or run a local model, and **work with no key at all** at reduced capability. The app must never be bricked by an absent API key. |
| A policy trained on 50 episodes is bad, and a bad first result kills trust | **verified**: SmolVLA's own documentation recommends ~50 episodes *per variation* | The first result is framed as a first result, with an interval that says so. The product's promise is a **true** number quickly, not a good number quickly. |
| Sim-to-real gap makes the signed claim about the wrong thing | **opinion**, but it is the industry's central complaint | The claim always names the environment it was measured in, and hardware evaluation is a separate claim with its own design card. A sim claim never implies a hardware claim. |
| Nobody wants another IDE | **opinion** | The agent is the entry point and the surfaces are the evidence it shows you, not stations you must visit. |


---

## 12. What changes in the repository next

**Phase 0, this week, and the first line of code is deleting a rule.** `KEPLER_CONTEXT.md:17` is replaced with the new stance: the agent is the entry point; every action it takes is a typed tool call; every call is recorded and gated; the person can always see and refuse.

Then three things, in order:

1. **A tool surface the agent can actually use.** The IPC registry already has ~30 groups. The work is to expose them to a model as a typed catalogue with descriptions, argument schemas and refusal sentences — and to add the verbs the loop needs that do not exist yet: `buildScene`, `collectDemos`, `choosePolicy`, `train`, `evaluateN`, `findFailure`, `proposeFix`, `runExperiment`.
2. **A model gateway with no lock-in and no brick.** Provider abstraction, bring-your-own key held in the existing envelope, a local-model path, and a no-key mode that degrades to the typed surfaces rather than failing.
3. **The chat surface, with the record visible.** Every tool call shown as a row: what the agent asked, what the gate said, what came back. That row is the product's trust model and it must exist before the agent is good.

The builds after that are Phase 1's loop, listed in §3.

---


---

## 13. Self check

**Did I drop or shrink any layer?** No. All sixteen appear, each with its own section, its workaround for missing hardware and GPU, and its place in the sequence.

**Did I narrow to one user, robot or task?** No. The target list is exactly the owner's: humanoid teams, drone and defence autonomy, industrial and surgical robotics, world-model labs, university labs. The only narrowing in Phase 1 is *sequencing* — one arm, one simulator, one policy family — and the phase exists to prove the loop, not to define the product.

**Did I treat a hardware or GPU limit as a reason to cut?** No. Every hardware layer names its simulator or mock path, what can be tested today, the cheapest real hardware that would validate it, and what changes when it arrives.

**Is the agent real this time?** Yes, and reversing the rule that forbade it is the first line of Phase 0.

---

