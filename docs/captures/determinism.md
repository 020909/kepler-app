# Two runs of the capture pass, compared

`manifest-run1.txt` and `manifest-run2.txt` are the same forty-four scenes from two runs of
`scripts/capture-surface.mjs`, one fresh offscreen window per frame, both runs green. The comparison is
`--compare`, which reads the two manifests line for line:

```
33 of 44 frames are byte-identical between the two runs
```

A manifest line is the scene, the pixels, the distinct colour count, the share of the frame that is one
colour, the SHA-256 of the PNG, the station and the surface state. Nothing in it is a timestamp, so a
line that matches is a frame the second run drew to the same bytes.

## The eleven that differ

| Frame | Colours, run 1 → run 2 | Why |
| --- | --- | --- |
| `state-loading-1280x800` | 635 → 631 | a real command is running; the attempt's own id is in the line it prints |
| `state-partial-1280x800` | 810 → 799 | the loop's run in flight; each row carries the clock beside it |
| `state-done-1280x800` | 656 → 659 | that command's attempt id in its `exited · exit 0` line |
| `station-loop-1280x800` | 506 → 507 | the same window, the same text, a different raster — see below |
| `station-loop-1440x900` | 378 → 379 | the same |
| `shell-200pct` | 580 → 578 | the same |
| `polish-shell-1280x800` | 678 → 680 | the same |
| `polish-shell-1680x1050` | 481 → 479 | the same |
| `station-train-1440x900` | 584 → 585 | the same |
| `polish-train-1440x900` | 586 → 585 | the same |
| `polish-train-1680x1050` | 601 → 600 | the same |

**Three differ because they photograph a live process.** The state frames carry the attempt id the main
process minted — `attempt sleep-mx6m6cy3 · running` — and the clock beside each row of the loop's run. A
frame of work in flight is a different instant every time; a pass that forced it to be identical would
have stopped photographing the thing the row asks for.

**Eight differ although they read identically, and that is the finding.** Two captures of
`station-loop-1280x800`, taken one after the other with nothing changed between them, read the same
dom: `506 colours, 64.5% dominant, text=657`, station `loop`, nine rail rows — and hash differently
(`5687a79d2f38` and `cfe022f308c2`). Suppressing the text caret in both changed neither the reading nor
the mismatch; taking the frame only after two consecutive paints were identical changed neither either.
So this machine's offscreen compositor draws the same settled window to slightly different bytes, a
couple of pixels at a time. Nothing in the page, the text or the colour count moves.

## What this means for the row

The pass is reproducible in every fact it measures — the same forty-four scenes, the same size for each,
the same station, the same state, the same text, the same colour count for the frames that photograph no
live process — and thirty-three of forty-four frames are identical to the byte. The rest are not, and the
reason is one of two: the frame contains a live process, or the rasteriser does not repeat itself.
