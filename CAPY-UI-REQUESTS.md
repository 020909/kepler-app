# UI requests — from the features lane

Claude owns every pixel. This file is the contract for what the features in `capy/features` need on
screen: the data shape, the call, and the screen it would appear on. Nothing here has been drawn.

Rules I kept while building the engines: no file under `src/renderer/`, no CSS, no change to any
existing on-screen text. Every sentence an engine returns is **placeholder copy** — the fact is
tested, the wording is yours.

## 1. Git bar

**Screen:** the top bar or the floor bar, beside the branch name. One row.

**Data:** `window.kepler.gitStatus({ root })` → `GitStatus`
(`src/shared/git.ts`): `branch`, `detached`, `upstream`, `ahead`, `behind`, `changes[]`
(`path`, `from`, `kind`, `staged`, `unstaged`), `clean`, `sentence`.

**Actions:** `gitStage({root, paths})`, `gitUnstage`, `gitCommit({root, message})`,
`gitBranches({root})`, `gitCheckout({root, branch})`, each returning `{ok, value}` or
`{ok: false, refusal: {code, sentence}}`. Print `refusal.sentence` under the control that was pressed.

**Placeholder sentences to rewrite** (in `src/shared/git.ts`, `src/main/git/index.ts`):

- status line: `main · 3 paths changed · 1 staged · 2 untracked · ahead 1`
- not a repository: "this folder is not a git repository, so there is no branch to show…"
- dirty checkout: "`feature` was not switched to: 1 path has changes that are not committed (…)…"
- nothing staged: "nothing is staged, so there is no commit to make; stage a path first…"
- empty message: "a commit needs a message, and the message box is empty…"

**Clone:** `gitClone({url, folder})` → `{id}`, then `onGitClone(listener)` events
(`phase`, `percent`, `state: 'running'|'done'|'failed'`, `folder`, `branch`, `refusal`), and
`gitCloneCancel({id})`. One progress row and one cancel.

## 2. Diff view

**Screen:** a drawer or the Code station, unified by default with a split toggle.

**Data:** `gitDiff({root, staged?, paths?})` → `{ok, value: GitDiff}`. `GitDiff.files[]` carries
`path`, `from`, `status`, `binary`, `hunks[]` with `header`, both ranges and `lines[]`
(`kind: 'context'|'added'|'removed'`, `text`, `oldLine`, `newLine`). Unified and split render the same
hunks; the split's pairing is a view concern.

**Placeholder:** `1 file · +2 −1`, `no changes`.

## 3. Integrations (MCP) section in Settings

**Screen:** a section in the settings window's list.

**Data:** `mcpList()` → `{servers[], sentence, presets}`. A server row shows `name`, `transport`,
`target`, `enabled`, `approved.length`, `hasSecret`, `preset`. Empty state sentence:
"no MCP servers yet; a server gives the agent tools that live outside this application."

**Actions:** `mcpSave(write)` (add or edit; `secrets` go to the keychain, `env` is names only),
`mcpRemove({id})`, `mcpEnable({id, enabled})`, `mcpApprove({id, tool, approved})`,
`mcpTools({id?})` → per server or all, `mcpCall({id, tool, arguments})`.

**Preset:** `presets[0]` is Hugging Face (`https://huggingface.co/mcp`). **Its description is yours to
write** — the data carries a name and a URL and no sentence.

**Placeholder sentences:** in `src/shared/mcp.ts` and `src/main/mcp/client.ts` — the server row
(`Hub · http · 2 tools · 1 approved`), the empty list, and the six failure sentences (missing command,
unreachable endpoint, bad handshake, version mismatch, died mid-call, deadline passed).

## 4. Skills section in Settings

**Screen:** a section in the settings window's list.

**Data:** `skillsList({root})` → `{skills[], sentence, problems[]}`. A skill row: `title`, `id`,
`steps.length`, `tools`, `source` (`project`/`user`/`builtin`), `folder`. `problems[]` is a refusal
per broken folder — show it beside the list, not as a page-level error.
`sentence` for a skill row: `Tidy the logs · 2 steps · read_file, run_command`.
Empty-state sentence: "no skills yet; a skill is a saved procedure the agent can run, one step at a
time." (unreachable while the built-ins exist, kept for the list's own answer).

**Actions:** `skillRead({id, root})` → `{ok, value: SkillView}`; open the folder is a shell call the
settings section would need — say the word and I will add a `skillsReveal` channel rather than have
the renderer build a path.

## 5. Two settings rows I have not added yet

Nothing in this branch touches `SETTINGS_GROUPS`. When K22 lands (model test, model per task, general
rows), every new row will carry `label: '<copy pending> …'` and `description: 'copy pending'`, and the
keys, defaults and behaviour will be listed here for you to write.

## 6. What I did not build, and why

- **Native per-tool agent tools for MCP.** The catalogue's argument type is string/number/boolean and
  an MCP schema is arbitrary JSON. The agent gets one `mcp_call` tool whose description carries each
  approved tool's schema. If you want per-tool rows in the pane, the shared type needs an opaque
  schema field first; that is a features change, not a UI one.
- **A settings form that writes a skill.** Skills are files; editing one belongs in the editor, not
  in a second quieter form.

## From the UI lane (K29)

- **Stop a run.** Cursor, Devin and Antigravity all turn the send button into ■ while an agent works.
  Kepler cannot: the preload has `checkExperiment`, `runExperiment`, `onExperimentProgress` and
  `signExperiment`, and nothing that cancels. Needed: `cancelExperiment()` → `{ok}` that ends the run in
  flight, after which `runExperiment` rejects with a refusal the UI prints on its error card. The
  composer already queues the next sentence while a run works (renderer only), so a cancel is the only
  missing piece. The UI will not fake one.
