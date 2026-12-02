# Rail icons at 16 and 20 px

Read from `rail-icons-16.probe.txt` and `rail-icons-20.probe.txt`, which were taken from the same
rail in two windows with `--rail-glyph` set to each size and nothing else changed. The rule the
audit applies per row: the SVG is drawn at the token size, its centre is on the button centre to
within 0.5 px, and the drawing's ink is centred in its own box to within 1 px,
so a glyph drawn off-centre cannot be fixed by resizing it.

| Station | 16 px box, label gap | 16 px centre dy | 16 px ink pad L/R/T/B | 20 px box, gap | 20 px centre dy | 20 px ink pad |
| --- | --- | --- | --- | --- | --- | --- |
| loop | 16x16 @ 10 px | 0 | 2.5/2.5/2.5/2.5 | 20x20 @ 10 px | 0 | 3.13/3.13/3.13/3.13 |
| project | 16x16 @ 10 px | 0 | 2.5/2.5/2/3.5 | 20x20 @ 10 px | 0 | 3.13/3.13/2.5/4.38 |
| code | 16x16 @ 10 px | 0 | 2/2/4.5/4.5 | 20x20 @ 10 px | 0 | 2.5/2.5/5.63/5.63 |
| record | 16x16 @ 10 px | 0 | 2/2/2/2 | 20x20 @ 10 px | 0 | 2.5/2.5/2.5/2.5 |
| train | 16x16 @ 10 px | 0 | 2/2/3.5/2.5 | 20x20 @ 10 px | 0 | 2.5/2.5/4.38/3.13 |
| data | 16x16 @ 10 px | 0 | 2.5/2.5/2/2 | 20x20 @ 10 px | 0 | 3.13/3.13/2.5/2.5 |
| visualise | 16x16 @ 10 px | 0 | 2.5/2.5/2.5/2.5 | 20x20 @ 10 px | 0 | 3.13/3.13/3.13/3.13 |
| replay | 16x16 @ 10 px | 0 | 5/3.5/3.5/3.5 | 20x20 @ 10 px | 0 | 6.25/4.38/4.38/4.38 |
| evaluate | 16x16 @ 10 px | 0 | 2/2/2/2 | 20x20 @ 10 px | 0 | 2.5/2.5/2.5/2.5 |

## Misalignment

- 16 px: project, 16x16 px, gap 10 px, ink pad 2.5/2.5/2/3.5 — the ink is not centred vertically in its box
- 16 px: replay, 16x16 px, gap 10 px, ink pad 5/3.5/3.5/3.5 — the ink is not centred horizontally in its box
- 20 px: project, 20x20 px, gap 10 px, ink pad 3.13/3.13/2.5/4.38 — the ink is not centred vertically in its box
- 20 px: replay, 20x20 px, gap 10 px, ink pad 6.25/4.38/4.38/4.38 — the ink is not centred horizontally in its box
