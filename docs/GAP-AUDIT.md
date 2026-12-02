# Gap audit: Kepler vs Cursor and the robotics tools

Date: 2026-12-02. Read-only audit by Claude Code. Nothing was built.

**How to read this.** Kepler state comes from the source in `src/` at `a83ad7c17`. Cursor state comes from its live docs
on 2026-12-02. Note: `cursor.com/docs` now redirects to `docs.grok.com/build` ("Cursor is now Grok Build"), so the
Cursor column is that product today. Robotics tool columns (Foxglove, Rerun, Isaac Lab, LeRobot, W&B) are from general
knowledge and were **not re-verified today**. Kepler's deeper per-layer research is in
`RESEARCH-CURSOR-FOR-PHYSICAL-AI.md`; this file is only the product surface a user sees.

**Verdict column:** BUILD = in the beta plan (K21+). SOON = visible "coming soon" label, no function. SKIP = not for beta.

---

## 1. Agent

| Feature | Cursor | Kepler today | Verdict |
|---|---|---|---|
| Agent that reads, searches, edits, runs commands | Yes | Yes: `read_file`, `list_files`, `search_code`, `propose_edit`, `run_command` plus `proposePhysicalFix` (`src/main/code/tools.ts`, `physical-tool.ts`) | have |
| Edits shown as diff, accept / reject | Yes | Yes: proposal cards and accept gate (`src/main/code/accept-gate.ts`) | have |
| Command safety (deny destructive commands) | Per-tool approval | Yes, stronger: policy refuses e.g. `git reset --hard` (`src/main/code/policy.ts`) | have |
| Checkpoints: restore files to before the agent ran | Yes | Partial: undo restores a file the agent wrote; no per-turn checkpoint list | BUILD |
| Plan mode (agent plans before editing) | Yes | No | BUILD |
| Queue a message / steer a running agent | Yes | No | BUILD |
| @-mentions (files, folders, robot, dataset, run) in the prompt | Yes | No | BUILD (physical @: `@robot`, `@episode`, `@run` is a differentiator) |
| Rules files (project / user, AGENTS.md) | Yes, four kinds | No | BUILD (read `AGENTS.md` + `.kepler/rules`) |
| Web search tool for the agent | Yes | No | SOON |
| Browser / screenshot tool for the agent | Yes | No | SKIP |
| Multiple agents, background / cloud agents | Yes | No | SOON (ties to our cloud) |
| Chat history and search over past sessions | Yes | Partial: transcript store (`src/main/transcript`), no search UI | BUILD |
| Tab completion and inline edit (Cmd+K) in the editor | Yes (core of Cursor) | No | BUILD inline edit; SKIP tab completion for beta (needs a fast completion model, no free one we control) |

## 2. Models

| Feature | Cursor | Kepler today | Verdict |
|---|---|---|---|
| Several providers | Many, plus own models | `anthropic`, `openai`, `nim`, `local` (`src/shared/agent.ts:25`) | have |
| Local models (Ollama, OpenAI-compatible servers) | n/a | Yes: `local` with `ollama` or `openai` shape | have; add LM Studio preset (it is OpenAI-compatible) |
| Models page: list, enable, test each model | Yes | No: one provider row in settings | BUILD |
| Model per task (agent vs fast edits vs judge) | Auto router | No | BUILD |
| Google Gemini, OpenRouter | Yes | No | BUILD (both are a provider kind plus an endpoint) |
| Our own hosted models | Yes | No | SOON (already labelled) |
| Usage and cost meter | Yes | Partial: bill strip and token cap (`BillStrip.tsx`) | have |

## 3. Extensibility

| Feature | Cursor | Kepler today | Verdict |
|---|---|---|---|
| MCP client (agent uses outside tools) | Yes: stdio, SSE, HTTP, OAuth | **None** | BUILD (stdio + HTTP first, OAuth later) |
| MCP server (Claude, Cursor use Kepler's physics checks) | n/a | **None** | BUILD, the differentiator |
| Skills / saved agent workflows | Yes | **None** | BUILD (e.g. "audit a new URDF", "set up an A/B") |
| Extension marketplace | Yes (VS Code) | None | SKIP |

## 4. Editor, terminal, files

| Feature | Cursor | Kepler today | Verdict |
|---|---|---|---|
| Code editor | VS Code | Monaco 0.58 (`src/renderer/src/editor`) | have |
| File tree | Yes | Yes (`FileTree.tsx`) | have |
| Terminal | Yes | Yes: xterm + node-pty (`TerminalDrawer.tsx`) | have |
| Project-wide search | Yes | Yes (`src/main/search`) | have; check it has a UI with replace |
| Git: status, diff, commit, branch | Yes | **No** (only a policy refusal) | BUILD (status, diff, commit; no merge UI) |
| Open / clone a GitHub repo | Yes | No | BUILD |
| Multiple tabs, split editor | Yes | Check during redesign | BUILD if missing |

## 5. Settings and shell

| Feature | Cursor | Kepler today | Verdict |
|---|---|---|---|
| Light and dark theme | Yes | **Dark only, by design** | BUILD (with the redesign) |
| Shortcut editor | Yes | Fixed map with conflict test (`design/shortcuts.ts`) | BUILD |
| Reset all settings, import / export | Yes | No | BUILD |
| Command palette | Yes | Yes, Cmd+K | have |
| Onboarding | Yes | Yes (`Onboarding.tsx`, `FirstLaunch.tsx`) | have |
| Auto update | Yes | Yes (`UpdatePanel.tsx`) | have |
| Crash recovery | Yes | Yes, proved today (`d9b3a6eb6`) | have |
| Privacy controls | Privacy mode | Yes: redact, allow cloud, telemetry off | have |
| Accounts, sign in, teams, SSO | Yes | None | SKIP (no backend until our cloud) ; label teams SOON |

## 6. Remote and compute

| Feature | Cursor | Kepler today | Verdict |
|---|---|---|---|
| Remote machine over SSH | VS Code remote | Type exists (`workspace.ts` transport `ssh`), no connection UI | BUILD |
| Kaggle free GPU | n/a | Yes | have |
| Cloud GPUs (Modal, Lambda, RunPod) | n/a | No | SOON |

## 7. Robotics tools Kepler users already use

| Tool and what users expect from it | Kepler today | Verdict |
|---|---|---|
| **Foxglove**: panels (3D, plot, image, log), MCAP / ROS bag files, saved layouts | Spatial viewport, camera wall, episode table, layouts | BUILD: plot panel over episode signals; MCAP import SOON |
| **Rerun**: timeline scrubbing across all streams, log from Python SDK | Episode station and replay | BUILD: one timeline that scrubs video, joints and 3D together; Rerun SDK import SOON |
| **LeRobot / Hugging Face**: datasets, policies (ACT, Diffusion, SmolVLA), record, train, eval | Hub import (`src/shared/hub.ts`), LeRobot module (`src/main/lerobot`), PushT conformance | BUILD: Hub browser (search, download, push); policy picker |
| **Isaac Sim / Isaac Lab**: GPU parallel sim, RL training, USD scenes, domain randomisation | MuJoCo; second engine refused | SOON (Isaac needs NVIDIA GPU; label only) |
| **W&B / TensorBoard**: run charts, sweeps, artifacts | Train station, sweep panel, ledger | BUILD: TensorBoard log reader (free, local); W&B SOON |
| **ROS 2**: topics, nodes, launch files | Some ROS parsing (Xacro scan) | SOON |

---

## The BUILD list, grouped for the plan addendum

**K21 Settings and models**
1. Light theme alongside dark (lands with the redesign tokens).
2. Models page: list providers, add Gemini, OpenRouter and an LM Studio preset, a test button per model, model per task.
3. Shortcut editor; reset all; import / export settings.

**K22 Integrations**
4. MCP client (stdio + HTTP) with per-tool approval.
5. MCP server exposing Kepler's physics checks, verdicts and A/B evals.
6. Skills: saved, shareable agent workflows, three built in.
7. Git: status, diff, commit, clone from GitHub.
8. SSH remote: connect, run, sync a project.
9. Hugging Face Hub browser: search, download, push datasets and policies.
10. TensorBoard log reader in the train station.

**K23 Agent depth**
11. Per-turn checkpoints with restore.
12. Plan mode; queue and steer.
13. @-mentions, including `@robot`, `@episode`, `@run`.
14. Rules: `AGENTS.md` and `.kepler/rules`.
15. Inline edit in the editor (Cmd+K on a selection; palette moves to Cmd+Shift+P).
16. Chat history with search.
17. One timeline that scrubs video, joints and 3D together; a plot panel.

**SOON labels (no function):** our cloud models, cloud agents, web search tool, cloud GPUs, Isaac, MCAP, Rerun import,
W&B, ROS 2, teams.

**SKIP for beta:** tab completion, extension marketplace, accounts / OAuth / SSO, agent browser tool.

## Open questions for Aly

1. Inline edit takes Cmd+K, which is Kepler's palette today. Move the palette to Cmd+Shift+P like Cursor? (Recommended.)
2. K22 is the largest chunk. If time is short, which first: MCP (differentiator) or Git + GitHub (expected basics)?
   Recommendation: Git first, then MCP.

---

## Addendum A: open source we can reuse (checked on GitHub 2026-12-02)

### OpenHands (`OpenHands/openhands`, MIT, 95k stars, pushed today)
Now called **Agent Canvas**: a self-hosted Electron + React app that runs coding agents (its own, or Claude Code, Codex,
Gemini, OpenCode through ACP) on local, Docker, VM or cloud backends. **Same stack and versions as Kepler**: Electron,
Monaco 0.58, xterm 6. Root licence MIT, `package.json` says MIT; the old separately licensed `enterprise/` folder is
no longer in the repo. Best donor for UI.

| Kepler need | Where in OpenHands | Lift effort |
|---|---|---|
| Git bar: branch, pull, push, PR | `src/components/features/chat/git-control-bar*.tsx` | Medium (rewire to our IPC) |
| Diff viewer and change list | `src/components/features/diff-viewer/` | Low to medium |
| Light / dark themes, editor and terminal themes | `src/themes/` (`color-themes.ts`, `terminal-themes.ts`, `syntax-highlighter-themes.ts`) | Low |
| Settings screens, LLM profiles (model per use) | `src/components/features/settings`, `src/components/settings` | Medium |
| Running Claude Code / Codex inside Kepler (ACP) | backends and ACP agent support | Later; SOON label |

### DeepSeek Harness (`deepseek-ai/deepseek-harness`, MIT, 290k stars, pushed 28 Nov)
An agent harness (web UI plus Electron desktop), not an IDE. Built on **Cordis** (MIT, 10k stars): every part is a
plugin, including the agent loop. It has packages for `mcp` (client, manager, accounts, resources), `skill`, `plan`
(plan mode), `ssh` (remote fs, sandbox, subprocess), `sandbox`, `lsp`, `subagent`, `schedule`, `workflow`.
Developer preview, breaking changes expected.

**Lift effort: high for code, high value as a reference.** Each package is a Cordis plugin, so copying one means
bringing Cordis with it. Use it as the design reference for K22 and K23: how skills are stored and loaded, how MCP
servers are managed and approved, how plan mode gates edits, how SSH remotes run tools. Copy small pure functions only.

### Libraries (from Gemini research, licences to recheck before use)
- MCP: `modelcontextprotocol/typescript-sdk` (official; MIT / Apache 2.0). Use this, not a framework.
- Git backend: `simple-git` (MIT). Diff UI: OpenHands' viewer, or `git-diff-view` (MIT).
- Timeline (video + joints + 3D): Rerun web viewer (MIT / Apache 2.0) as an embed; plots: `uPlot` (MIT).
- Avoid: Foxglove / Lichtblick code (MPL 2.0), `@theatre/studio` (AGPL).

## Addendum B: what Gemini's research changes (unverified leads, each to be checked before a decision)

1. **Direct competitor:** Antioch (antioch.com) is reported as "Cursor for physical AI", $32M raised in Sep 2026,
   cloud Isaac Sim / Lab. Prism by Navier AI ($5.6M, YC) is "Cursor for hardware engineering" at $500 per seat.
   Kepler's difference: local first, CPU MuJoCo with no NVIDIA GPU, BYOK, free. Say that on the landing page.
2. **MCP client moves up.** Robotics MCP servers already exist (ROS, ROS 2, Gazebo, Isaac Sim, MuJoCo, Hugging Face,
   Rerun). One MCP client gives Kepler all of them. This beats building ROS 2 and HF integrations one by one.
   Revised priority for K22: **MCP client first**, then Git, then the rest.
3. **Pain points to aim the beta's demos at:** fixing exported URDF / Xacro by hand, hardware preflight (USB camera
   bandwidth, servo calibration), reward hacking in RL, slow LeRobot video loading, and W&B cost and lock in.
4. **LeRobot moved from W&B to `trackio`.** Add a trackio reader beside TensorBoard (SOON if time is short).
5. **Foxglove went closed source in 2024** and charges for storage: local first data viewing is a real opening.

Revised K22 order: MCP client (with HF MCP server as the first preset) → Git + GitHub (OpenHands components) →
themes (OpenHands themes) → MCP server → skills (DeepSeek Harness design) → SSH → TensorBoard / trackio.
