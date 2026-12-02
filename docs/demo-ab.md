# Demo: a sealed A/B, believed or refused

Ninety seconds, two files, no slides. This is the second demo the beta sells and the one K7's surface
is for. It is written against the station as it is built; the one thing standing between this script
and a person following it tonight is named at the bottom.

1. **Open the Evaluate station** on a project folder. The suite column lists the sealed suites the
   profile holds; if there is none, the column reads `No sealed suite` with `Create from dataset`
   under it, and the button writes one from the project's own dataset.
2. **Load `fixtures/ab-demo/honest.json`.** The path field takes a project-relative file.
3. **Read the strip.** `+20.0 pp`, `95% [−4.8, +41.7]`, `McNemar p 0.031`, `30 of 30 pairs`,
   `reported`, and under it the honest reading in one line: *+20.0 pp [−4.8 pp, +41.7 pp] at 95%, the
   interval spans no difference*. The point estimate is large and the interval still crosses zero, and
   the strip says both rather than printing the flattering half.
4. **Read the matrix.** Thirty rows, one per locked state, each in exactly one category: on this pair
   `both pass`, `both fail` and `fixed`, and no `regressed`. Tick `Show regressions only` and every
   `fixed` row leaves; on this pair the table is empty and says `No regressions in this comparison`.
5. **Click row 1.** The pair opens at that scene with both arms' outcomes and the suite's predicate.
6. **Load `fixtures/ab-demo/rigged.json`.** The strip turns `refused`, the banner reads
   `Not claim eligible`, and the reasons are the gate's own sentences: *the arms used different seed
   lists (20 and 30)* and *10 paired scene(s) are not in the declared seed list*. The thirty rows and
   the `+20.0 pp` are the same as before, which is the point: the arithmetic did not change, the
   design did.
7. **Try to export.** On the refused pair the button is disabled and the reason is printed under it
   (`the arms used different seed lists (20 and 30)`). On the honest pair it writes
   `comparison.bundle.json` beside the comparison.

**What this demonstrates.** A comparison can be arithmetically correct and still not be a comparison.
The screen shows the number, the interval, the p value, the pairs behind them and the named reason it
may not be quoted — and the refusal is the gate's sentence, not the surface's opinion.

**The honest part, stated plainly.** The outcome set in both files is *declared*:
`scripts/ab-demo.mjs` states which of the thirty scenes the scripted baseline lands
(`scene % 3 === 0`) and which the faster policy lands (those, plus `scene % 4 === 1`). The
statistics are not declared — the interval and the p value come from the Rust sidecar and the
eligibility verdict and every refusal sentence come from K6's fairness gate — but the outcomes are.
A scripted-versus-ACT pair cannot be run tonight: there is no trained checkpoint, because K10's fit
is blocked on the Kaggle quota until 5 December, and a document claiming one would be a fabricated
result. Both files therefore carry `provenance: "declared"`, and the station's honesty rule is that
a reader can always tell a declared pair from a recorded one.

**The reset is one command**, and it regenerates both documents from the gate and the sidecar:

```sh
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  --disable-warning=ExperimentalWarning scripts/ab-demo.mjs
```

**Reproduce without the window.**

```sh
npx vitest run tests/demo-ab.test.ts tests/evaluate-station.test.tsx
```

**Where step 1 lands.** The Evaluate control in the rail opens the station whose body is
`src/renderer/src/stations/compare/EvaluateStation.tsx`; the folder this demo is written against is
`fixtures/ab-demo`, so the two comparisons are `honest.json` and `rigged.json` relative to it, typed
into the field without a path.

**Walked on 2 December in the built application**, by `scripts/capture-evaluate.mjs`: the rail
control pressed, the station mounted, `honest.json` loaded and reporting `+20.0 pp` with row 1 opening
`baseline fail · candidate pass`, then `rigged.json` refusing with both sentences above and the export
disabled. The probe is `renders/k7-evaluate/evaluate-probe.json`, and every value in this script is
read from it. Its two PNGs per state are **byte-identical between the honest and the refused pair**
(`dd15e861…` and `d9716ff6…` in both), because a hidden offscreen window on this Mac does not
repaint — so the pictures are decoration and the probe is the evidence.
