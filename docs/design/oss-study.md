# OSS UI study — six agent and editor front ends

L24, 2 December 2026. Shallow clones (`--depth=1 --single-branch`) into `~/.capy/work/oss-ui`, never
into the repository. Every licence was read at the repository before any code was read, and the
rule applied throughout is the one in the brief: **MIT, Apache-2.0 and BSD may be reused with
notices; GPL, AGPL and MPL are study only, never copied.** Where a repository carries two licences
the overlap is named, because "it is open source" is not a licence and the difference between the
two sides of Zed and Void is the difference between reusable and not.

Nothing here is a preference. Each claim below names the file it was read from, and each path was
checked to exist at the cloned head.

## What was cloned

| Project | Repository | Head | Disk | Licence (read at the repo) | Reuse |
| --- | --- | --- | --- | --- | --- |
| OpenHands | `All-Hands-AI/OpenHands` | `53cd714` | 50 MB | MIT — `LICENSE` | reuse with notice |
| DeepSeek Harness | `deepseek-ai/deepseek-harness` | `841f76d3` | 288 MB | MIT — `LICENSE` | reuse with notice |
| Zed | `zed-industries/zed` | `27c23f8` | 127 MB | GPL-3.0-or-later, "with Apache-2.0 components where marked" — `LICENSE-GPL`, `LICENSE-APACHE`, `README.md` §Licensing | **study only** |
| Void | `voideditor/void` | `b3166e7` | 180 MB | Apache-2.0 additions over MIT VS Code — `LICENSE.txt`, `LICENSE-VS-Code.txt` | reuse with both notices |
| Continue | `continuedev/continue` | `5522c6f` | 470 MB | Apache-2.0 — `LICENSE` | reuse with notice |
| Cline | `cline/cline` | `fa6a345` | 162 MB | Apache-2.0 — `LICENSE` | reuse with notice |

No clone failed. Six clones, 1.28 GB on disk, all `--depth=1`. OpenHands is cloned from
`All-Hands-AI/OpenHands`; §4 of the addendum names it as `OpenHands/openhands`, which is the same
repository under its later name, and the remote that answered is the one recorded here.

**There are no screenshots of these six, and that is a gap rather than an oversight.** The brief's
Phase 0 step 3 asks for them. None of these applications was built or run: Zed is a Rust workspace
whose release build is hours on this laptop, Void and Cline are VS Code extensions whose UI exists
only inside an editor, and Continue and OpenHands each need a dev server and a browser before they
draw a single frame — all of which would have to happen inside the one heavy-work slot. So every
claim in this document is read from source, and none of it is a claim about how the running
application looks.

Zed is the one project where the licence decides the answer to every question below: nothing from
`crates/**` may be copied into Kepler. It earns its place in this study because its *measurements*
are a published, readable argument about spacing, elevation and type, and an argument read is not
code copied.

## OpenHands — MIT

**What it does better: the conversation is a tab strip, not a page.** `ConversationTabs` builds a
tab row scoped to the object a person is working in — chat, changes, VS Code, browser, terminal,
task list — animates the indicator with a framer-motion `LayoutGroup`, remembers the chosen tab per
conversation, and puts the tab list itself behind a context menu so a person can hide the ones they
never open. Kepler's shell is one canvas per station with a right dock; there is no per-object tab
strip anywhere, so moving from a conversation's chat to its changes is a station change. The
mechanism is worth taking because it is a *selection carried across views*, which is the same idea
as Kepler's `focus`, expressed where a person can see it.

- `src/components/features/conversation/conversation-tabs/conversation-tabs.tsx`
- `src/components/features/conversation/conversation-tabs/conversation-tab-ids.ts`
- `src/components/features/conversation/conversation-tabs/conversation-tabs-context-menu.tsx`
- `src/utils/conversation-local-storage.ts`

**Diff review.** `file-diff-viewer.tsx` renders one accordion row per file and mounts Monaco per
row through `editor-container.tsx`, so the editor stays out of the first paint and a forty-file
change opens as a list rather than forty editors. Kepler's diff lives in the right dock and has no
per-file collapse.

- `src/components/features/diff-viewer/file-diff-viewer.tsx`
- `src/components/features/diff-viewer/accordion-panel.tsx`
- `src/components/features/diff-viewer/editor-container.tsx`
- `src/components/features/diff-viewer/diff-change-list.tsx`

**Tokens.** A theme here is *an override map over a fixed role list*: `ColorThemeDefinition` carries
a `scale` of thirteen `--cool-grey-*` steps, a `heroui` map of channel triples, and an optional
`tokens` map of semantic roles; `definitions/openhands-deepsea.ts` is one such substitution set and
`runtime.ts` applies it to the document. Kepler has exactly one theme and states in
`tokens.generated.css` that there is no light variant. That is a defensible decision, but the
*architecture* — one fixed role list, themes as values — is what lets a second palette exist later
without a second design system, and it is cheaper to allow for now than to retrofit.

- `src/themes/color-theme/types.ts`
- `src/themes/color-theme/runtime.ts`
- `src/themes/color-theme/definitions/openhands-deepsea.ts`

**Palette — what it does worse, and that is worth knowing.** `command-menu.tsx` splits the query on
whitespace and keeps every item whose lowercased searchable text contains every term. There is no
ranking, no recency and no fuzzy match. Kepler's `design/palette.ts` already ranks exact id over
prefix over contains and breaks ties by kind, so this is the one axis where Kepler should not take
anything. What OpenHands has and Kepler does not is that its palette reaches *across* objects —
conversations, settings, extensions — while Kepler's six kinds are all inside the open project.

- `src/components/features/command-menu/command-menu.tsx`

## DeepSeek Harness — MIT

**The frame is a written contract with a collapse order.** `ui-layout/src/client/columns.ts` names
every width as a constant with the rule that produced it: sidebar clamps 264–420 with a 280
default and a 56 px collapsed rail, the right bar is at least 300 and at most 70% of the frame with
a 45% first-open preference, the centre protects 400 px, and the doc comment states the order in
which they give way — "the right column shrinks, then loses its track, before the center drops
below its minimum". Kepler's `design/metrics.ts` has the same numbers as a shape but no written
order, so what happens at 1100 px is decided by whichever media query runs last.

- `packages/client/ui-layout/src/client/columns.ts`
- `packages/client/ui-layout/src/client/AppFrame.tsx`

**Themes are applied by one presenter that retracts only what it wrote.** `theme-presenter.ts`
projects a resolved `ThemeSnapshot` onto the document — `color-scheme`, a `data-ds-dark-theme` body
attribute, alias overrides as inline variables, per-role font sizes (`--dsh-content-font-size`,
`--dsh-code-font-size`, `--dsh-terminal-font-size`), and `data-ds-theme-source`, which the Electron
preload forwards to `nativeTheme.themeSource` so the native chrome follows the app palette. The
discipline worth taking is the ownership rule: the presenter never removes an attribute or variable
it did not write, so a hostile or third-party change survives. Kepler's user font size is not a
setting at all; every size comes from the registry.

- `packages/client/ui-layout/src/client/theme-presenter.ts`

**An agent trajectory is a virtualised ledger, not a chat log.** `ui-trajectory` is a package with a
table view and a timeline view over the same records: `TrajectoryTable.tsx` (3,799 lines) groups
rows by turn, virtualises them with `@tanstack/react-virtual`, renders inline diffs through
`structuredPatch` from the `diff` package, and carries named thresholds rather than magic numbers —
`BOTTOM_FOLLOW_THRESHOLD_PX = 2`, `OLDER_LOAD_THRESHOLD_PX = 48`, `HISTORY_LOAD_ROW_HEIGHT_PX =
30`. Kepler's Record and Replay stations are flat lists; this is the shape the same data takes when
it has to survive ten thousand rows.

- `packages/client/ui-trajectory/src/client/TrajectoryTable.tsx`
- `packages/client/ui-trajectory/src/client/TrajectoryTimeline.tsx`
- `packages/client/ui-trajectory/src/client/layout.ts`

**Scroll hand-off across two nested scrollers, as a protocol.** `scroll-handoff.ts` teaches the
sidebar's viewport to hand a wheel gesture to the section scroller below its navigation and back,
with `GESTURE_GAP_MS = 100` standing in for the gesture phase that DOM wheel events do not carry,
because the native behaviour breaks at the boundary mid-momentum. Kepler has `scroll-memory.ts`
(remembering a position across mounts) but nothing that stitches two scrollers into one gesture.

- `packages/client/ui-sidebar/src/client/scroll-handoff.ts`
- `packages/client/ui-sidebar/src/client/panel-pins.ts`

## Zed — GPL-3.0-or-later. Study only.

**Spacing is a generated scale with three densities, not a flat list.** `DynamicSpacing` is derived
by `derive_dynamic_spacing!` from fourteen tuples, each giving its compact, default and comfortable
value — so `Base16` is 16 px at default density and moves by ±2 or ±4 px at the others — and
`UiDensity::spacing_ratio` exposes the whole thing as 0.75 / 1.0 / 1.25 for code that has to scale
something the enum does not cover. Kepler's space scale has seven values (2, 4, 8, 12, 16, 24, 32)
and one density, and `--row-height` already changes at a breakpoint (30 px, then 32 px at 1440) —
a density change wearing a breakpoint's clothes.

- `crates/ui/src/styles/spacing.rs`
- `crates/theme/src/ui_density.rs`

**Elevation is five named levels, not a shadow budget.** `ElevationIndex` runs Background, Surface,
EditorSurface, ElevatedSurface, ModalSurface, and each returns its own `BoxShadow`. Kepler's
`shell.css` opens with "There is no shadow in this file and there will not be one" — which is a
real position, and it is worth knowing the alternative costs an enum with five members and a
function, not a design system.

- `crates/ui/src/styles/elevation.rs`

**Type is a closed set of roles in rem.** UI text has four relative steps — Large 16, Default 14,
Small 12, XSmall 10 — plus two user-set sizes (`ui_font_size`, `buffer_font_size`) that the enum
reads out of settings, and everything is returned in rem so a single `ui_scale` multiplies the
whole app consistently. Headlines default to a Major Second scale. Kepler's registry has nine sizes
(12, 13, 14, 15, 17, 24, 30, 44, 64) with no ratio between them and no user axis.

- `crates/ui/src/styles/typography.rs`

**The palette's two good ideas.** `normalize_action_query` rewrites `_` to a space and collapses
runs of `::`, so a person can type either the keymap spelling (`terminal_panel::Toggle`) or the
humanised one and hit the same command; and the candidate list is sorted so actions the person has
already used come first (`candidate_id < used_commands`), with `CommandPaletteFilter::is_hidden`
keeping context-inapplicable actions out. Matching itself is `fuzzy_nucleo::match_strings_async`
with a 10,000-result ceiling.

- `crates/command_palette/src/command_palette.rs`
- `crates/command_palette/src/command_palette_settings.rs`

**Diff review is per hunk, with an undo for the last reject.** `agent_diff.rs` implements Keep,
KeepAll, Reject and RejectAll over `DiffHunkStatus` and keeps `LastRejectUndo`, so rejecting a hunk
is reversible without keeping the whole file open. Kepler's review panel accepts or rejects at the
proposal level.

- `crates/agent_ui/src/agent_diff.rs`
- `crates/agent_ui/src/conversation_view/thread_view.rs`

**Motion is three named durations and one easing.** `AnimationDuration` is Instant 50 ms, Fast
150 ms, Slow 300 ms, with `ease_out_quint` and a direction enum. Kepler's four durations are keyed
to a frame cap (120, 140, 90 and 220 ms, rewritten to 133.3 / 166.7 / 100 / 233.3 when the cap is
30) — a good idea for one harness and a confusing one for a designer, because the same animation
lasts a different time depending on a setting nobody sees.

- `crates/ui/src/styles/animation.rs`

## Void — Apache-2.0 additions over MIT VS Code

The licence is split and both halves have to be carried: `LICENSE-VS-Code.txt` states plainly that
"Void is a fork of VS Code, which is licensed under the MIT License", and `LICENSE.txt` is Apache
2.0 for "Void's additions and modifications". Anything taken from `src/vs/**` is Microsoft's MIT
code with Microsoft's notice; anything taken from Void's own patches is Apache-2.0. That is workable
but it is two notices per file and the attribution has to be right, so this is the project to mine
for *ideas* and only copy from when a specific file's provenance is obvious.

**One palette, many providers, each behind a typed prefix.** `src/vs/platform/quickinput/common/
quickAccess.ts` defines a registry: a provider registers with a `prefix`, the picker asks that
provider whenever the typed value starts with it, and — the detail that makes it work — the
prefix is stripped before filtering — the picker's `filterValue` is set to a function that returns the
value minus the prefix — so typing `>` and then a word searches commands rather than searching for the
character. Switching
provider mid-typing rewrites the value and preserves what came after the prefix. Kepler's palette
has six kinds hard-coded in `design/palette.ts`; the same product shape as a registry would let a
station register its own source without the palette being edited.

`quickPickPin.ts` adds pinning with a rule worth stealing outright: pinned items float to the end of
the list *only while the query is empty*, typing immediately restores the unfiltered order
(`quickPick.items = quickPick.value ? itemsWithoutPinned : itemsWithPinned`), and the pins are kept
in `IStorageService`. Kepler's palette has no pinning and no recent list.

- `src/vs/platform/quickinput/browser/quickInputController.ts`
- `src/vs/platform/quickinput/browser/quickPickPin.ts`
- `src/vs/workbench/contrib/quickaccess/browser/commandsQuickAccess.ts`

**The diff editor.** `diffEditorViewModel.ts` is the reference implementation of unchanged-region
collapsing, and `diffProviderFactoryService.ts` lets a provider supply the diff instead of the
widget computing it — which is exactly the seam Kepler would want if the review panel ever had to
diff something that is not on disk. Reading it costs nothing; copying it costs a Microsoft notice.

- `src/vs/editor/browser/widget/diffEditor/diffEditorViewModel.ts`
- `src/vs/editor/browser/widget/diffEditor/diffProviderFactoryService.ts`

**Nothing here about tokens or motion.** Void inherits VS Code's colour registry wholesale and adds
no motion language of its own, so the study stops at the palette and the diff.

## Continue — Apache-2.0

**One component per kind of agent event.** `gui/src/pages/gui/ToolCallDiv/` has a typed component
per tool — `CreateFile.tsx`, `EditFile.tsx`, `RunTerminalCommand.tsx`, `FindAndReplace.tsx` — a
generic `SimpleToolCallUI.tsx` fallback, and `GroupedToolCallHeader.tsx`, which collapses a run of
consecutive calls into one row with a verb (`getGroupActionVerb`) and a count. Kepler's agent pane
draws the same shape for every event, which is why twelve tool calls read as twelve identical rows.

- `continue/gui/src/pages/gui/ToolCallDiv/`
- `continue/gui/src/pages/gui/ToolCallDiv/GroupedToolCallHeader.tsx`
- `continue/gui/src/pages/gui/ToolCallDiv/utils.tsx`

**Auto-scroll that yields to the person.** `useAutoScroll.ts` resets its state only when a new
*user* message arrives, pauses as soon as the reader scrolls up (`Math.abs(scrollHeight - scrollTop -
clientHeight) < 1` is the at-bottom test), resumes at the bottom, and observes the container with a
`ResizeObserver` so a taller message does not strand the view. This is the correct rule and it is
twelve lines.

- `continue/gui/src/pages/gui/useAutoScroll.ts`
- `continue/gui/src/components/gui/TimelineItem.tsx`

**No command palette, no token layer worth taking.** Continue's web GUI takes its colours from
`--vscode-*` variables and has no design-token registry of its own, which is the right call for an
extension and the wrong model for Kepler.

## Cline — Apache-2.0

**One row per event kind, again, and a fallback chain on every colour.** `components/chat/` is a
family of typed rows — `ChatRow.tsx`, `DiffEditRow.tsx`, `CommandOutputRow.tsx`,
`CompletionOutputRow.tsx`, `BrowserSessionRow.tsx`, `CompactionRow.tsx` — each of which owns its own
expansion state. Independent of the rows, `webview-ui/src/theme.css` maps every semantic colour onto
a VS Code variable *with a fallback chain*:
`var(--vscode-textCodeBlock-background, var(--vscode-editor-background,
var(--vscode-sideBar-background, rgb(30 30 30))))`. Kepler cannot use the host variables — there is
no host — but the chain is the reason Cline never renders an unpainted block in a theme it did not
anticipate, and Kepler's `tokens:check` exercises the same contract on one side only.

- `apps/vscode/webview-ui/src/components/chat/`
- `apps/vscode/webview-ui/src/theme.css`

**Motion is framer-motion, used for row entry.** `webview-ui/package.json` carries
`framer-motion ^12.7.4`; there is no motion token layer to take.

## What Kepler should take, in the order it is worth doing

1. **A per-object tab strip** (OpenHands). Tabs scoped to the selection rather than the window, with
   the tab list itself hideable. This is the largest visible difference between Kepler and every
   other product in this study.
2. **A written collapse order for the frame** (DeepSeek Harness). Kepler already has the numbers in
   `design/metrics.ts`; what it lacks is the sentence that says which column gives way first, and
   that sentence is what makes `BREAKPOINTS` answerable instead of emergent.
3. **One row component per agent event kind, with a grouping header** (Continue, Cline). The agent
   pane is where "looks cheap" is most visible, and it is a small, contained change.
4. **Pinning in the palette, and recency** (Void, Zed). Pins float only while the query is empty;
   used actions rank first. Both are a few dozen lines on top of `design/palette.ts`.
5. **A density axis on the space scale** (Zed). Kepler already moves `--row-height` at 1440, which
   is a density change with no name; naming it and deriving the scale from it is cheaper than the
   next breakpoint.
6. **Scroll hand-off between two scrollers** (DeepSeek Harness) and **auto-scroll that yields to the
   reader** (Continue). Both are bugs waiting to be reported otherwise.
7. **Reject-by-hunk with an undo** (Zed, by study only). Kepler's review panel decides at the
   proposal level; per-hunk is the shape a person expects after using any other editor.

No code was copied from any of these repositories. Nothing here is GPL-derived.
