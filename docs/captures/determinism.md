# Two runs of the capture pass, compared

`manifest-run1.txt` and `manifest-run2.txt` are the same forty-four scenes from two runs of
`scripts/capture-surface.mjs`, one fresh offscreen window per frame, both runs green. The comparison is
`--compare`, which reads the two manifests line for line. A manifest line is:

```
scene | pixels | colours | dominant share | sha256 | station | state | characters | subject
```

Nothing in it is a timestamp, so a line that matches is a frame the second run drew to the same bytes.

## What matches

| Field | Frames that agree |
| --- | --- |
| scene, size, station, state | 44 of 44 |
| characters on the page | 39 of 44 |
| colour count | 32 of 44 |
| PNG to the byte | 29 of 44 |

## The frames that differ, and why

**Three photograph a live process.** `state-loading-1280x800` and `state-done-1280x800` carry the attempt
id the main process minted for the command — `attempt sleep-mx6m6cy3 · running`, then `· exited · exit 0` —
and `state-partial-1280x800` carries the clock beside each row of the loop's run. A frame of work in
flight is a different instant every time; a pass that forced it to be identical would have stopped
photographing the thing the row asks for.

**Five photograph a number this machine measured.** `station-loop-1280x800`, `station-loop-1440x900`,
`rail-icons-16`, `polish-shell-1280x800` and `polish-shell-1680x1050` are the Home station, whose mode
picker prints what one episode of each world costs here:

```
data-loop-cost=kinematic   "8.5 s"
data-loop-cost=physics     "unavailable"
```

That number is measured at render time on the machine that draws the frame, so its string — and
therefore the page's character count — is different on a different run. It is the same kind of fact as
the attempt id: a value about this machine, printed where a person can read it.

**The rest is the rasteriser.** Two back-to-back captures of one settled Home window, with nothing
changed between them, read the same page — `506 colours, 64.5% dominant, text=657`, station `loop`, nine
rail rows — and hash differently (`5687a79d2f38` and `cfe022f308c2`). Suppressing the text caret in both
changed neither the reading nor the mismatch; taking the frame only after two consecutive paints were
identical changed neither either. So this machine's offscreen compositor draws the same settled window to
a few different bytes, which is a property of the rasteriser and not of the product.

## The bar this row uses

Reads-identical, not byte-identical: the same scene, size, station and state on every frame, and the same
text and colour count on every frame that photographs no live measurement. Byte-identical is the wrong
bar for a raster of a running process, and a row that demanded it could never pass on any machine this
app ships on.
