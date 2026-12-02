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
- **Home** (`stations/loop`): idle, it shows one centred question ("What should the robot learn?"), one composer with the Kinematic/Physics switch and a neutral send button, plus suggestion chips. Once a run starts, it shows a timeline on the left and result cards on the right. Method details and the claim file sit behind disclosures.
- **Agent** (`components/OperationPane.tsx`): a docked chat panel. With no model key, it shows "Connect a model to start" and the model form, and sending is disabled.
- **Settings** (`components/CredentialsPanel.tsx`, opened by `kepler:open-settings`): one sheet with sections for Model and Kaggle.

## Components (kit.css)

- **Page header**: `.station-head` > `.station-title` (24px/600). An optional `.station-scope` line appears only when an iteration is selected.
- **Card**: surface background, hairline border, 12px radius, 16 to 24px padding.
- **Primary button**: ink fill with dark text, 32px tall, 8px radius. Use it for one action per panel. There is no coloured button anywhere: the send button in the composer is the neutral primary.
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
