# The demo lie

One MJCF arm with one planted physical lie: the compiler block declares `radian` and the shoulder's
range is `-170.0 170.0`, which is a degree figure in a file that says radians. Everything else in the
model is consistent — the other joint is inside π, every body carries a mass and an inertia — so the
scan finds exactly one thing, and the demo's claim is narrow enough to be true.

```
robot.xml   the model, with the lie on the shoulder_pan joint
```

**The reset is one command.**

```sh
rm -rf fixtures/lies/demo-degrees/.kepler
```

The demo's fix writes `.kepler/overlay.v1.yaml` beside the model, which is the only file it ever
writes. The source `robot.xml` is never modified by the demo, so the reset only ever removes the
overlay — and a checkout that has never run the demo has no `.kepler` folder at all.

The scan finds one finding:

| Code | Severity | Where |
| --- | --- | --- |
| `UNITS_SUSPECT_DEGREES` | warning | `robot.xml:12`, subject `shoulder_pan` |

`tests/demo-lies.test.ts` drives this exact folder headlessly: the scan, the finding, the overlay
diff, the apply and the undo.
