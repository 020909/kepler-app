# Demo: a physical lie, found and read

Ninety seconds, one folder, no slides. This is the first demo the beta sells and the one K5's
surface is for.

1. Open `fixtures/lies/degree-lie` in Kepler. The workspace scan runs.
2. The findings list shows `warning · UNITS_SUSPECT_DEGREES` beside `robot.urdf:7`: the shoulder is
   declared in radians with a limit of 170, which is more than 2π and is almost certainly degrees.
3. Click the row. The editor opens at line 7 and the marker sits on the limit. The sentence names
   the joint, the number and the 2π threshold, and says the source may be writing degrees.
4. Open `fixtures/lies/mass-lie`. A second finding is `error · MASS_MISSING_DYNAMIC` at the body's
   inertial, because a free dynamic body with mass -1 kg is not a body.
5. Open a healthy model. The list says `No physical findings`, not a zero.

**What this demonstrates.** A static read catches a silent physical lie at the file and line, before
a simulation, and the same finding is a Monaco marker. It does not demonstrate a fix yet: the
`Declare degrees` action and the overlay write are K5's next half, and the 3D overlays (inertia
ellipsoids, frames, collision shapes) are not built.

**Reproduce without the window.**

```sh
npx vitest run tests/workspace-invariants.test.ts
```
