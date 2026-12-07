# Kepler design guide

Read this before touching anything in `src/renderer`. It replaces `handoffs/DESIGN-raycast.md`.

Kepler is Cursor for physical AI. It should feel like Cursor's agents window, Linear or Claude Code: calm, dark, sharp, few words. If a screen looks busy, it is wrong.

## The five rules

1. **Few words.** No explainer paragraphs, no "this is what this does" captions, no instructions on the main screen. A label is two or three words. A status is one short phrase ("Not connected", "No run selected"). Long detail goes behind a `<details>` disclosure or a `title` tooltip.
2. **Sentence case, plain English.** "Sign claim", not "ask this machine to sign it". No ALL CAPS labels, no `text-transform: uppercase`. No semicolons or chains of dashes in UI copy.
3. **Mono only for code.** Commands, file contents, hashes and verifier output use `<pre>`, `<code>` or `.mono-code`. Numbers use the sans font with tabular figures (the `.mono` class now does exactly that). Never set a sentence in monospace.
4. **No placeholders.** Never show fake data, demo text or a pre-filled input. If something needs a key, a folder or a robot, show a short empty state with one button that gets it (example: the agent says cloud models are coming soon and runs a script instead).
5. **One look per object.** Use the kit in `src/renderer/src/design/kit.css` before writing new CSS. A new station uses the same header, card, button, tab strip and empty state as the others.

## Tokens

Everything lives in `src/renderer/src/design/tokens.ts`. Run `pnpm tokens:emit` after any change. Never hard-code a colour.

There are two themes and they share one set of names. Dark is the default. Light is chosen by the operating system's `prefers-color-scheme` and overridden by `appearance.theme` in Settings, which sets `data-theme` on the root element; `system` removes it and hands the choice back to the operating system. A theme never adds a token name: the same `--ink` is #EDEDED in one and #0A0A0A in the other.

| Use | Token | Dark | Light |
| --- | --- | --- | --- |
| Window background | `--canvas` | `#0A0A0A` | `#FFFFFF` |
| Recess, code well | `--well` | `#060606` | `#F6F6F6` |
| Sidebar, cards, panels | `--surface` | `#0F0F0F` | `#FAFAFA` |
| Inputs, hovered rows | `--elevated` | `#161616` | `#F1F1F1` |
| Selected row, raised chip | `--card` | `#1F1F1F` | `#E9E9E9` |
| Borders (always 1px) | `--hairline` | `#262626` | `#E2E2E2` |
| Headings, primary text | `--ink` | `#EDEDED` | `#0A0A0A` |
| Body text | `--body` | `#B5B5B5` | `#3F3F3F` |
| Secondary text (lowest level for information) | `--mute` | `#8C8C8C` | `#5C5C5C` |
| Hints, disabled | `--ash` | `#5C5C5C` | `#8A8A8A` |
| Focus ring, active tab, selected chip, playhead | `--focus` | `#3B82F6` | `#3B82F6` |
| Primary emphasis | `--accent` | `#EDEDED` | `#0A0A0A` |
| Label on a filled primary | `--on-accent` | `#0A0A0A` | `#FFFFFF` |
| Verdicts | `--pass` `--warn` `--fail` `--info` | green, amber, red, blue | retuned for white: `#15702F` `#8A5A00` `#B32020` `#1660C0` |

Every one of those pairs is proved at 4.5:1 by `tests/contrast.test.ts`, in both themes. There is no shadow anywhere: depth is the ladder.

**Accent rules.** The chrome has no hue. Orange is retired. `--accent` is the neutral primary, and it is for the one main action on a screen (the Run button in the composer, the agent's send button) and the logo.

**The blue.** `--focus` is `#3B82F6` in both themes and it has exactly four jobs: a focus ring, the active tab, the selected chip, and the playhead. Nothing else may read it — not a primary button, not a hover, not a label — and `tests/colour-law.test.ts` reads every stylesheet in the renderer to hold that. It is the same value in both themes because a focus ring is a shape rather than a word: what it owes is 3:1 against whatever surface it lands on, and it holds that at 4.48:1 on the light theme's darkest rung and 5.51:1 on its lightest.

**The verdict hues are the only saturated colour on the screen.** They are identical in meaning across the two themes and never appear on chrome.

**Type** (K29): the system face (SF Pro), as Cursor sets it; mono (SF Mono) for code, diffs and commands only, never for labels, numbers or file names (numbers use tabular figures). Scale: 11 label · 12 micro · 13 caption and buttons · 14 body · 15 title · 17 section · 24 page and the Home greeting · 28 stat. Weights 400, 500, 600; large text tracks in by 0.015em.

**Spacing**: 4, 8, 12, 16, 24, 32. Page padding 24 to 32. Card padding 16 to 24. **Radius**: 6 small controls, 8 buttons and inputs, 12 cards, 14 the composer and dialogs, full for pills. **Rows**: 32px. Buttons and inputs: 32px. **Motion**: 120ms for hover, 140ms for panels, no bounce, and respect `prefers-reduced-motion`.

## Layout

```
┌──────────────┬────────────────────────────────────────────────┐
│ Sidebar 232  │ ╭ work panel (inset 8, radius 12) ───────────╮ │
│ on the frame │ │ Top bar 48: project / robot / target · ⌘K  │ │
│ logo+folder  │ ├────────────────────────────────────────────┤ │
│ New task     │ │                                            │ │
│ Home         │ │  Station                                   │ │
│ Workbench    │ │                                            │ │
│ Recent runs  │ ├────────────────────────────────────────────┤ │
│ Getting      │ │ Timeline Jobs Diagnostics Logs · status    │ │
│  started     │ ╰────────────────────────────────────────────╯ │
│ Agent ⌘J     │                         (Agent docks right)    │
│ Settings     │                                                │
└──────────────┴────────────────────────────────────────────────┘
```

- **Frame** (`shell.css`, after OpenWork): the sidebar sits on the `--surface` frame; the work area is one inset panel on `--canvas` with a hairline edge and a 12 px radius.
- **Sidebar** (`components/Rail.tsx`): logo and folder, New task, Home, the Workbench stations, **Recent runs** (after T3 Code's thread list), the **Getting started** checklist (after OpenHands; ticked from real state, gone once done), then Agent and Settings. Below 1100 px it collapses to icons and the checklist hides.
- **Top bar** (`components/IterationStrip.tsx` + `ContextBar.tsx`): the context as a breadcrumb (project / robot / target; an unset fact with nothing to pick is not drawn), the runs, and one ⌘K Commands field. The palette is ⌘⇧P, consent ⌘⇧E.
- **Floor bar** (`components/BottomDock.tsx`): the panel tabs on the left, the status on the right, one 28 px bar. The panel opens above it.
- **Home** (`stations/loop`, after OpenHands' launcher): the mark, the question, one line; the composer (one soft card, mode pills, round send); launcher chips (Open folder, Open dataset); a rail of example cards; recent runs. A run is a **thread** (after T3 Code): the person's sentence as a bubble, Kepler's reply, a folded **Working / Worked for 12s** log with one line per step and no per-step time, then the plan and result as cards, the composer pinned to the floor.
- **Code** (`stations/code`): an editor layout — a Cursor-style tree (sans names, chevrons, file icons), Monaco full height (follows the theme), and the right column for bindings, workspace and models.
- **One composer** (K29, after Cursor's Agent/Ask and Antigravity's single box): Home's composer is the only place to type. **Run** asks the loop for a task; **Ask** sends the sentence to the agent, whose conversation (`OperationPane variant="thread"`) fills Home's thread. ⌘J, the sidebar's Agent and the palette open Home in Ask. There is no second chat box.
- **Settings** (`components/CredentialsPanel.tsx`, after T3 Code and OpenWork): a sheet with a grouped section list (General, Agent, Connections, App); the settings registry rendered as grouped rows with a switch, select or field on the right; Models as OpenWork's provider list (status dot, one action per row).

## Components

- **Primitives** (`components/ui/`, copied from T3 Code, MIT, notice in `NOTICE.md`): `Button`, `Select`, `Menu`, `Tooltip`, `Switch`, `Input`, `Textarea`, `Badge`, `Kbd`, `Popover`, `Toggle`. They read Kepler's tokens through the `@theme inline` bridge in `app.css`. New UI uses these first.
- **Settings layout** (`components/ui/settings-layout.tsx`): `SettingsSection` (a title over one grouped card) and `SettingsRow` (name and one line left, control right).
- **Empty state** (`components/EmptyState.tsx`): centred; a 40 px icon tile (Lucide), a 16/600 title, one line, a white primary action and an optional quiet secondary.
- **Cards**: `--surface` on the canvas, a hairline edge, `--radius-lg`. Option cards (Data's ways in, Home's examples) add an icon tile and lift their edge on hover.
- **Selection**: a neutral fill with a 2 px bar; the bar is blue while its list holds the keyboard.
- **Tabs**: a quiet segmented strip; the selected tab is 10 % ink with a top highlight.
- **Buttons**: one system, three kinds. Secondary (the kit default: `--control-rest`, a control border), primary (the one white fill a surface carries) and danger (red words and edge, never a red fill). 28 px tall with an 8 px radius; 24 px with a 6 px radius inside a row. A disabled primary drops its fill. Station buttons keep their own class names for tests and layout; their shape comes from the block at the end of `design/kit.css`. The capture harness audits it: `KEPLER_BUTTON_AUDIT=1` writes every visible button's computed shape beside each frame.
- **Hover label** (`design/hint.ts`, after T3 Code's tooltip): one card for the whole window. Any `title`, any icon-only control's `aria-label`, and any line cut short by an ellipsis shows here after 450 ms, and the next one within 400 ms opens at once. The browser's grey box never opens.
- **Long lines**: an explanation is one line with an ellipsis; the hover label holds the whole sentence. A scope line ("the episodes of #2/1") waits while its station draws an empty state.
- **Unknown values**: a quiet dash, the words kept in the accessible name (inspector, Data rows, the episode table).
- **Durations**: whole seconds — 12s, 1m 05s, 2h 03m. A finished step prints none.

## Motion and effects

- **Hover and press**: 120 ms colour transitions; a press scales the control to 97 % (T3 Code).
- **Spotlight** (`design/spotlight.ts`, after Magic UI's Magic Card): one window listener paints a soft neutral light that follows the pointer across cards and lifts their edge.
- **Arrival**: a station rises 4 px into place; dialogs settle from 98 % over a fading scrim; "Working" shimmers (`--motion-shimmer`).
- **Working beam** (after Magic UI's Border Beam, CSS only): while a run checks or runs, a short neutral light travels round Home's composer (`--motion-beam`).
- **Glide** (`design/glide.ts`, K29, after Linear's and Vercel's segmented controls): every tab list and radio group has one indicator that slides to the chosen item instead of the fill jumping.
- **Streaming** (`design/motion.css`, K29, after Cursor's and Antigravity's threads): a work-log step rises in as it lands, its node fills, the step in flight breathes; a result arrives in order (number out of a short blur, failures, claim, actions, 60 ms apart); a disclosure's contents rise when it opens; sidebar tasks slide in; an icon that changes meaning swaps through a 2 px blur; every new button presses to 97 %.
- **Following**: the thread keeps its end in view while a run streams, unless the person has scrolled up.
- Everything is a motion token, transform and opacity only, and none of it runs under reduced motion.

## Reference apps

`docs/design/reference-comparison.md` records the apps run from source (T3 Code, OpenHands, OpenWork) and which surface each one is the model for. Take components and patterns; never their names, logos or trade dress.

## Copy examples

| Don't | Do |
| --- | --- |
| nothing has answered: press connect rig | Not connected |
| no run is chosen, so there is no shelf to read | Pick a run to see its checkpoints |
| ask this machine to sign it | Sign claim |
| HELD-OUT SUCCESS | Held-out success |
| The first two steps are answered before anything is spent, so … | (nothing: delete it) |

## Before you ship a UI change

1. `pnpm tokens:check` and `pnpm typecheck`.
2. `npx vitest run`. When you change wording, update the tests that check it.
3. Look at it: `npx electron-vite build`, then `npx electron scripts/capture-surface.mjs <dir> <scene>` and read the frame — dark and light, 1440 and 1280 — against the rules above.

## The Antigravity layer (K29)

`design/antigravity.css` holds the values read from Antigravity's running window: a 1 px sidebar divider at 6 % white, the sidebar list fading over its last 32 px, 28 px round header buttons, 20 px round section actions, Home's 112 px faded mark under a blue top glow and a greeting by name (Settings › Appearance › Your name; none by default), and the composer as a dark tray holding the context pills over a lighter 20 px card with a round add and a white send circle. Shadows are allowed on the composer and on popovers only.

## The Cursor layer and the K30 pages

`design/cursor.css` holds the values read from Cursor's shipped workbench stylesheet, used where Kepler is an editor: Code's 35 px titles and tabs, 22 px explorer rows at 13 px with indent guides on hover, published-model rows whose actions appear on hover, and the palette at Cursor's quick-input numbers (580 px wide, 8 px radius, a ring and a layered shadow, 32 px rows, keys on the right). Everything else follows Antigravity (`design/antigravity.css`):

- **Page template:** every station is one 896 px column with 32 px padding, title at 24/32, actions in the header row on the right (Visualise's Filter opens as a floating panel). Deploy lives inside Train under the Fit | Deploy switch and draws no second title.
- **Empty states:** left aligned in the column, one line and one action, on the page ground, never a centred card (Record with no robot, Evaluate, Code).
- **Rows:** borderless with a status dot (Project), section labels 12/450 and 14/20 rows without rules (Inspector), the verdict as one featured card (Evaluate).
- **Agent thread:** tool calls as one line each (icon, verb, target, time), output folded, a blocked call in red.
- **First launch:** asks what Kepler should call you (optional); Home greets by it.
- **Connectors:** Settings › Connectors offers Hugging Face, GitHub and a project-scoped Filesystem MCP server, each with one line and an outline Add.
- **Security:** every IPC channel answers only Kepler's own renderer (`src/main/ipc/trusted.ts`, mounted once at the registrar).

- **Ask thread** (values read from Antigravity's live thread): the question a right-aligned bubble (#131317, radius 20, 8 / 12, 14 / 20), the answer plain text at 14 / 22.75 with no label, a copy button under a finished answer, the stop square in the composer while it answers.
- **Record, connected:** no card; the verdict is the headline, the rig's line left and Reconnect / Reset arm right, the nine checks as rows without rules. Built against the simulated rig.
- **Skills:** `/` in Home's composer lists them; Settings shows them as a two-column gallery whose + fills the composer.

Before and after, every page (24 frames, final): `docs/design/sota-frames/kepler/before-after-k30.jpg`.

## The overhaul layer (7 Dec 2026)

`design/overhaul.css` loads last (from `App.tsx`) and brings every screen to Home's bar.

- **Menus are opaque.** Every `components/ui` popup (Select, Menu, Popover, tooltip card) carries `.dropdown-glass`, which had no rule, so lists drew with no fill over the rows behind them. It is now `--elevated` (the canvas in light) with a hairline ring and a layered drop. No native `<select>` on a primary surface: use `ui/select`.
- **Shell.** The mark and wordmark are one button to Home. The top bar's Commands field opens the palette (⌘K). More is a real disclosure with a chevron on the right, remembered across windows. The sidebar's Agent row is gone (it duplicated Home); ⌘J and the palette's "Ask the agent" open Home in Ask. The foot holds the account (avatar and name, or Sign in) and Settings.
- **Home keeps working behind other pages.** `StationSurface` keeps Home mounted (hidden and inert) so an agent answer keeps streaming; the sidebar's Tasks shows it with a spinner and the top bar shows a live pill that takes you back.
- **No model, one card.** Asking with no model connected never shows the build's fixed script as a reply. Home shows one setup card: the Ollama models this Mac already has (one press uses one and re-asks), or Get Ollama and Other providers.
- **Settings are pages.** One section per page (`data-settings-page`); search shows every page's matching rows. Appearance opens on three Theme cards painted with each theme's real tokens. Providers and MCP servers show their real logos (`components/BrandIcon.tsx`, Simple Icons CC0; `ServiceMark` maps ids to marks).
- **Data.** Rows are one line: score, reason (ellipsis, full text on hover), then Exclude (on hover) and Inspect, right aligned. Sort is a `ui/select`; More filters is a `ui/popover` (outside click and Escape close it). The audit is one line per finding.
- **Code.** Explorer (248, collapsible) · tabs with toggles at both ends · a breadcrumb · Monaco · an inspector (300, collapsible) showing one panel at a time (Bindings, Workspace, Models, Words). Panel state persists.
- **Account.** Optional Kyros Labs account (Supabase): email link or code, GitHub and Google when the server has them switched on, or Continue locally. The refresh token lives in the login keychain (`kepler-account`), never in the renderer. Main process only; `src/main/account/`.
- **First launch** is two steps (account, then stack and what is on this Mac), finishes on Home, and starts the spotlight tour (`components/SpotlightTour.tsx`): a dimmed window with the place cut out, a card with a pointer, Esc or Skip ends it, Replay is in the palette and Settings › About.
- **Capture.** `ov-*` scenes in `scripts/capture-surface.mjs` cover every surface above at both sizes and both themes, open menus included.

### Pass two (same day): Antigravity's measured recipe

Values read from Antigravity's running window over its DevTools port (values only):

- **Sculpted card:** the surface fill, `inset 0 1px 0` ink at 6.7 % (top highlight), `inset 0 0 0 1px` ink at 6 % (hairline), then `0 3px 10px -2px` void 28 % and `0 1px 3px` void 22 %. Exposed as `--sculpt-edge` and `--sculpt-drop`; light mirrors with an 8 % ring and 5–8 % drops. Used on settings groups, Data's list and slice, Evaluate's result, the Ollama card, provider lists and first launch.
- **Glass:** `--glass-fill` (elevated at 86 %) with `backdrop-filter: blur(20px) saturate(1.6)`, a 1px ring at 8.6 % ink and the deep drop `0 20px 44px -12px` void 38 %. Menus, selects, popovers, the palette, the tour card and the welcome card. Menu items 7px radius.
- **Selected pill:** the card rung, a top highlight at 11 % ink, a 0.5px void edge and a 1px drop (Data's tabs).
- **Palette:** a glyph on every row (station glyphs for pages, Lucide for actions and kinds), the scrim softened with a 2px blur.
- **Models page:** what runs on this Mac first (Ollama with its models and Use / In use, LM Studio); the cloud providers folded behind one row of their logos; manual setup folded below. A model on a loopback address is not egress: the gateway lifts its ceiling to raw (never secret).
- **Getting started** is a one-line pill with a progress ring and `2/4`; it opens on a press and remembers that.
- **Data:** Audit, Distribution and Slice are one tabbed panel under the list. **Evaluate:** the interval as a bar with the rate marked; rollouts in 4:3 framed tiles with a seed and outcome caption, the white sim frames set back in dark.
