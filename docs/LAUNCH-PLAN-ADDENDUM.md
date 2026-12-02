# Kepler launch plan addendum: Cursor-level surface, A3 Mono

Written 2 December 2026 at `a8f6e32e7` on `main`. Owner: Aly Maknojiya. This addendum covers K21 to
K26: the redesign the owner chose, the settings and models surface, the integrations that make Kepler
an agent IDE rather than a viewer, the agent depth a Cursor user expects, the screen-by-screen
application of the new design, and the labels and final pass.

**Nothing in this addendum is built.** It is a plan, written so the owner can approve or change it.

Basis, all read for this plan:

- `docs/GAP-AUDIT.md` at `a83ad7c17` — the feature source of truth, with BUILD / SOON / SKIP per
  feature and the K21–K23 grouping this plan keeps.
- `design-mockups/v3-directions.html#E` and `design-mockups/v3-shots/A3-mono.png` — **A3 Mono, the
  chosen direction.** A, A2, B and C are rejected; B's light palette is the reference for the light
  theme only.
- `UI-REDESIGN-BRIEF.md` — the bar, the phases and the per-screen quality gate. Its Phase 1 steps 3
  and 4 ("propose two directions", "ask the owner to pick") are **done**: the direction is A3.
- `DESIGN.md` — the current guide, written for the warm-dark orange look. K21 rewrites it.
- `docs/research/gemini-robotics-ide-research-2026-12-02.md` and `RESEARCH-CURSOR-FOR-PHYSICAL-AI.md`
  — treated as leads; every licence and claim in this plan was re-checked against the repository
  itself (see §4), and the ones that could not be checked are marked.
- `KNOWN-DEFECTS.md`, `STEER.md`, and the state of the tree: `main` at `a8f6e32e7`, 503 of 537 plan
  steps done, `pnpm gate` green at `a83ad7c17` (2,908 passed, 11 skipped, 389 files).

---

## 1. The design decision (locked): A3 Mono

Black and white, with colour as information. Cursor and Vercel's discipline: the interface is
neutral, so a colour on screen means something.

**Neutrals, dark.** `#0A0A0A` window · `#0F0F0F` panels · `#161616` raised and inputs · `#1F1F1F`
selected · `#262626` hairlines · `#EDEDED` text · `#B5B5B5` body · `#737373` muted. Pure neutral
grey: no warm tint anywhere.

**Primary button.** White fill, black text. No brand colour, ever.

**Blue `#3B82F6`, only for focus and selection.** Focus rings, the active tab, the selected chip, the
playhead and progress where they mean "current". Never decoration, never a heading, never a border
that is not a focus ring.

**Red, amber and green only for verdicts.** A physics lie or a failure, a near-limit or a warning, a
pass or a valid result. They must be the most saturated things on any screen, which is what makes
them read at a glance.

**The orange accent is retired** everywhere: the logo, buttons, the "Simulation only" text, sliders,
the running state. `--accent` keeps its name in the token file so the diff is about values, not
renames, and it becomes `#EDEDED` (dark) / `#0A0A0A` (light) — the primary action is the neutral
one.

**Light theme second.** Inverted neutrals, the same blue, and the verdict hues tuned so each passes AA
on white. B's palette in the mockup is the reference.

**Fonts: Geist and Geist Mono stay** (OFL, already vendored). Mono for code, paths and numbers in
tables only.

**Personality comes from** the logo, motion (fast and short, nothing bouncy), density and precision.
Not from colour.

**Remove debug controls from the main UI.** The "Inspector width" slider, the "no project / no world
/ no run pair" chip row, and the duplicate ⌘K hints go. Today's frames in `docs/captures/` show the
problem: `shell-1440x900.png` and `data-1280x800.png`. A raw path never renders in red, and text
never clips at 1280.

---

## 2. How to read this addendum

- **Same rules as `docs/LAUNCH-PLAN.md`.** Every step names its test; a step with no test has not
  started. Every chunk ends with a gate that is either signed off or written up as open. Never
  weaken a test. No `git reset --hard`, no force push, no clean; push only to `backup/main`.
  Simulation-only claims stay, and `tests/claims-guard.test.ts` stays green.
- **Tags.** Each step is `core` (the beta needs it), `later` (after the beta), or `soon` (a label,
  no function). A step not tagged `core` does not block the beta.
- **Files.** Every step names the files it creates or changes. New files are named as new.
- **Evidence.** A screenshot must be a real frame from the built app (`scripts/capture-surface.mjs`,
  hidden or offscreen — never a visible window on the owner's Mac). A number must come from a
  command, with the log path in the row. A fixture is always named as one, in the frame and in the
  probe.
- **Lanes.** Up to five, each owning separate files. Shared files (`tokens.ts`, `DESIGN.md`,
  `docs/LAUNCH-PLAN-ADDENDUM.md`, `PROGRESS.md`) belong to the orchestrator alone.

---

## 3. The chunks, and what each one buys

| chunk | steps | nights | what a person can do at the end | beta? |
| --- | --- | --- | --- | --- |
| K21 Design system (A3) | 26 | 2 | nothing new to click — every later chunk draws on these tokens and components | core |
| K22 Settings and models | 20 | 1.5 | configure Kepler like a real IDE: theme, density, models, shortcuts, export | core |
| K23 Integrations | 34 | 3 | use MCP tools, see git, run skills, work over SSH, browse the Hub | core: 1, 2, 4 · later: 3, 5, 6, 7 |
| K24 Agent depth | 30 | 2.5 | checkpoints, plan mode, queue and steer, @-mentions, rules, inline edit, history | core: 1–8 · later: 9–13 |
| K25 Apply A3, screen by screen | 26 | 2 | the product looks like Cursor, in light and dark, at 1440 and 1280 | core |
| K26 Coming soon labels and final pass | 10 | 0.5 | every unbuilt thing is labelled, and the release passes accessibility, performance and the packaged smoke | core |
| **total** | **146** | **11.5** | | |

**The honest total is eleven and a half nights, not six.** The beta cut, in the order it should run,
is **K21 → K22 → K23.1–K23.8 (MCP client and Git) → K24.1–K24.8 → K25 → K26**: about **eight
nights**, with everything else (`later`) following the beta. §15 says exactly which steps those are.

---

## 4. Licences, checked against the repositories on 2 December 2026

Every reuse below was verified at the repository, not from the research notes. The check was
`GET /repos/<owner>/<repo>/license` and, where that 404s, the raw `LICENSE` file at `HEAD`.

| project | licence, as found | how it may be used |
| --- | --- | --- |
| `OpenHands/openhands` | MIT (`LICENSE`, 1,096 bytes) | components and themes may be copied with the notice |
| `deepseek-ai/deepseek-harness` | MIT | design reference; small pure functions only, because each package is a Cordis plugin |
| `cordiverse/cordis` | MIT | may be copied if a plugin is lifted, with the notice |
| `modelcontextprotocol/typescript-sdk` | **transitioning MIT → Apache-2.0**; the `LICENSE` states the transition | pin one version tag, record which licence that tag carries, keep the notice |
| `steveukx/git-js` (`simple-git`) | MIT | dependency |
| `MrWangJustToDo/git-diff-view` | MIT | dependency or reference |
| `leeoniya/uPlot` | MIT | dependency |
| `rerun-io/rerun` | **dual: Apache-2.0 and MIT** (`LICENSE-APACHE`, `LICENSE-MIT`) | embed the web viewer, keep both notices |
| `huggingface/hf-mcp-server` | MIT | connect to it as an MCP server; preset entry |
| `robotmcp/ros-mcp-server` | Apache-2.0 | connect only |
| `wise-vision/ros2_mcp` | **MPL-2.0** | **connect only, never copy** — file-level copyleft |
| `sandraschi/mujoco-mcp` | MIT | connect only |
| Foxglove / Lichtblick, `@theatre/studio` | proprietary / MPL-2.0 / AGPL-3.0 | **study only, never copy** |

Two licence facts that change a decision:

1. **The MCP TypeScript SDK is mid-transition.** K23 pins an exact version and records in
   `docs/licenses.md` which licence that version carries, because "MIT or Apache" is not a licence
   you can cite.
2. **`ros2_mcp` is MPL-2.0, not permissive.** It gets a preset row that connects to a server the user
   installs; no file of it is ever copied into Kepler.

---

## 5. K21. Design system (A3 Mono) — 26 steps, 2 nights

**Goal.** One token file that is the whole look, a component kit rebuilt on it, a gallery that shows
every state, and a guide that describes what exists. Nothing in this chunk is a screen redesign; it
is the ground K25 stands on.

**Builds on.** `src/renderer/src/design/tokens.ts` (277 lines, emits `tokens.generated.css`),
`design/emit.ts` (`emitTokensCss`, `unemittedReads`), `design/kit.css`, `tests/contrast.test.ts`,
`docs/captures/`.

**Steps.**

- [x] K21.1 (core, new) Clone the reference apps shallow into `~/.capy/work/oss-ui` — OpenHands, the DeepSeek harness, Zed, Void, Continue, Cline — and record each licence in `docs/design/oss-study.md`. · test: the file names each repo, its licence and the commit it was read at — **done.** six shallow clones in `~/.capy/work/oss-ui` (1.28 GB), licences read at each repository: OpenHands MIT, DeepSeek Harness MIT, Zed GPL-3.0 study-only, Void Apache-2.0, Continue Apache-2.0, Cline Apache-2.0; `docs/design/oss-study.md` names the exact paths, each checked to exist at the cloned head
- [x] K21.2 (core, new) Write `docs/design/references.md`: for Cursor, Linear, Raycast, Vercel and Figma, the specifics worth taking — sidebar density, tab bar, palette behaviour, type scale, colour discipline, empty states, motion — each with the public source it was read from. · test: every claim in the file names its source — **done.** `docs/design/references.md`: five products, each mechanism named with the URL it was read from, and an axis left empty where the source says nothing
- [x] K21.3 (core) Audit every current screen with real frames at 1440 and 1280 in dark, through `scripts/capture-surface.mjs` with the window hidden, into `docs/design/screens/before/`. · test: one PNG and one probe per screen, all in the tree — **done.** 32 frames and their probes in `docs/design/screens/before/`, both runs printing `kepler-window: hidden true · visible false · windows 0 · ipc-only true`
- [x] K21.4 (core, new) Write `docs/design/audit.md`: what makes each screen look cheap, concretely, screen by screen, with the frame that shows it. · test: every screen has a paragraph and names its frame — **done.** `docs/design/audit.md` screen by screen, each paragraph naming its frame, with `measurements.md` beside it for every number cited and the method limit stated in the second paragraph
- [x] K21.5 (core) Replace the dark palette in `src/renderer/src/design/tokens.ts` with the A3 neutrals, `--accent` becoming the neutral primary. · test: `pnpm tokens:emit` then `pnpm tokens:check`, and `tests/contrast.test.ts` green with the new values — **done.** the A3 neutrals in `tokens.ts`; `mute` moved to `#8C8C8C` because A3`s grey reads 3.5:1 on a card, under AA for metadata a person reads; worst information pair 4.90:1
- [x] K21.6 (core) Add the light palette beside the dark one, chosen by `prefers-color-scheme` and an explicit setting, with the same token names. · test: a table test asserts every token exists in both themes and each text pair passes AA on its own background — **done.** the light palette beside the dark one, selected by the system and by an explicit setting, judged per theme with new `filledPairs` and `focusPairs` tables
- [x] K21.7 (core) Add the blue focus/selection token and the rule that it may only be used for focus, selection, the active tab and the playhead. · test: a CSS walk fails when the blue appears outside an allowlisted selector — **done.** the blue at #3B82F6 with `tests/colour-law.test.ts` walking every stylesheet and failing a fifth use; proved by planting one and watching it name the file and selector
- [x] K21.8 (core) Retire the orange: every use in `kit.css`, `state.css` and the station stylesheets becomes the neutral primary or a verdict token. · test: a walk over the stylesheets fails on any warm hue in a chrome selector — **done.** the orange retired: three registry values, and the three marks that were drawing a verdict in the loudest chrome colour are now `--pass` and `--info`
- [x] K21.9 (core) Rebuild `design/kit.css` on the tokens: button, icon button, input, select, tabs, sidebar item, tree row, table, panel and dock, toolbar, menu, tooltip, dialog, toast, badge, empty state, skeleton, status bar, split pane. · test: `tests/kit.test.tsx` renders every component in every state and asserts the classes and attributes the gallery expects — **done.** twenty primitives under `components/kit/`, every value a token, every state declared against both the live pseudo-class and `data-kit-state` so the gallery photographs the real hover
- [ ] K21.10 (core) Type scale and density: the Geist scale in tokens, three densities (compact, regular, comfortable), and the row heights they imply. · test: a density test asserts the row height and font size per density
- [ ] K21.11 (core) Motion tokens: durations and curves for hover, panel, dialog and the drawer, with `prefers-reduced-motion` honoured at the token level so a component cannot ignore it. · test: a reduced-motion test asserts zero transition duration when the media query is set
- [ ] K21.12 (core) Icon set: replace the ad-hoc glyphs in `components/Glyphs.tsx` with one set at one stroke width and one grid. · test: a test asserts every icon is on the 16/20 px grid and has a name
- [ ] K21.13 (core) The logo in A3: one mark, monochrome, working at 20 px. · test: rendered in the gallery at three sizes, each with alt text
- [x] K21.14 (core, new) The dev-only component gallery at `src/renderer/src/stations/gallery/` (not in the rail unless a dev flag is set). · test: a capture of the gallery at 1440 with a probe listing every component drawn — **done.** `#gallery=dark` and `#gallery=light`, not a station and not in `STATIONS`, 20 sections and 100 labelled specimens with both themes side by side
- [x] K21.15 (core) Extend `scripts/emit-tokens.mjs --check` to forbid raw colours: any hex, `rgb()`, `hsl()` or named colour outside `tokens.generated.css` fails the check. · test: the check exits non-zero on a stylesheet with a hex and zero on the tree — **done.** `rawColours()` wired into `tokens:check`, which found eight real offences in the tree (four verdict washes, four shadows and scrims) and now fails on a hex, an `rgb()`, an `hsl()` or a named colour; proved both ways
- [ ] K21.16 (core) Extend the same check to forbid raw spacing outside the 4 px grid in margin and padding. · test: the check names the file and line of an off-grid value
- [ ] K21.17 (core) `docs/design/tokens.md`: every token, its value in both themes, and what it may be used for. · test: `tests/tokens-doc.test.ts` fails when the doc and `tokens.ts` disagree
- [ ] K21.18 (core) Rewrite `DESIGN.md` for A3: the five rules stay, the token table, the layout, the colour law, the motion law, and what "cheap" means. · test: `tests/design-doc.test.ts` fails when a token named in the guide does not exist
- [ ] K21.19 (core) Update `docs/licenses.md` with the fonts (OFL) and every asset the redesign introduces. · test: the licence row exists for every vendored asset
- [ ] K21.20 (core) A contrast gate per token pair, light and dark, in `tests/contrast.test.ts`. · test: every pair the kit uses is asserted, and a deliberately bad pair fails
- [ ] K21.21 (core) A focus-visible gate: every interactive component shows a focus ring in the gallery and in one real station. · test: `tests/focus.test.tsx` tabs through the gallery and asserts the ring on each control
- [ ] K21.22 (core) The shell's spacing and type migrated to the tokens in `components/Rail.tsx`, `IterationStrip.tsx`, `StatusBar.tsx`. · test: typecheck, `tokens:check`, and a capture of the shell at 1440 with its probe
- [ ] K21.23 (core) A visual regression baseline: the gallery captured at 1440 and 1280, dark and light, into `docs/design/screens/baseline/`. · test: the captures exist with probes and a rerun is byte-identical
- [ ] K21.24 (core) The reduction pass on the shell: remove the "Inspector width" slider from the top bar, the "no project / no world / no run pair" chip row, and the duplicate ⌘K hint. · test: a DOM test asserts none of the three is present and each has a home elsewhere
- [ ] K21.25 (core) Text-never-clips: every label truncates with an ellipsis and a tooltip rather than wrapping into a second clipped line at 1280. · test: a 1280 capture of each station is asserted to have no horizontal overflow and no clipped string in its probe
- [ ] K21.26 (core) Chunk gate: `pnpm gate` green, the gallery captured, `docs/design/audit.md` and `references.md` written. · test: the gate log and the frames are in the tree and named in the row

**Gate.** Every token in both themes, the kit on the tokens, the gallery captured, `tokens:check`
forbidding raw colours and off-grid spacing, and `DESIGN.md` describing A3. A screen in K25 that
needs a component the kit lacks stops and adds it here first.

---

## 6. K22. Settings and models — 20 steps, 1.5 nights

**Goal.** A settings window a Cursor user recognises, and a models page that lists, tests and assigns
models instead of one provider row.

**Builds on.** `components/SettingsSheet.tsx`, `components/CredentialsPanel.tsx`,
`components/UpdatePanel.tsx`, `src/main/credentials/`, `src/shared/agent.ts` (provider kinds),
`design/settings-store.ts`, `design/settings-rules.ts`, `design/shortcuts.ts`.

**Steps.**

- [ ] K22.1 (core, new) A settings window replacing the sheet: a left section list, a right pane, search, and Escape to close. · test: `tests/settings-window.test.tsx` opens it from the rail and walks every section by keyboard
- [ ] K22.2 (core) General: language, startup behaviour (reopen last project), default new-task mode. · test: a test asserts each setting persists across a store restart
- [ ] K22.3 (core) Appearance: theme (light, dark, system), density, UI font size, and reduced motion. · test: each control changes the rendered tokens and survives a restart
- [ ] K22.4 (core) Models: the provider list with Anthropic, an OpenAI-compatible gateway, NIM, Gemini, OpenRouter, local Ollama and an LM Studio preset. · test: every provider row renders, and the two cloud ones stay disabled with `coming soon`
- [ ] K22.5 (core) A test button per model that makes one real call and reports latency or the exact refusal. · test: a mocked transport proves the pass and the refusal paths; a real call is recorded by hand in `docs/design/models.md`
- [ ] K22.6 (core) Model per task: agent, fast edits, judge, embeddings — each its own row, each defaulting to the agent's model. · test: the store holds four slots and the agent reads the right one per call
- [ ] K22.7 (core) Integrations / MCP: the list K23 fills, with an empty state that says what an MCP server buys. · test: the empty state renders and the list shows a server's tools once one is added
- [ ] K22.8 (core) Skills: the list K23 fills, with the three built-ins named. · test: the list renders from the skills directory
- [ ] K22.9 (core) Shortcuts: a searchable table of every binding, with a conflict check, and a reset to defaults. · test: `tests/shortcuts.test.ts` proves no two live bindings collide after an edit
- [ ] K22.10 (core) Remote: the SSH host list K23 fills, with its empty state. · test: the list renders and a host row shows its state
- [ ] K22.11 (core) Privacy: redact on export, allow cloud, telemetry off — moved out of the old sheet with the same behaviour. · test: the three toggles keep their current semantics and the redaction test still passes
- [ ] K22.12 (core) Updates: the existing update row, mounted here with its channel and check. · test: the row is reachable from the window and the check reports its status
- [ ] K22.13 (core) About: version, commit, build time, the runtime, the licence list, and the crash-report folder. · test: the values match `build-info.json`
- [ ] K22.14 (core) Reset all settings, with a confirm that names what it does not touch (projects, credentials). · test: a reset restores defaults and leaves credentials in place
- [ ] K22.15 (core) Import and export settings as one JSON file, with a version field and a refusal for an unknown version. · test: export, wipe, import, and the settings round-trip; an unknown version is refused with a sentence
- [ ] K22.16 (core) Every settings section renders in light and dark and at 1280 without clipping. · test: captures of each section, four frames, with probes
- [ ] K22.17 (core) The agent pane's "no model" state links to Models. · test: the link opens the window at that section
- [ ] K22.18 (core) Migrate the old sheet's stored settings forward without loss. · test: a fixture of the old store loads into the new one with every value intact
- [ ] K22.19 (core) The axe pass over the settings window. · test: zero serious findings, wired into the existing axe suite
- [ ] K22.20 (core) Chunk gate: `pnpm gate` green and the settings window captured in both themes. · test: the gate log and the frames are in the tree

**Gate.** A person can set a theme, pick a model per task, test it, edit a shortcut, export settings,
and reset them, without a terminal and without a JSON file they have to hand-edit.

---

## 7. K23. Integrations — 34 steps, 3 nights

**Goal.** Kepler stops being an island: it uses outside tools through MCP, shows git, exposes its own
physics judgement as an MCP server, runs saved skills, and reaches a remote machine and the Hub.

**Order is the owner's and the audit's:** MCP client first (it is the differentiator and it buys the
robotics servers for free), then Git, then the MCP server, then skills, SSH, the Hub and the log
readers.

### 7a. MCP client (core) — 9 steps

- [ ] K23.1 (core, new) `src/main/mcp/client.ts` on `@modelcontextprotocol/sdk`, pinned, with stdio transport. · test: a fixture stdio server lists its tools and one call returns its result
- [ ] K23.2 (core) Streamable HTTP transport beside stdio. · test: a local HTTP fixture server answers a list and a call
- [ ] K23.3 (core) Server registry: add, edit, remove, enable, with the config in the settings store and secrets in the keychain. · test: add a server, restart, and it is still there with its secret
- [ ] K23.4 (core) Per-tool approval: first use of a tool asks, the answer is remembered per server and tool. · test: an unapproved tool is refused, an approved one runs, and the decision survives a restart
- [ ] K23.5 (core) Tools folded into the agent's tool surface with their MCP names as stable ids. · test: the agent calls an MCP tool through the same loop that runs `read_file`
- [ ] K23.6 (core) The Hugging Face MCP server as the first preset, one press to add. · test: the preset appears, and with no network it reports the connection refusal in a sentence
- [ ] K23.7 (core) The Integrations section of settings lists servers, their transport and their tool counts, with a test button per server. · test: the section renders a fixture server and its tool count
- [ ] K23.8 (core) Failure sentences: a server that dies mid-call, a bad handshake and a version mismatch each produce a named sentence. · test: three fixtures, three sentences, no raw stack in the UI
- [ ] K23.9 (core) `docs/mcp.md`: what a server is, how approval works, the preset list and the security model. · test: the doc's claims match the tests by name

### 7b. Git (core) — 8 steps

- [ ] K23.10 (core, new) `src/main/git/` on `simple-git`: status, stage, unstage, commit, branch list, checkout, and the refusal path for anything the policy forbids. · test: a temp repo runs the whole sequence through the main process
- [ ] K23.11 (core, new) The git bar in the shell, adapted from OpenHands' `git-control-bar` with its notice kept. · test: the bar shows the branch, the dirty count and the actions for the current project
- [ ] K23.12 (core) A diff view for the working tree, unified and split, using OpenHands' diff viewer or `git-diff-view` with its notice. · test: a real modified file renders its diff with the changed lines marked
- [ ] K23.13 (core) Commit from the bar, with a message box, the staged list, and the policy refusing a forbidden path. · test: a commit lands in the temp repo and the refusal is a sentence
- [ ] K23.14 (core) Clone a GitHub repository by URL into a chosen folder, with progress and a cancel. · test: a local bare repo stands in for GitHub and the clone completes; a bad URL is refused
- [ ] K23.15 (core) Branch switch with a dirty tree: the refusal names the files. · test: the refusal lists the paths and nothing is lost
- [ ] K23.16 (core) The physical diff beside the source diff, already built in K12, is now reachable from the same view. · test: both diffs render for a change that has both
- [ ] K23.17 (core) `docs/git.md`: what the bar can and cannot do (no merge UI, no force push, no rebase of committed work). · test: the doc's refusals are exercised by the tests it names

### 7c. MCP server (later) — 5 steps

- [ ] K23.18 (later, new) `src/main/mcp/server.ts` exposing `physics_checks`, `verdicts` and `ab_eval` over stdio. · test: an MCP client in the test suite lists all three and calls each
- [ ] K23.19 (later) A claim's verdict is returned with its evidence paths, never a bare boolean. · test: the response carries the report path and the finding codes
- [ ] K23.20 (later) The A/B evaluation tool refuses an ineligible comparison the same way the UI does. · test: an impostor pair is refused with the same code
- [ ] K23.21 (later) A one-press "expose to Claude and Cursor" that writes the client config for the user. · test: the written config is valid JSON and names the right binary
- [ ] K23.22 (later) `docs/mcp-server.md` with the tools, their inputs and their refusals. · test: every documented tool exists in the server's list

### 7d. Skills (core) — 5 steps

- [ ] K23.23 (core, new) `src/main/skills/`: a skill is a folder with `SKILL.md` and optional scripts, loaded from `.kepler/skills` and the user's directory. · test: a skill folder loads, its steps parse, and a malformed one is refused by name
- [ ] K23.24 (core) Three built-in skills: audit a new URDF, set up an A/B, preflight hardware. · test: each runs end to end against the fixtures it names
- [ ] K23.25 (core) Skills in the agent: a skill is a named sequence the agent can run, with each step visible in the transcript. · test: the URDF skill produces the same findings the manual path does
- [ ] K23.26 (core) The Skills section of settings: list, enable, edit the folder, remove. · test: the list reflects the directory and a removal deletes only the skill
- [ ] K23.27 (core) `docs/skills.md` with the format and the three built-ins. · test: the documented format parses a fixture written to it

### 7e. SSH, Hub, log readers (later) — 7 steps

- [ ] K23.28 (later, new) SSH remote: connect, list a project's files, run a command, and sync a folder, on `ssh2`. · test: a local sshd fixture connects and runs one command
- [ ] K23.29 (later) The remote appears in the project picker with its own state. · test: selecting it shows the remote's files, not the local ones
- [ ] K23.30 (later, new) Hugging Face Hub browser: search models and datasets, download, push, with the token from the keychain. · test: a fixture API serves a search and a download; a push is refused without a token
- [ ] K23.31 (later) A downloaded dataset lands where the Data station reads it and is reported as external. · test: the station reads it and names its source
- [ ] K23.32 (later, new) TensorBoard log reader: parse event files and plot scalars in the train station. · test: a fixture event file produces a chart with the right points
- [ ] K23.33 (later) `trackio` reader beside it. · test: a fixture run directory produces the same shape of chart
- [ ] K23.34 (core) Chunk gate for the beta slice (7a and 7b): `pnpm gate` green, MCP and git captured. · test: the gate log and frames are in the tree

**Gate.** A person connects the Hugging Face MCP server, approves one of its tools, uses it from the
agent, and commits the result from the git bar — without a terminal. The rest of K23 is `later` and
does not block the beta.

---

## 8. K24. Agent depth — 30 steps, 2.5 nights

**Goal.** The agent earns the Cursor comparison: it plans, it checkpoints, it can be steered, it knows
about the robot and the run, and a person can find what happened last week.

**Builds on.** `src/main/code/` (tools, accept gate, policy), `src/main/agent/`,
`src/main/transcript/`, `components/OperationPane.tsx`, `components/ProposalCard.tsx`, the editor at
`src/renderer/src/editor`, `design/shortcuts.ts`.

**Steps — core (the beta slice).**

- [ ] K24.1 (core) Per-turn checkpoints: every agent turn records the files it touched and their prior bytes. · test: a turn that writes two files restores both byte for byte
- [ ] K24.2 (core) A checkpoint list in the agent pane, with restore to any turn and a refusal when a file changed since. · test: restoring turn 2 after a manual edit refuses and names the file
- [ ] K24.3 (core) Plan mode: the agent proposes a plan as a list, and edits are blocked until a person approves it. · test: in plan mode a `propose_edit` is refused; approving runs the same plan and the edits land
- [ ] K24.4 (core) Queue a message while the agent is running, and steer: the queued message lands at the next step boundary, not mid-tool. · test: a queued message arrives at the boundary in the transcript order
- [ ] K24.5 (core) @-mentions in the composer: files and folders from the tree, and the physical three — `@robot`, `@episode`, `@run` — each resolving to an id the tools understand. · test: each mention resolves and the agent's tool call carries the id
- [ ] K24.6 (core) Rules: `AGENTS.md` at the project root and `.kepler/rules/*.md`, read into the system prompt with their source path, and shown in the pane when they apply. · test: a rule file changes the prompt and the pane names the file
- [ ] K24.7 (core) Chat history: sessions listed by project and date, with search over the transcript store. · test: a search finds a phrase from a recorded session and opens it
- [ ] K24.8 (core) The composer's inline context strip: what the agent can see right now (folder, robot, dataset, run), with one click to remove each. · test: removing one changes the tool surface the next turn gets

**Steps — later.**

- [ ] K24.9 (later) Inline edit: ⌘K on a selection in Monaco opens a small prompt and shows a diff before applying. · test: an edit in the editor is proposed, accepted and undoable
- [ ] K24.10 (later) The palette moves to ⌘⇧P **if the owner approves** (see `QUESTIONS-FOR-CAPY.md`). · test: the binding test asserts the chosen map and no collision
- [ ] K24.11 (later, new) The timeline: one playhead that scrubs video, joint traces and the 3D scene together, evaluated against embedding the Rerun web viewer versus building on the existing episode store. · test: scrubbing to t moves all three and the probe reads the same t
- [ ] K24.12 (later, new) The plot panel on uPlot: episode signals, multi-series, cursor sync with the timeline. · test: a fixture series draws and the cursor reads the same x across two plots
- [ ] K24.13 (later) Subagents: a task the agent can hand to a second instance and read back. · test: a fixture task runs to completion and its result appears in the parent transcript

**Steps — closing the thirteen (each names its states, its frames and its doc paragraph).**

- [ ] K24.14 (core) Checkpoints: the three states — no checkpoint yet, a restore refused because a file changed, a restore done — captured at 1440, with `docs/agent.md` naming all three. · test: `tests/checkpoint-states.test.tsx` renders each and the capture probe reads the same state
- [ ] K24.15 (core) Plan mode: no plan, a plan awaiting approval, a plan approved — captured, documented. · test: the three states render and the blocked-edit sentence is asserted
- [ ] K24.16 (core) Queue and steer: a queued message waiting, one landing at a boundary, one cancelled — captured, documented. · test: the three states render and the order in the transcript is asserted
- [ ] K24.17 (core) @-mentions: an unknown id, a robot with no episode, and a resolved set — captured, documented. · test: each state renders its sentence and a resolved mention carries its id
- [ ] K24.18 (core) Rules: no rules file, two files that disagree, one that applies — captured, documented. · test: the disagreement is shown with both paths
- [ ] K24.19 (core) History: no sessions, a search with no results, a search that opens a session — captured, documented. · test: the three states render and the opened session is the one found
- [ ] K24.20 (core) The context strip: empty, one item removed, everything removed — captured, documented. · test: the tool surface changes with each removal
- [ ] K24.21 (later) Inline edit: no selection, a proposal, a rejected proposal — captured, documented. · test: the three states render and the rejection restores the buffer
- [ ] K24.22 (later) The palette move to ⌘⇧P, approved by the owner on 2 December. · test: `tests/shortcuts.test.ts` asserts ⌘⇧P opens the palette, ⌘K opens inline edit, and nothing collides
- [ ] K24.23 (later) The timeline: no episode, an episode with no video, a scrubbed episode — captured, documented, with the Rerun evaluation's decision recorded. · test: the decision is a paragraph in `docs/agent.md` and the scrub moves all three streams
- [ ] K24.24 (later) The plot panel: no series, one series, two with a synced cursor — captured, documented. · test: the cursor reads the same x on both plots
- [ ] K24.25 (later) Subagents: a task queued, one running, one that failed — captured, documented. · test: each state renders its sentence and the failure names the reason
- [ ] K24.26 (core) `docs/agent.md`: the thirteen features, their states, their tests and their limits in one page. · test: the page names every feature and the test that owns it
- [ ] K24.27 (core) The captures manifest for the thirteen, dark and light, 1440 and 1280, into `docs/design/screens/agent/`. · test: the manifest lists every frame and every frame exists
- [ ] K24.28 (core) The axe pass over the agent pane in every state, both themes. · test: zero serious findings, wired into the existing axe suite
- [ ] K24.29 (core) Failure sentences: every one of the thirteen has a named sentence for its worst state, in the same vocabulary. · test: a table test asserts one sentence per feature and no raw stack text
- [ ] K24.30 (core) Chunk gate: `pnpm gate` green, the frames in the tree, `docs/agent.md` complete. · test: the gate log and the manifest are named in the row

**Gate.** Checkpoints restore, plan mode blocks edits, a queued message lands at a boundary, and
`@robot` reaches a tool with a real robot id. Inline edit and the timeline are `later` and do not
block the beta.

---

## 9. K25. Apply A3, one screen at a time — 26 steps, 2 nights

**Goal.** Every screen looks like it came from the same lab, in light and dark, at 1440 and 1280, with
its nine states, and no text clipped.

**Order** is the brief's: the shell, then Home, Project, Code, Visualise, Data, Train, Replay,
Evaluate, Deploy, Agent, Settings, onboarding.

**Steps.**

- [ ] K25.1 (core) The shell: rail, top bar, docks, status bar, palette — A3, with the debug controls gone. · test: captures at 1440 and 1280 in both themes, probes beside them
- [ ] K25.2 (core) Home (the loop): the question, the composer, the switch, the suggestions. · test: nine states captured, the idle frame shows one question and one composer and nothing else
- [ ] K25.3 (core) Project. · test: nine states, four frames, no clipping
- [ ] K25.4 (core) Code, including the physical diff and the git bar. · test: nine states, the diff legible in both themes, AA contrast on the change colours
- [ ] K25.5 (core) Visualise. · test: nine states, the 3D viewport keeps its aspect at both widths
- [ ] K25.6 (core) Data. · test: nine states, a raw path never renders in red
- [ ] K25.7 (core) Train. · test: nine states, the chart readable in both themes
- [ ] K25.8 (core) Replay, with the cross-sim panel and the attribution panel. · test: nine states, both panels reachable
- [ ] K25.9 (core) Evaluate. · test: nine states, the verdict colours are the most saturated thing on the screen
- [ ] K25.10 (core) Deploy. · test: nine states, the halt and the refusal both legible
- [ ] K25.11 (core) Agent pane. · test: nine states, the keyless state names what to do
- [ ] K25.12 (core) Settings window. · test: nine states per section is one frame each in both themes
- [ ] K25.13 (core) Onboarding and first launch. · test: the two screens in both themes, the Gatekeeper note still present
- [ ] K25.14 (core) Motion pass: hover 120 ms, panels 140 ms, dialogs 160 ms, nothing bouncy, all of it off under reduced motion. · test: a reduced-motion run of the shell records zero transitions
- [ ] K25.15 (core) Focus pass: every interactive element has a visible ring, and the tab order follows the reading order on every station. · test: the keyboard walk from `docs/accessibility.md` is repeated and passes
- [ ] K25.16 (core) Density pass: the 32 px row, the 32 px control, the page padding — measured, not eyeballed. · test: a measurement test asserts the computed heights in the rendered DOM
- [ ] K25.17 (core) Empty states: every station's first state names what to do in one line and one action. · test: the states table in `docs/surfaces.md` has no "Not built" left for a mounted surface
- [ ] K25.18 (core) The light theme pass, screen by screen, with the verdict hues re-tuned for white. · test: AA on every pair, and the axe pass in light
- [ ] K25.19 (core) Before and after frames for every screen into `docs/design/screens/`, dark and light, 1440 and 1280. · test: the manifest lists every screen and every frame exists
- [ ] K25.20 (core) `REDESIGN-REVIEW.md`: the shell and the demo screen side by side with Cursor, for the owner. · test: the file names its frames and its judgement
- [ ] K25.21 (core) No layout shift: every station's first paint is stable from first frame. · test: a measured CLS of 0 on each station
- [ ] K25.22 (core) 60 fps scroll on the two long lists (the rail and the episode table). · test: a scroll trace with no frame over 16.7 ms at 1440
- [ ] K25.23 (core) The zoom pass at 200 %: no clipping, the rail collapsed and named, the tables scroll. · test: captures at 200 % with probes, and the axe pass there
- [ ] K25.24 (core) `docs/design/screens.md` explains what each screen is for and its nine states. · test: the doc names every screen and the test that owns its states
- [ ] K25.25 (core) The claims guard for design copy: no superlative, no unmeasured speed claim. · test: `tests/claims-guard.test.ts` extended and green
- [ ] K25.26 (core) Chunk gate: `pnpm gate` green, the axe pass clean in both themes, the capture manifest complete. · test: the gate log and the manifest are in the tree

**Gate.** A person who has never seen Kepler can open it in light or dark, at 1280 or 1440, and every
screen looks like the same product. Nothing is clipped, nothing is a raw colour, and the demo screen
is worth screenshotting for the landing page.

---

## 10. K26. Coming soon labels and the final pass — 10 steps, 0.5 night

**Goal.** Every unbuilt thing is labelled in the UI and the docs, and the release passes
accessibility, performance and the packaged smoke with the new design.

**Steps.**

- [ ] K26.1 (core) The `coming soon` literal extended to: our cloud models, cloud agents, the web search tool, cloud GPUs, Isaac, MCAP import, Rerun SDK import, W&B, ROS 2, teams. · test: `tests/coming-soon.test.tsx` fails when any of the eleven loses its label or its reason
- [ ] K26.2 (core) Each labelled thing has a surface where a person would look for it, with the label and no fake control. · test: the eleven surfaces render, each naming what it waits on
- [ ] K26.3 (core) `docs/limitations.md` gains a section listing the eleven with the same words. · test: the doc and the UI test read the same literal
- [ ] K26.4 (core) The full accessibility pass: axe over every surface in both themes, zero serious. · test: the axe suite, and the packaged run at both widths
- [ ] K26.5 (core) The performance pass: 60 fps scroll, no layout shift, first paint under 150 ms on each station. · test: the perf rows carry measured numbers with their logs
- [ ] K26.6 (core) The packaged smoke through the new shell: 39 of 39 stays 39 of 39. · test: `pnpm smoke:packaged` log in the row
- [ ] K26.7 (core) The release note rewritten for the redesign: what changed, the frames, the numbers. · test: `tests/launch-docs.test.ts` and `claims-guard` green
- [ ] K26.8 (core) `PROGRESS.md`: the addendum's own run report. · test: the counters match the plan's checkboxes
- [ ] K26.9 (core) The tag: `kep-1.0.0-beta.1` locally, with the dmg sha in the note. · test: `git tag -l` shows it and the note carries the sha
- [ ] K26.10 (core) Chunk gate and stop. · test: `pnpm gate` green at the tag, and no work starts after it without a new plan

**Gate.** Every unbuilt thing is labelled, the axe pass is clean in both themes, the packaged smoke is
green, and the note describes the product that exists.

---

## 11. What this plan does not do

- **Tab completion.** It needs a fast completion model we do not control for free; SKIP for the beta.
- **An extension marketplace.** SKIP.
- **Accounts, OAuth, SSO, teams as a feature.** No backend; label only.
- **An agent browser tool.** SKIP.
- **A second physics engine.** PyBullet does not install on this Mac; the solver variant stays and the
  true two-engine comparison is `coming soon`, already labelled.
- **A UI redesign of anything not listed here.** K25 is the list.

---

## 12. Risks, with the assumption stated

1. **The light theme doubles the surface of every screen.** Assumption: the tokens do the work and
   K25.18 is a pass, not a rewrite. If a screen needs more than its frames redone, it stops and says
   so rather than shipping a half-lit screen.
2. **OpenHands is a moving target.** Its components are copied by hand, not vendored as a dependency,
   so a rename upstream costs nothing. The notice stays in the file.
3. **The MCP SDK's licence is mid-transition.** Pinned version, licence recorded, and if the pinned
   tag turns out to be Apache-2.0 the notice says so. This is checked in K23.1 and recorded in
   `docs/licenses.md`.
4. **`ros2_mcp` is MPL-2.0.** A preset that connects only; no file copied. If a preset needs a codec
   from it, the answer is no.
5. **The timeline is the largest single unknown.** Rerun's web viewer may or may not embed cleanly in
   Electron; K24.11 is written as an evaluation with a decision and a fallback (extend the existing
   episode store), not as a promise.
6. **Eleven and a half nights is the honest total**, and the beta cut in §15 is about eight. If the
   owner wants six, the cut is K23 and K24 entirely — which would leave the product looking like
   Cursor and behaving like a viewer, and that is a decision for the owner, not a silent trim.

---

## 13. The open decision, for `QUESTIONS-FOR-CAPY.md`

**Inline edit wants ⌘K, which opens the command palette today.** The recommendation is to move the
palette to ⌘⇧P, as Cursor does, and give ⌘K to inline edit. This changes a binding every existing user
has learned, so it is the owner's call. K24.10 is written as conditional on that answer.

---

## 14. Estimates, stated honestly

| chunk | steps | nights | basis |
| --- | --- | --- | --- |
| K21 Design system | 26 | 2 | 13 steps a night is what the launch run managed on a well-specified chunk |
| K22 Settings and models | 20 | 1.5 | 20 steps, one window, one page per section |
| K23 Integrations | 34 | 3 | the MCP client and git are 17 steps of real code; the rest is 17 more |
| K24 Agent depth | 30 | 2.5 | eight core features, each with its own states and tests |
| K25 Apply A3 | 26 | 2 | thirteen screens, nine states each, two themes, two widths |
| K26 Labels and final pass | 10 | 0.5 | labels, three passes, the note and the tag |
| **total** | **146** | **11.5** | |

**After the beta** (about 8 nights): K23.18–K23.22 (the MCP server), K23.28–K23.33 (SSH, the Hub and
the log readers), K24.9–K24.13 (inline edit, the timeline, the plot panel, subagents), and the palette
move if the owner says yes.

---

## 15. The beta cut, in the order it should run

1. **K21** — the tokens and the kit. Nothing else can be built on the old ones.
2. **K22** — settings and models, because a person cannot configure the product without it.
3. **K23.1–K23.9 (MCP client)** — the differentiator, and it buys the robotics servers for free.
4. **K23.10–K23.17 (Git)** — the basic a Cursor user expects.
5. **K24.1–K24.8 (agent core)** — checkpoints, plan mode, queue and steer, mentions, rules, history.
6. **K25** — the screens.
7. **K26** — labels, passes, note, tag.

Everything not in that list is `later`, and the addendum's own progress report says so when the beta
ships.
