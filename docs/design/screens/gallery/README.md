# The kit, as frames

`docs/design/screens/gallery/` holds the kit's captures. Two passes produce them, both from
`scripts/capture-surface.mjs`, and the whole of the owner's item 12 is one command per side of a pair:

```
~/.capy/work/kepler-mutex.sh l30-gallery npx electron scripts/capture-surface.mjs --tag before
~/.capy/work/kepler-mutex.sh l30-gallery npx electron scripts/capture-surface.mjs --tag after
```

Each writes `before/` or `after/` with the same scene names, and `--tag after` also writes `pair.txt`
against `before/` when that set exists.

## What a set contains

**Tiles.** The gallery is 6,588 px tall at 1440x900 and 6,605 px at 1280x800 — no single frame holds
100 specimens, and the six frames this folder used to carry cut whichever card the fold landed on
(`button:large`, the last card of the first section). A set is now the page in tiles: `tile-<w>x<h>-
<theme>-NN`, eight or nine per set, four sets at 1440x900 and 1280x800 in dark and light.

Each tile is its own offscreen window, scrolled to its own offset, because an offscreen window stops
delivering new pixels after its first few frames — one window is one picture. The scroll plan steps by
the window's height and pulls each boundary back into the gap above any card that would otherwise
straddle it, so tiles overlap by up to a few hundred pixels rather than skip content.

The probe beside each tile records the offset it landed at, the range it covers, the sections inside
it, and the specimens it holds whole. It also names the cards crossing its own edge — those are held
whole by the neighbouring tile, and the run asserts that some tile holds every card whole.

**A focus frame per section.** `focus-<section>`, with the keyboard moved into the section by Tab
presses through the real tab order (a `:focus-visible` ring is a claim about the keyboard, and
`.focus()` is not the keyboard). The probe records the focused element's selector — read back with
`querySelector` before it is written down — its computed `outline` and `outline-offset`, and which
sections the frame holds. A section whose focused control shows no ring is reported by name; so is a
section with nothing a keyboard can reach.

## Reading `pair.txt`

One line per scene: both PNG hashes, the number of pixels that differ, and the box they fall in. It
is a measurement, not a verdict — a difference may be the fix the frame was taken to show, or a font
that landed a pixel to the left. Scenes present on only one side are listed as such, because a kit
change that reflows the page changes how many tiles the page takes.

## The negative control

`--tiles --exact` holds the scroll plan to plain viewport-height steps. It is the plan that cuts the
owner's `large` button, and it is kept so the assertion can be shown to fail on a frame edge rather
than pass on every input. `logs/exact-step-control.log` is a run of it: 94 of 104 specimens at
1440x900, 89 of 104 at 1280x800, exit 3.

## The sticky banner

A tiled pass injects `.gal-head { position: static }` into its own windows. The banner is `sticky` in
the app, so it would paint over the top of every tile, and the cards in a grid are only ~12 px apart —
there is no boundary between two rows that leaves a header-height of clear space above it. The page is
untouched; each tile's probe records `header: static` so a frame cannot claim a state the page was not
in.
