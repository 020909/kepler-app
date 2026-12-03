# Handoff K29: live comparison against the five apps, 3 December 2026

Last commit before this file: `1f19913c1` on `backup/main`, gate green (3082 tests).
The owner rates Kepler **6.5/10** and says nothing *real* has changed: K25–K28 were polish
(sizes, hidden text, restyled cards). The next session must change how Kepler **behaves**, not
only how it looks.

## Read first
`DESIGN.md`, `docs/design/sota-study.md` (stylesheet numbers from Cursor, Devin, Antigravity),
`docs/design/reference-comparison.md`, `CAPY-UI-REQUESTS.md`, and the memory note
`kepler-ui-taste` (he loves the Settings sheet; hates small grey boxes, explainer text,
dense forms; picks components on 21st.dev).

## The five apps (all installed on this Mac)
| App | Path | What to study |
| --- | --- | --- |
| **Cursor — agents window** (top priority) | `/Applications/Cursor.app` | The agents window, not the IDE: sidebar of agents, the composer, how a run streams, review/diff, background agents |
| **Devin — agents** (top priority) | `/Applications/Devin.app` | Session list, the agent's plan and progress, how it asks for approval, the workspace panes |
| Antigravity (app) | `/Applications/Antigravity.app` | Agent manager / mission control view |
| Antigravity IDE | `/Applications/Antigravity IDE.app` | Editor + agent side panel |
| JetBrains Air | `~/Applications/Air.app` | Agent flow, task list, diff review |

Their stylesheets can be read for measurements (`.../Contents/Resources/app/out/vs/...css`); never
copy closed-source code into Kepler. Ideas and measurements only, rebuilt in Kepler's own CSS.
Open-source references (T3 Code, OpenHands, OpenWork in `~/Desktop/kepler-refs`) can be ported with
licence notices.

## Method (do it in this order)
1. **Capture with computer use.** For each app: launch it, screenshot every state of the main
   flow: empty, typing in the composer, a run in progress, a run finished, an error, the review/diff,
   settings, the sidebar collapsed. Do not sign in to anything, do not send prompts that cost money,
   do not change their settings. Save frames to `docs/design/sota-frames/<app>/<state>.png`.
2. **Capture Kepler in the same states** with `npx electron scripts/capture-surface.mjs`
   (scenes: `demo-loop-1280x800`, `state-partial-1280x800`, `demo-*`, `code-change-1440x900`,
   `pusht-data-1440x900`, `settings-1280x800`).
3. **Write `docs/design/sota-gaps.md`**: one table per flow, a row per action/button/state:
   what Cursor/Devin do, what Kepler does, the gap, the fix. Cover behaviour: what appears on
   hover, what animates, what is hidden until needed, keyboard shortcuts, how progress streams,
   how approval is asked, how errors look, empty states, the order things appear in.
4. **Fix the biggest behavioural gaps first** (likely: Home → run → result as one agent
   thread like Cursor's agents window; a sidebar of runs/agents rather than stations-only; a
   review/diff flow; progress that streams). Then visuals. Before/after screenshots per fix.
5. Rate each screen honestly against Cursor/Devin at the end. No inflated numbers.

## Rules (unchanged)
- Prefix commands: `export PATH=$HOME/.nvm/versions/node/v24.15.0/bin:$PATH`.
- `pnpm gate` before every commit; never weaken tests. CSS uses tokens only (`pnpm tokens:check`;
  no custom `--vars`, no raw colours). Push only `git push origin HEAD:backup/main`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Capy owns `src/main/`, `src/shared/`, `scripts/` (except `capture-surface.mjs`), `fixtures/`.
  Claude owns all UI. Check `CAPY-UI-REQUESTS.md` at start and end. Never merge `capy/features`.
  Note: Capy has been committing straight onto `main` in this checkout.
- One line of text, the full sentence on hover. No explainer copy.

## Done in K27–K28 (do not redo)
⌘B sidebar toggle; Cursor-size sidebar rows; compact station headers; status bar with git branch;
inspector hides unmeasured rows; one-sentence empty states; Train: Hypothesis/Run widget cards,
Fit behind a disclosure; Data: Leads-style table; Code: one-bar header, 21st File Tree, working-tree
diff (unified/split); Settings: MCP servers and Skills; Record hides checks until connected;
Visualise filter in one row and chips on the 3D view; Replay cross-sim chips.

## Known open items
Visualise's arrival line and amber "sync assumed" chip; Code › Change composer form; Project's
row of shortcut buttons that repeats the sidebar; cards under Train; light theme not re-checked.
