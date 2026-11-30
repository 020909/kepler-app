# Research Findings — Round 2

**Kepler: the path to the category-defining product for physical AI.** Compiled 30 November 2026 from three parallel research lanes, then synthesised.

## What this is

Eight sections against one rule: do not narrow. No wedge, no "start with one robot", no "focus on one user". Every section serves the full IDE — the tool an engineer at Figure, 1X, Tesla Optimus, Anduril, SpaceX or a university lab reaches for before they reach for a notebook.

Every external claim carries one of three labels. **verified** means the author read the source and it is linked. **inferred** means one step from something verified, with the step shown. **opinion** means judgement, with the reasoning given. Where a lane could not verify a number it says so rather than smoothing it over.

## The six corrections that change what Kepler builds or says

Each lane was asked to correct the brief before answering it; the full text of all three correction sections is the appendix. These are the six that change decisions.

1. **Antioch has taken the word "verifier."** A $32M Greylock-backed competitor now describes itself as *"the verifier for physical AI"*, and its agent is claimed to train a policy from scratch. Kepler cannot build a position on "verifiable" alone. What survives is real and has to be said out loud: their verifier is **predictive and licensed** — trust our simulator — and ours is **retrospective and auditable** — check this signature with the network unplugged.
2. **The coding-agent-beats-VLA result holds, but the comparison is not clean.** On Robocurve's real-robot leaderboard a coding agent scores 97.3% where GR00T N1.7 scores 9.5% — but the VLAs are capped at 3,600 control steps while the agents get twenty minutes with no call cap. The honest claim is stronger anyway: *an agent that can recover from its own mistakes beats a policy that gets one shot.*
3. **Kaggle retired the P100.** The free tier is two 16 GB T4s, roughly thirty hours a week, with a 9-to-12 hour session cap. Any plan that assumed a P100 is wrong, and a fit that outlives a session needs checkpoint-and-resume.
4. **Qwen3.8 has nothing below 27B.** The small local models are the March 2026 Qwen3.5 line. "Qwen3.8-8B" is a model that does not exist.
5. **Kepler's deployment target cannot be the desktop app.** ROS 2 puts macOS at Tier 3 and Ubuntu at Tier 1, so the Mac designs, trains and judges while a headless runner on a Linux host drives joints.
6. **PEAR's 60% is a dual-arm number.** The deploy station supports an SO-101, but no per-embodiment rate is published, so the honest transfer is "a 27B robot-use agent trained only in simulation can drive an SO-101", not "expect 60%".

## The one sentence worth reading even if you read nothing else

The audit Kepler should ship first is arithmetic over a step log it already writes, and it buys the line no competitor can print: *"your policy scored 5%, but eleven of those two hundred episodes were the solver throwing the object out; the honest number is 8%."*

---

# Section 1 — Antioch, cold: what they built, where they are weak

## 1.1 What a user actually does, step by step

There is no download. The first step is a sales conversation, and that is not a criticism — it is the shape of the product and it determines who can use it at all.

**Step 1 — Book a call.** The home page's only call to action is "Book a call, or use the contact form" (`verified`, [antioch.com](https://antioch.com)). There is a console at `console.antioch.com` which returns HTTP 200 and offers a **"Sign in"** — I fetched it (`verified`). But there is no sign-up, no free tier, no sandbox. A sign-in without a self-serve registration path is a customer portal, not a product surface.

**Step 2 — Define one pilot objective.** Their Deployment Strategist posting describes the motion: *"Drive continuous needs-finding: expand pilots built around a single objective into new use cases across teams and organizations."* (`verified`, [antioch.com/apply/deployment-strategist](https://antioch.com/apply/deployment-strategist)) So the engagement starts as a single scoped question, not a platform rollout.

**Step 3 — Hand over the robot.** Mellsop, describing the process to IZON: *"For the robot, customers give Antioch everything that goes into its definition such as CAD files, 3D geometries, hardware components, sensors, motors, software and machine learning models. That gets you like 80% of the way there."* (`verified`, [izon.media](https://izon.media/story/antioch-the-startup-trying-to-become-the-simulation-layer-for-physical-ai/))

**Step 4 — Antioch ingests it, and this is still people.** Their own Simulation MTS posting: *"Partner directly with customers to ingest their physical systems into Antioch (robots, sensors, actuators, environments) and translate incomplete specs and messy real-world data into working simulation models."* (`verified`, [antioch.com/apply/member-of-technical-staff-simulation](https://antioch.com/apply/member-of-technical-staff-simulation)) The blog claims the agent absorbs this work. The job posting says an engineer does it in tight loops with the customer. Both can be true; the job posting is the one that tells you what happens this quarter.

**Step 5 — Calibrate, often on site.** *"This is where the company will often go on site to capture data about how the real robots are operating"* (`verified`, IZON).

**Step 6 — Build the environment twin by scanning the site.** *"Antioch can use photogrammetry, lidar and other techniques to scan a customer's site, with the resulting data fed into tools for Gaussian splatting, mesh generation and other world generation techniques"* (`verified`, IZON).

**Step 7 — "Pair setting."** Their term for side-by-side replay: *"In Antioch, you can literally see the real robot and the digital twin rolling out side by side. The technology inspects for differences between the two. Ideally, those are negligible. If they're not, then we continue iterating with the customer until they are."* (`verified`, IZON) This is the fidelity claim, and it is a claim about *calibration scenarios* — their own words: it "guarantees that, in calibration scenarios, the two systems behave identically," and provides "a strong statistical basis for expecting that this agreement will generalise to settings outside the calibration set." That is an expectation, stated as one. It is not a held-out design fixed before training.

**Step 8 — Author locally, run in cloud.** From the home page: *"Write Isaac Sim / Lab code from your local development environment, no GPU required"*, *"dispatch thousands for cloud execution"*, *"Integrate your simulations into CI/CD"* (`verified`, [antioch.com](https://antioch.com)).

**Step 9 — Read the results in the console.** `console.antioch.com` is a React application built with Vite, served as a 3,850-byte shell with an empty `#root`, on Cloudflare Pages, and it loads Plotly 2.27.0, Vega 5, Vega-Lite 5 and MathJax 3, the last of which its own comments annotate as "for LaTeX rendering in Jupyter outputs" (`verified` as a third-party fetch-and-count by [progressiverobot.com](https://www.progressiverobot.com/2026/09/08/antioch-agent-browser-robotics-simulation-testing/); `inferred` that the analysis surface descends from a notebook toolchain).

**Step 10 — Optionally, the agent does the onboarding.** *"Onboard your system from CAD, BIM, spec sheets, and more"* and *"Use the Antioch agent to control the simulation, design scenarios, and iterate on your autonomy stack"* (`verified`, home page). That is twenty-six words of description for the thing the company is named around.

**What you must already have before Antioch is useful at all.** This is the part that decides whether Kepler is competing with them. You need: a physical robot or at least complete CAD and a real sensor suite; field data good enough to calibrate against; a site you can scan with lidar or photogrammetry; an engineer who already knows Isaac Sim or Isaac Lab; and a procurement process that can buy a services engagement. Their own filter question on the application form says it plainly: *"At Antioch, we don't build robots in-house — we build cloud simulation tools that help autonomy companies design, build, and evaluate their physical systems"* (`verified`, Simulation MTS application).

`opinion`: the time cost is weeks to months of a customer engineer plus Antioch engineer, and the people cost is at least one person who owns the digital twin as a job. Mellsop's own description of the old way — *"a multi-engineer project: convert the URDFs, wire the ROS containers into the sim's message bus, place sensors in the right coordinate frames, parse hardware datasheets, and ingest a few weeks of field logs"* (`verified`, Autoresearch post) — is the thing they claim to have automated. The proof would be a customer saying it took hours instead of weeks. No customer says that publicly. Ring's quote is about **fidelity**, not **onboarding time** (`verified`).

## 1.2 What Antioch can do that Kepler cannot, today

Be specific, because the list is shorter than the funding suggests but it is real.

**Sensor simulation to a fidelity they will defend in public.** Cameras, lidar, radar, infrared and UV, including *"realistic noise, failure modes, and full-pipeline behaviors (optics/RF, ISP, DSP)"* (`verified`, Simulation MTS posting). Mellsop claims the perception gap is closed for their customers: *"I'd tentatively claim those perception-to-real gaps are gone for our customers, and we've got the data to back that up"* (`verified`, IZON). Kepler simulates one SO-101 and five object types in MuJoCo. There is no comparison here at all.

**Ingest an arbitrary customer system.** Drones, ground vehicles, industrial automation, fixed perception. Their solutions list is aerial autonomy, intelligent perception, industrial autonomy, ground autonomy (`verified`, home page). Their customers span *"drones, autonomous ground vehicles, humanoids and intelligent perception systems such as advanced security cameras"* (`verified`, IZON).

**Site-scale digital twins from scans.** Photogrammetry, lidar, Gaussian splatting, mesh generation, world generation (`verified`, IZON). Kepler's world is a table.

**Cloud-scale parallel execution.** Thousands of scenarios dispatched from a local authoring environment, wired into CI/CD (`verified`, home page). Kepler evaluates 200 sealed scenes on a laptop or a Kaggle T4.

**A reference customer with a named executive.** Amazon Ring, on the record (`verified`). Kepler has no external customer at all.

**Capital and headcount.** $44.74M raised on the public record, eleven open roles (`verified` / `inferred`). Kepler is one agent and a laptop.

**ISO 27001 and AICPA SOC badges** at `trust.antioch.com` (`verified` via progressiverobot's fetch; `inferred` that this is what closes enterprise security review). Kepler cannot pass a security review today because there is nothing to review.

## 1.3 What Kepler can do that Antioch cannot

This is the section that has to be exact, because it is the only thing that matters commercially.

**A signed claim that checks offline, without the vendor.** Kepler's verifier recomputes the claim id from canonical JSON, fails if it differs, and `kepler-verify.mjs` has no fetch, no spawn and no python. The claim id covers every field except itself, `assisted_by` included, so the signature covers the attribution. **Antioch has no equivalent artefact.** Their verifier is a service: you ask their cloud whether a change will help, and you get an answer from their simulator. You cannot hand that answer to a regulator, a customer, or a sceptical staff engineer and have them confirm it on a machine with no network. That is the whole difference and it is worth building the sentence around: *Antioch sells a prediction; Kepler produces evidence.*

**A design card sealed before training.** Kepler seals the held-out evaluation set and its design before the policy is fitted, then evaluates on 200 sealed scenes. Antioch's calibration loop is explicit and honest about being calibration: pair setting guarantees agreement *in calibration scenarios*, and generalisation outside them is described as "a strong statistical basis for expecting" it (`verified`, IZON). That is a materially weaker epistemic object than a pre-registered holdout, and it is the difference between a number you can argue with and a number you have to take on faith.

**Provenance checking on its own output.** Every number in a Kepler answer is looked up in the run's own tool results. Antioch publishes no such mechanism, and could not easily: their claims come from a simulator whose internals are the product.

**Refusal before spend.** Kepler refuses a physically impossible request at parse time — a cup wider than the gripper — before generating 200 demonstrations. Antioch's equivalent is a simulation that runs and tells you it failed.

**Runs on a laptop, at zero cost, with no sales call, no GPU and no cloud.** This is not a small thing in a market where the alternative is a six-figure enterprise engagement. Every university lab, every solo researcher, every engineer who wants to check something on a Sunday is priced out of Antioch by construction. Kepler's constraint — $0, one MacBook, open-source only — is Antioch's structural blind spot, not a temporary limitation.

**Manipulation, which is not on their solutions list.** Aerial, ground, industrial, perception. Not manipulation, not grasping, not contact-rich tabletop. `verified` by absence from the home page's solutions list and from every customer named.

**Three specific claims Kepler can make that Antioch cannot make today:**
- *"This number was produced by this run, and here is the artefact that proves it, verifiable on a machine that has never seen our code."*
- *"The evaluation design was fixed before training and cannot have been influenced by the result."*
- *"Every figure in this answer traces to a tool call in this run."*

## 1.4 Where they are weak — with sources

**Weakness 1, and it is the one that matters most: their founder says dexterity is not solved.** Mellsop, unprompted, splits the sim-to-real gap into three and marks his own scorecard:

> *"On the perception side, so certain types of cameras, radars, lidars — early in our journey these problems were very, very difficult for us. But we've since gotten very good at that... **The dexterous sim-to-real gap, when you're dealing with motors, actuators and interacting with grippers, remains much more difficult.** We can either do it cheaply with a bit of a sim-to-real gap, or we can do it in a more expensive way with a very minimal gap. The final gap is modelling the physical phenomena of the real world; when a robot interacts with something like stamping and compression, cutting and these types of tasks. I would say we're somewhere in the middle today."*

`verified`, [izon.media](https://izon.media/story/antioch-the-startup-trying-to-become-the-simulation-layer-for-physical-ai/), 25 August 2026.

Read that against Kepler's demo: a table, a drawer, a cup, a cube, a tray, one SO-101, a two-finger gripper. **Antioch is strongest exactly where Kepler is weakest (sensors, perception, scale) and weakest exactly where Kepler is strongest (grippers, contact, tabletop manipulation).** That is not a lucky break, it is the shape of both companies, and it should govern how Kepler talks: never compete on fidelity, always compete on the gripper.

**Weakness 2: hard dependency on one vendor.** Asked directly whether Antioch would exist without NVIDIA, Mellsop: *"Yeah, for us, I think that's true. I don't think we could have done what we're doing today without Nvidia. The Isaac and Omniverse ecosystem is brilliant and means we can build on top as the connective tissue."* (`verified`, IZON). Their differentiation is "domain-specific libraries on top of NVIDIA's software." A layer on someone else's stack is a real business and also a business with a ceiling it does not set.

**Weakness 3: nobody outside has touched it.** The only third-party assessment I could find that is not a funding write-up is a count-based piece from Progressive Robot, which states: *"Every published route to Antioch Agent goes through 'Book a call'. No independent test. No third party has published a hands-on review of..."* (`verified` as their claim, [progressiverobot.com](https://www.progressiverobot.com/2026/09/08/antioch-agent-browser-robotics-simulation-testing/)). I checked one part of this and it is slightly overstated — `console.antioch.com` is live and has a "Sign in" (`verified`, my own fetch) — but the substance holds: **there is no public demo, no free trial, no published case study with numbers, and no independent benchmark.** Every performance claim in this section is a vendor claim or a vendor-supplied quote.

**Weakness 4: their documentation does not describe their product.** The same piece counted 5,698 words across ten product and company pages, two legal pages, both blog posts, the press index and the AI-assistant index: the word "browser" appears **zero** times; "Antioch Agent" appears **eight** times across five pages carrying **five different job descriptions**; the 1,521-word Series A post **never names it**; and the console is linked once, from a footer (`verified` as their count).

`opinion`, and I think this is the most predictive weakness on the list: a company that raised $32M on an agentic thesis and cannot write one paragraph saying what the agent does is a company that has not yet decided what the agent is. Five job descriptions is not marketing sloppiness, it is the absence of a shipped definition.

**Weakness 5: the product surface is thin.** The console shell is 3,850 bytes with an empty root div, and it loads Vega, Plotly and MathJax rather than a purpose-built robotics UI (`verified` as third-party fetch and count). A console that ships a Jupyter output renderer is an analysis surface bolted onto a simulation backend. That is consistent with everything else: the value is in the calibrated twin and the cloud farm, and the software around it is early.

**Weakness 6: three positionings in seven months.** April: a broad agentic development platform that trains policies and benchmarks VLAs (`verified`, Autoresearch). September: "the verifier" (`verified`, Series A post). November: "simulation, evaluation, and training into one continuous workflow" (`verified`, A Million Worlds). Each is defensible alone. Together they are a company still choosing.

**Weakness 7: no public pricing, and self-serve is explicitly a future.** `antioch.com/pricing` returns 404 (`verified`, my fetch). Mellsop: *"Ultimately, the model that we would like to run would be like ChatGPT, where anyone can make an account and get started"* (`verified`, IZON, August 2026 — future tense). As of today the only documented route in is a call.

**Weakness 8: small team against a large claim.** Eight people in April 2026 (`verified`, The Robot Report), eleven open roles now (`verified`). Their Simulation MTS posting asks one hire to cover dynamics, contacts, actuators, environments and "especially sensors," build calibration tooling, and be the customer-facing ingestion engineer. That is three jobs.

## 1.5 Business model

**Enterprise, sales-led, pilot-to-expansion, services-heavy.** The evidence is unusually clean because the job postings describe the motion:

- *"We're hiring a Deployment Strategist to turn closed deals into successful, expanding customers"* and *"Lead post-sales deployments end to end"* (`verified`) — post-sales exists as a function before the product has a public tier.
- *"Expand pilots built around a single objective into new use cases across teams and organizations"* (`verified`) — land and expand, one objective at a time.
- *"Travel onsite to customers across North America, Europe, and Asia Pacific"* (`verified`) — the delivery model includes physical presence.
- *"Our customer base is exclusively technical"* (`verified`).
- Three of eleven open roles are go-to-market: Deployment Strategist, Product Marketer, Account Executive. Two are technical art: Senior Technical Artist, Senior Technical Animator / Character TD (`verified`, careers page). **Five of eleven roles are not engineering.** For a company of this age that is a sales-and-content motion, not a research lab.

**Pricing: not public, and no evidence of a list price anywhere.** `opinion`: enterprise contracts in this shape are typically annual platform fees plus cloud compute pass-through, and the Nebius relationship suggests compute is a separate line. I could not verify any number and I will not invent one. **The absence is the finding**: there is no published price, no free tier, no per-seat number, and no self-serve path, so a buyer cannot evaluate Antioch without a conversation. That is a deliberate filter and it excludes every individual engineer and most labs.

**Traction signals.** Mellsop posted on LinkedIn in August 2026 that the company had "just tripled its revenue in a single month" and was "beyond inundated," hiring across "every part of the business" (`verified` as reported by IZON, which quotes the post). `opinion`: tripling a small number is a small number; this is a real signal of momentum off a low base, not evidence of scale. The one named enterprise logo is Amazon/Ring, and the quote is about simulation fidelity, not about a contract value or a deployment count.

**Who they are not selling to.** Not individual engineers. Not university labs. Not anyone who needs an answer today without a contract. Not manipulation teams, based on the solutions list.

## 1.6 Technical architecture, as far as the public record goes

**Substrate: NVIDIA, explicitly.** Isaac Sim, Isaac Lab and Omniverse libraries, with Nebius supplying compute (`verified`, Series A post and IZON). Mellsop: *"we can build on top as the connective tissue"* (`verified`). Their differentiation is domain-specific libraries over that substrate, including for *"notoriously challenging"* problems like modelling certain sensors or deformable materials (`verified`, IZON).

**The hybrid thesis.** *"Program what is known. Learn what is not."* Geometry, kinematics, hardware specs, sensor layouts and physical constraints are represented explicitly; sensor behaviour, effects explicit models miss, complex interactions and the nominal-to-real gap are learned from real-world data (`verified`, Series A post). Their stated destination is a fully learned world model, with hybrid as "the practical path" (`verified`, same).

**Languages and stack.** Python is the working language for calibration, tooling and automation; Rust or C++ is a nice-to-have (`verified`, Simulation MTS posting). The console is React + Vite on Cloudflare Pages (`verified` via third-party fetch).

**The agent.** There is a stated "agentic framework" with "simulation bindings" that the Simulation MTS hire would build, to enable "automated digital twin creation, sim environment generation, and scenario testing" (`verified`, job posting). `opinion`: this is the most interesting and least documented part of the company. The architecture implies an agent that drives a simulator through a tool interface — which is, structurally, the same class of system Kepler's Phase 0 agent is, minus the claim layer and minus the locality.

**Content pipeline.** Two technical-art roles including a Character TD, plus "3D technical artists producing simulation assets" named in the Simulation MTS posting (`verified`). They are building an asset pipeline, which is what a simulation company needs and what a coding agent does not.

**Trust posture.** `trust.antioch.com` carries AICPA SOC and ISO/IEC 27001:2022 badges (`verified` via third-party fetch; `inferred` that this is aimed at enterprise security review).

### The one-paragraph read

Antioch is a well-funded, well-connected simulation services company with a genuine moat in sensor fidelity, an enterprise motion, two reference customers and a hard dependency on NVIDIA. It is not a competitor for the thing Kepler makes. It **is** a competitor for the word "verifier," and it is the company a Kepler buyer will name when they say "we already have something like that." The correct response is not to argue about fidelity — Antioch wins that argument and the founder has already conceded the one axis where he does not. The correct response is to put a signed artefact on the table and ask them to check it on a machine with the network unplugged.

---

---

# Section 2 — Papers and research that make Kepler better

## The one finding of 2026: the number was measuring the simulator

Read the 2026 evaluation literature together and one shape appears three times. SimuGuard finds that episodes where the policy placed the object and the physics engine then threw it out are frequent, and that the benchmarks' own scripted demonstrations fail identically (verified). The test-state paper finds that the same episode index need not mean the same initial state under vectorised autoreset (verified). Kepler's own overnight run found that a hand modelled wrong made 27.5% scripted and 5% learned two measurements of the model rather than of the policy (verified, and it is in the crew rules).

Three independent groups, three different mechanisms, one conclusion: **in 2026 the reported number was frequently a property of the harness.** Kepler's provenance check is the only one of the three that ships as a product feature rather than a paper. That is the strategic fact of this section, and it is why the two most valuable papers below are not about policies at all.

## The papers, in the order they should change the build

### 1. PEAR — Kepler's training loop is aimed at the wrong target

**Training Reasoning Models in Simulation to Natively Use Real Robots**, arXiv [2611.18562v2](https://arxiv.org/abs/2611.18562v2), Tang et al., MIT with Berkeley, UCSD, NVIDIA and Inco AI. (verified)

It trains an open 27B reasoning model to drive a robot the way a computer-use agent drives a computer: observe frames and arm state, reason in a chain of thought, emit the next end-effector pose **as text**, and let inverse kinematics and the arm controller execute it. No harness, no skill library, no planners. The action space is a pose, and IK resolves it — which is Kepler's controller, exactly. LIBERO goes from 1.6% to 74.4%. A real dual-arm robot goes from 0% to 60%. On LIBERO-Pro, where the scene is familiar but the instruction names a different task, pi-0.5 falls from 96.9% to **0.75%** while this model holds 57.4%. It keeps nine general benchmarks flat.

What it proves for Kepler is not "train a VLA harder". It is that **the demonstration-imitation path is the one that collapses and the outcome-reward path is the one that generalises.** Kepler's pipeline is: scripted IK controller generates 200 demonstrations, then a policy is fit to them. That is precisely pi-0.5's recipe, and pi-0.5's 96.2-point collapse under instruction change is the published measurement of what that recipe does. Kepler's own 5% and 0% against a 27.5% script is the same failure in miniature.

**What Kepler builds.** Kepler already owns every ingredient of a robot-use RL loop except the loop: a deterministic seeded simulator, a scripted controller that succeeds, a sealed success predicate, and 200 scenes. Build two things. First, a **reward adapter** in the simulation layer that turns (scene, rollout) into a scalar using the same sealed predicate the evaluator already runs, so reward and evaluation cannot drift apart. Second, a **pose-action environment** whose action is the six-DoF end-effector delta PEAR emits, so a robot-use agent and the script are scored on the identical action space. Then the training panel gains a third policy family beside "script" and "imitation": "outcome-trained". The person using Kepler can finally run one command and get the sentence that matters — *our imitation policy loses 22 points to the script; an outcome-trained agent closes 14 of them* — which is a finding about their task, not a leaderboard number.

**What Kepler cannot do, stated plainly.** PEAR trains on 8 trainer nodes plus 24 rollout nodes of H100/H200 (verified from the repo quickstart), and its checkpoints decode at 262 tokens/s on one RTX 5090 and 921 on a GB300. Kepler cannot train this on a 16 GB Intel MacBook and should not pretend otherwise. What Apache 2.0 does allow is the other half: Kepler can **serve** a PEAR checkpoint against its own SO-101 station and compare it to its own scripted controller on its own sealed scenes. That is a legitimate, shippable capability, and it is the only honest way Kepler gets a state-of-the-art agent into the app in 2026.

**Where.** Simulation layer (reward + pose env), training pipeline (third policy family), and the model gateway (a served checkpoint). It does not land in the claim writer — the claim format does not change because the policy did.

### 2. SimuGuard — the audit Kepler should have shipped first

**When the Simulator Fails, Not the Policy**, arXiv [2610.41857v2](https://arxiv.org/abs/2610.41857v2), Zhou et al. Code MIT, [github.com/simuguard/simuguard](https://github.com/simuguard/simuguard). (verified, both the paper and the licence file)

Ten VLA and world-action models, five benchmarks. It records state at every physics step and flags any object that starts moving at a contact faster than the robot's contact or gravity can account for, replays the episode bit for bit, and reruns it with one solver parameter changed. The root cause is specific and damning: a fixed threshold in PhysX collision detection reports an overlap of about **two centimetres** between a placed object and the thin wall of its container where the two are not touching; the solver removes the whole overlap in one step and ejects the object at several metres per second. The repo shows a RoboDojo tube leaving at 4.31 m/s. With a smaller threshold LingBot-VA succeeds in 98 of 100 new episodes instead of 89. **Across five models, the ranking in the repaired engine follows the ranking on a real robot.** It also finds objects that spawn inside their support and objects stuck to an open gripper.

This is the same species as Kepler's own overnight finding — the hand was modelled wrong and the number measured the model. Kepler already stores every episode and already has a provenance check that looks every number up in the tool result that produced it. What it lacks is the **physical** invariant.

**What Kepler builds.** Three checks in the evaluator, run on every sealed episode *before* it is allowed to count:

- **Eject check.** Any object whose speed rises faster than the robot's contact speed plus one gravity step allows, at the step it happens. Flag as solver-eject, with the step index.
- **Spawn check.** Any object whose initial overlap with its support exceeds a tolerance. Flag as spawn-in-support.
- **Gripper check.** Any object holding a fixed offset from an open gripper across N steps. Flag as gripper-artifact.

Then the failure grouping gains a fourth bucket that is explicitly **not the policy's fault**, and the headline rate prints twice: as-scored and artefact-removed. The claim writer gains one field, solver_artefacts, with the rule that fired and the step. **What it enables** is the single most valuable sentence Kepler can print and that no competitor prints: *your policy scored 5%, but 11 of those 200 episodes were the solver throwing the object out at the release step; the honest number is 8%*. That converts a failure rate into a diagnosis.

**What it costs.** Eject and spawn are arithmetic over a step log Kepler already writes; gripper is a comparison across steps. Kepler's simulator is deterministic and seeded, so the bit-for-bit replay is free — it is re-running the seed. That is roughly a day per check with a test each, and one evaluator change to carry a fourth bucket. The expensive optional half is the **repair loop** — changing one solver parameter and re-running 200 episodes — which doubles evaluation wall time; ship it behind a switch, not by default. Note the honest limit: Kepler's MuJoCo stack may not reproduce a PhysX threshold bug at all, and that is fine. The check earns its place because it catches *Kepler's* version of the same failure, which the overnight run already proved exists.

### 3. Test-state identity — Kepler's sealed card has a hole in it

**Verifying Test-State Identity in Paired Evaluation of Vision-Language-Action Models**, arXiv [2611.00896v1](https://arxiv.org/abs/2611.00896v1), Islam. (verified, with the emulated-controller caveat corrected above)

The argument: matching task, seed and episode index is treated as sufficient evidence that two policies faced identical conditions, and under vectorised reset and autoreset it is not, because different termination timing changes which initial state the next episode gets. Their demonstration is blunt — mixed-horizon sync runs produced episode-id waves of [20, 5, 22, 7] against [4, 5, 6, 7] for the same nominal episodes. A homogeneous control of 16 cells produced zero mismatches, which is what makes the finding credible rather than alarmist.

**Why this lands on Kepler directly.** Kepler's claim is that the script and the policy are evaluated on the same 200 sealed scenes, and the seal is a design card written before training. But if the demonstration run and the policy run are separate processes with their own episode loops, and success and failure terminate at different points, then episode index 47 in the policy run need not be the scene that episode index 47 of the script run saw. Kepler's sealed card seals the *task*, not the *initial state*.

**What Kepler builds.** A **scene fingerprint**: a hash over every body pose, joint angle and object placement at t=0, written per episode into the manifest. Then one invariant, enforced at claim time: the multiset of fingerprints from the policy run must equal the multiset from the demonstration run, or the claim is refused with the differing episode indices named. This is small — a hash function, a manifest field, an equality check, and a test that deliberately perturbs one initial state and asserts refusal. It is also the difference between a claim a stranger can check and one they have to trust, which is the whole product.

**Where.** Sealed-card writer, evaluator, manifest. **What it enables.** The claim stops saying "same 200 scenes" and starts saying "same 200 initial states, by hash, and here are the hashes."

### 4. Fewer layers — the Kaggle budget, rewritten

**Finetuning Vision-Language-Action Models Requires Fewer Layers Than You Think**, arXiv [2606.20246v2](https://arxiv.org/abs/2606.20246v2), Nguyen et al. (verified)

VLA policies trained on diverse physical trajectories show severe layer-wise redundancy. The method is **training-free**: a single forward pass with Centered Kernel Alignment identifies twin layers, which are then removed permanently, compressing depth by up to **50%** across both the vision-language backbone and the control head. Downstream fine-tuning is then 40–50% faster in training time and up to 30% faster at inference, while matching or exceeding the full model. Validated on LIBERO, RoboCasa and SimplerEnv plus ten real manipulation tasks across four embodiments. In the efficient-VLA literature it is filed as CLP, CKA-guided layer pruning.

**Code:** I found no official repository — the [awesome-efficient-vla](https://github.com/guanweifan/awesome-efficient-vla) entry links the PDF, not a repo. Treat it as a method to implement, not a dependency to install. (inferred: absence from that index and from a targeted search is strong but not proof.)

**What Kepler builds.** The paper does not make Kepler's model better; it makes Kepler's **budget** better, and the budget is the binding constraint. A fine-tune that needed two weeks of a 30-hour Kaggle quota needs one. Build a **compression pre-flight** in the training pipeline: one forward pass, capture per-layer activations, CKA against the mirror layer, drop the twins, hand the slim model to the fit. Then the panel reports the number that actually matters to the person — *this fit now needs 14 GPU-hours instead of 26* — before they spend the week. **Where:** training pipeline, before dataset upload, with the dropped-layer map stored in the manifest so the evaluation knows what it is evaluating.

### 5. Specola — success rate is not a specification

**SPECOLA: A Tool for Specification Driven Robot Evaluation**, arXiv [2610.35730v1](https://arxiv.org/abs/2610.35730v1), Mensah and Kress-Gazit. Code at [github.com/specola-eval/specola](https://github.com/specola-eval/specola), with adapters for nine simulators including LIBERO, RoboCasa, Isaac Lab and RoboDojo. (verified)

Success rate reports whether a rollout completed the task, and hides by what margin, how sensitive success is to goal parameters, what it violated on the way, and whether success persisted. Specola lets you write Signal Temporal Logic specifications over simulator signals and monitors them while the policy executes, through a Python API and a CLI.

**What Kepler builds.** Kepler's failure grouping is a set of buckets; a monitor is a **margin**. Add a specification field to the scene card — for "put the cup on the tray", something like *always, after release, the cup's support is the tray*, and *eventually the cup is within 2 cm of the tray centre* — and report margin alongside pass or fail. Then the claim can say what no success rate can: *41 of 44 successes were clean; 3 had the cup overhanging the tray edge by more than 2 cm at the end of the episode*. **Where:** evaluation layer, beside the success predicate; the scene parser must accept a specification or derive one from the task template. **What it enables:** the engineer learns which successes are fragile, which is the only thing that tells them whether to trust the number.

### 6. RoboColiseum — the number Kepler should reserve a field for now

**RoboColiseum: Co-evolution of Simulation, Evaluation, and Models**, arXiv [2611.27042v2](https://arxiv.org/abs/2611.27042v2). (verified)

A platform combining system identification, composable physics and rendering, and multidimensional benchmarking. The headline for Kepler is one statistic: across 22 paired real-simulation robot-task configurations, task scores correlate at a reported **Pearson 0.9686**. It also runs eight evaluation tracks and scores with a budget that combines task progress, resource use and completion.

**What Kepler builds.** Kepler has no real robot, so it cannot produce a correlation today — but it must reserve the field, because the field is the thing that makes a simulation number mean something. Add **sim_real_correlation** to the claim schema now, null until measured, with the sample size beside it. And take the budget idea literally: Kepler's claim currently carries a rate and an interval; it should also carry what the run cost in wall time and compute, because *27.5% at 40 minutes* and *27.5% at 6 hours* are different products. **Where:** claim schema and evaluator reporting. **What it enables:** the day a customer runs both, the claim already knows where to put the answer.

### 7. X2Real — somebody else wrote down Kepler's sealing principle

**X2Real: an eXtensive simulation benchmark for real-world generalist policies**, arXiv [2609.27449v2](https://arxiv.org/abs/2609.27449v2). (verified)

Built on Isaac Lab-Arena, it calibrates simulation visual and physical properties to real hardware and reports a **0.84 linear correlation** between simulated and real evaluation. Ten capability dimensions, 44 hierarchical long-horizon tasks, multi-axis domain randomisation, and — the sentence Kepler should quote — "strictly disjoint training-evaluation pipelines to mitigate benchmark exploitation". It ships a roughly 300-hour annotated simulation trajectory dataset and a physical-domain DSL.

**What Kepler builds.** Nothing new, and that is the point: X2Real independently arrives at Kepler's sealed card as a *fairness* requirement rather than a product feature. That is a citation for the thesis and a competitive warning — the sealing idea is now in the literature, so Kepler's defensible version is the one with a hash and a signature, not the one with a principle. The 0.84 figure also gives Kepler a published number to sit beside: if Kepler ever measures its own correlation, 0.84 is the bar.

### 8. RoboDojo — the real-robot path Kepler lacks already exists as a service

**RoboDojo: A Unified Sim-and-Real Benchmark**, arXiv [2607.04434v3](https://arxiv.org/abs/2607.04434v3). Code at [github.com/RoboDojo-Benchmark/RoboDojo](https://github.com/RoboDojo-Benchmark/RoboDojo). (verified)

42 simulation tasks and 18 real-world tasks across five dimensions, 30 policies integrated through XPolicyLab, and — the part that matters here — **RoboDojo-RealEval**: a reproducible real-world evaluation system with remote cloud access, standardised hardware, scene reset, an evaluation protocol and a deployment interface.

**What Kepler builds.** The brief says there is no real-robot path, and that is true of Kepler's own stack. It is not true of the field: a benchmark already exposes real robots over a network behind a deployment interface. Kepler should define **one robot-station interface** and target two consumers — a local SO-101 and a remote RealEval station. The interface is the same one PEAR's station uses (a policy server on one side, an agent loop driving an arm on the other), so building it once buys both. **Where:** a new transport boundary beside the simulation layer. **What it enables:** Kepler's first real-robot claim, without Kepler owning a robot.

### 9. SR-Platform — the shape Kepler's scene parser should have

**SR-Platform: An Agentic Pipeline for Natural Language-Driven Robot Simulation Environment Synthesis**, arXiv [2605.14700v1](https://arxiv.org/abs/2605.14700v1). (verified)

A production-deployed system that turns free-form English into executable, physically valid MuJoCo scenes in four stages: an LLM orchestrator producing a structured scene plan, an asset forge that retrieves or generates geometry, a **layout architect that assigns poses and verifies constraints**, and a bridge that assembles MJCF and merges the robot. Measured over 30 days of telemetry: five-object scenes at a median of about 50 seconds, 30–40 seconds when cached, and an 11.3% first-attempt retry rate with automatic recovery.

**What Kepler builds.** This is Kepler's scene parser, with numbers attached, and the lesson is not "add an LLM" — Kepler's parser is right to be a table. The lesson is the **stage boundary**. SR-Platform verifies constraints *before* assembly, so a bad request fails at the layout stage with a reason. Kepler refuses physically impossible requests already, but a refusal that names its stage is a different product from one that says no: *rejected at layout — the cup is 14 cm wide and this gripper opens 8 cm* is instructive, and it points at the asset that has to change. Split the parser into plan, asset, layout-verify, assemble, and return the failing stage. **Where:** the scene parser and the refusal path.

### 10. The benchmark-construction survey — the citation for the whole thesis

**Intelligent Automation for Embodied Benchmark Construction**, arXiv [2606.12207v1](https://arxiv.org/abs/2606.12207v1), Lai et al. (verified)

A survey through a five-stage construction pipeline, and its conclusion is the one your brief flagged: automation does not simply reduce benchmark cost, it **shifts cost toward validation, auditability, version control and long-term governance**. Progress will depend on pipelines that are diagnosable, auditable and refreshable.

**What Kepler builds.** Not a feature — a **number**. Kepler's economic claim is that it removes scene-authoring work. This paper says the work does not vanish, it moves into audit. So Kepler should measure and display its own shift: *this run saved about six hours of scene authoring and added twenty minutes of audit*. That is a marketing claim an engineer can check in the app, which is worth more than an adjective.

### 11. SMM-AC — the right answer to a question Kepler has not asked yet

**Regularised RL improves sim-to-real transfer**, arXiv [2610.32855v1](https://arxiv.org/abs/2610.32855v1), Vucetic et al. (verified)

Regularised RL has provable robustness guarantees that should ease transfer, yet weakly regularised PPO remains the default and the practical benefit is poorly characterised. They derive Soft MellowMax Actor-Critic, competitive with SAC on MuJoCo continuous control, and on real robots it achieves higher return with greater robustness to perturbations in observations, environment and dynamics. Under submission.

**What Kepler builds: a warning, and I will not inflate it.** Kepler has no RL loop and no real robot, so this paper changes nothing today. What it does is forbid a specific future mistake: when Kepler adds the outcome-training path from paper 1, **PPO must not be the default**, because the one paper that measured the alternatives on real hardware found PPO the weaker choice for transfer. Record it as a design note against that step and stop there. This is the least valuable paper in the set for Kepler right now, and saying so is more useful than inventing a use.

### 12. Bifrost's platform comparison — who Kepler is actually standing next to

**Robot Policy Evaluation Platforms Compared (2026)**, [bifrost.ai](https://www.bifrost.ai/blog/robot-policy-evaluation-platforms-compared/). (verified — read the table and each linked project)

The current landscape, with licences: Isaac Lab-Arena (Apache 2.0, alpha at v0.3, needs an RTX GPU because Isaac Sim will not run on A100/H100), lerobot-eval (Apache 2.0; LIBERO, Meta-World, RoboCasa365, Isaac Lab-Arena via EnvHub, and **95% Wilson intervals**), RoboLab (120 DROID tasks, tracks failure events), SimplerEnv, XPolicyLab with RoboDojo, RLinf, RoboArena (real robots across seven institutions, MIT code), AutoEval, and Bifrost's own **Manifold** — hosted, closed, waitlist, per-subgoal rubric scoring with agent-clustered failure ranking.

**What this changes, and it is uncomfortable.** Kepler's "rate with a confidence interval" is **not** differentiation: lerobot-eval already reports 95% Wilson intervals, in Apache 2.0, for free. What none of the open tools do is the three things this section has been arguing for — artefact audit, provable test-state identity, and a claim anyone can check offline. What Manifold does is failure ranking, hosted. So Kepler's position is narrow and real: *open evaluation plus the audit*, where the competitors are open-without-audit and audited-without-openness.

## What this does to the map

Naming these by function rather than by the spec's numbering, because I would rather be unambiguous than guess a number:

| Layer function | Change | Source |
|---|---|---|
| Simulation core | Reward adapter, pose-action environment | PEAR |
| Evaluator | Eject, spawn and gripper checks; fourth failure bucket; two headline rates | SimuGuard |
| Sealed-card writer | Per-episode scene fingerprint and the equality invariant | Test-state identity |
| Evaluator | Specification monitors and success margins | Specola |
| Bootstrapper and scene parser | Four named stages, refusals that name the failing stage | SR-Platform |
| Training pipeline | CKA compression pre-flight with a predicted GPU-hour budget | Fewer layers |
| Training pipeline | Outcome-training as a third policy family | PEAR |
| Claim writer | solver_artefacts, scene_fingerprints, spec_margins, sim_real_correlation, cost | SimuGuard, identity, Specola, RoboColiseum |
| Transport boundary | One robot-station interface, local and remote | RoboDojo, PEAR |

---

---

# Section 3 — What makes a Figure AI or 1X engineer call this S-tier

## 3.1 The most painful part of the week is producing a number they trust

Not training. Training is a queue and a GPU. The pain is the evidence loop: dataset, policy, evaluation, claim, and the hand-stitching between them every single time.

Figure is hiring for the seam. Its AI Training Infrastructure Engineer posting asks for someone to own the training and deployment backbone, scale the infrastructure behind whole-body control policies (simulation, data pipelines, orchestration, visualisations), keep cluster utilisation high and downtime low to unblock the team, and build tooling to take policies from training to validation to deployment on hardware (**verified**, [job 4674754006](https://job-boards.greenhouse.io/figureai/jobs/4674754006)). A senior headcount whose deliverables are orchestration and the handoff is a company saying the seam is a full-time job. The RL posting is the other half: close the most important sim-to-real gaps, and define, test and evaluate performance metrics for learned policies (**verified**, [job 4671442006](https://job-boards.greenhouse.io/figureai/jobs/4671442006)).

The Atlas names the same seams. Tier-1 bottleneck two: something has to put the scene back before the next attempt, and in most labs that something is a person, which caps daily data production. Bottleneck three: no shared standard for what a robot can do, so labs evaluate in-house and publish the runs that work (**verified**, atlas).

RoboArena exists because of the third: existing benchmarking relies on heavy standardisation — fixed tasks, fixed environments, centralised challenges — and does not scale to generalist policies (**verified**, [arXiv:2506.18123](https://arxiv.org/abs/2506.18123)). The community's answer was sixty-odd authors, seven institutions, double-blind pairwise comparisons and 600+ episodes: a heroic manual process, arrived at by people with no better option.

So the answer to the first question is the comparison decision: the moment two checkpoints exist and someone has to say which is better, in a way that survives a colleague who did not run it.

**Kepler builds:** the evaluation station already produces a rate, an interval and a failure grouping. What is missing is that it does not yet produce the thing engineers actually need — a paired answer against a named baseline on the same sealed scenes, with the difference and its interval. That is the paragraph that closes 3.5.

## 3.2 The moment in the week: the checkpoint that comes back and nobody can compare it

Concretely, it is Tuesday afternoon. A fit finishes. There is a checkpoint directory, a training curve, and numbers nobody outside the run can interpret. Someone renders a video. The video looks better, or worse in a way that might be the camera, and the decision gets made on the video.

The tell is in the tooling. W&B gives a runs table and sweeps (**verified**, [docs](https://docs.coreweave.com/products/wandb)) and is genuinely good at training comparison. It cannot tell you that checkpoint B succeeds 11 points more often on scenes it has never seen, with an interval that excludes zero — nothing holds the scenes, the policy, the run and the claim in one object.

The second unmeasured cost is the reset: a line of code in simulation, a person walking to the table on hardware. **Kepler builds:** a cost and throughput line in every run record — episodes per minute, wall-clock minutes, resets, and for a hardware run, resets performed by a human — sitting in the header beside the rate. That turns is this policy better into is this policy better per hour, which is the question a staff engineer is actually asked.

## 3.3 The first-use moment that gets texted to a colleague

It is not the video and it is not the rate. It is the moment the claim checks out on someone else's machine, without Kepler, without a login, without a GPU.

Kepler's sealed design card and signed claim already imply this, but only if it is one command a sceptic can run on a laptop with nothing but Python: verify the signature, recompute the interval from the recorded per-episode outcomes, and print the distribution against the sealed card's hash. A hash that does not match the one committed before training fails loudly and names the field that changed.

For calibration, Robocurve's own harness is the closest existing thing: Inspect Robots, MIT, immutable schema-versioned logs with resolved config and git revision, re-readable across releases and re-scorable offline (**verified**, [repo](https://github.com/robocurve/inspect-robots)). It is well built and the right honesty benchmark. Its logs are auditable; they are not signed public claims, and its README frames it as an evaluation harness rather than a product that hands a person a citable result. That is Kepler's opening.

Engineers here are not short of dashboards. They are short of artifacts a reviewer, a safety officer or a customer will accept, and a claim that verifies offline is that artifact. **Kepler builds:** a verify subcommand in the claim writer, shipped in the bundle, taking nothing but the bundle and the public key and printing PASS or the field that disagrees.

## 3.4 What makes them never go back

Two things, and neither is a feature in the ordinary sense.

**The record becomes their lab notebook.** Once evaluation history lives in signed bundles with sealed cards, leaving means losing the audit trail — the ability to answer what did we claim in March, on which scenes, and does it still hold. That is a switching cost that compounds per run, and the only durable moat for a tool that owns neither the robot, the model, nor the data.

**The tool is honest about the thing that embarrasses them.** The brief's own hard truth is the build's strongest asset: a scripted IK controller at 27.5% beats the trained policy at 5% and 0%. Every lab has this result and almost none can show it, because their evaluation was never built to compare a script against a learner. A default report carrying the scripted baseline, the learned policy and the delta with an interval tells engineers something true on first use, which is what gets a tool opened Monday and defended Friday.

**Kepler builds:** the scripted controller is promoted from a data-generation detail to a first-class baseline policy in the evaluation station, reported in every run whether the user asks or not. Cost: one more policy adapter and one more column. Effect: the product's first report is a finding, not a metric.

## 3.5 The exact capability Kepler does not have

Four, in order of value per unit of work.

**(a) Paired evaluation against a named baseline, with a difference and an interval.** Not two rates side by side: a paired comparison on identical sealed scenes, reporting the difference in success, a bootstrap interval over scene-level pairs, and the count of scenes where they disagree. Unpaired, a 3-point gap between two 200-scene runs is noise and the room knows it. RoboArena bets its architecture on pairwise comparison being the only scalable honest signal (**verified**); Kepler gets it free inside one sealed set, because it generates the scenes.

**(b) First-divergence triage.** Failure grouping says what failed, never when. For each failed episode, align the executed trajectory against the scripted demonstration for the same scene and report the first control step where joint error exceeds a stated tolerance, with the frame at that step. That turns 13 grasping failures into 11 of them diverge at step 84, when the gripper closes 12 mm left of centre. Small code on data Kepler already has, and the difference between a report read once and one opened every run.

**(c) A dataset admission gate that can refuse.** Before training, check for duplicated scenes, camera-to-proprioception timestamp skew, action/observation misalignment, and scenes that violate the design card. Fail the dataset, not the model. This is Kepler's version of the Atlas's labelling problem, the slowest and most judgement-heavy step (**verified**), and its advantage is that generated scenes make the gate exact rather than heuristic.

**(d) A machine-truth header.** Measured throughput, memory high-water, and the projected time for the remaining episodes, recomputed as the run proceeds. On a 16 GB laptop somebody is also using, the honest number is a feature, and it is the antidote to the fake progress bar covered in 5.2.

---

---

# Section 4 — Deployment: the layer that makes it an IDE and not a trainer

## 4.1 What deployment actually looks like at these companies

There is no industry-standard deployment stack. There is a small number of vendor control planes, and a policy gets to the motors by somebody writing a loop against one of them.

**Franka.** The Franka Control Interface is a 1 kHz bidirectional Ethernet link with five control modes (torque, joint position, joint velocity, Cartesian pose, Cartesian velocity) and simultaneous 1 kHz measurement of joint state, link-side torque, estimated external torques and contact (**verified**, [FCI](https://frankarobotics.github.io/docs/overview.html)); while it runs, the arm is exclusively yours. Franka now ships Python bindings, and franky wraps them into a library that replans with Ruckig and can be preempted mid-motion (**verified**, [franky](https://github.com/TimSchneider42/franky)).

**Universal Robots.** RTDE, with ur_rtde providing C++ and Python over the same interface, direct torque control from PolyScope 5.26, and real-time priority on a real-time kernel (**verified**, [ur-rtde](https://pypi.org/project/ur-rtde/)). MIT licensed.

**Kinova.** Kortex API over gRPC with protobuf, BSD-3-Clause (**verified**, [Kinova Kortex examples and docs](https://github.com/Kinovarobotics/Kinova-kortex2_Gen3_G3L)).

**Unitree.** SDK2 over CycloneDDS, BSD-3-Clause, low-level joint control for Go2/B2/H1 and G1 (**verified**, [unitree_sdk2](https://github.com/unitreerobotics/unitree_sdk2), [unitree_ros2](https://github.com/unitreerobotics/unitree_ros2)).

**The cheap end.** Feetech STS3215 serial-bus servos on a USB half-duplex TTL bus, driven by LeRobot: set motor ids and baud, calibrate each arm, record, then run a policy server and a robot client (**verified**, [SO-101 docs](https://huggingface.co/docs/lerobot/so101), [async inference](https://huggingface.co/docs/lerobot/main/async)). Observations up, action chunks down, overlapping chunks blended on the client, a chunk-size threshold deciding when to ask for fresh inference, with a local real-time-chunking mode doing the same in a background thread (**verified**).

**The operations layer.** Nobody in this list covers the fleet. That is Formant (telemetry history, events, incidents, operator intervention requests, remote commands — **verified**, [how it works](https://www.formant.ai/how-it-works), [incident management](https://docs.formant.io/docs/incident-management)), InOrbit (observability, incident capture and review, remote actions — **verified**, [product](https://www.inorbit.ai/product)), and Viam (OTA model deployment with canary rollouts and rollback — **verified**, [fleet management](https://www.viam.com/platform/fleet-management)). These are the Deploy stage the Atlas counts at 18 companies.

The shape of it: policy to a process on a Linux host, to a vendor SDK, to joints, plus a separate SaaS for what happens after. The seam between policy and joints is where the human is.

## 4.2 The minimum connector that covers the most users

The question is wrongly posed as which bus. Coverage is not a bus question, it is a contract question, and the answer is two adapters behind one loop.

The contract Kepler should implement, and nothing beyond it: a joint-space loop at a declared rate, reading (t, q, qd, tau_measured, estop_state), writing (q_target or tau_target, enable), with a monotonic timestamp per sample, a deadline per cycle, and a watchdog that stops the arm when the writer goes quiet.

That contract is the intersection of everything above: five modes at 1 kHz on Franka, RTDE registers on UR, a gRPC action on Kinova, a DDS topic pair on Unitree, six position registers on an SO-101. A policy that needs more than joint targets and joint state is a research topic, not a deployment.

**Adapter one: the serial-bus path (Feetech, Dynamixel).** The adapter that turns a $130 arm into a user, and LeRobot has made it broad — SO-100/101, Koch v1.1, ALOHA, the HopeJR arm, LeKiwi, Stretch-3, Reachy 2, at roughly 225 EUR for an SO-101, 670 for Koch, 21k for ALOHA (**verified**, [LeRobot paper](https://arxiv.org/html/2602.22818v1)). Its table is the best coverage evidence available: Panda 1.88M downloads and 588 datasets, xArm 1.11M and 74, WidowX 832k and 100, KUKA 663k and 3, SO-101 320k and 3,965, SO-100 279k and 5,161 (**verified**). Industrial arms dominate downloads, cheap arms dominate datasets, and dataset count is the better proxy for weekly use.

**Adapter two: ROS 2 with ros2_control.** The adapter for the arms and humanoids where the money is: a hardware-component lifecycle, a controller manager, and the two parts that matter for deployment rather than demo — command limit enforcement and automatic controller deactivation when the hardware self-deactivates (**verified**, [controller_manager](https://control.ros.org/rolling/doc/ros2_control/controller_manager/doc/userdoc.html)). Unitree ships a ROS 2 bridge (**verified**); Franka, UR and Kinova have ros2_control interfaces (**inferred**: standard and widely used, but I read the contract, not each vendor package).

**What I would not build:** a CAN/CANopen stack, a MAVLink stack, or an EtherCAT master. Each is a different product with a different buyer, and none of them gets a Kepler user from a checkpoint to a working arm inside an afternoon (**opinion** — the reasoning is that all three sit under industrial integrators rather than under robot-learning teams, and nothing in the brief's user list is an integrator).

**Kepler builds:** a deploy runner — a headless binary taking a bundle, an adapter name and a rate — with two adapters (lerobot-serial, ros2-control) and a dry-run mode that replays the same loop against MuJoCo with injected latency. It lives outside the Electron app, because macOS is Tier 3 for ROS 2. What it makes possible: a user with a $250 arm goes from a verified checkpoint to a policy on hardware in one command, the day they trained it.

## 4.3 Open-source deployment tooling: licence, maturity, and the holes

| Tool | Licence | What it handles | What it does not |
|---|---|---|---|
| ros2_control | Apache-2.0 (**inferred**: ROS core convention; docs state none) | Hardware lifecycle, controllers, command limits, real-time loop | Policy loading, evaluation, artefact identity, rollback |
| LeRobot | Apache-2.0 (**inferred** from the repository) | Arms, datasets, training, policy server and robot client, chunking | Claims, sealed evaluation, fleet, safety envelope |
| ur_rtde | MIT (**verified**, PyPI) | UR RTDE in C++ and Python, direct torque | Nothing above the joint loop |
| franky | MIT from 2.0 (**verified**) | Non-real-time-friendly Franka control, Ruckig replanning, 50 ms torque watchdog | Safety-rated functions |
| libfranka | Apache-2.0 (**verified** via franky's licence note) | 1 kHz FCI | Anything above FCI |
| Kinova Kortex | BSD-3 (**verified**) | Gen3 and G3L control | Anything above the API |
| unitree_sdk2 | BSD-3 (**verified**) | Go2/B2/H1/G1 DDS control | Anything above the topic contract |
| MCAP | MIT in the repository, Apache-2.0 in Foxglove's blog (**verified both, and they disagree**) | Recording format, serialization-agnostic | Query, review, visualization |
| Rerun | MIT / Apache-2.0 dual (**verified**, [about](https://rerun.io/docs/reference/about)) | Multimodal time-synced logging, viewer, SQL and dataframe over the same data | Policy execution, safety |
| Foxglove Studio | MPL-2.0, frozen at 1.87.0 in February 2024; current product proprietary (**verified**, [two years on](https://foxglove.dev/blog/foxglove-vs-foxglove-studio-two-years-on)) | Visualization, panels, layouts | Ongoing open development |

**No open tool carries identity from training to hardware.** A checkpoint has a hash, a dataset has a hash, and a calibration has three numbers and a JSON file somebody edits by hand at 11pm. Nothing open-source refuses to run a policy whose calibration differs from the one it was validated against. Kepler's artefact manifest already verifies; extending it to hardware — calibration hash, firmware, adapter, rate — turns silent mismatch into a loud refusal.

**No open tool does a rehearsal.** The deployment failures in these postings are all mismatches between what sim assumed and what the bus does: latency, dropout, a saturating servo, a 30 Hz camera feeding a 60 Hz controller. Replaying the deployment loop against the simulator with injected latency is cheap and catches the class of bug otherwise caught by an arm hitting a table.

**Kepler builds:** the dry-run mode as a required step before a real deploy, with its result recorded in the deployment bundle, and the calibration-hash refusal. What it makes possible: the first hardware attempt is the second attempt at the loop, not the first.

## 4.4 The minimum viable hardware story

**The rig.** One SO-101 follower, six STS3215 servos, a serial bus driver board, a 5 V supply, clamps: $121.94 in parts, $249.90-$299 as a kit (**verified**, [BOM](https://robotusecases.com/guides/so-101-parts-list-cost), [Seeed](https://www.seeedstudio.com/SO-101-Imitation-Learning-Kit.html)). One USB camera, and a Linux host — the cheapest mini-PC that runs Ubuntu 26.04 at Tier 1, or a container on this laptop for rehearsal only.

Why this rig and not a UR3e: it is the only arm where the hardware costs less than the engineer's afternoon, and it already has a MuJoCo twin (**verified**, [space](https://huggingface.co/lerobot/collections)). A Franka is better in every technical respect and worse in every product respect, because the validation Kepler needs is many attempts and attempts on a $30k arm are rationed (**opinion** — and it is why ALOHA at ~21k never became the default dataset source while SO-100/101 at ~225 EUR has more than 9,000 datasets).

**The acceptance test.** Same policy artifact, two rigs: 20 sealed scenes in MuJoCo, 20 attempts on the arm with the same scenes physically reset, both rates reported with a paired interval on the difference. The deliverable is not it works on hardware; it is a measured sim-to-real gap for one policy family, produced by the tool, in a form that can be signed — the artifact nobody else has, because they either lack hardware or lack a sealed set.

## 4.5 Telemetry, safety limits and rollback

**Cost per attempt in context:** Robocurve charges the frontier $9.46 an attempt for Codex (**verified**); a hardware attempt here costs a few minutes of a person and a reset. A tool that reports both lets a lab decide, with numbers, whether its budget buys attempts or agents.

**Watchdogs are a solved pattern the vendors already implement.** franky's direct torque control takes a watchdog defaulting to 50 ms and raises a timeout exception when no new torque arrives (**verified**, [releases](https://github.com/timschneider42/franky/releases)); ros2_control can enforce command limits and deactivate controllers when hardware self-deactivates (**verified**). Kepler's runner should do it at its own layer rather than trusting the adapter: a cycle without a fresh command parks the arm, and the parameter is visible in the UI, not buried in a config file.

**Safety standards have moved.** ISO 10218-1:2025 (the robot) and ISO 10218-2:2025 (the application and cell) were published on 5 February 2025, and part 2 absorbed most of ISO/TS 15066: collaborative methods in clause 5.14, speed-and-separation formulas in annex L, biomechanical limits in annex M, force and pressure measurement in annex N (**verified**, [ISO](https://www.iso.org/standard/73933.html), [timeline](https://www.spilma.com/en/guides/industrial-robotics-iso-10218-15066)). The line that matters for framing: ISO 10218-2:2025 treats collaboration as a property of the application, not of the robot (**verified**). A policy that is safe in one cell is not a safe policy.

So **Kepler cannot certify safety and should never imply it can.** What it can carry is the input to a risk assessment — per-episode force estimates, peak velocities, the reach envelope it actually ran in, the scenes that came closest to contact. A dossier, not a certificate, and the distinction has to be legible or a compliance reviewer rejects the product on sight.

**Rollback, done well, looks like Vercel:** an identity, a log, an instant revert to a known-good deployment, and a bisect between a good and a bad one (**verified**, [instant rollback](https://vercel.com/docs/instant-rollback), [runbook](https://vercel.com/docs/deployments/rollback-production-deployment)). Viam's canary rollout plus rollback is the fleet version (**verified**). Nobody does this for robot policies.

**Kepler builds:** a deployment record per run — policy hash, dataset hash, sealed-card hash, adapter, rate, calibration hash, firmware — a live channel while it runs, and a rollback whose target is the scripted controller, the safest thing in the building and something Kepler already has. It lives in the deploy runner and surfaces as a deployments list per project. A policy on hardware on Friday, a known state back in ten seconds on Saturday.

- **No arm.** Rehearse against MuJoCo with injected latency and dropout, recording the same telemetry schema. With an arm, one flag changes and the claim's rigour level moves to hardware deployment.
- **No 1 kHz loop on a Mac.** Put the runner on a Linux host from day one, even a container; the seam is where the bugs live.
- **No safety-rated anything.** Publish the dossier, refuse the certificate. With hardware, the rig gets an E-stop and the dossier becomes the input to a real risk assessment.
- **No fleet.** Report per run; Formant, InOrbit and Viam already own fleets (**verified**). Integrate by exporting MCAP and a JSON record rather than competing.

---

# Section 5 — UI/UX: what S-tier looks like

## 5.1 What the best developer tools actually do

Four mechanisms, each with the specific thing that makes it work, and each with a Kepler translation.

**Linear: design speed, not render speed.** Linear's shell is inlined into the HTML so it paints before any data arrives, restoring sidebar width, theme and background from local storage before first paint, and the command palette is always one keystroke from any action (**verified**, [breakdown](https://performance.dev/how-is-linear-so-fast-a-technical-breakdown)). The lesson is not be fast; it is that every action has a one-keystroke path and the chrome is real before the content is.

**Cursor: the diff is the review surface.** Changes land in a diff where you accept or reject individual parts, and checkpoints restore files without touching the conversation, so a drifted task is abandoned rather than argued with (**verified**, [agent docs](https://cursor.com/docs/agent/overview)). A practitioner's version: the assistant's summary is a map to the work, not evidence that the work is safe (**verified as a quote, opinion as doctrine** — [review](https://omidsaffari.com/blog/cursor-review)). It transfers directly here: Kepler's dataset, policy and claim should each be reviewed as a diff against the previous one.

**Vercel and W&B: identity, log, revert, and a comparison table.** Every change gets a preview deployment, build logs, an instant rollback and a bisect between a good and a bad deploy (**verified**, [previews](https://vercel.com/academy/svelte-on-vercel/preview-deployments), rollback links above) — note what is absent: no KPI dashboards, no health scores, just identity, log, revert. W&B's contribution is that the unit of its UI is a run, not a metric, with sweeps and artifacts over the top (**verified**, [docs](https://docs.coreweave.com/products/wandb)). Kepler's unit should be the run.

From inside robotics, two more. Rerun puts multi-rate multimodal data in one time-synced, scrubbable view, queryable with SQL over the same columnar store it renders (**verified**, [repo](https://github.com/rerun-io/rerun)). And 1X's teleoperation requisition asks for visualising the robot's state and environment beyond basic video streaming, such as overlays and sensing feedback (**verified**, [1X role](https://builtin.com/job/software-engineer-teleoperation/9043781)). Robotics engineers do not want video; they want state, with video as one channel beside it.

## 5.2 What they need on screen while a job runs, when it fails, and when they judge

**While it runs:** rate and remaining time computed from measured throughput, the current episode's trajectory live, the resource line (CPU, memory high-water, GPU), and nothing else. No fake progress bar — an engineer who catches the tool lying about elapsed time will not believe it about success rates (**opinion**).

**When it fails:** the failing scene's seed, the first-divergence step from 3.5(b), the frame at that step, and a copyable command that reproduces that one episode. Group the failures, with each group's distinguishing feature in the heading rather than behind a click.

**When judging:** the sealed set's identity and hash, the rate with the interval, the paired delta against the scripted baseline, and the claim diff against the last accepted claim. The whole panel should fit on one screen, because the decision is made in one glance and defended with one scroll.

## 5.3 The ideal first sixty seconds

The storyboard, concretely, with what the person types and what they feel.

**0:00 to 0:10.** A single focused input, with examples rotating underneath in a muted line. He types: put the cup on the tray. The parse appears beneath it as structured text — object, target, gripper, approach axis, tolerance — so the first thing he learns is that the tool understood the sentence rather than matched a template.

**0:20 to 0:45.** Generation, with three episodes rendered live in a strip, a throughput number, and the estimate re-computed from the first ten. He can stop it, see the arm time-synced with the joint traces, and scrub it — the moment the tool stops feeling like a web form.

**0:10 to 0:20.** The preflight: this machine can generate 200 demonstrations in about N minutes (measured, not guessed), the design card will be sealed at a hash shown in the corner, and the scenes are generated but not scored until the seal is written. If the request is physically impossible — a cup wider than the gripper — this is where it refuses, with the number that made it impossible. The refusal is a feature demonstration: it proves the tool models the world.

**0:45 to 1:00.** The card seals, the hash is committed and shown next to the manifest, and the run begins with a header that says what it will cost in minutes before it spends them. The feeling to engineer for is not delight. It is: it told me the truth about my own machine, and it locked the exam before it looked at the answers.

## 5.4 Five patterns that make it a professional tool

**1. A command palette that is the primary navigation.** Every action reachable by typing; every action also a named CLI command with the same name, so what a user does in the UI is what they can put in a script (Linear's pattern, applied to runs and stations). This is also how an IDE becomes scriptable without shipping two products.

**2. The diff as the universal review surface.** Dataset diff (scenes added, seeds changed, camera dropped), policy diff (config, dataset hash, checkpoint identity), claim diff (fields changed, interval moved, verdict changed). Accept or reject per field. Nothing generated is accepted by default.

**3. Run identity, log, revert.** A run and deployment list per project with an ID, a status, a log, and a one-command revert to the prior accepted artefact. The scripted controller is the safe target. This is Vercel's product philosophy reduced to three nouns.

**4. Measured throughput and cost in the header, always.** Episodes per minute, minutes remaining, memory high-water, and for hardware runs the resets performed by a person.

**5. Every number in a report is a link to the tool result that produced it.** Kepler's provenance check already does the hard part by refusing unsupported numbers. Surfacing it — click the rate, see the 200 per-episode outcomes; click the interval, see the bootstrap; look for a p-value and find nothing, because Kepler does not print one — makes trust visible rather than claimed. The audit strip is the surface whose whole job is: show me why I should believe this.

---

## The one thing to build next, if only one thing gets built

Add the scripted baseline to every evaluation and report the paired delta with an interval (3.5a). One policy adapter and one column convert the product's first output into a finding, make claims comparable across runs, and are the only item here a Figure staff engineer would notice in ten minutes.

---

# Section 6 — The Kyros Labs model

## 6.1 What the model actually is

Not a VLA. The reasoning is short. A VLA is what everyone ships and what Kepler cannot train — the smallest serious one needs 22.5 GB just for LoRA (verified for pi-0.5 in the openpi README, read through [this comparison](https://presenc.ai/research/best-open-weight-robotics-vla-models-2026)), and Kepler's compute is a 30-hour T4 week. More importantly, a better policy does not make Kepler's sentence stronger; it makes Kepler a worse-funded copy of Physical Intelligence.

Kepler's moat has to be a model trained on data **only Kepler produces**. Three candidates, ranked by how much of that data each needs:

**First, a failure-attribution model.** Input: a compact episode summary — step states, contact events, gripper state, the sealed success flag, the scene card. Output: a cause from a fixed taxonomy, with a step index and the evidence. The ground truth is free and only Kepler has it: run the script and the policy on the same sealed scene; when the script succeeds and the policy fails at step k, the label is policy-at-k; when one of the SimuGuard-style checks fires, the label is solver-at-k. Nobody else can assemble that dataset, because nobody else runs both a known-good script and a policy against the same fingerprint-verified initial state. A 4B model learns this. It upgrades the failure grouping from buckets to a named cause with a step.

**Second, a scene compiler.** Sentence to scene JSON plus a refusal reason. The training data is also free: Kepler's object vocabulary is a finite table, so it can enumerate the grammatical and the impossible combinations and generate millions of (sentence, scene, refusal) triples without a human. A 2B to 4B model beats a general LLM on this narrow grammar because it never has to know anything else, and it runs offline.

**Third, a robotics code model** for propose-a-diff. This is the one I would not build first. Every IDE has one, the base is a commodity Qwen3.5, and it does not use a single byte of data that is uniquely Kepler's.

**The sentence a general model cannot say** is therefore not about control. It is: *Kepler can tell you which of your 200 failures were your policy's fault, and prove it.* A general LLM can write plausible failure prose. It cannot know which step the object left the gripper, because it was not there. Kepler was.

## 6.2 Base candidates, with the licences read rather than assumed

Every row below was checked on the model card or licence file, not inferred from reputation.

| Model | Params | Weights licence | Inference floor | Note |
|---|---|---|---|---|
| Qwen3.8-27B | 27B dense VLM | **Apache 2.0** (LICENSE file) | ~16 GB at 4-bit | PEAR's base; 262K context native, 1M with YaRN |
| Qwen3.8-2.4T-A95B | 2.4T / 95B active | qwen3.8-max licence | very large | **not** Apache; revenue conditions |
| Qwen3.8-Flash-Next | 125B / 6B active | qwen-community-1.0 | large | **not** Apache |
| Qwen3.5-9B / 4B / 2B / 0.8B | 9 / 4 / 2 / 0.8B | Apache 2.0 | 16 GB fits 4B and below | the only small Qwen option |
| SmolVLA | 450M | Apache 2.0 (code); **base card carries no licence field** | consumer GPU or CPU | weights unstated — a real shipping risk |
| OpenVLA-OFT | 7.5B | MIT (code), **Llama 2 Community Licence (weights)** | ~16 GB | 700M-MAU clause; 27–80 GB to fine-tune |
| pi-0.5 (openpi) | ~3.6B | Apache 2.0 repo; **LeRobot port card reads license: gemma** | >8 GB | unresolved conflict — read both |
| GR00T N1.7 | — | NVIDIA Open Model Licence | 16 GB+ | commercial use allowed |
| Octo | — | MIT | modest | |
| MolmoAct 2 | — | Apache 2.0 | — | |

Two traps worth naming. **SmolVLA's weights have no licence field on the base card** — the code is Apache 2.0 and the weights are unstated, which for a paid closed-source product is not good enough to ship on. **pi-0.5's licence disagrees with itself**: openpi's repository says Apache 2.0 and the LeRobot model card for pi05_base reads license: gemma. If Kyros ever ships a pi-0.5 derivative, that conflict is a lawyer's question, not an engineer's.

**The recommendation.** For the attribution model, Qwen3.5-4B, Apache 2.0, because it is small enough to run locally and permissive enough to ship. For anything vision-language, Qwen3.8-27B is the only Apache 2.0 option at that capability and it is not a laptop model. Do not build on OpenVLA-OFT weights or SmolVLA weights without resolving those two licence questions first.

## 6.3 The 16 GB Intel MacBook Pro: the honest ceiling

Start from the physics, because it settles the argument. Generating a token reads the model file once, so tokens per second is approximately achieved memory bandwidth divided by file size. A 2026 Intel MacBook Pro with 16 GB has dual-channel memory at roughly 40 GB/s nominal, and experience puts achievable at about 30 GB/s. The arithmetic below uses 30. (inferred from the bandwidth rule; not measured on this machine — I did not run a benchmark, because the machine is in use.)

| Model at Q4 | File size | Bandwidth ceiling | Realistic | Verdict |
|---|---|---|---|---|
| Qwen3.8-27B | ~16 GB | does not fit | — | **impossible** on 16 GB total |
| Qwen3.5-9B | ~5.5 GB | ~5.5 tok/s | 4–6 | usable for batch, not interactive |
| Qwen3.5-4B | ~2.6 GB | ~11.5 tok/s | **8–11** | the sweet spot |
| Qwen3.5-2B | ~1.4 GB | ~21 tok/s | 14–20 | good for strict grammars |
| Qwen3.5-0.8B | ~0.6 GB | ~50 tok/s | 30–40 | routing and classification |

Three cross-checks, all labelled because only one is measured. Published estimates put Qwen3 8B at Q4_K_M, 5.2 GB, at **8–15 tok/s on a 16 GB machine** ([promptquorum](https://www.promptquorum.com/local-llms/best-cpu-only-llm), explicitly an estimate). A separate guide says an Intel i9 with 16 GB should expect **single-digit tok/s**, against roughly ten times that on Apple silicon ([modelfit](https://modelfit.io/blog/qwen-35-medium-series/), also an estimate). One measured data point exists: Qwen3.8-27B in llama.cpp CPU mode at **3.1 tok/s** — but on a machine that could hold 16 GB of weights, which a 16 GB laptop cannot. (verified as a report, not as a benchmark I ran.)

So what is genuinely impressive at 4B on this machine? **Not a robot controller, and not a trace analyser.** Two honest calculations. A trace of 60 steps serialised for the model is roughly 4K tokens, and CPU prefill is compute-bound at maybe 30–60 tokens/s, so that is 70 to 130 seconds before the first output token — too slow to feel like a feature. A scene compile at 200 output tokens and 10 tok/s is 20 seconds, which is barely tolerable.

The ceiling is therefore narrower than the brief hopes and still worth having: **a 4B model that converts an already-computed numeric feature vector into a labelled cause in under ten seconds, offline.** The pipeline does the arithmetic in TypeScript — contacts, velocities, overlaps — and hands the model perhaps 400 tokens of features and a taxonomy; it returns a label and a one-line reason in 60 to 80 tokens. At 10 tok/s that is six to eight seconds. That is a real product: it runs with no network, no API key and no data leaving the machine, and it is precisely the part of Kepler that must never phone home. What is *not* achievable locally is PEAR — 27B needs about 16 GB for weights alone, before a single token of context.

**Context, for the record:** 262K tokens is Qwen3.8-27B's native window and is irrelevant here; a 4B at Q4 with 8K context fits in 6 GB of usable model memory, 32K is tight, and anything beyond that belongs on a server.

## 6.4 Open datasets — and the dataset that does not exist

| Dataset | Size | Licence | Read |
|---|---|---|---|
| Open X-Embodiment | 1M+ trajectories at release; the dataset sheet totals **2,419,193 episodes, 8,965 GB** (Nov 2026) | Software Apache 2.0, other materials CC BY 4.0; **per-constituent terms not stated centrally** | 22 embodiments, 60 pooled datasets from separate groups |
| DROID | 76,000 trajectories, 350 hours, 564 scenes | **CC BY 4.0** (clean) | Franka Panda, real; LeRobot port droid_1.0.1 at 95.7k episodes |
| LeRobot Hub | thousands | per dataset | see the trap below |

The LeRobot Hub is where a naive licence audit fails. A survey of the 2,000 most-downloaded LeRobot datasets, re-run on 22 November 2026, found 1,721 tagged apache-2.0, 105 mit, 55 cc-by-4.0, 22 non-commercial and **45 untagged** — but apache-2.0 is also the library's default tag, so a large share of those 1,721 means "nobody chose" rather than "someone chose Apache". (verified — [particula's licence audit](https://particula.tech/blog/open-x-embodiment-dataset-licence-commercial-use).) For a paid closed product that ambiguity is disqualifying without a per-dataset check.

**The finding that matters more than the table.** None of these datasets contains a **solver-versus-policy label**. Open X-Embodiment records what a robot did; it does not record whether the physics engine threw the object out afterwards. DROID is cleaner but the same. So the attribution model — the moat model — has **no public training data at all**, and that absence is the argument for building it rather than against. Kepler generates its own labels by construction: script-versus-policy on fingerprint-verified initial states, with the SimuGuard checks as the solver oracle. The public data is for the commodity model; the private data is the product.

## 6.5 Kaggle, measured in hours

The verified constraints: two T4s at 16 GB each, roughly **30 GPU-hours per week** (Kaggle's words: "30 hours or sometimes higher"), sessions capped at 9 to 12 hours, TPU v5e-8 at about 20 hours. P100 retired 15 September 2026. Two T4s consume quota as one, which is the only generous thing about the arrangement.

What fits, with the arithmetic shown:

| Fit | Requirement | Fits one week? |
|---|---|---|
| SmolVLA 450M, LoRA | published at ~4 h on one A100; a T4 is roughly 4–6× slower for this class of work, so 16–24 h on one T4 | **yes, barely** — and it uses most of the week |
| Qwen3.5-4B, LoRA, 2K sequences, batch 1, gradient checkpointing | ~14 GB of the 16 GB; a few hundred steps per hour | **yes** — 5K steps in 20–30 h |
| 7B, LoRA | ~27 GB at batch 1 | **no** — needs 4-bit plus offload, and offloading onto a 16 GB Kaggle host thrashes |
| pi-0.5, LoRA | >22.5 GB | **no** |
| pi-0.5, full | >70 GB | **no** |
| OpenVLA-OFT | 27–80 GB per GPU | **no** |
| Qwen3.8-27B, anything | ~16 GB of weights before optimiser state | **no** |

So the honest Kaggle budget is **one 450M-to-4B LoRA fit per week, and that is the whole week**. Thirty hours is not a cluster; it is one small experiment, repeatedly. Two consequences for the build, both of which are real features and neither of which is in the plan today:

**A predicted-hours figure before the fit runs.** Pair the compression pre-flight from paper 4 with a measured step time from a 50-step warm-up, and show the person "this fit needs 14 of your 30 hours" before they commit the dataset. That converts a failed week into a decision.

**Resume across sessions.** A 9-to-12 hour session cap means any fit longer than that is killed mid-run, so checkpoint-and-resume is not an optimisation, it is the difference between a fit that completes and one that never does. Kepler's training panel must write resumable optimizer and scheduler state plus a step counter into the artefact manifest, and the local CPU fit must read it. This is perhaps two days of work and it is the highest-value item in this whole document for a user on a free tier.

## 6.6 The sentence

**"Your policy didn't fail 95 times. Your simulator did 11 of them — and Kepler can name the step."**

Why this one. It opens with a number the reader has seen on their own dashboard and contradicts it, which is the only reliable way to stop a scroll. It implies a second number (95 plus 11 is not 95) without asserting one, so it stays true at any scale. It promises a *step index*, which is a checkable artefact rather than an adjective. And it is a sentence only Kepler can write, because it requires the traces, the script, the sealed initial states and the audit — the four things this document has spent its length arguing Kepler should own.

Two runners-up, and why they lose. *"200 scenes, sealed before training, audited after"* is accurate and sound like a feature list; it describes the mechanism instead of the outcome. *"A model that was in the room when your robot failed"* is the better line for the attribution model's launch specifically — it is warmer and it makes the data moat visceral — but it sells a model rather than the product, and the product is the audit. Keep it for the day the 4B ships; lead with the failure sentence now.

---

# Section 7 — Distribution: how you actually reach these engineers

## 7.1 Where they are, with links and numbers

The first thing to internalise: **this audience does not read launch posts. It reads code, and it reads whoever answered its question.**

**Discord, which is where the daily conversation happens.**

| Community | Size | Link |
|---|---|---|
| LeRobot (Hugging Face) | 20,483 members, 1,735 online, founded 11 March 2024 | [discord.gg/s3KuuzsPFb](https://discord.gg/s3KuuzsPFb) |
| Axis Robotics | 44,547 members, 2,061 online, created 9 Dec 2025 | [disdex.io/server/1447846489622581394](https://disdex.io/server/1447846489622581394) |
| Open Robotics | 9,880 members, 897 online | [discord.com/invite/open-robotics-1077825543698927656](https://discord.com/invite/open-robotics-1077825543698927656) |
| NVIDIA Omniverse (Isaac Sim users) | — | [discord.com/servers/nvidia-omniverse-827959428476174346](https://discord.com/servers/nvidia-omniverse-827959428476174346) |
| Unitree | ~5,000 | via [roboticscenter.ai](https://www.roboticscenter.ai/research/open-source-robot-learning-ecosystem) |

Sizes `verified` from Discord's own listings and the disdex count; the Unitree figure is `inferred` from a third-party survey. The LeRobot server describes itself as *"the biggest open-source library for physical AI — models, datasets and tools for real robots, built largely by people in this server"* (`verified`).

**Forums, and the number that should change your whole plan.** Open Robotics Discourse reports 2025: topics up 40% to 1,472, posts up 24% to 4,901, viewership up 29.7%, and their LinkedIn community at just under 200,000 followers, up 23.9% — **and Robotics Stack Exchange questions down 42.49%**, which their own report explains as developers turning to large language models instead (`verified`, [2025 ROS Metrics Report](https://discourse.openrobotics.org/t/2025-ros-metrics-report/52575)).

That last figure is the most important number in this section. `opinion`: the Q&A layer of this ecosystem is collapsing because engineers now ask a model. Which means **your documentation is a distribution channel in a way it was not five years ago** — not because humans search it, but because agents read it and repeat it. A tool whose docs are wrong or thin now fails silently inside someone else's answer, and you never see the ticket.

**GitHub, where credibility is measured.** huggingface/lerobot: **29,171 stars, 6,172 forks**, Apache-2.0, created January 2024 (`verified`, GitHub API, fetched today). rerun-io/rerun: **11,894 stars, 916 forks**, dual MIT/Apache, created April 2022 (`verified`, GitHub API). Physical-Intelligence/openpi: ~4,000 stars, ~400 forks, small and highly specialised community of PhD students from Berkeley, Stanford, CMU, ETH (`inferred`, third-party survey).

**Conferences, with the dates that matter for anything shipping next year.**
- **CoRL 2026** — Austin, Texas. Main conference 9–11 November, workshops 12 November. Already past (`verified`, [corl.org](https://www.corl.org/)).
- **ICRA 2027** — Seoul, Coex, 24–28 May 2027. Paper deadline was 15 September 2026; workshop proposals notified 31 January 2027 (`verified`, [2027.ieee-icra.org](https://2027.ieee-icra.org/)).
- **RSS 2027** — Athens, 6–11 July 2027. Extended abstract deadline **4 December 2026** — four days from now (`verified`, [roboticsconference.org](https://roboticsconference.org/)).
- **IROS 2027** — Florence (`inferred`, via a third-party lab site; not confirmed on an official page in this pass).

**Newsletters and podcasts, ranked by who actually reads them.**
- **IEEE Spectrum Robotics News** — biweekly, ~72,000 subscribers (`inferred`, third-party estimate), free (`verified` it exists and is biweekly, [spectrum.ieee.org/newsletters](https://spectrum.ieee.org/newsletters/)).
- **Weekly Robotics**, Mat Sadowski — Monday roundup, free, "beloved by working roboticists for its signal-to-noise ratio" (`inferred`, from a third-party ranking that quotes it; the newsletter is real).
- **RoboPapers** — Chris Paxton and Michael Cho, papers discussed with their authors, weekly (`inferred`, third-party listing). This is the highest-precision channel on the list for a robot-learning audience.
- **The Sequence / The Sequence Robotics** — 168K across the parent, robotics section launched 31 July 2026 (`verified` the launch date, [thesequence.substack.com](https://thesequence.substack.com/p/the-sequence-robotics-905-who-builds)).
- **The Robot Brains**, Pieter Abbeel — ~16,000 YouTube subscribers (`inferred`, third-party counter).

**X accounts worth following** rather than broadcasting to: `@LeRobotHF`, `@physical_int`, `@rerundotio`, plus the individual researchers whose papers this audience already cites. `opinion`: X is where robot-learning researchers *announce*, not where they *evaluate*. Treat it as an index, not a channel.

**What this adds up to.** There is no single room. There are four Discords with a combined ~85,000 members, a GitHub ecosystem where stars are the currency, four conferences a year, and a newsletter layer. None of it is a broadcast surface. All of it is a place where someone asks a question and the answer is either your tool or someone else's.

## 7.2 The playbook, with evidence rather than folklore

**Weights & Biases: the one-line integration plus the free academic tier.**
Founded 2017 by Lukas Biewald, Chris Van Pelt and Shawn Lewis. Free "for students, educators, and academic researchers. Always" (`verified`, [wandb.ai/site/research](https://wandb.ai/site/research/)). The integration story is a single line of code and an `import wandb` (`verified`, [wandb.ai/site](https://wandb.ai/site/)). They publish that 500+ papers cite W&B and they ask researchers to cite the software itself, with a bibtex entry (`verified`, research page). Integrations with PyTorch, Keras, JAX, TensorFlow, LangChain, LlamaIndex and more (`verified`).

Result: **over 1 million AI engineers, 1,400 organisations**, valued at $1.25B in 2023, acquired by CoreWeave for approximately **$1.7B** in March 2025 (`verified`, [coreweave.com](https://www.coreweave.com/news/coreweave-to-acquire-weights-biases---industry-leading-ai-developer-platform-for-building-and-deploying-ai-applications)). Among the named customers: **Wayve**, a physical-AI company (`verified`, same).

`inferred` mechanism, and I think it is the whole mechanism: the free academic tier put the logo in every paper and every course, the one-line integration made adoption cost nothing to approve, and the shared run/report link meant **the artefact carried the tool with it** — you cannot read a W&B report without knowing it is W&B. Growth came from output, not from marketing.

**Rerun: visual explanation, and LinkedIn as an arbitrage.**
Rerun is the closest structural analogue to Kepler in this space: an open-source robotics developer tool that became a company. Dual MIT/Apache, remote-first Swedish, $17M seed in March 2025, users including Meta, Google and Hugging Face, and — per the funding coverage — "a vibrant Discord community" (`verified`, [siliconangle](https://siliconangle.com/2025/03/20/rerun-gets-17m-build-essential-data-infrastructure-ai-powered-robots-drones-cars/)).

Their growth account, in their own words, is unusually specific and worth quoting at length because it is a playbook rather than a vibe:

> *"our product is inherently visual, so even while everything was still closed, we spent months just practicing how to visually explain Rerun through short videos, seeing what actually resonated. None of us were good visual storytellers going in. We did that for four or five months before our public release in mid-February, and for the launch itself I worked closely with a real video editor to build a tight, under-one-minute video that clearly showed how everything works — that video did a lot of the work in getting our launch real distance."*

> *"Early on, we had real success just DMing computer vision developers directly on LinkedIn — trying to keep it genuine rather than salesy... It's not scalable, but it was low-effort and got us into real early conversations with a lot of potential users who were also just happy to be noticed. LinkedIn specifically mattered because the broader tech community skews heavily toward Twitter, but a lot of people in more hard-science-adjacent fields like robotics and computer vision are actually more active on LinkedIn — a bit of an overlooked arbitrage, since it's viewed as less inherently cool by the wider tech crowd."*

`verified`, [Scaling DevTools podcast](https://scalingdevtools.com/podcast/episodes/building-computer-vision-tooling-with-niko-from-rerun).

Their open-core logic, stated on Software Engineering Daily: the free open-source product is deliberately *excellent* for one developer on a laptop, and the paid product starts where the laptop stops — cloud storage, browsing and sharing (`verified`, [transcript](https://softwareengineeringdaily.com/wp-content/uploads/2024/07/SED1708-Rerun.txt)).

`opinion`: the LinkedIn quote is the single most actionable sentence in my whole research. The instinct for a technical founder is to post on X. The evidence says the robotics and computer-vision cohort is on LinkedIn, sharing papers and methods, and is under-served there. That is a cheap, unclaimed channel.

**The pattern across both.** Free for the individual, expensive for the team. The tool produces an artefact that travels. The demo is visual and under a minute. Distribution is direct and personal before it is public.

## 7.3 What a credible launch looks like — reaching a Figure AI ML engineer specifically

Not Product Hunt. Product Hunt reaches people who enjoy new tools; this audience needs a reason to distrust its current eval and no time to read.

**Start from their own words.** Figure's Helix job postings list, as a responsibility: *"Design experiments and evaluation frameworks to understand model behavior and guide iteration"* and, on the video-pretraining role, *"Design evaluation frameworks and benchmarks to measure temporal understanding, prediction quality, and generalization"* (`verified`, [job-boards.greenhouse.io/figureai](https://job-boards.greenhouse.io/figureai/jobs/4671712006)). **The thing Kepler sells is a named line item in the buyer's own hiring document.** That is a better opening than any tagline: you are not persuading them they have a problem, you are showing up for a job they have already posted.

**Quantify the cost they are already paying.** Figure rented **30 homes in the Bay Area** to evaluate Helix 2.5 (`verified` as a company claim posted publicly, September 2026). That is the price of one evaluation round. Any tool that lets a team reject a policy *before* renting the houses has a business case that does not need a pitch.

**And name the scale problem that follows the data problem.** Index: 264,000 downloads across 108 countries, 44,000 weekly active users, 16M videos, 30 minutes of upload per second, $15M paid to creators, and a commitment to spend **over $1 billion** on data and compute in the next twelve months (`verified`, [figure.ai/news/introducing-index](https://www.figure.ai/news/introducing-index)). `inferred`: when a company is ingesting that much data, the constraint moves from *do we have data* to *can we tell whether the model trained on it got better* — which is the evaluation problem, and it is the one nobody has funded.

**So the launch, concretely, in order of what actually moves:**

1. **A published teardown with a number in the headline.** Take one public robot-learning evaluation — `diffusion_pusht` is the obvious candidate because its numbers are public and quotable — and show what its reported rate does and does not support once you compute a proper interval and account for trial count. Publish the working. **This is the launch.** Not "we built a tool", but "here is a result the field repeats that the arithmetic does not support, and here is the arithmetic."

2. **A demo that fits in sixty seconds and is visual.** Rerun's evidence is unambiguous about this: four to five months of practising visual explanation, one tight sub-minute video, and it "did a lot of the work." Kepler's demo already has the best visual in the category — the sealed design card, the run, the signed claim, and the check happening offline. Show the network being switched off.

3. **Show up in the Discords with an answer, not an announcement.** LeRobot's 20,483 members and Axis's 44,547 are where the questions are. The play is to answer evaluation questions with a working reader, repeatedly, until the tool is the answer people give each other.

4. **Direct, personal, on LinkedIn.** Per Rerun's account, this is where this cohort actually is. A short, genuine message to a specific engineer about a specific evaluation problem will outperform any launch post.

5. **A workshop, not a booth.** ICRA 2027 workshop proposals notify 31 January 2027; CoRL 2027 workshops are the natural home. A workshop where attendees run the verifier on *their own* checkpoint produces ten people who have personally checked the artefact. That is a different class of contact from ten people who saw a slide.

6. **Write the documentation as though an agent will read it, because one will.** The 42% collapse in Stack Exchange questions says engineers ask models now. If Kepler's docs do not state, in plain and unambiguous prose, what the tool does, what it refuses, and what a number means, then the model answering for you will get it wrong and nobody will file a bug.

`opinion` on what not to do: no Product Hunt, no "we're on HN" without a result to show, no launch before there is a number someone can check. This audience's default is scepticism and its currency is reproducibility. A launch that leads with positioning will be read as marketing by exactly the people whose respect the product needs.

## 7.4 The artefact to release before the product ships

**One recommendation, with the reasoning, and one alternative if that is too large.**

**Build and publish an evaluation-power calculator plus a re-analysis of published robot-learning evaluations.**

Concretely: a small open-source package (Python and JS, MIT, no dependencies worth the name) that answers one question — *given N trials and an observed success rate, what could this experiment actually have detected?* — plus a companion document that takes a set of published robot-learning results and re-states each one with its interval, its trial count, and an explicit note where the reported number cannot support the claim made about it.

**Why this and not something more impressive.** Kepler already owns the underlying result: twenty trials per arm detects a ten-point gap only six percent of the time. That is a fact the field is currently getting wrong at scale, it needs no robot, no GPU, no cloud and no dataset, and it is cheap enough to ship this month. It also cannot be dismissed as vendor marketing, because it is arithmetic that anyone can check — which is precisely the property Kepler's whole product is built on.

**What it proves, item by item:**
- That Kyros Labs does statistics the field does not do, and does it in the open.
- That the claim-verification thesis is not a product feature but a worldview — the company applies it to other people's published work before it applies it to its own.
- That the team will publish a correction to a well-known result, which is the single most credible signal available in a field built on reproducibility.
- That the artefact is useful standalone. An engineer at Figure or 1X can drop it into their eval notebook this afternoon and get a number they did not have.

**Why the alternative is worse.** The other obvious artefact is the claim verifier itself, published as a standalone spec and CLI. It is more strategically central and it is also a much bigger build with a smaller audience: the people who need a signed claim are the people who have already decided they need one. The power calculator reaches everyone who has ever reported a success rate, which is everyone.

**The third option, if a decision is wanted between them:** publish both, in sequence — the calculator first because it is cheap and it earns the right to be listened to, the verifier second because it is the product. `opinion`: this is the right order and the first one should ship before the second one is announced.

**Where it lives.** As a public repository under the Kyros Labs organisation, MIT licensed, with the re-analysis as a rendered page in the repo and a short post that links straight to the table. No sign-up, no email capture, no deck behind it. The whole point is that a sceptical engineer can check it without giving anything up — the same property the product has.

---

---

## Sources

Every URL below was fetched in this session.

Antioch: [home](https://antioch.com) · [Series A post](https://antioch.com/blog/series-a) · [Autoresearch](https://antioch.com/blog/autoresearch-for-physical-autonomy) · [A Million Worlds](https://antioch.com/blog/a-million-worlds) · [careers](https://antioch.com/careers) · [Simulation MTS](https://antioch.com/apply/member-of-technical-staff-simulation) · [Deployment Strategist](https://antioch.com/apply/deployment-strategist) · [console](https://console.antioch.com)

Coverage: [TechCrunch Apr 2026](https://techcrunch.com/2026/04/16/this-simulation-startup-wants-to-be-the-cursor-for-physical-ai/) · [Greylock](https://greylock.com/blog/introducing-antioch-the-simulation-platform-for-physical-ai/) · [TNW](https://thenextweb.com/news/antioch-32m-series-a-greylock-physical-ai-simulation) · [Forbes](https://www.forbes.com/sites/johnkoetsier/2026/09/08/heres-a-32-million-bet-that-robots-dont-need-a-billion-dollars-of-real-world-data/) · [Robot Report pre-seed](https://www.therobotreport.com/antioch-raises-pre-seed-funding-accelerate-ai-robotics-testing/) · [IZON interview](https://izon.media/story/antioch-the-startup-trying-to-become-the-simulation-layer-for-physical-ai/) · [Progressive Robot](https://www.progressiverobot.com/2026/09/08/antioch-agent-browser-robotics-simulation-testing/)

Distribution: [Figure Index](https://www.figure.ai/news/introducing-index) · [Figure Helix ML posting](https://job-boards.greenhouse.io/figureai/jobs/4671712006) · [CoreWeave/W&B](https://www.coreweave.com/news/coreweave-to-acquire-weights-biases---industry-leading-ai-developer-platform-for-building-and-deploying-ai-applications) · [W&B research tier](https://wandb.ai/site/research/) · [SiliconANGLE Rerun](https://siliconangle.com/2025/03/20/rerun-gets-17m-build-essential-data-infrastructure-ai-powered-robots-drones-cars/) · [Scaling DevTools](https://scalingdevtools.com/podcast/episodes/building-computer-vision-tooling-with-niko-from-rerun) · [SED open core](https://softwareengineeringdaily.com/wp-content/uploads/2024/07/SED1708-Rerun.txt) · [rerun.io/about](https://rerun.io/about) · [2025 ROS metrics](https://discourse.openrobotics.org/t/2025-ros-metrics-report/52575) · [LeRobot Discord](https://discord.gg/s3KuuzsPFb) · [Open Robotics Discord](https://discord.com/invite/open-robotics-1077825543698927656) · [Axis Robotics](https://disdex.io/server/1447846489622581394) · [CoRL](https://www.corl.org/) · [ICRA 2027](https://2027.ieee-icra.org/) · [RSS 2027](https://roboticsconference.org/) · [IEEE Spectrum](https://spectrum.ieee.org/newsletters/) · [The Sequence Robotics](https://thesequence.substack.com/p/the-sequence-robotics-905-who-builds) · [ecosystem survey](https://www.roboticscenter.ai/research/open-source-robot-learning-ecosystem) · GitHub API: [rerun](https://api.github.com/repos/rerun-io/rerun), [lerobot](https://api.github.com/repos/huggingface/lerobot)

---

# Appendix — Corrections to the brief

Each lane was asked to correct the premise before answering it. These are their three correction sections, verbatim.

## From the competitive and distribution lane

## 0. Corrections to the brief, first, because two of them change what Kepler should say

**The most important correction: the overlap is not "the phrase." Antioch has taken Kepler's word, not just the Cursor analogy.**

Their own Series A post opens: *"Antioch is building the verifier for physical AI: a development environment that predicts whether a proposed change will improve a physical system before it reaches hardware."* (`verified`, [antioch.com/blog/series-a](https://antioch.com/blog/series-a)) The Next Web headline frames the whole company the same way — "the company calls this a verifier for physical AI" (`verified`, [thenextweb.com](https://thenextweb.com/news/antioch-32m-series-a-greylock-physical-ai-simulation)).

The brief said "the overlap is the phrase and not the product." That is half right and the wrong half is the dangerous one. The products genuinely differ — more on that below — but **"verifier" is now a funded competitor's own category word**, said in a $32M announcement, by a company with Greylock on the board and Amazon's Ring as a reference customer. If Kepler's positioning leans on "verifiable," it is leaning on a word that a better-capitalised company already owns in the same market's mind.

The distinction that survives, and it is a real one: Antioch's verifier is **predictive and licensed** — a simulator says *this change will probably help, trust our fidelity*. Kepler's is **retrospective and auditable** — *this run produced this rate, here is the sealed design card, here is the signed claim, check the arithmetic yourself without our cloud, our code or our permission.* One asks you to trust a model. The other asks you to check a signature. That is the difference to build the language on, and it is worth saying out loud that it is a difference, because the words alone no longer separate you.

**Second correction: NVIDIA and Nebius are partners, not customers.** The brief lists them among "customers named in their own hiring material." They are not customers. The only two organisations Antioch names with a quote and a named executive are **Amazon's Ring** — Jason Mitura, VP of Software Development at Amazon and Chief Product Officer of Ring — and **Launchpad Build AI**, Jon Quick, CEO (`verified`, [antioch.com/blog/series-a](https://antioch.com/blog/series-a)). NVIDIA (Omniverse libraries, Isaac Sim, Isaac Lab) and Nebius (compute) are technology and infrastructure partners whose executives also gave quotes (`verified`, same source). That matters commercially: **Antioch has two public reference customers, one of which is a security-camera business, not a manipulation business.**

**Third correction: they do claim policy training.** The brief says "they do not train a policy." Their April post says the opposite, in detail: *"the agent will train a policy from scratch: define a reward, hand it over, and it iterates on architecture and hyperparameters, trains against parameterized scenarios, and evaluates the result against the same regression suite you already trust."* And: *"Drop a VLA in and benchmark it against your existing policies."* (`verified`, [antioch.com/blog/autoresearch-for-physical-autonomy](https://antioch.com/blog/autoresearch-for-physical-autonomy)) Their November post says Antioch "brings simulation, evaluation, and training into one continuous workflow" (`verified`, [antioch.com/blog/a-million-worlds](https://antioch.com/blog/a-million-worlds)). What is true is narrower and still useful: **training is not on their product page's three stages** (Development, Evaluation, Synthetic Data), so it is claimed in prose but not sold on the site. Do not say "they don't train" — say "training is a claim in their blog, not a stage on their pricing sheet."

**Fourth: the funding arithmetic does not close, and the company's own total omits the pre-seed.** Pre-seed was **$4.24M**, cited by The Robot Report to Grishin Robotics (`verified`, [therobotreport.com](https://www.therobotreport.com/antioch-raises-pre-seed-funding-accelerate-ai-robotics-testing/)) — so the brief's "$4.25M" is right to two decimals. Seed was **$8.5M in April 2026 at a $60M valuation**, led by A\* and Category Ventures (`verified`, [techcrunch.com](https://techcrunch.com/2026/04/16/this-simulation-startup-wants-to-be-the-cursor-for-physical-ai/)). Series A was **$32M, announced 8 September 2026**, led by Greylock with A\*, Category Ventures, Box Group and Icehouse Ventures, Saam Motamedi to the board (`verified`, [antioch.com/blog/series-a](https://antioch.com/blog/series-a)). Antioch says total raised is **$40.5M** — which is exactly $8.5M + $32M, and therefore **excludes the $4.24M pre-seed**. Either the pre-seed converted into the seed or the company's headline number is understated by $4.24M. Actual cash in is $44.74M on the public record (`inferred` from the three rounds).

**Fifth, smaller: five co-founders, founded May 2025, and the "Cursor" line is TechCrunch's, not theirs.** Harry Mellsop, Alex Langshur, Michael Calvey, Collin Schlager and Colton Swingle; Mellsop started it "with four co-founders in May of last year" (`verified`, TechCrunch). TechCrunch's Tim Fernholz wrote the "Cursor for physical AI" phrase on 16 April 2026; the article says "Antioch executives compare their product to Cursor," which is a comparison, not a tagline (`verified`, same). They have since adopted "verifier" as their own. **The brief's framing that they "have adopted the phrase" is right about adoption but the phrase they adopted is the wrong one to worry about.**

One more, for calibration: headcount was **eight** in April 2026 per The Robot Report (`verified`) and they now list **eleven open roles**, all in-person in New York or San Francisco (`verified`, [antioch.com/careers](https://antioch.com/careers)).

---

## From the papers and model lane

## First, four corrections to the brief

The three arXiv ids the brief was least sure about are all real, and all three say what the brief said they say. I checked each against the arXiv API rather than a search result. That is worth stating plainly because the brief invited the opposite finding: **2611.18562 is PEAR** (verified), **2606.20246 is the layer-redundancy paper** (verified), **2610.32855 is the regularised-RL paper** (verified). No id was invented. The corrections below are of a different kind, and three of the four change what Kepler builds.

**1. The P100 is gone, and the brief's Kaggle premise is half dead.** Kaggle retired the P100 on 15 September 2026. The free GPU is now two T4s with 16 GB each, inside a quota Kaggle states as "30 hours or sometimes higher", with a 9-to-12 hour session cap. (verified — [fastero's breakdown](https://fastero.com/blog/kaggle-gpu), which quotes Kaggle's docs as read in November 2026.) Kepler's plan says "a Kaggle T4 kernel or a local CPU fit", which survives; any note anywhere that assumed a 16 GB P100 with better FP32 throughput does not. Consequence in 6.5.

**2. Qwen3.8 has no model smaller than 27B, so "Qwen3.8-27B (PEAR's base)" is the only Qwen3.8 you can run at all.** The 3 August 2026 generation is Qwen3.8-Max / 2.4T-A95B, 27B, and Flash-Next, and the Hugging Face listing for the Qwen author shows nothing under 27B. (verified — [Qwen3.8-27B model card](https://huggingface.co/Qwen/Qwen3.8-27B), [a family survey read 6 October 2026](https://www.systemdesign.academy/explained/qwen-3-8), which states the absence explicitly.) The small models are the March 2026 Qwen3.5 line: 9B, 4B, 2B, 0.8B. Everything in 6.3 about a local model is therefore a Qwen3.5 question, not a Qwen3.8 one. The brief's base-model list is right about PEAR and would have been wrong about anything labelled "Qwen3.8-8B".

**3. The test-state paper's evidence is thinner than your summary implies, and the authors say so themselves.** arXiv 2611.00896 does build the I1–I5 invariant framework, provenance logging, optional scene fingerprints and a checker, and it does demonstrate init-state id mismatches on LeRobot 0.6.1. But the harness study used **emulated controllers**, and the abstract states: "no real-VLA shared-vector experiment was completed", the batch-size mechanism is "unisolated", and the only McNemar demonstration is "synthetic". (verified — [2611.00896](https://arxiv.org/abs/2611.00896v1).) So the mechanism is real and demonstrated at the plumbing level; the magnitude of the error on published VLA results is not established, and the authors explicitly decline to claim leaderboards are invalid. This matters because Kepler should adopt the *check*, not repeat the *claim*.

**4. PEAR's 60% real-robot number is not an SO-101 number, and I nearly wrote that it was.** PEAR's real trials are on a "real dual-arm robot" — the deploy station supports a YAM (two arms) and an SO-101 (one arm), but no per-embodiment success rate for the SO-101 is published. (verified — [paper](https://arxiv.org/abs/2611.18562v2), [repo deployment table](https://github.com/mit-han-lab/pear).) Kepler's arm is one SO-101. The honest transfer is "a 27B robot-use agent trained only in simulation can drive an SO-101 through PEAR's station", not "expect 60%".

## From the engineer, deployment and surface lane

## First, four corrections to the brief

**1. The Robocurve table is real, and the gap narrows once you read the budgets.** The numbers reproduce exactly on RoboDojo-RC Tier 1 over 120 attempts per configuration: GPT-6.2 Astra (Codex) 97.3%, Gemini 4 Neon (Antigravity) 89.7%, Fable 5.2 (Claude Code) 89.0%, Dream-1 59.5%, MolmoAct2 19.5%, GR00T N1.7 9.5% (**verified**, [robocurve.org](https://robocurve.org)). Its footnotes say the two families did not get the same budget: VLAs are capped at 3,600 control steps, coding agents get 20 minutes (60 for Antigravity) with no call cap (**verified**). At 30 Hz that cap is about two minutes of motion against twenty minutes of retrying and re-reading its own logs. So the honest claim is not that a coding agent is ten times better than a VLA; it is that an agent with twenty minutes and the ability to recover from its own mistakes beats a policy that gets one two-minute shot. That still indicts policy-as-product, and it is the better argument for Kepler, whose subject is the loop around the policy. Cost matters as much: Codex is $9.46 and 5.6 minutes per attempt against GR00T's $0.05 and 0.9 (**verified**).

**2. The Atlas numbers are the Atlas's own claim, and the funding table did not render for me.** Its stage structure, its line that evaluate sits across all four layers rather than inside one, and both Tier-1 bottlenecks are in the HTML I fetched (**verified**, [atlas](https://cindyren.com/physical-ai-atlas)). The per-stage counts and totals load client-side, so Train 17 and $3.7B, Embody 20 and $6.1B, Evaluate 6 and $0M, Deploy 18 and $927M stand as **verified as its published claim, inferred as a picture of the market.** The direction survives without them: capital sits where a lab can buy its way in, and evaluation is where nobody can (**verified**, [arXiv:2506.18123](https://arxiv.org/abs/2506.18123)).

**3. Kepler's deployment target cannot be the app.** Not a wrong premise so much as a consequence the brief has not absorbed: ROS 2 lists macOS at Tier 3 — community-reported, untested by the core team, build-from-source — while Lyrical's Tier 1 is Ubuntu 26.04 and Windows 11 (**verified**, [REP 2000](https://reps.openrobotics.org/rep-2000/), [Lyrical platforms](https://github.com/ros2/ros2_documentation/blob/rolling/source/Releases/lyrical/supported-platforms.rst)). So the Mac designs, trains and judges the run, and a headless runner on a Linux host receives a bundle and drives joints. Section 4 is written around that line.

**4. "No real-robot path" is true of Kepler and false of the ecosystem.** The cheapest credible arm costs $121.94 in parts and $249.90-$299 as a kit (**verified**, [BOM](https://robotusecases.com/guides/so-101-parts-list-cost), [Seeed](https://www.seeedstudio.com/SO-101-Imitation-Learning-Kit.html)), has a MuJoCo twin from the same project (**verified**, [space](https://huggingface.co/lerobot/collections)), and has a documented policy-server/robot-client deployment path with action chunking (**verified**, [LeRobot async inference](https://huggingface.co/docs/lerobot/main/async)). What nobody has built is the part between a verified checkpoint and a running arm, and that part is a product, not a script.

---


They already have MuJoCo, Isaac, LeRobot, W&B, ROS 2, Rerun and Foxglove. The question is not which they lack, but which seam they are paying a person to stand in.

---

# Section 8 — First principles: the path to category winner

## The fact the whole strategy rests on

In ten hours on one laptop, Kepler produced four numbers for one task on one robot: **100.0%** for a cup carried kinematically, **27.5%** for the same plan stepped in MuJoCo with a hand that never closed, **99.0%** once the hand closed, and **0.0–5.0%** for a trained policy in the world that can fail. Every one of those numbers was true of what it measured, and every one was useless to a reader who could not tell which was which.

That is the company. Not the highest number — the impossibility of confusing them.

## 1. The unfair advantage

It is not the IDE, the model, or the simulator.

**It is that Kepler is built so its own numbers can make it look bad, and there is no way for the product to hide that.** A held-out card sealed before training. The statistic declared before the data. An interval instead of a point. A failure histogram instead of a pass rate. The sentence that says *no learned weights were evaluated* when that is exactly what happened. A claim a person signs and a stranger can check offline.

None of that is clever code. It is a commitment that costs every demo you would otherwise win — and that is precisely why it is hard to copy. A competitor cannot adopt it without publishing the run that shows their policy at 5%, and their fundraising, their sales deck and their publishing cadence all depend on not doing that.

**Every other player in this category is structurally disincentivised from shipping what we shipped yesterday.** That is a moat made of incentives rather than IP, and incentives are much harder to copy than code.

The field is arriving at the same conclusion from the outside. Two papers published in the last two months are the academic form of this argument: one audits contact artefacts where *the simulator*, not the policy, fails an object the policy had already placed — and finds the benchmarks' own scripted demonstrations failing the same way; the other shows that matching a task, a seed and an episode id does not mean two policies faced the same test state at all. Both stop short of saying the leaderboards are invalid, which is exactly right and exactly the point: a paper can describe the problem, a product can make it not happen to you.

And the numbers say the same thing. On RoboLab's 120 DROID tasks the best policy in the world — π0.5 — scores **28.0%**. RoboLab's own authors note that ten episodes per task gives a confidence interval of roughly **±30 points** on a single task near 50%. Anybody publishing a 99% on a general manipulation benchmark is measuring something much easier than manipulation, and everybody in the field knows it and quotes it anyway. That is the market condition Kepler sells into.

**And one result decides the architecture — with a caveat that makes it stronger, not weaker.** Robocurve — a public benefit corporation publishing real-robot evaluations, covered by WIRED, The Economist and NBC — runs a leaderboard on RoboDojo-RC Tier 1 with 120 attempts per configuration. On it, **a coding agent scores 97.3% and 89.0% where purpose-built robot foundation models score 9.5% (GR00T N1.7) and 19.5% (MolmoAct2).** `verified` on their own table.

The caveat is in their own footnotes and it matters: **the VLAs are capped at 3,600 control steps while the coding agents get twenty minutes and no call cap.** At thirty hertz that is two minutes of motion against twenty minutes of retry. So the result is not "agents are better at controlling robots". It is something more useful, and it is the thesis of this document stated by a third party with a leaderboard: **an agent that can observe its own failure and repair it beats a policy that gets one shot.** Which is exactly Kepler's loop around the policy — and it is consistent with what we measured ourselves, when the script beat its own learned policy 27.5% to 5.0%. The artefact that wins is the one wrapped in something that can react, and the honest number is what tells you whether the wrapping worked.

## 2. The compounding sequence

The asset that compounds is not the application. It is **the record of honest measurements**, and every layer should be built to grow it.

First, the competitive map, because it decides what the corpus can and cannot be. The evaluation space is already crowded: NVIDIA's **Isaac Lab-Arena** (Apache 2.0, alpha, thousands of parallel environments, requires an RTX GPU), Hugging Face's **lerobot-eval** (Apache 2.0, the lightest path, Wilson intervals), **RoboLab** (120 DROID tasks, 48 GB VRAM recommended), **RoboArena** and **AutoEval** on real robots, **XPolicyLab/RoboDojo**, **RLinf**, **Lightwheel**, and Bifrost's hosted **Manifold**. None of them covers everything; all of them assume a GPU cluster and a benchmark somebody else defined.

**And the evaluation platforms all say "bring your own policy."** Isaac Lab-Arena, lerobot-eval, RoboLab, RoboArena, Manifold — every one of them takes a policy you produced somewhere else and scores it. The seam is not "another evaluator". It is the only place where the thing being measured was *produced by the same product that will measure it*: the evaluator generated the data, and sealed the test before the policy existed. Nobody else in the category can say that, because nobody else owns both ends of it.

Antioch is the one company moving toward that seam. Their Series A post says they are building *"the verifier for physical AI: a development environment that predicts whether a proposed change will improve a physical system before it reaches hardware"*, and their agent is described as training a policy from scratch and benchmarking a VLA you drop in. So the word "verifier" is taken, and "they don't train" would be wrong. What separates them is not the word but the direction of the proof: **theirs is predictive and licensed — trust our simulator, outside your network — and ours is retrospective and auditable — check this signature with the network unplugged.** And their own founder has already conceded where their fidelity ends: perception gaps are gone for their customers, but *"when you're dealing with motors, actuators and interacting with grippers, remains much more difficult."* They are strongest exactly where Kepler is weakest and weakest exactly where Kepler is strongest. Never argue fidelity with them. Argue the gripper.

With that in hand:

**Stage 1 — the claim.** One run, one sealed evaluation, one signed, offline-verifiable result. Built. This is the trust primitive; without it nothing later matters.

**Stage 2 — the audit.** The evaluation turns on itself. Did the held-out set share a state with training. Did the simulator throw an object the policy had placed. Did two arms see the same initial state. Was the draw seeded. Every run emits its own integrity report beside its number.

This is the difference between "we measure" and "our measurements survive an auditor", and it is the one place where being *already suspicious of our own numbers* is an advantage rather than a chore. It is also cheap: the published audit that detects solver-caused ejections, objects spawned inside their support and objects stuck to a gripper is arithmetic over a step log Kepler already writes — roughly a day per check, and replay is free because the simulation is seeded. It buys the sentence no competitor can print: **"your policy scored 5%, but eleven of those two hundred episodes were the solver throwing the object out; the honest number is 8%."**

Which points at the model worth building. Not a VLA. **A failure-attribution model**: episode features in, a named cause with a step index out. No public dataset contains solver-versus-policy labels — the open corpora record what the robot did, not whether the engine threw the object afterwards — and Kepler generates those labels by construction, every run, because it controls both ends. A small model trained on our own audit is a moat no amount of compute buys, because the data does not exist to buy.

**Stage 3 — the corpus.** Every run is an artefact: the scene, the demonstrations, the predicate, the baselines, the claim. Task X on embodiment Y has a best known honest number, anyone can beat it, and beating it is provable. This is the network effect the category has never had — the first task library whose numbers are comparable across labs because the same machinery sealed them the same way.

**Stage 4 — the agent inside the corpus.** The agent stops being a coding assistant and becomes a researcher: it reads the benchmark, sees that a task sits at 62% with a failure mode in the release phase, proposes a change, runs it, and reports the delta honestly. Every run makes the corpus more valuable and the corpus makes the next run smarter.

**Stage 5 — the machine.** Not because the IDE needs hardware, but because the data engine has run out of things a script can teach. Today the demonstrations come from a controller, so a policy imitating them is a worse controller — that is not a defect in the loop, it is the loop telling us where the next input has to come from: a person demonstrating, a real arm, or the policy's own attempts scored against a reward.

**This is not a wedge.** It is the sixteen layers in the order their dependencies actually run: the claim is Layers 5, 10 and 14; the audit is 9 and 15; the corpus is 8, 11 and 13; the agent is 1 through 4; the machine is 12 and 16. The scene generator, the training stack, the hub client and the recorder are all already here. What the sequence does is say which of them the compounding depends on, so that effort lands where it accumulates instead of where it demos.

## 3. What Elon would reject

The assumption the entire category accepts is **that fidelity is the product.**

Antioch sells "high-fidelity simulation for physical AI, at cloud scale". NVIDIA sells the best physics. The whole field has agreed that better simulation is the thing and is racing to buy or build it. The move is the one made with the rocket: the expensive part is not the engine you can buy, it is the thing that makes the iteration loop tight.

So treat the simulator as a **swappable oracle**, never as a foundation. Kepler already speaks to MuJoCo through five JSON lines; Genesis or Isaac is a third script behind the same five. The day a better solver exists it is adopted in a day, and the company never bets itself on being right about physics. The corollary is harsher: **we should never build a simulator.** Fidelity is a commodity that other people are racing to give away.

The second assumption to reject is **that you need hardware to be credible.** Everyone in robotics believes the demo on a real arm is the only proof of seriousness. But the value is in the loop, and hardware is a connector with a latency problem. Prove the loop where iteration is free, then make the connector so thin that any arm plugs in — and the first company to take a sentence to a policy in simulation and a policy running on a cheap arm in the same afternoon wins the lab and the hobbyist at once, because they are the same person on different days.

The third is **that a robotics tool is a team tool.** Every product in this space is priced and shaped for teams: enterprise seats, simulation clusters, onboarding calls. Cursor's insight was that one person could suddenly do what a team did. The unit of Kepler is one person with an idea, on a laptop, on a Sunday.

## 4. What Thiel would ask, and the secret

He would ask the monopoly question first: what small market can be owned outright?

Not "robotics tooling" — that is a large, crowded, undifferentiated market with NVIDIA on one side and Hugging Face on the other. The small market is **the claim**: not evaluation as a service, but the *signed, reproducible, checkable statement about what a robot did*. Small enough to own completely. And everything else in the stack ends up depending on it, because the moment one lab can prove a number and another cannot, publication, procurement and hiring reorganise around the proof.

The market's own funding map already shows the shape of it. Split the category into Collect, Simulate, Train, Evaluate, Embody and Deploy, and the disclosed capital goes where the story is: **Train $3.7B across 17 companies, Embody $6.1B across 20 — 63% of the money — and Evaluate: six companies, $0M disclosed.** Seven billion dollars is being spent to produce policies whose performance nobody can independently check. That is not a market that has decided evaluation is unimportant; it is a market that has not yet found the company that makes evaluation valuable to the person doing the training.

The secret is that **almost every number in robot learning is not real, and the field knows it privately.** Benchmarks are self-reported, measured on scenes the authors chose, without intervals, without seals, and without anyone checking whether the simulator or the policy caused the failure. A lab that publishes an honest bad number loses its next round, so the field runs on numbers nobody can verify and behaves in public as though it can. Antioch makes the *simulation* trustworthy. Nobody makes the *claim* trustworthy. That gap is not a feature request; it is a market that is stuck because of it.

## 5. If it ships, in twelve months

Then a robotics result stops being believed because of who wrote it and starts being believed because of what it carries: the scenes, the seed, the predicate, the interval, the signature.

The first hundred users are not enterprises:

- a PhD student who needs a number that survives a reviewer;
- a two-person startup that needs a credible demo for a seed round and cannot afford a simulation cluster;
- a staff engineer at a large lab who wants to test an idea on a Sunday without booking accelerator time;
- a lab with no GPU budget, running on a laptop.

What they say is not "this is a nice UI". It is: *"I typed the task and got a policy and a number I could put in the paper, and my reviewer could check it without me."*

And the sentence that tells you it won is when a paper cites a Kepler claim the way papers cite a dataset — as evidence rather than as an assertion.

## What has to be true

Three things, and each is a decision rather than a hope.

**The audit has to be cheap enough to run on every single run.** An integrity report that costs more than the evaluation is a report nobody runs. It must be a by-product of the loop, not a separate audit — the scene fingerprints, the draw seed, the contact-artefact check and the initial-state identity check all emitted by the run that already happened.

**The corpus has to be seeded by us, not by users.** The first fifty tasks, with their demonstrations, baselines and sealed claims, should be ours — the equivalent of Cursor shipping with a working repository. A corpus that only becomes valuable once someone else contributes it never becomes valuable.

**The hardware connector has to be an afternoon, not a quarter.** The day a person can take a cheap arm off a shelf and run the same loop against it, the product stops being a simulator with a claim attached and becomes the IDE. That connector is the last mile and it is where the category currently fails: eighteen deployment companies exist to solve it for enterprises, and nobody has made it a two-hour job for one person.

The rest — the sixteen layers, the scenes, the training, the hub, the recorder, the debugger — is already in the plan and already partly in the tree. What Section 8 changes is the order of attention: the claim, the audit and the corpus are the product, and everything else is the machinery that feeds them.
