# Reference products — what to take, and where it was read

L24, 2 December 2026. Five products Kepler is compared to: Cursor, Linear, Raycast, Vercel, Figma.

Two limits on this document, stated first because they decide how much weight any paragraph here
carries. **Nothing below is a pixel measured from a running application.** None of these five is
open source and none was driven; what is described is the mechanism each product publishes about
itself, read from the source named under each heading. Where a source says nothing about an axis —
and for several of them it says nothing about type scales or motion — the axis is left empty rather
than filled with an impression. That is deliberate: an invented "8 px grid" is worse than a blank,
because the blank gets checked and the invention gets built.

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
