# Demo: the cross-simulator comparison

The third demo. It shows one model, two solver regimes and the exact frame they stop agreeing, and it
says on every surface that this is a solver variant rather than a second engine. It is the demo that
makes the honest version of the cross-simulator claim, and it is the demo that will be replaced the
day a real second engine runs.

## Reset

There is nothing to reset, which is why the reset is one command:

```sh
npx vitest run tests/demo-cross-sim.test.tsx
```

The demo persists no state: every comparison starts two fresh worker processes, loads the model, and
discards both when it is done. Running the command again is the reset, and the test asserts that two
runs of it name the same link and the same millisecond.

## What a person sees, in order

1. **The label, before the numbers.** `solver variant, not a second engine`. On a screen that hides
   it, this demo is a lie about what it measured.
2. **The report sentence**: `newton-euler and cg-rk4 first differ past 1.00 mm at <link>, t=<seconds> s
   (frame <n>, <left> left / <right> right contacts)`. The link, the time, the frame and the contact
   state at that frame — a claim someone can check.
3. **The link list**, worst link selected. Each row carries that link's largest separation.
4. **The divergence plot**, with the first-divergence marker drawn where the tolerance was crossed and
   the tolerance line drawn across the plot.
5. **The two regime cards** — contacts, solver iterations, energy drift and timestep per side, so the
   difference between the *configurations* is readable as well as the difference between the runs.
6. **The heatmap**, which walks the model's parent chain from the root to the selected link: choosing a
   deeper link adds nodes.
7. **The model-loss card**, when the same robot's URDF and MJCF are compared: the two files disagree on
   per-link mass by up to 364% on the Panda, which is why a divergence between two *files* is never
   called an engine difference.

## What it does not do

- It does not run a second engine. PyBullet does not install on this machine (`docs/probes.md`, K0.9),
  and the release note says so.
- It does not verify physics. It reports where two numerical configurations of one engine stopped
  agreeing, which is a diagnostic and not a verdict.
- It does not run a policy. It replays a command stream — a held position on both sides — so the
  difference it shows belongs to the integrator and the contact model, not to a controller.

## Where the proof lives

`tests/demo-cross-sim.test.tsx` walks the steps above headless, over the real worker, and renders the
panel with the report it just measured. The physics behind the numbers is
`tests/cross-sim-replay.test.ts`; the panel's own surface is `tests/cross-sim-panel.test.tsx`; the
label is held by `tests/claims-guard.test.ts`.
