# Demo: a physical lie, found and fixed

Ninety seconds, one folder, no slides. This is the first demo the beta sells and the one K5's
surface is for. Every step below is a thing the build does today; the one place it stops short is
named at the bottom rather than glossed over.

Run it at 1280×800 with the project closed first, so the scan is the first thing that happens.

1. **Open `fixtures/lies/demo-degrees`.** The workspace scan runs on open and needs no button.
2. **Read the finding.** The list reads `warning · UNITS_SUSPECT_DEGREES` beside `robot.xml:12`, the
   group is headed by the file and the count is `1`. The sentence names the joint `shoulder_pan` and
   the range `-170.0 170.0` against the file's own `<compiler angle="radian"/>`.
3. **Click the row.** The editor opens on `robot.xml` at line 12 and the marker sits on the joint
   declaration. Pressing `F8` steps to the next finding in the file, `Shift+F8` back.
4. **Press `Declare degrees`.** The panel shows the overlay diff before it writes anything: the path
   `overrides.joints.shoulder_pan.angle_unit` and the document the overlay will hold. `Apply fix`
   writes `.kepler/overlay.v1.yaml` beside the model. The source file is untouched — the diff is the
   whole record of the change.
5. **Press `Undo overlay`.** The overlay goes back to exactly what it was before: on a first run,
   that is no file at all.
6. **Open a healthy model.** The panel reads `No physical findings`, not a zero.

**What this demonstrates.** A static read catches a silent physical lie at the file and line, before
a simulation, and one action records the correction without editing the vendor's file.

**What it does not demonstrate yet, stated plainly.** The finding stays on the list after the
overlay is written, because discovery reads the model file and does not yet consult the overlay; the
panel says what it wrote rather than pretending the row cleared. Contact points in the 3D view need a
runtime contact trace. Collision overlays draw primitives only — a mesh file needs an asset loader
this build does not have. The 3D view itself is hidden on a machine with no WebGL, which is the
honest state for a headless capture.

**The reset is one command.**

```sh
rm -rf fixtures/lies/demo-degrees/.kepler
```

**Reproduce without the window.**

```sh
npx vitest run tests/demo-lies.test.ts
```

That test walks this script over the same folder: the scan and its one finding, the preview that
writes nothing, the apply that leaves the model byte-identical, and the undo that removes the
overlay. A person following the six steps above is following the same path.
