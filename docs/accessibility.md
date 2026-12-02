# Accessibility

The axe pass and the keyboard path, as they stand. Two runs produce this page and both are in the
repository: `tests/axe-surfaces.test.tsx` in the suite, and `scripts/axe-a11y.mjs` against the built
renderer in a hidden offscreen window. The first is what a pull request is gated on; the second is
what sees layout, painted colour and a collapsed rail, which jsdom cannot.

Measured 2 December 2026 on the tree at `lane/l19-axe`, axe-core 4.14.1, WCAG 2.1 A and AA.

## The two runs

| Run | Where | Surfaces | Serious | Other |
| --- | --- | --- | --- | --- |
| `npx vitest run tests/axe-surfaces.test.tsx` | the component tree in jsdom | 26 | 0 | 0 |
| `npx electron scripts/axe-a11y.mjs` | `out/renderer/index.html`, hidden, 1280×800 and 200 % | 20 | 0 | 0 |

The 26 jsdom surfaces are the nine stations; the command palette empty and populated; the corpus,
review, data diff, sweep, registry, ladder, intake, consent and operation surfaces; the credential
sheet; the action surface; the safe-mode notice and the crash notice; and the shell with a folder
open on Visualise and on Data. Each audit asserts the element that proves the surface rendered
before it runs axe, because an audit of a panel that returned `null` is a clean result for a surface
nobody looked at.

The 20 Chromium surfaces are the nine stations and the palette at 1280×800, and the same ten again
at 200 %. The full report, node by node, is `docs/captures/a11y-1280x800.probe.json`.

Nothing is painted on the owner's screen while either runs. The Electron pass sets
`KEPLER_HIDDEN=1`, uses a throwaway profile under `os.tmpdir()`, and creates one `show: false`
window — the same discipline as `scripts/capture.mjs`. It writes a probe, not a picture: a PNG from
a hidden window on this Mac is not evidence, and the DOM axe read is.

### What jsdom cannot judge, and what covers it

axe marks these `incomplete` rather than passing them, and the suite prints them beside the result
so they are not mistaken for clean:

- **`color-contrast`** on all 26 surfaces — there is no canvas in jsdom, so no painted colour. The
  Electron pass judges it, and that is where the open finding below comes from.
- **`label-content-name-mismatch`** on 23 — it needs a rendered box to know which text is visible.
  The Electron pass judges it; it is clean apart from the finding below.
- **`aria-required-children`** on the empty palette's listbox — an empty listbox owns no options.
  The populated palette is judged and passes.

## What the pass found, and what was fixed

| Finding | Impact | Surface | Fix |
| --- | --- | --- | --- |
| `aria-required-children` on `#palette-results` | serious | command palette | the empty sentence moved out of the listbox and given `role="status"`; the group label is `aria-hidden` because the group already carries that name (`CommandPalette.tsx`) |
| `select-name` ×5 | serious | corpus drawer | `aria-label` on the rig, dataset, config, checkpoint and state filters (`CorpusDrawer.tsx`) |
| `aria-prohibited-attr` | serious | data diff drawer | `.data-strip` is `role="img"` and `.data-columns` is `role="group"`; a generic `div` may not be named (`DataDiffDrawer.tsx`) |
| `button-name` ×3 | **critical** | the rail at 200 % | `aria-label` and `title` on New task, Agent and Settings, which had a name only from a `.rail-label` the collapse hides (`Rail.tsx`) |
| `label-content-name-mismatch` | serious | the rail's Agent control | the name carries the hint it shows — `Agent ⌘J` — the `<kbd>` is `aria-hidden`, and the shortcut is on `aria-keyshortcuts` (`Rail.tsx`) |

The `button-name` finding is the one worth reading twice. `docs/launch-gate.md` row 14 said every
icon-only control has a name, on the evidence of `tests/rail-collapse.test.tsx`, and that test only
walks `[data-station]`. The three controls in the rail's foot are `.rail-station` by class but carry
`data-rail-agent` and `data-rail-settings` instead, so nothing named them and nothing noticed until
axe saw the collapsed rail at 200 % in a real browser. `tests/axe-surfaces.test.tsx` now asserts
that every button in the rail has a name from an attribute — `aria-label`, `aria-labelledby` or
`title` — which is the check that survives jsdom, where the collapse itself does not exist.

No test was weakened or deleted. No icon moved, no label was reworded and no layout changed.

## The hint tone: a token that drifted from its meaning

The first Chromium run found fourteen serious `color-contrast` findings across eighteen elements,
all of them one palette decision wearing eight declarations. `--ash` `#6E6B66` is 3.49:1 on
`--surface` and 3.03:1 on `--card`, `--stone` `#4A4844` is 2.11:1 on `--canvas`, and AA's floor for
that text size is 4.5:1. The declarations were:

| Declaration | Token then | Ratio then |
| --- | --- | --- |
| `shell.css` `.rail-group` | `--ash` on `--surface` | 3.49:1 |
| `shell.css` `.rail-kbd` | `--ash` on `--surface` | 3.49:1 |
| `shell.css` `.strip-search` | `--ash` on `--surface` | 3.49:1 |
| `design/kit.css` `.rig-cell-reading` | `--ash` on `--surface` | 3.49:1 |
| `design/kit.css` the caption group (`.expectation-check-note`, `.runbar-cwd`, `.recorder-sessions`, …) | `--ash` on `--card` | 3.03:1 |
| `stations/loop/loop.css` `.loop-mode-cost` | `--ash` on `--card` | 3.03:1 |
| `components/command-palette.css` `.palette-foot` | `--ash` on `--surface` | 3.49:1 |
| `stations/compare/cross-sim.css` `.cross-sim-coming-soon` | `--stone` on `--canvas` | 2.11:1 |

They were not eight slips. The registry says `ash` and `stone` are for text nobody must read, and
the stylesheets had quietly moved information into them — a rail group heading, key hints, a search
affordance, a reading off a rig. The token's meaning and its use had drifted apart, so the fix went
into the use: **every text colour in the stylesheets that is not on a disabled control or a
placeholder now uses `--mute` `#A29F99`, the registry's floor for information**, which measures
6.09–7.31:1 on every surface. Seventy-eight declarations moved; twenty-eight stayed, and every one of
those sits on a `:disabled`, `[aria-disabled]`, `[disabled]`, `is-disabled` or `::placeholder`
selector, where the hint tone is what the registry says it is for.

That is a visible change — hints are brighter everywhere — and it was the owner's call, taken on the
reasoning that a brighter hint costs less than a hint nobody can read.

`tests/contrast.test.ts` now asserts the rule where the drift happened: a `color: var(--ash)` or
`color: var(--stone)` declaration is legal only under a selector that names a disabled or placeholder
state, and it walks every stylesheet under `src/renderer/src` rather than a list, so a new one cannot
opt out. Its own comment records the count it was written against. Before the fix that test fails on
seventy-eight declarations; a guard that cannot fail is not a guard, and this one was checked against
the old code.

## The keyboard path

### Where the keymap lives

Three files, and they are not the same map:

- **`src/renderer/src/state/keys.ts`** — the dispatcher. `commandFor(event, where)` is a pure
  function of the keystroke, the station and whether a field has focus, and `installKeymap()` binds
  it once from `main.tsx` at module scope, before React renders, so a key that arrives during a warm
  load is not dropped. This is the map the application actually answers.
- **`src/renderer/src/design/shortcuts.ts`** — the declared map, as data: `SHORTCUTS`, the reserve
  list (`escape`), and `rebind()`. The rail's `aria-keyshortcuts` is derived from
  `shortcutForStation`, so what a screen reader announces comes from here.
- **`src/renderer/src/components/station-keys.ts`** — the letters each station answers
  (`STATION_KEYS`), installed by `useStationKeys` with one listener per surface, reading handlers
  from a ref.

### What each key does

| Key | Effect | Defined |
| --- | --- | --- |
| `⌘/Ctrl + 1` … `⌘/Ctrl + 9` | one per station in the rail's order: Project, Code, Record, Train, Data, Visualise, Replay, Evaluate, Loop | `keys.ts:163`, order from `STATION_IDS` |
| `⌘/Ctrl + O` | open a folder | `keys.ts:113` |
| `⌘/Ctrl + K` | the command palette — and, in this build, the action surface as well (see below) | `App.tsx:217`, `keys.ts:119`, `ActionSurface.tsx:165` |
| `⌘/Ctrl + J` | the agent and operation pane, toggled | `keys.ts:156` |
| `⌘/Ctrl + Shift + A` | the same pane, toggled (one conversation, two doors) | `keys.ts:152` |
| `⌘/Ctrl + Shift + F` | the corpus drawer | `keys.ts:123` |
| `⌘/Ctrl + Shift + R` | the review queue | `keys.ts` |
| `⌘/Ctrl + Shift + D` | the data diff | `keys.ts` |
| `⌘/Ctrl + Shift + S` | the sweep | `keys.ts` |
| `⌘/Ctrl + Shift + G` | the registry | `keys.ts` |
| `⌘/Ctrl + Shift + L` | the release ladder | `keys.ts` |
| `⌘/Ctrl + Shift + I` | the intake ladder | `keys.ts` |
| `⌘/Ctrl + Shift + P` | the consent surface | `keys.ts:160` |
| `⌘/Ctrl + C` | copy the handoff card | `keys.ts:116` |
| `,` and `.` | one iteration earlier or later at Fit tempo, one frame at Take tempo | `keys.ts`, `stepFor` |
| `T` | toggle the tempo | `keys.ts:189` |
| `P` `B` `V` `X` `W` `H` `A` | paired verdict, bisect, divergence, trial, replay debug (only after a judgement exists), handoff, code proposal | `keys.ts:172–232` |
| `Tab` | the terminal pane, on the Code station only; a focused field keeps its own Tab | `keys.ts:172` |
| `Enter` | the comparison an evaluation came from, on Evaluate only | `keys.ts:176` |
| `Esc` | halt the mock target; clear the episode selection; close the palette, the review queue, the sweep, the credential sheet and the action surface | `deploy.ts:195`, `episode/keyboard.ts:33`, `shortcuts.ts:37` |

Walked in the hidden window, `⌘/Ctrl` plus a digit switches station and a bare digit does nothing —
`digit 1 → project` through `digit 9 → loop`, and `shortcuts.ts`'s `keys: '1'` is the one line in
the three files that says otherwise. The rail says `Meta+1 Control+1` because it is derived
from `shortcutForStation`, so the label is right and the declared map is the one that is wrong.

### The way out of every surface

Every overlay has a close button with a name, and every one is reachable from the keyboard: the
control that opens it is the control that closes it, because the drawers toggle rather than open.

| Surface | Out | `Esc` |
| --- | --- | --- |
| Command palette | `Esc`, or the same row chosen, or `⌘K` again | closes it, and returns focus to whatever opened it |
| Action surface | `Esc`, or a second `Esc` out of the confirm step | steps back from confirm, then closes |
| Agent / operation pane | its **Close** button, or `⌘J` / `⌘Shift A` | does nothing |
| Corpus, review, data diff, sweep, registry, ladder, intake | each has a **Close** button; the chord that opened it closes it | does nothing — `Esc` is the halt and is reserved |
| Consent | its **Close** button, or `⌘Shift P` | does nothing |
| Credential sheet | its close control, or `Esc` | closes it |
| A rig deploy that is armed | the latch's own acknowledge control | **halts the mock target**. This is the one binding `shortcuts.ts` refuses to let anyone rebind |
| The window | — | with an episode selected, clears the selection |

The asymmetry is deliberate and worth stating plainly: `Esc` closes the surfaces that behave like a
modal (palette, review, sweep, credentials, actions) and is silent on the rest, because it is
reserved for the halt and a key that means two things is worse than a key that means one. A drawer
that traps the keyboard would be the failure; none does, because each carries a named close control
and each toggles from the same chord.

### Focus

- The window boots with focus in the Loop composer, so the first `Tab` leaves the rail behind and
  walks the canvas: the three suggestions, then Timeline, Jobs, Diagnostics, Logs, Show, and then the
  document wraps to the rail's **New task**. Measured: ten real `Tab` presses in the hidden window.
- The palette moves focus into its field when it opens and returns it to the element that had it
  when it closes — the same control, not the top of the document. Measured on both the shell and the
  Loop station (`focusReturned: loop-input` and `rail-new`).
- A focused field owns the letters typed into it; the accelerators keep working while it has focus.
  `⌘C` is the field's own copy.
- The rail's controls carry `aria-current` for the station that is open, `aria-pressed` for the agent
  toggle, and `aria-keyshortcuts` for the digit that opens them.

### 200 % zoom

At 200 % the window is 640 CSS pixels wide and the rail collapses to icons: labels and key hints are
`display: none` and the hit target stays 36 px. Recorded in the hidden window at 1280×800 at zoom 2:

- **Horizontal overflow is 132 px on every station**, the same number
  `docs/captures/shell-200pct.probe.txt` records. The shell is wider than the window at 200 % and the
  rightmost 132 px of the column is reached by scrolling. This is a known defect and not one this
  pass introduced.
- Every control keeps a name once the labels go, which is the fix above. Before it, three of them
  had none.
- All ten surfaces have no serious axe finding at 200 %, the same as at 100 %.

### Three places the keymap tells you something it does not do

These are recorded rather than fixed, because each one is a decision about what a key means and that
belongs with the owner:

1. **`⌘K` opens two surfaces.** `App.tsx:217` toggles the palette; `keys.ts:119` also dispatches the
   actions event and `ActionSurface.tsx:165` has its own `⌘K` listener. In the hidden window both are
   true at once — the palette in front, the action surface behind it at a lower `z-index`. One
   keystroke, two overlays, and the palette's own footer says `Esc to close`, which closes both.
2. **`F8` is declared as "Next finding"** in `shortcuts.ts:36` and handled only inside the Code
   station's workspace (`WorkspacePanel.tsx:328`), so from any other station it does nothing.
3. **A bare digit is declared and does nothing**; `⌘`-digit is what works, per the section above.

## Reproducing

```
~/.capy/work/kepler-mutex.sh a11y npx vitest run tests/axe-surfaces.test.tsx --maxWorkers=2
pnpm build
~/.capy/work/kepler-mutex.sh a11y npx electron scripts/axe-a11y.mjs docs/captures/a11y-1280x800.probe.json
```

The second exits 1 while any serious finding remains, so it is a gate and not a report:
`docs/launch-gate.md` row 14 is signed off on the strength of it, and a new serious finding turns that
row red by turning this command red.
