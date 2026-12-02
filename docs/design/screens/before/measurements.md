# What the page said about its own boxes

Generated from `~/.capy/work/l24/geometry.json`, written by `~/.capy/work/l24/measure-geometry.mjs`
on 2 December 2026 against `main` at `5f55e73c4`. The harness boots the built renderer with
`KEPLER_HIDDEN=1` and `KEPLER_IPC_ONLY=1` set in its own source, in an offscreen window, prints
the same `kepler-window` line the capture pass prints, and asks `getBoundingClientRect` and
`getComputedStyle` for each station instead of guessing from a picture.

`used canvas` is the station own height as a share of the space below the 48 px strip, which
is the height question at both sizes. `text sizes` counts distinct `font-size / line-height / weight`
combinations among leaf text nodes; `text colours` counts distinct computed `color` values.

| Station | Size | station box x, y, w, h | head h | title px / leading | `.station` padding | used canvas | text sizes | text colours |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| loop | 1440x900 | 232, 109, 1208, 736 | 40 | 30px / 40px | 24px 32px 72px 32px | 86% (736 of 852 px) | 15 | 6 |
| project | 1440x900 | 232, 109, 1208, 265 | 30 | 24px / 30px | 24px 32px 24px 32px | 31% (265 of 852 px) | 13 | 5 |
| code | 1440x900 | 232, 109, 1208, 332 | 30 | 24px / 30px | 24px 32px 24px 32px | 39% (332 of 852 px) | 14 | 5 |
| record | 1440x900 | 232, 103.9, 1208, 332 | 30 | 24px / 30px | 24px 32px 24px 32px | 39% (332 of 852 px) | 19 | 7 |
| train | 1440x900 | 232, 98.4, 1208, 748.6 | 30 | 24px / 30px | 24px 32px 24px 32px | 88% (749 of 852 px) | 18 | 6 |
| data | 1440x900 | 232, 109, 1208, 218 | 30 | 24px / 30px | 24px 32px 24px 32px | 26% (218 of 852 px) | 13 | 5 |
| visualise | 1440x900 | 232, 109, 1208, 736 | 30 | 24px / 30px | 24px 32px 24px 32px | 86% (736 of 852 px) | 13 | 5 |
| replay | 1440x900 | 232, 109, 1208, 442 | 30 | 24px / 30px | 24px 32px 24px 32px | 52% (442 of 852 px) | 13 | 6 |
| evaluate | 1440x900 | 232, 109, 1208, 244 | none | 24px / 30px | 24px 32px 24px 32px | 29% (244 of 852 px) | 13 | 5 |
| loop | 1280x800 | 232, 109, 1048, 636 | 40 | 30px / 40px | 24px 32px 64px 32px | 85% (636 of 752 px) | 15 | 6 |
| project | 1280x800 | 232, 109, 1048, 265 | 30 | 24px / 30px | 24px 32px 24px 32px | 35% (265 of 752 px) | 13 | 5 |
| code | 1280x800 | 232, 109, 1048, 332 | 30 | 24px / 30px | 24px 32px 24px 32px | 44% (332 of 752 px) | 14 | 5 |
| record | 1280x800 | 232, 103.3, 1048, 332 | 30 | 24px / 30px | 24px 32px 24px 32px | 44% (332 of 752 px) | 19 | 7 |
| train | 1280x800 | 232, 95, 1048, 652 | 30 | 24px / 30px | 24px 32px 24px 32px | 87% (652 of 752 px) | 18 | 6 |
| data | 1280x800 | 232, 109, 1048, 218 | 30 | 24px / 30px | 24px 32px 24px 32px | 29% (218 of 752 px) | 13 | 5 |
| visualise | 1280x800 | 232, 109, 1048, 636 | 30 | 24px / 30px | 24px 32px 24px 32px | 85% (636 of 752 px) | 13 | 5 |
| replay | 1280x800 | 232, 109, 1048, 442 | 30 | 24px / 30px | 24px 32px 24px 32px | 59% (442 of 752 px) | 13 | 6 |
| evaluate | 1280x800 | 232, 109, 1048, 244 | none | 24px / 30px | 24px 32px 24px 32px | 32% (244 of 752 px) | 13 | 5 |

## The chrome above the canvas, which differs by station

The station top edge minus the strip is the two bars between them. All at 1440x900.

| Station | strip h | context bar + layout controls | station top edge |
| --- | --- | --- | --- |
| loop | 48 | 61.0 | 109 |
| project | 48 | 61.0 | 109 |
| code | 48 | 61.0 | 109 |
| record | 48 | 55.9 | 103.9 |
| train | 48 | 50.4 | 98.4 |
| data | 48 | 61.0 | 109 |
| visualise | 48 | 61.0 | 109 |
| replay | 48 | 61.0 | 109 |
| evaluate | 48 | 61.0 | 109 |

