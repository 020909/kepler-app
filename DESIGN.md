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

| Use | Token | Value |
| --- | --- | --- |
| Window background | `--canvas` | `#0F0E0D` (warm near-black, never pure black) |
| Sidebar, cards, panels | `--surface` | `#141312` |
| Inputs, hovered rows | `--elevated` | `#1B1A18` |
| Selected row, raised chip | `--card` | `#22211F` |
| Borders (always 1px) | `--hairline` | `#2B2A27` |
| Headings, primary text | `--ink` | `#EDECEA` |
| Body text | `--body` | `#D2D0CC` |
| Secondary text (lowest level for information) | `--mute` | `#A29F99` |
| Hints, disabled | `--ash` | `#6E6B66` |
| Accent | `--accent` | `#FF6A3D` signal orange, flat, never glowing |
| Verdicts | `--pass` `--warn` `--fail` `--info` | green, amber, red, blue: results only, never chrome |

**Accent rules.** Orange is for the one main action on a screen (the Run button in the composer, the agent's send button), the logo and the running state. It is never a border glow, a gradient or a shadow. Selected navigation uses `--card`, not orange.

**Type scale** (Geist): 12 micro · 13 caption · 14 body · 15 title · 17 section · 24 page title · 30 stat. The Home question is 32px/600. A hero number (a success rate) is 56px/600 with -0.04em tracking. Weights are 400, 500 and 600 only.

**Spacing**: 4, 8, 12, 16, 24, 32. Page padding 24 to 32. Card padding 16 to 24. **Radius**: 6 small controls, 8 buttons and inputs, 12 cards, 14 the composer and dialogs, full for pills. **Rows**: 32px. Buttons and inputs: 32px. **Motion**: 120ms for hover, 140ms for panels, no bounce, and respect `prefers-reduced-motion`.

## Layout

```
┌──────────────┬───────────────────────────────────────────┬────────────┐
│ Sidebar 232  │ Top bar 48: runs · ⌘K search               │ Agent 420  │
│ logo+folder  ├───────────────────────────────────────────┤ (⌘J, docks │
│ New task     │                                           │  on the    │
│ Home         │  Station                                  │  right)    │
│ Workbench    │                                           │            │
│  Code …      │                                           │            │
│ ──────────── │                                           │            │
│ Agent  ⌘J    │                                           │            │
│ Settings     │                                           │            │
└──────────────┴───────────────────────────────────────────┴────────────┘
```

- **Sidebar** (`components/Rail.tsx`): the logo and open folder, a New task button, Home, the Workbench group, then Agent and Settings pinned at the bottom. Below 1100px it collapses to icons.
- **Top bar** (`components/IterationStrip.tsx`): the run picker on the left and the ⌘K search on the right. Nothing else.
- **Home** (`stations/loop`): idle, it shows one centred question ("What should the robot learn?"), one composer with the Kinematic/Physics switch and an orange send button, plus suggestion chips. Once a run starts, it shows a timeline on the left and result cards on the right. Method details and the claim file sit behind disclosures.
- **Agent** (`components/OperationPane.tsx`): a docked chat panel. With no model key, it shows "Connect a model to start" and the model form, and sending is disabled.
- **Settings** (`components/CredentialsPanel.tsx`, opened by `kepler:open-settings`): one sheet with sections for Model and Kaggle.

## Components (kit.css)

- **Page header**: `.station-head` > `.station-title` (24px/600). An optional `.station-scope` line appears only when an iteration is selected.
- **Card**: surface background, hairline border, 12px radius, 16 to 24px padding.
- **Primary button**: ink fill with dark text, 32px tall, 8px radius. Use it for one action per panel. The composer's send button is the only orange one.
- **Secondary button**: `--elevated` fill with a strong hairline border.
- **Tabs**: a segmented strip (`[role=tablist]`), with the selected tab raised on `--card`.
- **Empty state**: centred, a title at 15px/500 in ink, one line at 14px in mute, one button. Use `.standing` > `.standing-label` + `.standing-reason`.
- **Status pill**: full radius, 13px/500, verdict colour at 12% alpha behind verdict-coloured text.
- **Disclosure**: `<details className="loop-more">` with a `›` marker that rotates. Use it for anything a person only sometimes needs.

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
3. Look at it: run the renderer, take a screenshot at 1440×900 and check it against the five rules above.
