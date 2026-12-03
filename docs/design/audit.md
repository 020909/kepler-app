# The audit before the redesign — what makes each screen look cheap

L24, 2 December 2026, against `main` at `5f55e73c4`.

This is an audit of the product as it stands, not of the redesign. Every paragraph names the frame
it is about and the number it rests on. The numbers come from three places and they are kept
separate on purpose:

- **The frames.** 32 PNGs and their probes in `docs/design/screens/before/`, captured through
  `scripts/capture-surface.mjs` at 1440×900 and 1280×800, in the app's only theme (the registry
  states "One theme. There is no light variant", so "dark" is not a setting — it is the product).
  Every run printed `kepler-window: hidden true · visible false · windows 0 · ipc-only true`.
  The 18 station frames are listed in `manifest.txt`; the 14 additional views in `manifest-views.txt`.
- **The page's own geometry.** `measurements.md` beside this file holds what the live page reported
  about its own boxes — grid tracks, the rail, the strip, the station head, the resolved padding
  and the fonts it actually used. That harness lives at `~/.capy/work/l24/measure-geometry.mjs`,
  ran with the same `KEPLER_HIDDEN`/`KEPLER_IPC_ONLY` guarantees, and wrote its JSON there; the
  table in `measurements.md` is generated from it.
- **The stylesheets.** Where a number is a rule rather than a rendering, the file and line are
  named.

A picture on this machine is not evidence by itself, and neither is a probe on its own; the two
together are, which is why nothing below rests on one of them alone. One limit has to be said in the
first paragraph rather than a footnote: **this route does not render an image**, so every judgement
here was formed from the probe numbers, the measured geometry and the stylesheets, never from looking
at the PNG. Anything visible only in the pixels — a glyph drawn off its baseline, an icon at the wrong
weight, a colour that reads wrong beside another — is a gap in this audit rather than a passed check.
A later reader should treat the frames as the evidence and this document as one reading of them.

Two screens are **not captured**: the Settings sheet at 1440×900 (only `update-1280x800.png`
exists, which is the sheet's Updates section at 1280) and a window below 1280×800, which the
product does not lay out for. Nothing is said about either.

---

## The shell, measured

**The top of the window is three bars totalling 109 px, and one of them is one pixel taller than
another.** Above the canvas: the iteration strip (48 px, `station-*-1440x900.png`), the context bar
(30 px), and the layout controls (31 px), which is where the station begins at y=109. The strip
carries a 1 px bottom hairline; the context bar carries none; the layout controls carry none. Three
stacked bars with one rule between them is already a lot of chrome, and the one-pixel difference
between the second and third is invisible until you measure it and then cannot be unseen.

**Two of those three rows are the ones the plan already deletes.** `.context-bar` renders the
`no project / no iteration / no dataset` chip row (`ContextBar.tsx:175-182`) and `.layout-controls`
renders the four presets, the **"Inspector width" slider** (`LayoutControls.tsx:78-89`) and the tab
order arrows. K21.24 removes both from the top of the window, which means the header stack the
addendum is aiming for is the strip's 48 px alone. The 109 px measured here is not a number to tune;
it is a number that should not survive the redesign at all.

**The bars shrink when a station is tall.** The same three bars measure 109 px with Code open
(`station-code-1440x900.png`), 104 px with Record open (`station-record-1440x900.png`) and 98 px
with Train open (`station-train-1440x900.png`), because the strip is the only one of the three with
a fixed height and the other two are content-sized inside a flex column. The chrome moves by 11 px
when you change station. Nothing in `design/metrics.ts` describes this — it has `topBarHeight: 48`
and nothing about the 61 px below it.

**The rail's first gap is 38 px and its next eight are 1 px.** In every station frame the rail rows
sit at y = 104 (Home), 174 (Project), 207, 240, 273, 306, 339, 372, 405 — so Home is separated from
Project by 38 px and the remaining eight stations by 1 px each. Either Home is a different kind of
thing or the gap is a mistake; the 1 px is `gap: 1px` on `.rail`, so the 38 is something else
entirely. The settings row is 390 px below Evaluate at the foot.

**The rail's padding is `12px 8px 8px 8px`** — 12 px at the top and 8 px at the bottom, with 8 px
sides, in a product whose space scale is 2, 4, 8, 12, 16, 24, 32. Every one of those numbers is on
the scale; using three different ones for the four sides is not.

**The context bar pads `0 14px`.** 14 is in the type scale (`--type-body: 14px`) and in no space
token. It is the only 14 px spacing in the shell.

**`.station` is defined three times, in two files, with three different paddings.** `shell.css:504`
sets `16px 24px`, the `@media (max-height: 860px)` block at `shell.css:166` sets `12px 24px`, and
`design/kit.css:9` — which is imported last — sets `24px 32px`. The measured padding at 1280×800 is
`24px 32px` (`station-data-1280x800.png`), which means **the small-window rule never applies**: an
800 px-tall window gets the same 24/32 padding as a 900 px one, and the `@media` block that was
written to tighten it is dead. The same block sets `.strip { height: 44px }`; the measured strip at
1280×800 is 48 px. Both halves of that media query are overridden by kit.css's later, equally
specific rules.

**The Home station's padding is asymmetric and neither value is on the scale.** `24px 32px 72px
32px` at 1440×900 and `24px 32px 64px 32px` at 1280×800 (`station-loop-1440x900.png`,
`station-loop-1280x800.png`). A 72 px bottom padding is not a token; a 64 px one is not either.

---

## Home — `station-loop-1440x900.png`, `station-loop-1280x800.png`

**This screen is the only one that uses a 30 px heading, and it writes its own leading to get
there.** The title measures 30 px / 40 px. `loop.css:30-32` sets `font-size: var(--type-stat)` —
the token reserved for a statistic — and then `line-height: 40px`, a literal. `--leading-stat` is
36 px, so the pair is neither the stat pair nor any other pair in the registry. Against the other
eight stations' 24 px / 30 px this is the one heading that changed size when somebody wanted Home
to feel bigger.

**The heading is inset 408 px from the station's own left padding edge.** The station's content
starts at x=264 (232 rail + 32 padding); the `.loop-head` box starts at x=640.8 and is 390.4 wide,
because `loop.css:26-28` centres it and the form below it is 720 wide. There are three content
widths on one screen — 390.4 for the heading, 720 for the ask form, 460 for the empty state — and
none of them is the 1144 available. That is what makes the screen read as unfinished: nothing lines
up with anything else.

**It is also the only station whose content starts 140 px below its own top edge**: station top
109, first child 249.5. The other stations put their head at 133, i.e. their 24 px padding.

**Eleven pixels appears nine times and is not a token.** The registry's smallest type step is
`--type-micro: 12px`. `shell.css:331` and `shell.css:434` set `font-size: 11px`, and
`components/takes.css` sets it four more times. The measured font list for this frame contains
`11px / 21px`, `11px / 16px` and `11px / 21px / 500` as three distinct styles. Below the smallest
token, by hand, three ways.

**Fourteen text nodes render at `12px / 21px`.** The registry pairs 12 px with
`--leading-micro: 16px`. Twenty-one is `--leading-body`. So the micro size is wearing the body's
line height in more than a third of this screen's text, which is why small labels look loose.

**Fifteen distinct type styles and six text colours on one screen.** The other stations land
between 13 and 19 styles; Home is 15. There is no screen in the product with fewer than 13.

**Two thirds of the frame is one colour.** The probe reads 427 distinct colours with 66.8 % of the
frame the same pixel. The stylesheet knows why: the only backgrounds in use are `#0F0E0D` (canvas),
`#141312` (rail), `#1B1A18` (elevated) and `#22211F` (card) — a four-step ladder whose top two
neighbours differ by 7 units per channel, which at this darkness is a hairline rather than a step.

---

## Project — `station-project-1440x900.png`, `station-project-1280x800.png`

**The station is 265 px tall in a 852 px canvas: 31 % of the available height.** The probe reads
578 characters of text. Below the empty state there are 587 px of nothing.

**The screen is one box.** `.station-head` (30 px) and a `.empty-state` at 460×171 — half the width
of the 1144 column, hard against the left padding — and then stop. There is no second column, no
summary, no list of what a project contains. If this is a station, it is a station with one row.

**The heading is 24 px and the empty state's copy is 12–14 px, but the box below the heading is 171
px tall** — for a heading, a sentence and a button. That is a 171 px box whose content is one line
of explanation, which is the visual signature of a container sized by its own padding rather than
by what is in it.

---

## Code — `station-code-1440x900.png`, `station-code-1280x800.png`

**A 332 px station in an 852 px canvas, with the bottom dock parked underneath it at y=441.** The
"bottom dock" is not at the bottom: it begins 49 % of the way down the window, immediately after
the station, and leaves 428 px of empty canvas below it. A dock that follows its content is a panel;
calling it a dock and drawing it mid-window is the mismatch.

**The content is three visible rows.** Station head (30), the view switcher (`div.code-views`,
236.3×28), and the workbench (1144×194). That is 252 px of interface in a 1208 px column. The probe
counts 586 characters — the least text of any station except Evaluate — over a progress bar, a
button row and a sentence.

**The view switcher is 236.3 px wide inside a 1144 px row.** 236.3 is a content width — the box the
switcher's own children add up to — and it is not a token, so whether it aligns with anything else
on the screen is a coincidence rather than a rule.

**14 distinct type styles here, 19 on Record.** Code carries the fewest of the two, and the
difference between them is that Record renders the same shell with more panels open.

---

## Record — `station-record-1440x900.png`, `station-record-1280x800.png`

**The heading the probe read is the wrong one, and that is a real defect.** Record's frames report
heading "What should the robot learn?" — Home's question. `StationSurface.tsx:38-49` renders a
`record-window` containing a `record-under` layer marked `aria-hidden` and `inert`, and the live
`section.station.record-layer` on top of it. Both layers contain an `h1.station-title`, and the
under layer comes first in the document, so `document.querySelector('h1')` returns the covered
screen's heading. `inert` keeps that out of a screen reader, so this is not an accessibility
failure — it is worse in one narrow way: every tool, every probe and every scrape of this window
gets the wrong name for the screen, and the capture harness that produced this audit did exactly
that. Any verification of this station that trusts the first `h1` is verifying Home.

**Record wears Code's clothes.** Its children are `.station-head`, `.code-views` (236.3×28 — the
same box as Code's switcher) and `.code-workbench` (1144×194 — the same box as Code's workbench).
Two stations, one component set, no naming that says so.

**19 distinct type styles and 7 text colours** — the most type in the product, on a station that
occupies 39 % of the canvas. The extra five styles against Code are the rig cells and their labels;
the frame reads 1,395 characters, which is more than double Code's 586 in the same 332 px.

**The station sits 5 px higher than the others** (y=103.9 against 109) because the bars above it
compress, so Record's top edge does not line up with Code's when you switch between them.

---

## Train — `station-train-1440x900.png`, `station-train-1280x800.png`

**This is the only station that scrolls, and it admits it.** `.station.train` computes
`overflow-y: auto` with `scrollHeight 1150` against `clientHeight 749` — 401 px of form below the
fold. The harness knows: `deploy-1280x800.png` and its two siblings need `scrollTo` to photograph
the arm controls at all. A station whose own capture has to scroll to find the button is a station
whose primary action is off-screen at the size the product is designed for.

**The chrome above it is 11 px shorter than everywhere else** (98 px against 109), so the one screen
with too much content is also the one where the header stack gives way, unevenly, by an amount
nobody chose.

**Two columns, then a form that runs the height of both.** The children are a full-width head, a
566-wide `.code-views`, and a 566-wide unclassed `div` that measures **1,060 px tall**. An unclassed
`div` carrying a thousand pixels of form is the clearest sign that this screen was assembled rather
than designed; everything else in the product has a name.

**18 distinct type styles.** Only Record has more. On a screen whose subject is a sequence of
decisions, the heading, the field labels, the help text, the unit suffixes and the fixture notes are
all sized separately.

**586... 749 px of station, 1,429 characters.** It is one of the two stations that fills its canvas
(88 %), and it is the one that looks most like a settings form.

---

## Data — `station-data-1440x900.png`, `station-data-1280x800.png`

**218 px of station in 852 px of canvas: 26 %, the emptiest screen in the product.** `data-empty` is
1144×124 — full width, unlike every other empty state at 460 — and the probe reads 857 characters.
So this screen is a single full-width band of explanation and 634 px of nothing beneath it.

**It is also the only station whose empty state is full width**, which means the one screen that
most resembles the others least is the one with the same job as the others: saying how to start.

**`data-1280x800.png` is the same screen with a folder open**, and it is the one frame in the
capture set where the page reads a real path off disk. It reports `rows: 0` and an error file,
because the repository's only dataset carries no `meta/episodes`. The picture is honest; the screen
is empty for a reason, and the reason is one sentence at the top of an otherwise blank window.

---

## Visualise — `station-visualise-1440x900.png`, `station-visualise-1280x800.png`

**736 px of station, 622 characters, and the same 460×171 empty state as Project.** Two children:
the head and the box. The station fills 86 % of the canvas — not because there is content but
because the container is sized to the window and the empty state is centred in it.

**Visualise and Project render the identical empty-state box at the identical size** (460×171) and
differ only in the copy. `station-project-1440x900.png` and `station-visualise-1440x900.png` are two
names for one layout: a heading, a 460 px box, and a large area of nothing, at two different
heights.

---

## Replay — `station-replay-1440x900.png`, `station-replay-1280x800.png`

**442 px, four children: head, empty state, attribution panel, cross-sim panel.** The empty state at
460×150 sits above two full-width panels (1144×73 and 1144×93), so the eye crosses a narrow box, a
wide bar, and another wide bar in 442 px. Three different widths in one column.

**The panels are 73 and 93 px tall** — 20 px apart, neither of them a token, both driven by their
own content. Two panels that do the same kind of job (a report over the run) at two different
heights, 20 px apart.

**The probe reads 1,310 characters over 442 px of station.** Replay is the screen where text is
doing all the work: there is no timeline, no scrubber and no picture in the frame, so a report over
a run is two paragraphs of prose and two bars.

---

## Evaluate — `station-evaluate-1440x900.png`, `station-evaluate-1280x800.png`

**This station has no `.station-head`.** Its first child is `header.evaluate-head` — a different
class doing the same job, outside the kit rule that styles every other station's header. It lands on
the same 30 px and the same 24 px title because the styles are restated, which is exactly the
duplication `kit.css` exists to prevent. The measurement reads `head: none` because nothing in this
station matches the selector every other station uses.

**244 px in 852: 29 %, and 565 characters — the least text of any station.** A heading, a 460×150
empty state and a stop. The thinnest screen in the product is the one whose subject (did the policy
work?) is the product's actual output.

---

## The additional views

**`first-launch-1280x800.png` is 95.5 % one colour.** The probe's dominant-pixel share is the
highest in the set by 15 points; the next highest station is 77.5 %. Five rows of text, 1,918
characters, over a field that is 95.5 % a single dark value. Of everything in this audit, this is
the frame that most looks like a placeholder, and it is the first screen a person ever sees.

**`deploy-1280x800.png`, `deploy-halt-1280x800.png` and `deploy-refused-1280x800.png` are three
states of one 1,420–1,717 character form**, all needing a scroll to reach the state they photograph.
The halt and refused frames carry 1,611 and 1,717 characters, so the difference between "the stop is
latched" and "the stop is refused" is about 100 characters in a form the person is scrolling.

**`update-1280x800.png` is the only Settings frame, and its dominant share is 31.7 %** — the lowest
in the set, because it is the one screen with a dialog over content. It is the visual proof that the
product *can* carry density: the sheet's layered surfaces give 560 distinct colours where a station
gives 330–430.

**The five `state-*.png` frames** (loading, partial, done, error, permission) are 1,267–1,520
characters each and 45.8–47.4 % dominant except `state-permission-1280x800.png`, which is 32 % — the
permission state is the only one of the five that puts a second surface on screen. Four of the five
states are the same empty canvas with different sentences.

---

**`cross-sim-1280x800.png` and `attribution-1280x800.png` are the two Replay panels opened, and they
are the best-looking frames in the set by the only measure available.** 687 and 724 distinct colours
with 65.2 % and 55.8 % dominant — against Replay's own closed state at 569 colours and 65.6 %. They
are the two frames in the set where content, not chrome, decides the pixel budget: the attribution
panel draws a ranked list of causes and the cross-sim panel draws a two-column report, and neither
needs a rule or a heading to hold it together. Whatever the redesign does to the shell, it should not
do it to these.

**`physical-1280x800.png` carries 3,473 characters, the most in the set** — nearly six times Code's
586 — at 731 colours and 51.7 % dominant. It is the one frame where the density question is already
answered in the product's favour, and it is a Code sub-view at 1280 rather than a station.

## The nine states, and the four the product cannot show

The redesign's quality gate is per screen *and per state*: `UI-REDESIGN-BRIEF.md` Phase 3 step 4 names
nine — empty, loading, partial, missing asset, invalid config, offline, failed, cancelled, done — and
`docs/states.md` fixes an overlapping vocabulary with `permission` in it. `scripts/capture-surface.mjs`
can produce exactly five: `state-loading-1280x800.png`, `state-partial-1280x800.png`,
`state-done-1280x800.png`, `state-error-1280x800.png` and `state-permission-1280x800.png`. Empty is
carried by the station frames themselves, which all open on one.

So **five of the brief's nine have a frame and four have no scene that could produce one**:

- **missing asset** — no scene, no frame. Nothing in the harness knows how to ask for it.
- **invalid config** — no scene, no frame. `docs/states.md` proves the settings sheet's refusal
  sentences exist (`Value refused`, `Read-only cache root`), so the copy is real and has never been
  photographed.
- **offline** — no scene, no frame, and `docs/states.md` records why: "Offline is not reachable in
  this build", because the only channel that could answer that way is the update check and for an
  unsigned build its word is `manual`.
- **cancelled** — no scene, no frame, and `docs/states.md` again: the state "is drawn by
  `LoadingState` and mounted nowhere. No attempt, operation, run or scan in this build exposes a stop
  a person can press, so the state exists as a component and as a test and never as a frame."

That is a finding in its own right and it is a bigger one than any single screen: four of the nine
states a redesign is required to make look finished do not currently exist as something a person can
see. A screen-by-screen pass in K25 that assumes nine states per screen will write five and invent
four. The two that are reachable only by building something first — a stop control for `cancelled`, a
message for `offline` — are product work, not styling work.

## Cross-cutting: the type scale has no ratio

The registry ships nine sizes: 12, 13, 14, 15, 17, 24, 30, 44, 64. The steps between them are
1.083, 1.077, 1.071, 1.133, 1.412, 1.25, 1.467, 1.455. Four of the nine steps live inside a 3 px
band (12–15 px) where the ratios differ by 1 %, and the next jump is 41 %. That is not a scale, it
is a list — and it is why screens carry 13 to 19 distinct type styles: there is always another step
available, so there is never a reason to reuse one.

Measured consequences: Home's heading is 30 px because `--type-stat` was the nearest token big
enough, and Train needs 18 styles because 12, 13 and 14 are all legal for a field label.

## Cross-cutting: three tokens are emitted and unread, and two of them are wrong

`--strip-height: 32px` is emitted by the registry and read by no stylesheet (0 uses). The strip
measures 48 px, which is `SHELL_METRICS.topBarHeight`, so the emitted value is 16 px from the drawn
one. `--inspector-width: 360px` is emitted and then shadowed by `.shell`'s own `320px`
(`shell.css:73-75`) and by `SHELL_METRICS.inspectorWidth`, which also says 320 — so the registry is
40 px from the number the frame uses. `--rail-width: 48px` is the one of the three that is right: it
matches `SHELL_METRICS.railCollapsedWidth`, and the 232 px drawn is `railWidth`. The pattern is the
same either way — a token nobody reads is a token nobody checks, and two of the three have drifted
away from the numbers the layout actually uses.

## Cross-cutting: the palette, measured against A3 Mono

The redesign's target is fixed by §1 of `docs/LAUNCH-PLAN-ADDENDUM.md`: dark neutrals `#0A0A0A`
window, `#0F0F0F` panels, `#161616` raised and inputs, `#1F1F1F` selected, `#262626` hairlines,
`#EDEDED` text, `#B5B5B5` body, `#737373` muted, one blue (`#3B82F6`) for focus and selection only,
verdict hues for verdicts only, and the orange retired with `--accent` becoming the neutral primary.
Judged against those eight numbers rather than against a taste for grey, today's registry is off in
four ways, and each of them is arithmetic rather than opinion.

**Every neutral is warm, by two to nine units per channel.** The red-minus-blue difference across the
eight values that map onto A3's eight roles runs 2, 2, 3, 3, 4, 3, 6 and 9 — the canvas is `#0F0E0D`,
not `#0F0F0F`. A3 asks for pure neutral greys with no warm tint anywhere, and not one of those eight
satisfies it. The measured ladder in the Home section is the same fact from the other side: it is warm
*and* its steps are only 5 to 9 units apart, which is why the frames read flat even though the
registry carries nine values.

**The text ramp is too light by a third, and it has three levels too many.** `--body` measures
29 / 27 / 23 units above A3's `#B5B5B5`, and `--mute` 47 / 44 / 38 above `#737373`. The whole point
of A3's body and muted values is that the two ranks separate by 66 units; today they separate by 49,
and both sit much closer to `--ink`. That is the mechanism behind "everything on the screen has the
same weight", which is what the frames show: 5 to 7 distinct text colours per station, none of them
doing a different job from its neighbour. The registry ships six text levels — `ink`, `charcoal`,
`body`, `mute`, `ash`, `stone` — where A3 allows three.

**`--info: #57C1FF` is a second blue.** A3 permits exactly one blue and only for focus, selection, the
active tab and the playhead. `--info` is `87, 193, 255` against A3's `59, 130, 246` — 28, 63 and 9
units away on the three channels, a lighter and cyan-er colour in the same family — and it is read
ten times in the stylesheets. It is the one colour in the registry that A3 has no role for at all, so
K21.8 has to decide what those ten uses become.

**The orange is on the screen, once per frame.** `--accent: #FF6A3D` is the only background in either
`station-loop-1440x900.png` or `station-code-1440x900.png` that is not a grey — the measured
background list for each frame ends with exactly one `rgb(255, 106, 61)` element. One saturated
orange element per screen, in a product whose palette is otherwise nine greys, is the strongest single
reason the current look reads as a different product from the one §1 describes.

`--pass: #59D499`, `--warn: #FFC533` and `--fail: #FF6161` are already the three most saturated
values in the registry, so the colours themselves are what A3 asks for. Whether every *use* is a
verdict is not something this audit can settle: the stylesheets read `--fail` 49 times, `--warn` 101
and `--pass` 22, and the eight I sampled are `color`, `border-color` and one `background` spread across
`cross-sim.css`, `builtin-models.css`, `wall.css`, `rig.css`, `brief.css`, `bill.css`, `sweep.css`
and `discriminate.css` — not one component, and not obviously eight verdicts. 101 uses of a hue that A3 reserves for "a near-limit or a warning" is a
question for K21.8's walk over the stylesheets, and it is the one item here that needs that walk
rather than a frame.

## What is not a finding

Three things in this build look like defects and are positions, and a redesign that "fixes" them
would undo a decision:

- **There is no shadow anywhere.** `shell.css` says so in its header comment, and depth is carried
  by the surface ladder and a 1 px hairline. It is a defensible look; the cheapness above comes from
  empty space and inconsistent numbers, not from flatness.
- **There is one theme.** `tokens.generated.css` states there is no light variant and no attribute
  switches it. A redesign that adds a theme is a scope decision, not a fix.
- **The rail is 232 px, not the registry's 48 px.** The 48 px value in the registry is the collapsed
  glyph strip; `.shell` overrides it locally and `design/metrics.ts` is the authority. The dead
  token is the finding; the 232 px is correct.

## The five cheapest things to fix, in order

1. **Delete the `@media (max-height: 860px)` block or make it win.** It is currently dead code that
   claims the small window is handled.
2. **Give `.station` one definition.** Three paddings across two files is why a 1280 window and a
   1440 window lay out identically and why the small-window rules cannot be reasoned about.
3. **Make the top chrome one bar of 109 px, or three bars of one height.** 48 + 30 + 31, shrinking
   to 98 on Train, is the first thing a designer would redraw.
4. **Retire 11 px and give 12 px its own leading.** Nine nodes below the smallest token and fourteen
   at body leading under a micro size is the difference between "small print" and "unfinished".
5. **One empty state, one width.** 460×171 on four stations, 460×150 on two, 1144×124 on one.

---

## The mark, rebuilt from geometry (L28, 2 December 2026)

The owner's logo is `design/logo/kepler-logo-source.png`, 1254×1254, a white mark on black. It is
final: this section is a reconstruction, not a redesign. Nothing about the shape, the proportions or
the radius was chosen here; each was measured off the source and then solved.

**What the source is.** Thresholded at 50 % luminance it is six corner-rounded blocks in two
interlocking glyphs: an upper glyph with a central bar and two lower legs, and a lower glyph of the
same construction whose central bar sits inside the upper glyph's notch. Every edge is horizontal or
vertical, so the mark is a polyomino and every corner — convex and concave alike — carries one
radius. That is why it rebuilds as two orthogonal polygons with arcs at each vertex rather than as a
traced contour: there is no freeform curve in it to trace.

**The numbers.** Coordinates are the source's own pixels, on an integer grid. The blocks were fitted
by coordinate descent against the source mask, then the corner radius was swept: 24 px is the
minimum (23 → 24 improved the silhouette, 24 → 26 changed nothing the eye or the metric can see).
The two glyphs are drawn as one `<path>` with `fill-rule="evenodd"`.

**The acceptance test is an overlay, and it is a picture of the file.** `docs/design/logo/overlay.png`
is the 50 % overlay: a white ground, the source's ink at half, the SVG's ink at half, in greyscale so
a disagreement reads as a grey fringe rather than as a colour. The SVG's silhouette in that picture
is parsed back out of `kepler-logo.svg` and rasterised — not recomputed from the constants — so the
frame is evidence about the artefact a person will open.

    source: design/logo/kepler-logo-source.png 1254x1254
    artboard: 640 units; mark box 494x640 source px; radius 24
    overlap: IoU 0.98997 · area ratio 1.0021 · differing px 1533 (0.097 %)
    per-element max offset, px at 1254: upper glyph 3.83 · lower glyph 5.24 · worst 5.24
    worst at 16 px: 0.13 px · at 32 px: 0.26 px

**What is off, and what was done about it.** The worst per-element offset is 5.24 px on the lower
glyph at 1254 — 0.13 px at 16 and 0.26 px at 32, i.e. sub-pixel at every size the product uses it.
It is concentrated at the one place the two glyphs interlock: the source's channel between the upper
glyph's heels and the lower glyph's central bar is 38 px wide, the reconstructed channel 26 px,
because the source carries a slight fillet into the junction that a single-radius corner cannot
express without a second radius. The radius was kept equal at every corner, as the mark requires,
and the discrepancy is recorded rather than smoothed away by bending the polygons. No element is off
by more than a quarter pixel at the largest size the mark is drawn at.

**The file, and the small size.** `design/logo/kepler-logo.svg` is the mark in `currentColor` — the
one the UI uses, so the chrome sets the colour and the logo never carries one of its own. The two
colour variants (`kepler-logo-white.svg`, `kepler-logo-black.svg`) are the same path with a literal
fill. `kepler-logo-small.svg` opens the interlock by 16 source px so the channel survives at 16 px;
every other gap is 160 px and needs no adjustment. `scripts/logo.mjs` owns the geometry and emits all
of them plus the overlay and this measurement.

**The app icon.** `scripts/icon.mjs` sets the mark on a `#0A0A0A` squircle at Apple's grid — a 1024
canvas, an 824 superellipse (n = 5) centred with 100 px all round, the mark at 58 % of the tile in
white — and emits `build/icon.icns` (the ten sizes `iconutil` wants, 16 through 1024), `build/icon.ico`
(16, 32, 48, 64, 128, 256 as PNG entries) and `src/renderer/public/favicon.ico` (16, 32). The icon is
read back out of `kepler-logo.svg`, so it draws the same path the chrome does. `scripts/package.mjs`
already copied `build/icon.icns` into the bundle and set `CFBundleIconFile`; the window now carries
`build/icon.png` on the platforms that read an icon from the window rather than the bundle, and the
renderer links the favicon. `docs/design/logo/icon.probe.txt` records the grid and every size.

# The kit to the owner's bar — eleven items, measured

L27, 2 December 2026, against `lane/l27-kitbar` at `b5f434235` plus the commits that follow it. The
owner's words: *"the kit is close. Close isn't the bar, perfect is."*

Every item below is proved by a number, not by a picture: a computed style read from the renderer's
own cascade, a box measurement from a hidden window, or a contrast ratio. The computed-style numbers
come from `tests/kit-gallery.test.tsx`, which loads `app.css` and everything it imports into jsdom and
reads `getComputedStyle` — so the number is the declaration the browser is given, resolved, in the
same cascade a person sees. jsdom does not lay anything out, so **anything that is geometry is
measured in the Electron pass and names its frame**; the method is stated on each item rather than
once, because the two methods are not interchangeable.

## 1. Selection — one style everywhere

**The defect.** Three styles for one state. The tree row was `background: var(--focus-soft)` — a
blue wash, the only one on the chrome — while the sidebar and the table were the card fill with an
`inset 2px 0 0` shadow bar. Selecting a file read as a different product from selecting a row, and
neither could be measured against the other because each was written in its own block.

**The fix.** One rule set, at `src/renderer/src/design/kit.css` under `/* Selection */`: the card
fill (`#1F1F1F` dark, `#E9E9E9` light) and a `2px` bar on the inside leading edge, square on that
side, for `.k-side[aria-current='true']`, `.k-tree-row[aria-selected='true']`,
`.k-menu-item[aria-checked='true']` and `.k-table tbody tr[aria-selected='true']`. The bar is `mute`
(`#8C8C8C` dark, `#5C5C5C` light) while nobody is standing on the row and `focus` (`#3B82F6`) when
the row has `:focus-visible`. The three old blocks are deleted, so there is exactly one.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (6 assertions):

| measure | dark | light |
|---|---|---|
| selected fill | `rgb(31,31,31)` = `--card` | `rgb(233,233,233)` = `--card` |
| bar width / corners | `2px` / `0px 0px` on the leading side | same |
| bar at rest | `#8C8C8C`, 4.90:1 on the fill | `#5C5C5C`, 5.51:1 on the fill |
| bar focused | `#3B82F6`, 4.48:1 on the fill | `#3B82F6`, 3.03:1 on the fill |
| fill photographed in | 4 selectable primitives | 4 selectable primitives |
| elements painting a blue background | 0 | 0 |
| blocks that set the fill (the four rows) | 1 | 1 |

The focused bar clears the 3:1 non-text threshold in both themes (3.03 is the worst, in light, where
`--card` is the darkest rung). Selection is now information carried by a rule, not by a colour block.

## 2. Every interactive state is visible

**The defect.** In the dark theme a control at rest, under the pointer and under the press were the
same three pixels. `.k-btn` sat on `--elevated` and its hover was `--card` — a step of 3.9 on the
lightness axis, but on the tree row, the menu item and the table row the hover was the same rung as
the surface and the press did not exist at all. Nothing said "hover" except a cursor change.

**The fix.** One ladder, in the registry as `interactionTokens`, used by every interactive primitive:
`--control-rest` `#161616`, `--control-hover` `#1F1F1F`, `--control-pressed` `#2E2E2E` in dark, and
the mirrored steps `#FAFAFA`, `#EFEFEF`, `#DEDEDE` in light. The border climbs with the fill in
alpha — `0.12`, `0.20`, `0.28` — because a border that stayed put left a hovered control with its
resting edge, which is the state that reads as "nothing happened". The primary is its own ladder
(`#EDEDED` → `#E2E2E2` → `#FFFFFF` dark; `#0A0A0A` → `#262626` → `#1A1A1A` light), the ghost has no
fill at rest and takes the hover rung, and every primitive gained a pressed state in the gallery.

**The measurements**, OKLCH lightness (0–100), adjacent steps in both themes, from
`tests/kit-gallery.test.tsx` (3 assertions over 18 ladders):

| primitive | rest | hover | pressed | rest→hover | hover→pressed |
|---|---|---|---|---|---|
| button, input, select (dark) | 20.02 | 23.93 | 30.12 | **3.91** | **6.19** |
| rows and tabs (dark) | 16.84 (surface) | 23.93 | 30.12 | **7.09** | **6.19** |
| primary (dark) | 94.61 | 91.28 | 100.00 | **3.33** | **8.72** |
| button, input, select (light) | 98.51 | 95.21 | 90.06 | **3.30** | **5.15** |
| rows and tabs (light) | 98.51 (surface) | 95.21 | 90.06 | **3.30** | **5.15** |
| primary (light) | 14.48 | 26.86 | 21.78 | **12.38** | **5.08** |

Worst step is 3.30, in light, against the brief's floor of 3 — and it is not standing on the edge by
accident: `#EFEFEF` is the first value that clears the floor from `#FAFAFA`, and `#DEDEDE` the first
that clears it from `#EFEFEF`. Border alphas measure 0.12 / 0.20 / 0.28 on a button's computed
`border-top-color` in both themes. Ghost background alpha is 0 at rest and `#1F1F1F` on hover in dark.

**The one exception, named rather than hidden.** The danger button's hover is the 8 % red wash of item
10, not a ladder step, so its measured step is smaller than 3 by design; it is judged by item 10 and
by the contrast table, and the ladder test excludes it on that stated ground.

### The press that went backwards, found by the comparison lane (3 December)

The ladder above walks the nine primitives' **default** variant. The primary had no hover and no
pressed specimen, so no test walked its ladder, and it shipped a press that went *back to rest*: on
`main` both themes' `.k-btn[data-variant='primary']:active` set `background: var(--accent)`, the rest
fill, so a press after a hover fell back to where it started. Item 2 moved that rule onto
`--accent-pressed` and fixed the dark rung to `#FFFFFF` — but it set the light rung to `#1A1A1A`,
which sits **between** the light rest `#0A0A0A` and the light hover `#262626` at 85 % black, so in
that theme the press still moved backwards rather than past the hover.

**The fix.** Light pressed is `#404040`, 75 % black: the same step past the hover rung that dark
takes to white. The primary gained `primary-hover` and `primary-pressed` specimens so the ladder walk
covers it, and the test below is the one that fails on both old versions.

| measure, primary, OKLCH L | on `main` | item 2, before today | after |
|---|---|---|---|
| dark rest → hover → pressed | `94.61 → 91.28 → 94.61` (press = rest) | `94.61 → 91.28 → 100.0` | **`94.61 → 91.28 → 100.00`** |
| light rest → hover → pressed | `14.48 → 26.86 → 14.48` (press = rest) | `14.48 → 26.86 → 21.78` (press between the two) | **`14.48 → 26.86 → 37.15`** |
| ΔL rest → hover, dark / light | 3.33 / 12.38 | 3.33 / 12.38 | 3.33 / 12.38 |
| ΔL hover → pressed, dark / light | **0.00 / 12.38 backwards** | 8.72 / **5.08 backwards** | **8.72 / 10.29 forwards** |
| pressed fill, dark / light | `#EDEDED` / `#0A0A0A` | `#FFFFFF` / `#1A1A1A` | `#FFFFFF` / `#404040` |
| pressed equal to rest, either theme | **yes** | light yes, backwards | **no, either theme** |
| light label `on-accent` on the pressed fill | 19.8:1 | 17.4:1 | **10.37:1**, AA by 5.87 |

Both themes' pairs now clear ΔL 3 in OKLCH — the same floor item 2 sets for every other primitive —
and the light pressed still carries its white label at 10.4:1, which is the one thing this rung owes
besides moving forward.

## 3. Mono only for code, paths and numbers

**The defect.** Mono had become the kit's small voice. The specimen labels (`default`, `primary`), the
gallery's own header meta, the theme island's label, a panel's "Working…" and the sidebar's counts
were all Geist Mono, and none of them is a string a person copies or a number that has to line up. A
mono label at 12 px reads as a caption from a different product, and there were five separate class
rules emitting it with no rule saying where it belonged.

**The fix.** One attribute, one declaration. `[data-mono]` is the only place the family is set, and
its value names which of the three kinds the string is: `path` (a folder, a file, the Root field's
value), `code` (a key chord, a terminal line) or `number` (a count, a rate, a reading, a column of
frames). Numeric cells keep `tabular-nums` and the right alignment they had. Specimen labels and the
header meta are sans at 12 px in `mute`; the theme island's label is a label token (item 4). Mono came
off `.k-panel-busy`, `.k-side-count`, `.k-tree-meta`, `.k-menu-hint`, `.k-badge[data-variant='count']`
and `.k-table [data-numeric]` — five class rules replaced by one attribute.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (3 assertions):

| measure | dark | light |
|---|---|---|
| elements in the gallery | 1087 | 1087 |
| elements computing Geist Mono | 76 | 76 |
| of those, inside a `[data-mono]` naming path / code / number | **76** | **76** |
| specimen labels and header meta | 111 nodes, sans, 12 px, `mute` | same |
| the Root field's value | `path`, mono | `path`, mono |
| `episode_000000.parquet` in a tree row | `path`, mono | `path`, mono |
| numeric cells | mono, `tabular-nums`, right aligned | same |
| sidebar count, badge count, section count | `number`, mono | same |

The law is the tag, not the class: a new component that reaches for mono without saying which of the
three strings it holds fails the walk.

**A limit of the suite, named.** jsdom computes every element's `font-family` as `monospace` until the
suite compiles Tailwind's `@theme inline` block to a `:root` block — jsdom cannot read an at-rule it
does not know, so the token that names the sans stack was missing and *every* test about families
would have passed on nothing. `tests/support/styles.ts` does that substitution and says why.

**Item 1, the rest of "everywhere".** The kit was not the only place a selection was painted: four
station rules in `stations/episode/episodes.css`, `stations/code/workbench.css` and
`stations/compare/evaluate.css` filled a selected row with `var(--focus-soft)`. All four now take the
kit's rule — the card fill and a 2 px leading rule, `mute` at rest and the blue on `:focus-visible` —
and `--focus-soft` is deleted from the registry because nothing in the renderer reads it any more
(`pnpm tokens:check` emits 46 colour tokens, and the three stylesheets that read `var(--focus` all sit
on a focus or selected selector). The blue is now a ring, a bar, text, a dot or a playhead, and there
is no fifth form anywhere in the tree.
### A field says what it is, found by the comparison lane (3 December)

**The defect.** `TextField` took `label`, `value`, `placeholder`, `hint`, `error`, `disabled`, `mono`,
`state` and `onChange`, and hardcoded `type="text"` with no slot for a mark at its left. A search field
therefore could not be a search field: the browser draws its own clear button, keeps its own history
and raises its own keyboard off the `type` attribute, and none of that reaches a field that says
`text`. A magnifier had to be drawn beside the primitive by whoever wanted one, which is the same
failure as a raw colour — the kit could not express it, so every caller invented it.

**The fix.** Two props, both additive: `type?: 'text' | 'search' | 'email' | 'url' | 'password'`,
defaulting to `text` so every caller that says nothing keeps the input it had, and `icon?: IconName`,
a leading mark drawn at the field's own 8 px padding with the value starting at 24. The mark is
`aria-hidden` and `pointer-events: none`, so a click on the magnifier lands in the input behind it and
a screen reader reads the field once. The ninth Lucide path — `search` — is added at the same viewBox
and the same 1.5 px stroke; the licence row in `docs/licenses.md` already covers the set.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (2 tests) and the input specimen
list:

| measure | dark | light |
|---|---|---|
| inputs in the gallery / of them search | 11 / **1** | 11 / 1 |
| `type` attribute on the other ten | `text`, unchanged | same |
| the search field's `type` | **`search`** | same |
| the mark | one `svg[data-icon='search']`, **16 px**, `aria-hidden="true"` | same |
| the mark's placement | `position: absolute`, `left: 8px`, `translate: 0 -50%` | same |
| the mark's ink | `--body` `#B5B5B5` | `--body` `#3F3F3F` |
| the value's left padding with a mark | **24 px** (8 + 16), on the 4 px grid | same |
| the field box | `display: flex`, no height of its own | same |
| the search value's face | sans, not mono — a search term is a word | same |

**The limit of the method, named.** jsdom does not lay out, so the mark sitting centred in the field
and the value starting past it are proved as the declarations that produce them — `absolute`, `left:
8px`, `translate: 0 -50%`, `padding-left: 24px` — and the capture pass is where the pixels are.


## 4. One label style

**The defect.** Uppercase was doing four jobs at two sizes. Table headers and field labels were 12 px
at `0.02em`; the worlds title was 13 px at `0.04em`; the palette's group label, the inspector pane
label, the project's three labels and the onboarding row state each wrote their own size and tracking;
the gallery's theme island was 12 px at `0.04em`. Nine rules, three sizes, two trackings, and no token
that a tenth could be added against.

**The fix.** One `label` step in the type registry — 11 px / 16 px, weight 500, `0.04em`, `mute` — read
by every label in the kit and by the eight station rules that were writing their own. `.k-field-label`
and `.k-table th` take it, the gallery's island label takes it, and the station sheets
(`inspect`, `worlds` ×2, `project` ×3, `command-palette`, `onboarding`) take it in the same commit, so
there is no second uppercase in the tree. The one first-letter rule at `kit.css:1897` stays and is
excluded on a stated ground: it makes a lowercase sentence read as a sentence, not as a label.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (2 assertions):

| measure | dark | light |
|---|---|---|
| uppercase nodes in the gallery | 45 of 1087 | 45 of 1087 |
| font size on every one | `11px` | `11px` |
| font weight on every one | `500` | `500` |
| letter spacing on every one | `0.44px` (0.04 × 11) | `0.44px` |
| colour on every one | `--mute` of the element's own theme | same |
| table `th[scope=col]` | 11 px, uppercase, visible | same |
| `.k-field-label` | 11 px, `0.44px` | same |

The count is the point: a law that matched zero nodes would be green and meaningless, so the test
requires more than twenty and measures every one it finds rather than a list of names.

## 5. Icons — one set, one stroke, one grid

**The defect.** The kit had no icon set. `⟳`, `✕`, `⚙`, `▾`, `▸` and `✓` were typed into the
components as characters, so the same "close" was a dingbat in the icon button and a checkmark glyph
in the menu; two of the five rendered at a different weight on the same row, and none of them was
drawn on a grid. The file row's caret column was worse than inconsistent: `TreeRow` rendered an empty
string in a 12 px column for every leaf, which is the phantom left indent — a gap with nothing in it,
because the code assumed every row had a disclosure.

**The fix.** Lucide, vendored as eight paths in `components/kit/icons.tsx` — `refresh`, `close`,
`settings`, `folder`, `file`, `caret-right`, `caret-down`, `check` — at Lucide's own 24 unit box,
`stroke-width: 1.5`, round cap and join, fill none, drawn at 16 or 20 only. **ISC, Copyright (c) 2026
Lucide Icons and Contributors**, recorded in `docs/licenses.md`; the four paths that Lucide derives
from Feather — `close`, `check`, `caret-right`, `caret-down` — carry **MIT, Copyright (c) 2013-present
Cole Bemis**, recorded in the same table, because the set's licence is not one line. Nothing was
installed: eight paths, not a package of a thousand.

`IconButton` now takes `icon: IconName` and derives the glyph size, so a caller cannot pick a
mismatched one. The three heights are the brief's: small 24, default 28, large 32 — 22 was the old
small, and there was no large. The glyph is `--body` at rest and `--ink` under the pointer (it was
`--mute` at rest, which is the token the registry keeps for metadata). A leaf tree row gets a real
`file` icon in its disclosure column; a parent keeps its caret.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (6 assertions):

| measure | dark | light |
|---|---|---|
| icons drawn in the gallery | 25 | 25 |
| distinct names | 8 of 8 in the set | 8 of 8 |
| stroke width, every icon | `1.5` | `1.5` |
| viewBox, every icon | `0 0 24 24` | `0 0 24 24` |
| drawn size, every icon | 16 or 20, square | 16 or 20, square |
| `aria-hidden` | `true` on all 25 (each sits in a labelled control) | same |
| icon button heights | 24 / 28 / 32 | 24 / 28 / 32 |
| default glyph | 16 px | 16 px |
| glyph colour, rest → hover | `--body` `#B5B5B5` → `--ink` `#EDEDED` | `#3F3F3F` → `#0A0A0A` |
| leaf tree row | one `file` icon, caret column empty of text | same |
| parent tree row | `caret-down` / `caret-right`, never `file` | same |

A limit of the method, named: jsdom does not resolve an SVG's presentational attributes into a
computed style, so the stroke and the box are read off the rendered element rather than off the
cascade. They are still the attributes the browser is given — what jsdom cannot do is restate them.

The equal-height half of the brief — an icon button the same height as the button of its size —
lands with item 6, which moves the button's own three heights to 24 / 28 / 32; until then the two
ladders disagree at the small step (26 against 24) and the test that holds the equality is written
there, not here.

## 6. Geometry — four radii, the 4 px grid, three heights

**The defect.** The scale was nominal. Radii were 4 / 6 / 8 / 10 / 16 / 9999, so a card and a dialog
differed by 6 px for no reason and a badge at 20 px sat on its own size. Spacing wrote 2, 3, 6, 10,
14, 18, 36, 40, 64 and 72 px by hand across the sheets — the context bar's `0 14px`, the segmented
tabs' `padding: 3px`, the toast dot's `margin-top: 6px`, the Home station's `72px` bottom padding.
Control heights were 26 / 32 / 36 / 40, so a small button (26) and a small icon button (22) did not
line up, and a table's dense row was 26 while its header was 28. Rows were 30.

**The fix.** Four radii in the registry — `xs 4`, `sm 6`, `md 8`, `lg 12`, plus `full 9999` which is
the circle rather than a fifth step. Heights 24 / 28 / 32: the button's three sizes are 24 / 28 / 32,
the icon button's are the same three (the equality the brief asked for), the field is 32, the tab 28
and 24 inside a segmented strip that is 32 with its 4 px padding, the toolbar and dock head the 32 px
strip, the panel head 32. Rows are `--row-height` — 32 default, 28 under 1440 — and the table's dense
density reads that token instead of writing 26. Every margin, padding and gap inside the kit is a
multiple of 4 (the toast's 6 px and 2 px became 4, the badge-dot's 6 px padding became 4).

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (5 assertions over 709 elements
inside the specimens' stages):

| measure | dark | light |
|---|---|---|
| elements scanned | 709 | 709 |
| distinct corner radii | 0, 4, 6, 8, 12, and `9999` on a square mark | same |
| distinct margin / padding / gap | 4, 8, 12, 16, 24, 32 | same |
| off-grid spacing values | **none** | **none** |
| control heights | 24, 28, 32 | 24, 28, 32 |
| button vs icon button, sm / md / lg | 24 = 24, 28 = 28, 32 = 32 | same |
| registry radii | `xs=4 sm=6 md=8 lg=12 full=9999`, no `xl` | same |

**The frames, and what their probes carry.** The capture pass wrote six frames through the hidden
offscreen harness (`kepler-window: hidden true · visible false · windows 0 · ipc-only true`), each
with its probe beside it in `docs/captures/`: `gallery-1440x900-dark` (`303` colours, `44.2 %`
dominant, `7703ch`), `gallery-1440x900-light` (`302`, `44 %`, `7704ch`), `gallery-1280x800-dark`
(`362`, `47.3 %`, `7703ch`), `gallery-1280x800-light` (`365`, `46.9 %`, `7704ch`), and the two lower
halves at `191` / `212` colours. The six hashes are distinct, so no two scenes handed back the same
bytes — the failure a hidden window on this Mac produces when nothing repainted.

**What those probes do not carry, said plainly.** They record the frame's colours, its dominant share,
its text length and its heading, and they do **not** record a rectangle per specimen or a row's
height, so the 32 px default row is *photographed* in `gallery-1440x900-dark` rather than *asserted*
from it. A test that asserted a row height off a PNG would be reading a picture, which this build does
not accept as evidence; the assertion lives in jsdom at the dense 28 and the registry holds 32, and
the frame is the thing a person can look at.

**The exemptions, named rather than hidden.** The Captain's rule is that an exemption list is the
finding, so here it is, and each one is a decision:

- **`--space-2` stays in the spacing scale and is never spacing.** It is read in exactly two places,
  both a width: the selection bar and the state rule. The scan reads margin, padding, row-gap and
  column-gap only, and found no 2 px among them. A 2 px *rule* is not a 2 px *gap*.
- **`9999px` is allowed only on a square box at most 24 px.** That covers the dots (5, 6, 10 px), the
  spinner and the skeleton's circle. The dock grip was 24×2 with a full radius — a rounded rule — and
  moved to 4, which is the same correction as the rest of the item.
- **Heights 24 / 28 / 32 are the rule for controls, and the scan names the controls it reads:**
  button, icon button, input, select, tab, sidebar item, tree row, menu item, badge, table header and
  table cell. A skeleton's 64 px block is the shape of what is loading, not a control's height; a 5 px
  status dot is a mark. Widening the height rule to every element would have forced those onto a
  three-step ladder they do not belong on.
- **The gallery's own page is outside the scan.** The specimen frames and the section grid are the
  page the kit is looked at on, not the kit; item 6 is about what the primitives draw.
- **The default 32 px row is not measurable in jsdom.** `--row-height` is 28 at the document and 32
  under `@media (min-width: 1440px)`, and jsdom does not evaluate a width query, so the suite reads
  28 — the dense rung — and asserts the registry's `density.regular` is 32 rather than claiming a
  rendering it cannot see. The 1440 frame in the capture pass is where the 32 is photographed.

## 7. The verdict chips — one shape, one fill law, a dot only for current

**The defect.** The four chips were four different things. `pass`, `near limit` and `fail` were a wash
of their hue at 14 % over `transparent`, and `live` — the chip that says *this is the thing you are
looking at now* — was not a fill at all: `background: none` and `padding-left: 4px`, so it was bare
text with a dot beside it and it read as a caption rather than a verdict. The wash over `transparent`
resolves against whatever sits behind the chip, and a chip sits on a card, a row and a dialog, so the
same token produced three different colours and no fixed contrast to measure. The height came from
`--row-height`, so the chip was 28 in dense and 32 at 1440 — it grew with the row it was on instead of
holding one size.

**The fix.** One shape for all four: `height: var(--space-24)` (24), `padding: 0 var(--space-8)`,
`border-radius: var(--radius-xs)` (4), `font-weight: var(--weight-500)`. One fill law:
`color-mix(in srgb, var(--<tone>) 12%, var(--surface))` — 12 % of the hue over the surface, not over
`transparent`, so the chip states its own ground and its contrast is a fixed number rather than a
property of its parent. `live` gained the fill the other three had and lost the special-case padding;
the `data-variant='dot'` rule now changes only the mark. `live` is the only chip with a dot, and the
dot is `--focus` `#3B82F6` rather than the information hue, because a green dot says a check passed
and a blue one says this is current — that is the one place the chrome's blue appears inside a verdict,
and it is a 6 px mark, never a background.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (4 tests, 29 assertions over the
eight chips a page carries), read off the specimens' stages in the page's own theme:

| measure | dark | light |
|---|---|---|
| height / padding-left / radius / weight, all four | `24px/8px/4px/500` | same |
| distinct shapes among the four | 1 | 1 |
| fill, `pass` | `color(srgb 0.0936 0.1515 0.1238)` = `--pass` 12 % over `--surface` | `color(srgb 0.8726 0.9155 0.8849)` |
| fill, `near limit` (`warn`) | `color(srgb 0.1718 0.1445 0.0758)` | `color(srgb 0.9277 0.9051 0.8627)` |
| fill, `fail` | `color(srgb 0.1718 0.0974 0.0974)` | `color(srgb 0.9470 0.8778 0.8778)` |
| fill, `live` (`info`) | `color(srgb 0.0927 0.1426 0.1718)` | `color(srgb 0.8731 0.9079 0.9531)` |
| fill delta against the computed 12 % mix | ≤ 1 of 255 on r, g and b | same |
| alpha of the fill | 1 | 1 |
| label contrast, `pass` | **8.37:1** | **4.98:1** |
| label contrast, `near limit` | **9.62:1** | **4.82:1** |
| label contrast, `fail` | **5.66:1** | **5.24:1** |
| label contrast, `live` | **7.89:1** | **4.89:1** |
| dot count, `live` / the other three | 1 / 0 | 1 / 0 |
| dot colour, `live` | `--focus` `#3B82F6` | same |
| dot size, `live` | 6 px | 6 px |

Worst pair is `warn` in light at **4.82:1**, which clears AA for 11 px text by 0.32. The dark column
is the theme's own default and the light column is the one that flatters least, which is why the floor
is named there rather than the average.

**One exemption, named.** The colour law forbids a hue at rest outside its legal list, and the dot is
the second thing inside a verdict that is allowed a colour. `tests/colour-law.test.ts` gained exactly
one selector — `[data-variant='dot'] .k-badge-dot` — with the reason written beside it: the dot is a
6 px mark that means current, not a fill, and the three verdict dots stay on their own tones through
selectors that were already legal. Nothing else was widened.

**A defect the test found in itself.** The first version of the chip test read
`container.querySelector('.k-badge')` and took the first match with the label, which on this page is
the **dark island's** copy in the side-by-side section — so the light assertions were reading a dark
fill and passing for two runs on nothing, and the light contrast column above would have been a copy
of the dark one. The query is now scoped to `.gal-stage`, the specimens drawn in the page's own theme,
and the four fills above differ between the themes by 199 of 255 on r. A test that reads the wrong
node is worse than no test: it prints green.
### The two slots that were missing, found by the comparison lane (3 December)

**The defect.** Two primitives could not express what their Vercel counterpart draws inside itself.
`Table`'s `columns` is a `title`, a `numeric` flag and a `sort` state, so a per-row action had to be a
column of buttons the caller invented — a column a reader cannot tell apart from data — and `Menu` is
a list with nothing above it, so the sentence "this list is showing four of five" had to be drawn by
whoever opened the menu, outside the panel and away from the thing it counts.

**The fix.** Both are slots, and both are additive:

- **`Table`** takes `rowAction?: (row, index) => ReactNode` and `rowActionLabel?: string`. It draws a
  trailing cell in every row, a matching header cell whose name is a `.k-visually-hidden` string
  (`Row actions` by default, so the column has a name a screen reader reads and nobody sees), and the
  empty row's `colSpan` counts it. A table with no `rowAction` draws exactly what it drew before.
- **`Menu`** takes `header?: string` and `headerMeta?: string`: the label at the left in the one
  uppercase style, the count at the right in mono with tabular figures, above the first item and
  outside it. The head is a `div` with no `role`, no `tabIndex` and no hover — it is not a menuitem,
  it takes no focus and it cannot be chosen.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (2 tests):

| measure | dark | light |
|---|---|---|
| table rows / trailing action cells | 3 / **3**, one per row, last child | same |
| that table's header cells | **4** (three columns and the named action column) | same |
| the action column's width / padding | **32 px** / `0 4px`, right-aligned | same |
| the action column's name | `.k-visually-hidden`, `Row actions`, `position: absolute` | same |
| each row's action | an `IconButton` at 16 px that takes focus | same |
| a table with no `rowAction` | **3 header cells, no trailing cell** | same |
| menu header height | **24 px**, above the first item, `firstElementChild` | same |
| header label | `11 px`, weight **500**, letter-spacing **0.44px**, uppercase, `--mute` `#8C8C8C` | `#5C5C5C` |
| header count | Geist Mono, `tabular-nums`, right-aligned by `justify-content: space-between` | same |
| the header's role / focus | **no `role`, `tabIndex -1`**, not a menuitem | same |
| a menu with no header | draws **no** header row | same |

**Owed, not implied.** The **filter band** — Vercel's All / Page / PPR / API inside the table's own
header band — is **not built**. It waits for K25, because a band is a control row with its own
selection law and its own state ladder, and a slot with nothing behind it would be the placeholder
this kit already has a rule against. The comparison's line about it stays true until then.


## 8. One focus ring, and it reaches every control

**The defect.** Two controls did not carry the kit's ring. The **table row** is a real tab stop — a
selected row gets `tabIndex={0}` — and it matched no rule in the focus list, so what it drew was the
1 px default outline, at a 1 px offset, thinner than every other control and the only ring in the
product that a keyboard user had to squint at. The **runner's sentence field** (`.loop-input`, the one
control a person types a command into) declared `outline: 0` and replaced it with nothing but a
hairline colour change on its wrapper: a two-pixel-deep border moving from `--hairline` to
`--hairline-strong`. That is a shape change a person cannot see, and it was invisible to every test
because the gallery does not draw that station.

**The fix.** Both joined the one rule — `.k-table tbody tr` and `.loop-input` in the `:is(…)` list
that already carried `.k-btn`, `.k-icon-btn`, `.k-input`, `.k-select`, `.k-tab`, `.k-side`,
`.k-tree-row`, `.k-menu-item` and `.k-split-handle` — and the `outline: 0` is gone from `loop.css`.
A stylesheet walk now reads every CSS file the renderer ships and fails on any `outline: none` or
`outline: 0` at all, so the next control that wants to opt out has to say so in front of a test rather
than in a rule nobody reads.

**The measurements**, from `tests/kit-gallery.test.tsx`. The test prints **one line per element** —
tag, class, its first text, whether it took focus, and the ring it got — rather than a count of
offenders, because a test that says "no offenders" cannot be checked and reads the wrong node just as
happily as the right one. The run below is 192 lines over both themes; the head of the table:

| control | count, both themes | took focus | ring |
|---|---|---|---|
| `button.k-btn` | 52 | yes (44 enabled) | `2px solid #3B82F6`, offset 2 px |
| `button.k-menu-item` | 26 | yes | same |
| `button.k-tab` | 20 | yes | same |
| `input.k-input` | 18 | yes (16 enabled) | same |
| `div.k-tree-row` | 14 | yes | same |
| `button.k-icon-btn` | 12 | yes (10 enabled) | same |
| `select.k-select` | 10 | yes (8 enabled) | same |
| `button.k-side` | 10 | yes (8 enabled) | same |
| `div.k-split-handle` | 6 | yes | same |
| `tr.k-table` (selected row) | 2 | yes | same — **was 1 px at a 1 px offset** |
| **total** | **192 lines** | **170 enabled, all took focus** | **one shape** |
| disabled controls | 22 | correctly refused | none — a disabled control is not a tab stop |

Ring contrast, read against the surface **behind** the ring rather than the control's own fill,
because a 2 px offset puts the ring outside the control:

| measure | dark | light |
|---|---|---|
| ring width / style / offset, every enabled control | `2px solid 2px` | same |
| ring colour, every enabled control | `--focus` `#3B82F6` | same |
| worst ring on its ground | **5.21:1** (a `k-btn` on the raised rung) | **3.52:1** (a `k-tab` on the stone rung) |
| best ring on its ground | **5.38:1** (the split handle) | **5.38:1** |
| rings below 3:1 | none | none |
| stylesheets that remove an outline | none, across every `.css` under `src/renderer/src` | same |

The light column is the one that binds: 3.52:1 clears the 3:1 a focus indicator owes by 0.52, and it
is the same blue DESIGN.md records at 4.48:1 on the darkest surface rung, the difference being the
tab's own stone fill behind the ring rather than the canvas.

## 9. The type scale — seven steps, and every size on the screen reads one

**The defect.** The registry shipped nine sizes — 12, 13, 14, 15, 17, 24, 30, 44, 64 — and four of
them lived inside a 3 px band, so a field label could legally be 12, 13, 14 or 15 and every screen
picked a different one. The band is why the product carried thirteen to nineteen type styles per
station: there was always another step available and therefore never a reason to reuse one. On top of
that, **45 declarations wrote a size as a literal and 19 read it through `--text-*`**, a second name
for the same value, so a change to the registry could not reach a third of the text.

**The fix.** The ladder is the owner's seven — **11 / 12 / 13 / 14 / 16 / 20 / 24** — with the body
at **13**. `15` folds into `14`, `17` into `16`, `24` stays, and the three display steps are gone:
`verdict` (44) and `display` (64) were retired and their three uses read the `stat` step (24). Every
size at **20 and above** is weight 600 and tracked in by **-0.01em**; two headings were weight 500 and
three carried their own tracking (-0.02em, -0.03em and -0.045em), all of which is now one rule. Every
literal went to a token and every `--text-*` read to its `--type-*` name, and the header's right meta
moved inside the paragraph's row so the two share a baseline instead of being aligned to the bottom
of a flex column.

**The measurements**, from `tests/type-scale.test.ts` (4 tests over all 76 stylesheets the renderer
ships) and `tests/kit-gallery.test.tsx` (3 tests over the rendered gallery, both themes):

| measure | before | after |
|---|---|---|
| registry steps | 9 (`11 12 13 14 15 17 24 30 44 64` once `label` landed) | **7** (`11 12 13 14 16 20 24`) |
| step ratios | `1.083 1.077 1.071 1.133 1.412 1.25 1.467 1.455` | `1.09 1.08 1.08 1.14 1.25 1.20` |
| body size | 14 px on a 21 px line | **13 px on a 20 px line** |
| `font-size` declarations written as a number | 45 | **0** |
| `var(--text-*)` reads | 19 | **0** |
| `font-size` declarations reading a token | 729 of 793 | **792 of 792** |
| distinct sizes drawn in the gallery, both themes | 6 | 6, every one a step |
| headings at 20 / 24 with weight 500 | 2 | **0** |
| headings at 20 / 24 with tracking other than -0.01em | 3 | **0** |
| page title, both themes | — | `20px / 28px / 600 / -0.2px` |
| header meta vs statement | meta aligned to the column's bottom | `flex`, `align-items: baseline`; meta **12** beside statement **13** |

**The exemption, named.** `11` is the floor and it belongs to the `label` step, which is the only
uppercase in the product. A **keycap** (`.rail-kbd`, `.strip-search kbd`) is a mark rather than a
sentence and reads the same 11 px step rather than getting a size of its own, because a keycap at 12
in a 24 px control is the string that starts clipping. That is the whole exemption list: there is no
size in the product outside the seven.

**What a stylesheet scan cannot see, said plainly.** jsdom does not lay out, so the baseline is
proved as the declaration that produces it — one flex row, `align-items: baseline` — and the frame in
the capture pass is where the two lines are photographed sitting on it.
### The button's label, measured against theirs (3 December)

The comparison lane measured their button's label at **14 px of ink** in a 32 px button where ours
measured **12**, from our `--type-caption` 13 px at `--weight-500`. The label now takes the **14 px
step** — `title`, the next step up, and no longer the caption — at the default and large sizes, and
stays at `--type-micro` 12 on the small one, where a 24 px box has no room for 14.

| measure | before | after |
|---|---|---|
| `.k-btn` label, default and large, both themes | `--type-caption` **13 px** / 18 | **`--type-title` 14 px / 20** |
| `.k-btn[data-size='sm']` label | `--type-micro` 12 px | 12 px, unchanged |
| controls whose label sits on 13 px | all of them | **none**, both themes |
| side padding, default | `12 px` | 12 px — the nearest 4 px step to their ~11.75 |

**It narrows the gap; it does not close it, and the line stays true.** Their 14 px is *ink* measured
off a 2× screenshot halved, and ink at that size runs about 0.92 of the type size, so ours at 14 px
declared measures roughly 12.9 of the same ink — about a pixel short. The step that would close it is
15, which this scale does not have and which the owner's seven steps forbid adding; 16 is the next
legal size and is a heading step, too loud for a 32 px button in a dense tool. So the reference's
honest line stays: **theirs is still the louder label**, and the reason is a scale with seven steps
rather than a label somebody forgot.


## 10. The danger button — red text and a red border, never a red fill

**The defect.** The destructive action was labelled in the failure hue and outlined in **grey**: the
text said `#FF6161`, the 1 px border said `--hairline-strong`, and hover moved the ground from
`--elevated` to `--card` — a step a person cannot see on a card, and one that reads as the button
going *away* rather than as an action arming itself. Nothing distinguished a destructive button from a
quiet one at a glance except the colour of its label, so the thing you must not press by accident had
the weakest border on the surface.

**The fix.** Red text **and** a red border at rest, on the elevated ground, with no wash of its own;
**8 % of `--fail` over `--surface` on hover** and one rung further, 12 %, on press, which is the same
ladder item 2 gives every other control. The **focus ring stays blue** — 2 px of `--focus` at a 2 px
offset — because a ring says where the keyboard is and nothing about what the control does, and a red
ring on a red button is the one pair the blue exists to avoid.

**The measurements**, both themes, from `tests/kit-gallery.test.tsx` (3 tests over three specimens —
`danger`, `danger-hover`, `danger-pressed`, which the gallery draws now that it has to prove this):

| measure | dark | light |
|---|---|---|
| text colour at rest | `--fail` `#FF6161` | `--fail` `#B32020` |
| border colour at rest | `--fail` `#FF6161` | `#B32020` |
| border width | 1 px | 1 px |
| ground at rest | `--elevated` `#1F1F1F`, no red in it | `--elevated` `#F1F1F1` |
| hover ground | `color(srgb 0.134 0.0845 0.0845)` = 8 % `--fail` over `--surface` | `color(srgb 0.958 0.912 0.912)` |
| pressed ground | `color(srgb 0.1718 0.0974 0.0974)` = 12 % | `color(srgb 0.9470 0.8778 0.8778)` |
| delta against the computed mix | ≤ 1 of 255 on r, g and b | same |
| text on the hover wash | **5.97:1** | **5.62:1** |
| text on the pressed wash | **5.66:1** | **5.24:1** |
| focus ring | `2px solid --focus #3B82F6` | same |

The worst pair is 5.24:1 against AA's 4.5, and it is the light theme's pressed state — the darkest the
wash ever gets under the lightest failure hue. Red here is chrome in exactly this one place, which is
why the wash is capped at 8 % at rest-of-interaction and why the button never becomes a block of it.

## 11. Motion — 120 ms for a colour, 150 in and 100 out for a menu, and nothing that bounces

**The defect.** Two of the three things the brief asks for did not exist. Hover and press moved at
120 ms, and the registry carried five groups, but **a menu and a tooltip did not animate at all**: 0
declarations named them, so both appeared at their final position on the frame the click landed, which
is the one place in the product where a surface arrives under the pointer and a person needs to see
that it arrived. The `prefers-reduced-motion` block named six selectors and set `transition: none` and
nothing else, so an animation would have survived it; and the registry's `menu` group did not exist,
so an enter/exit pair had nowhere to get its numbers from.

**The fix.** Three changes, and every number is a token:

- **Hover and press** stay at **120 ms** on `cubic-bezier(0.2, 0, 0, 1)`, which is an ease-out — a
  fast start and a long settle, steeper than the CSS `ease-out` keyword and the curve the kit already
  chose. Colour, background and border are the only properties it moves.
- **A menu and a tooltip** get a registry group — `menu` **150 in, 100 out, 4 px rise**. The enter is
  `@keyframes k-rise-in`, opacity 0 → 1 and `translate: 0 var(--motion-menu-rise)` → `0 0`; `translate`
  is its own property rather than `transform` so the tooltip's `translateX(-50%)` centring survives the
  rise. The exit is the same surface at `opacity: 0` with a **100 ms** transition on opacity alone and
  no rise, so a dismissed menu does not slide back into the button that opened it.
- **Reduced motion is instant, all of it.** The block now names ten selectors and sets both
  `animation: none` and `transition: none`, so nothing arrives, fades or moves; the end state is the
  whole of what a person who asked for no motion gets.

**The measurements**, from `tests/kit-gallery.test.tsx` (5 tests) and the stylesheet walk inside
`tests/type-scale.test.ts`, over the 76 stylesheets the renderer ships:

| measure | before | after |
|---|---|---|
| registry motion groups | 5 (`hover 120`, `panel 140`, `row 90`, `verdict 220`, `transport 0`) | **6**, `menu { in 150, out 100, rise 4 }` |
| `transition` declarations | 30 | **31**, every one on a colour, a background, a border or opacity (the one new declaration is the dismissed menu's 100 ms opacity) |
| declarations that transition a layout property | 0 | **0** |
| declarations that transition `all` | 0 | **0** |
| computed hover duration on a `k-btn`, both themes | `0.12s` | `0.12s` × 3 properties (background, border, colour) |
| computed hover curve | `cubic-bezier(0.2, 0, 0, 1)` | same, read off the document |
| declarations animating a menu or a tooltip | **0** | `animation: k-rise-in 150ms` on `.k-menu` and `.k-tip` |
| computed `animation-duration` / `animation-name`, a menu | — | `0.15s` / `k-rise-in` |
| the rise | — | `4px`, from `--motion-menu-rise`, `translate` not `transform` |
| a dismissed menu (`[data-kit-state='closed']`) | opacity 1, no exit | `opacity: 0`, `transition-property: opacity`, `0.1s`, `animation-name: none` |
| enter under the 30 fps gate | — | **166.7 ms**, rounded up onto the 33.3 ms grid |
| `prefers-reduced-motion` selectors named | 6 | **10** |
| `prefers-reduced-motion` declares | `transition: none` | `animation: none` **and** `transition: none` |
| cubic-bezier curves with a control point outside `0..1` | 0 | **0** (a curve that leaves the box is the only way to bounce) |
| `spring` / `bounce` / `elastic` / `back` easings | 0 | **0** |

**The exemption, named.** `.loop-spin` keeps rotating under reduced motion, and it is the only motion
that survives the block. A spinner is **status feedback** rather than a transition: it says a fit is
still running, and stopping it would remove the one mark that tells a person the app has not hung —
the same reason the earlier design pass kept status feedback when it cut everything else. It is a
rotation of a 10 px mark, it never moves a layout box, and it is not in the reduced-motion list on
purpose rather than by oversight.

**What jsdom cannot see, said plainly.** It does not run the animation clock, so `k-rise-in` is
proved as the rule the browser is given — the keyframes' start and end, the duration on the element,
and the exit's transition — never as a frame that moved. The capture pass photographs the end state;
the 33.3 ms grid is proved from the emitted sheet (`--motion-menu: 166.7ms` under the gate), not from
a rendering.

## The four crops, re-cut from the kit that ships

L27, 3 December 2026. The comparison in `docs/design/references.md` photographs four primitives beside
Vercel's screenshots. Those four "ours" crops were cut at `b5f434235` by a script nobody committed, so
when items 3, 7 and 9 moved the field, the row action, the menu header and the label, the pictures went
stale and could not be retaken. `scripts/capture-references.mjs` is that script now: hidden offscreen
window, painting held until the section settles, the first frame after `startPainting`, the specimen's
own rectangle read off the live page at that frame, and the rectangle plus the computed style written
beside it in `references/frames/*.probe.txt` and `references/manifest.txt`.

**The measurements**, at 1440×900 dark, each read from the frame the crop was cut from:

| primitive | crop | from frame | the numbers beside it |
|---|---|---|---|
| button | `269×104` at `1147,403`, specimen `large` | `gallery-button-1440x900-dark` sha `2ef0e6d41168` | fill `rgb(237,237,237)` both themes' primary; height **32**; label **14 px** weight 500; side padding **16** |
| input | `269×118` at `586,301`, specimen `focus` | `gallery-input-1440x900-dark` sha `b35a70f42df5` | box **32** tall; value `13 px` at `9 px` in; the `search` field **24 px** of left padding, a `16 px` mark at `left: 8px`, `type="search"` |
| table | `269×197` at `24,171`, specimen `default` | `gallery-table-1440x900-dark` sha `a4ef8028df42` | row **32** (`--row-height` at 1440); header **28** at `11 px`; cell `13 px`; row-action cell **32** wide, `0 4px`, right-aligned, **4** cells a row |
| menu | `269×112` at `866,171`, specimen `checked` | `gallery-menu-1440x900-dark` sha `fee43f163484` | panel **220** wide; item **28** at `13 px`; header band **24** at `11 px`; meta Geist Mono with `tabular-nums` |

Four crops, four distinct frame hashes, so no two sections handed back the same bytes — the check the
harness refuses to write past. What the crops still cannot carry is a hover, a press or a focus the
vendor's resting screenshot never had; those are in `docs/captures/` and in the item tables above, and
`references.md` says so where the section starts.
