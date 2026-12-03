# Reference products — what to take, and where it was read

L24, 2 December 2026. Five products Kepler is compared to: Cursor, Linear, Raycast, Vercel, Figma.

Two limits on this document, stated first because they decide how much weight any paragraph here
carries. **Nothing below is a pixel measured from a running application.** None of these five is
open source and none was driven; what is described is the mechanism each product publishes about
itself, read from the source named under each heading. Where a source says nothing about an axis —
and for several of them it says nothing about type scales or motion — the axis is left empty rather
than filled with an impression. That is deliberate: an invented "8 px grid" is worse than a blank,
because the blank gets checked and the invention gets built.

**One section is not written that way**, and it says so where it starts: "Four primitives beside
Vercel's, at the same zoom", at the end of this page, measures pixels — on our side from a rendered
gallery frame and on Vercel's from their published screenshots. It is the only part of this document
where a number is a measurement rather than a reading.

## Cursor

Sources read: `https://docs.cursor.com/en/get-started/concepts` and `https://cursor.com/changelog`
(the entries dated 6 November 2026, 5 November 2026 and 20 October 2026).

**A separate window, not a mode.** Cursor's documentation opens by naming "the Agents Window … the
desktop app", with the editor as a different surface you "switch back" to. Kepler's nine stations
all live inside one window, which means the agent is a tab in a product whose main subject is
something else. The mechanism worth considering is not the second window but the *statement* that
the agent surface and the editing surface are peers; Kepler could spend that idea on a frame mode
rather than a new window.

**The primary action changes with state, and the changelog says so plainly.** For voice chat: "When
the agent is idle and the chat input is empty, click the waveform button … It sits where Send
usually is." A control that occupies the send button's position only when sending is impossible is
a good pattern for Kepler's `needs-you` states, where the one action that matters is not "send".

**The agent narrates while it works.** The same entry: the agent "shares short progress notes while
it works and a brief answer when it's done, so you usually hear a short update instead of the full
written reply." Kepler's Loop station has a run state and a ledger, but no notion of a deliberately
short progress line distinct from the full event record.

**Nothing published about type, colour or spacing.** The docs describe surfaces and features, not a
scale. No claim is made here about Cursor's type ramp or grid.

## Linear

Sources read: `https://linear.app/docs/diffs` (Reviews) and `https://linear.app/docs/start-guide`.

**Two-key chords, and a sidebar that is a keyboard map.** Linear documents navigation as a chord:
"Press `G` then `R` to go to Reviews, or `O` then `R` to open a specific review." Kepler's shortcuts
are single chords (`design/shortcuts.ts`); a two-key verb sequence lets a product have thirty
destinations on eight keys without a modal layer, which is what a nine-station rail plus six
palette kinds actually needs.

**A view's tab order is the person's, and finished work is pinned out of the way.** In Reviews, "you
can reorder the tabs to suit your workflow", and "to keep done or merged reviews separate from
actionable work, right-click a group and pin it to the bottom of the list." Kepler's right dock has
a fixed tab list (`LayoutState.tabs`) with no reordering and no pinning.

**A diff count that separates implementation from total.** Linear shows changed lines "excluding
things like tests and documentation" by default, and when that differs from the total it "shows a
`[*]` indicator next to the count" whose tooltip gives the full number. This is the single most
transferable idea in this section for Kepler's Replay and Review surfaces: the number a person
reads first is the one that matters, and the honest total stays one hover away rather than gone.

**Guided review as a second tab over the same diff.** Large pull requests get a *Guide* tab with
sections and explanations, "with direct links into the relevant parts of the pull request so you can
move naturally between the guide and the underlying code" — two views of one object, not two
documents.

**Empty states and motion** are not described in either page. Nothing claimed.

## Raycast

Source read: `https://developers.raycast.com/api-reference/user-interface/list`.

Raycast publishes its `List` component, which is the closest public description of how a
launcher-style palette behaves, and four details are worth taking:

- **Filtering is indexed on titles *and* keywords, and it is fuzzy.** "List items are displayed if
  the user's input can be (fuzzy) matched to the item's `title` or `keywords`." Kepler's
  `design/palette.ts` is a substring match with a ranking; adding a `keywords` field per item costs
  nothing and is the difference between finding a dataset by its id and finding it by the thing it
  is about.
- **A second filter dimension docked on the same search bar.** `searchBarAccessory` renders a
  `List.Dropdown` on the right of the search bar and is invoked with `⌘P`, so a person narrows by
  category without opening a second surface. Kepler's palette has no scoping control at all.
- **Sections survive filtering, on request.** `filtering: { keepSectionOrder: true }` holds the
  authored section order while filtering; the default lets ranking reorder sections. Kepler ranks
  by kind order and states it does so; Raycast makes that choice visible per call site, which is the
  honest version.
- **Pagination is guarded by the host, not the extension.** `onLoadMore` carries `hasMore` and
  `pageSize`, and the host adds placeholders for a page, measures the memory each page actually
  took, and "if it's deemed unsafe to continue paginating, `onLoadMore` will not be triggered even
  when `hasMore` is `true`." A virtual list that refuses to grow is a mechanism Kepler's Record
  station, which holds 1,693 rows, should know about.

## Vercel

Source read: `https://vercel.com/geist/typography` (Geist, Vercel's public design system).

**Type is chosen as a role and a size together, never a size alone.** Geist's classes are
`text-label-14`, `text-copy-13`, `text-heading-24`, `text-button-12`: each one "pre-set[s] a
combination of `font-size`, `line-height`, `letter-spacing`, and `font-weight`". The families are
*Heading, Button, Label, Copy* — and Label and Copy diverge only in leading, because "Label" is
"designed for single-lines, and given ample line-height for highlighting & marrying up with icons"
while "Copy" is "designed for multiple lines of text, having a higher line height than Label". Two
mechanisms follow for Kepler:

1. **A size token that does not carry its leading is half a token.** Kepler's registry pairs every
   `--type-*` with a `--leading-*` by convention only; nothing stops a stylesheet using one without
   the other, and nothing says which pair belongs to a one-line label and which to a paragraph.
2. **The same pixel size appears twice, on purpose, with two leadings.** Geist ships `label-14` and
   `copy-14` as different styles. Kepler has no such distinction, so a 14 px paragraph and a 14 px
   menu row share `--leading-body: 21px`, which is generous for the row.

Also worth noting: Geist notes a mono size *paired* with each text size (`text-label-14-mono` pairs
with `label-14`, `text-label-13-mono` "to pair with Label 14, as the smaller mono size looks better
in that pairing"), and that "Tabular is used when conveying numbers for consistent spacing". Kepler
sets `font-variant-numeric: tabular-nums` on `body` globally and gives `.mono` the sans face — the
per-case choice Geist makes is the opposite of that default.

**Colour discipline and motion** are not on this page. Nothing claimed.

## Figma

Source read:
`https://help.figma.com/hc/en-us/articles/5601429983767-Guide-to-the-Figma-desktop-app`.

**A tab bar that is doing real work.** Figma's desktop app documents four tab mechanics, and each
one is a mechanism rather than a feature:

- **Pinning.** A tab can be pinned, "indicated by a favicon", and its full name appears on hover —
  so a pinned tab costs one glyph, not a label.
- **Groups.** `Add to Tab Group` lets a tab be folded into a named, coloured group that collapses
  and expands. Two files in the same group are visibly one project.
- **Split view by dragging.** Dragging a tab to the right or left of the canvas opens that file
  beside the current one, and a centre handle resizes the split; `Open in Split Tab` does the same
  from the context menu for the same file twice.
- **A tab menu with recently closed files.** When the tabs overflow, a menu lists "all open and
  recently closed tabs across any open Figma windows", so closing a tab is not losing it.

Kepler has no tab bar anywhere in the shell — the closest thing is the right dock's fixed tab list —
and Figma's document is the clearest published argument that a tab bar is where per-object
navigation belongs.

**Sidebar density, type scale, colour, empty states and motion** are not described in this article.
Nothing claimed.

## What these references are measured against

The redesign's target palette is fixed by §1 of `docs/LAUNCH-PLAN-ADDENDUM.md` — A3 Mono, eight dark
neutrals in pure grey, one blue for focus and selection, verdict hues for verdicts, the orange
retired. Every "colour discipline" note above is judged against those values rather than against a
preference for grey, and `audit.md` carries the arithmetic of how far today's registry is from them.

## The short version

The four ideas worth acting on first, in order of how much of Kepler's cheapness they remove:

1. **Pin a tab, group a tab, reopen a closed tab** (Figma) — per-object navigation with a memory.
2. **A palette where each source registers itself behind a prefix, and a result carries keywords**
   (Raycast) — plus the scoping dropdown on the same bar.
3. **A number that excludes noise with the honest total one hover away** (Linear) — directly
   applicable to Replay's row counts and Review's changed-line counts.
4. **A type token that carries its leading, and a size that appears twice for two roles** (Vercel) —
   the cheapest fix in this document, because it is a change to the registry rather than the shell.

## Four primitives beside Vercel's, at the same zoom

L29, 2 December 2026. Everything above is what five products *say* about themselves. This section is
four of our primitives photographed beside four screenshots of a shipping product at the same pixel
density, with one honest line each on where ours is still the worse of the two. Vercel because it is
the one of the five that publishes its own screenshots of its own dashboard, not a marketing
illustration of it.

### How these were made, and what they do not prove

**Ours** are cut from 1440×900 dark gallery frames at 1×, held in
[`references/frames/`](references/frames) with the probe beside each: the frame's sha256, its text
length, and the rectangle of every specimen drawn in it, so each crop's position is a number in a
file rather than a claim in a caption.

Only one of the four already existed: the Table frame is byte-identical to
`screens/gallery/gallery-1440x900-dark-lower.png` (`sha256 736a4bb2…`), which is how I know the kit
drawn in all four is the kit on `main` and not somebody's mid-flight build. The other three were
captured for this section, each anchored to its own section — Button, Input and Menu had no frame at
their own scroll position, and the gallery is taller than a window — using
`scripts/capture-surface.mjs`'s own method: an offscreen window, painting held until the scene
settles, the first frame after `startPainting`.

**Vercel's** are their own docs screenshots, listed with their URLs at the end. Each is a 2× capture
and each docs page states the CSS box the image is displayed in, so the density is arithmetic rather
than a guess: the env-var image is 1886 px wide for a 943 px box, the filter menu 1146 for 573, the
resources table 2400 for 1200. Every vendor crop was scaled by **0.5** with a Lanczos filter. That is
the whole point of the exercise: a 26 px glyph in their file is a 13 px glyph here, on the same page as
a 13 px glyph of ours.

**The four "ours" crops were re-cut on 3 December, at 1440×900 dark, and every number beside them was
read at the same frame.** The frame's sha256 and the crop's sha256 are in `references/manifest.txt`, so
the picture beside a number is the picture the number was read off. The first cut was made by a script that was not committed, so when L27 moved the kit — the
button label to 14 px, the `TextField` to a field that can be a search field, the table row to a row
that carries its own action, the menu to a menu with a header band — the pictures could not be retaken.
That is fixed rather than noted: `scripts/capture-references.mjs` is now the committed way to cut
them, one primitive at a time, and it writes the rectangle of each crop and the computed style it was
cropped at into `references/manifest.txt` and `references/frames/*.probe.txt`. A later lane re-runs one
command and the four pictures are of the kit that ships.

**What a still cannot show:** their hover, pressed, focus and disabled, their motion, and their light
theme. Every vendor claim below is about one resting state as rendered. Where our own source says
something a frame cannot — a pressed colour, a missing prop — it is cited as a declaration and
labelled as one.

**Not compared: Linear.** Its docs set a 1440 px display box on every image regardless of the file's
own size (a 1032 px file and a 2450 px file both get `width="1440"`), so their page cannot tell a 1×
capture from a 2×, and a halving I cannot prove is worse than no comparison at all. Raycast publishes
no product screenshots. Both remain in the sections above, as readings.

### Button

| ours — the `large` primary, 1× (re-cut 3 December) | Vercel — Save, on the create-environment-variable form, 1× (halved from 2×) |
|---|---|
| ![our primary button](references/button-ours.png) | ![Vercel's Save button](references/button-vercel.png) |

The crop is the **`large`** primary rather than the default one: our default button is 28 px tall since
item 6 and Vercel's is 32, and a comparison at "the same zoom" of two heights would be a picture arguing
with its own caption. At 32 px the two agree on the two things a still can hold: the fill, `rgb(237,237,237)`
in both — our `--accent` `#EDEDED` on our cell fill `#0F0F0F`, theirs on their page's `rgb(0,0,0)`, a
black we never go below, because our darkest surface is `--void`, used for scrims, and the window's own
floor is `--canvas` `#0A0A0A` — and the height, 32 px in both.

**Where ours is worse, and it is now one axis rather than two:** the label sits at 14 px in our box
(`--type-title`, weight 500) against their 14 px of ink, which is the closest the seven steps allow —
their 14 is ink measured off a halved 2× capture and our 14 declared runs about 12.9 of the same ink, so
theirs still reads the louder by about a pixel, and the step that would close it is 15, which the scale
does not have. What is left is the side padding: their 4-character label leaves ~11.75 px a side, ours
16 px at this size and 12 px at the default, so at an identical height and an identical fill, theirs is
the more compact of the two and ours the airier one.

**What the comparison lane found against us here is fixed, and the frame does not show it either way.**
`.k-btn[data-variant='primary']:active` set `background: var(--accent)` — the rest colour — so a press
after a hover fell back to rest. It now sets `--accent-pressed`: `#FFFFFF` dark and `#404040` light, one
step past the hover rung in both themes, measured at ΔL `8.72` dark and `10.29` light in `docs/design/audit.md`,
item 2. Every state this button has is still declared twice in `design/kit.css`, against the live
pseudo-class and against `data-kit-state`, which is why the gallery can photograph a hover that *is* the
hover rather than an imitation of one.

### Input

| ours — the `focus` specimen, 1× (re-cut 3 December) | Vercel — the environment-variable search field, 1× (halved from 2×) |
|---|---|
| ![our focused text field](references/input-ours.png) | ![Vercel's search field](references/input-vercel.png) |

Theirs is 40 px tall to our 32, and inside that taller box it fits a magnifier whose ink starts 16 px
from the edge and a placeholder whose ink starts 46 px in. Ours puts a 13 px value 9 px in at rest —
`padding: 0 var(--space-8)` behind a 1 px border — and the focused frame is that box with its edge in
the blue `#3B82F6`.

**Where ours is worse:** the box is shorter, and the mark, when a field carries one, sits at 8 px from
the edge against their 16 — a search field in Kepler reads tighter than theirs and has less air around
its glyph. The slot exists now, which is the part that was ours to fix: `TextField` takes `type`
(default `text`, so nothing changed for existing callers) and a leading `icon` drawn at the field's own
8 px with the value starting at 24 (`components/kit/controls.tsx`, measured in the gallery as the
`search` specimen, one `search` path at 16 px and 1.5 stroke). Ours is still ahead on one axis, and it
is the one that costs a line: the name of the field sits in a 12 px uppercase label above it whether or
not the field is empty, where their field leans on a placeholder that disappears on the first keystroke.

### Table

| ours — the `default` specimen, 1× (re-cut 3 December) | Vercel — the deployment resources table, 1× (halved from 2×) |
|---|---|
| ![our table](references/table-ours.png) | ![Vercel's resources table](references/table-vercel.png) |

Ours at 1440: rows at `--row-height` **32 px** (28 under the compact rung), a **28 px** header carrying
a 12 px uppercase label, cells at 13 px, numbers in the mono face right-aligned to a shared edge (all
three values end on one x in the crop), and a caption above the header. Theirs: rows at 42 px pitch, a
segmented filter — All / Page / PPR / API — inside the table's own header band, sizes right-aligned, and
a `…` at the end of every row that opens that row's menu.

**Where ours is worse:** density is the only thing we win, and it is the less useful half of what a
table does. The **filter band is the one thing still owed**, and it is named rather than implied: a band
is a control row with its own selection law and its own state ladder, so it waits for K25 rather than
sitting in the primitive as a slot with nothing behind it. The per-row action is no longer owed: `Table`
takes `rowAction`, which draws a **32 px trailing cell** in every row and a header cell whose name is a
clipped `Row actions` string, measured in the gallery's `row-actions` specimen at four cells a row. What
is left against us there is the shape of the mark — ours is whatever the caller passes, theirs is
always the same `…` at the same edge — and the row pitch, where theirs is 10 px looser and ours is the
denser tool. Their crop holds two rows and one header because a floating context menu in that same
screenshot covers the third; that is their picture, not our crop.

### Menu

| ours — the `checked` specimen, 1× (re-cut 3 December) | Vercel — the status filter on the deployments list, 1× (halved from 2×) |
|---|---|
| ![our menu](references/menu-ours.png) | ![Vercel's status filter menu](references/menu-vercel.png) |

Ours is a **220 px** panel with 4 px of padding, **28 px** items, a 12 px check column, a hint slot at
the right, a 1 px separator and two tones — `--fail` for a destructive item and `--stone` for a disabled
one. Theirs is a panel whose first row is not an item at all: `Status`, and `4/5` at the right of it,
saying how many of the five values are on, above five rows at 36 px pitch each led by a status dot.

**Where ours is worse:** the header band is no longer the gap. `Menu` takes `header` and `headerMeta` —
a **24 px** band above the first item, the label at 11 px in the one uppercase style and the count in
Geist Mono with tabular figures at the right, carrying no `role` and no tab stop, measured in the
gallery's `header` specimen. What is left is the row: their 36 px items are 8 px looser than our 28,
and their row leads with a status dot beside the title, where ours leads with a 12 px check column that
is empty on three of four items. Ours holds two advantages a still keeps: the panel is a real elevation
— `--elevated` `#161616` on `--surface` `#0F0F0F` with a `--hairline` edge, where their card and the page
behind it are both `rgb(0,0,0)` in this dark capture — and the count is mono with tabular figures, so a
column of counts lines up, where the number beside their status is the only one in its row.

### The sources

Every vendor pixel above comes from one of these. They are Vercel's screenshots of Vercel's product,
retrieved 2 December 2026, used here for an internal comparison with the URL kept beside them; nothing
in this section is a claim about their code, only about their pixels.

| primitive | docs page | image | displayed CSS box | native px | scale | crop taken (native px) |
|---|---|---|---|---|---|---|
| button | `https://vercel.com/docs/environment-variables/managing-environment-variables` | `docs-assets/static/docs/concepts/projects/environment-variables/env-var-section-dark.png` | 943×562 | 1886×1124 | 0.5 | 145×92 at (1694, 988) |
| input | `https://vercel.com/docs/environment-variables/managing-environment-variables` | `docs-assets/static/docs/concepts/projects/environment-variables/variable-example-dark.png` | 848×165 | 1696×330 | 0.5 | 817×91 at (21, 26) |
| table | `https://vercel.com/docs/deployments/overview` | `docs-assets/static/docs/concepts/deployments/deployment-resources-page-dark.png` | 1200×628 | 2400×1256 | 0.5 | 2300×230 at (40, 430) |
| menu | `https://vercel.com/docs/deployments/managing-deployments` | `docs-assets/static/docs/concepts/deployments/filtering-deployments/filter-status-dark.png` | 573×330 | 1146×660 | 0.5 | 396×512 at (730, 96) |

The image paths are relative to `https://7nyt0uhk7sse4zvn.public.blob.vercel-storage.com/`; the
displayed box is the `width`/`height` their docs page sets on the `<img>` (button image:
`width="943" height="562"`; table: `width="1200" height="628"`). Their own alt text is worth keeping
with them, because it is them naming the surface: "The 'Add New' section of the Environment Variables
page", "An example of an Environment Variable with the search and filter input", "Example of a
deployment resources page with a search applied", "The Deployments tab with the status filter
dropdown open."

### What this comparison wants changed, in order

Not done here — `components/kit/` belongs to another lane this week — so these are lines, not edits:

1. **`--accent` on `:active` for a primary button.** The pressed state is the rest state. Either press
   goes darker than rest or the hover does not lighten; one of the two values is wrong today.
2. **A `TextField` that can be a search field.** A leading-icon slot and a `type` that is not
   hardcoded `text`. Without them the one field a nine-station window needs most is the one the kit
   cannot draw.
3. **A row action and a scope band in `Table`.** `columns` cannot express "this row has a menu", and
   nothing in the primitive can hold the filter that decides which rows exist.
4. **A header slot in `Menu`.** The count that says what a filter list is currently doing belongs to
   the list, not to every call site that would otherwise draw it.
