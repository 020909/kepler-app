# Demo: a sealed A/B, believed or refused

Ninety seconds, two files, no slides. This is the second demo the beta sells and the one K7's surface
is for. It is written against the station as it is built; the one thing standing between this script
and a person following it tonight is named at the bottom.

1. **Open the Evaluate station** on a project folder. The suite column lists the sealed suites the
   profile holds; if there is none, the column reads `No sealed suite` with `Create from dataset`
   under it, and the button writes one from the project's own dataset.
2. **Load `fixtures/ab-demo/honest.json`.** The path field takes a project-relative file.
3. **Read the strip.** `+20.0 pp`, `95% [−4.8, +41.7]`, `McNemar p 0.031`, `30 of 30 pairs`,
   `reported`. The sentence under it says the candidate is ahead and the interval spans no difference
   — both are true and the strip does not hide either.
4. **Read the matrix.** Thirty rows, one per locked state, each in exactly one category: `both pass`,
   `both fail`, `fixed`, `regressed`. Tick `Show regressions only` and the fixed rows leave; on this
   pair the table is empty and says so.
5. **Click row 1.** The pair opens at that scene with both arms' outcomes and the suite's predicate.
6. **Load `fixtures/ab-demo/rigged.json`.** The strip turns `refused`, the banner reads
   `Not claim eligible`, and the reason is the gate's own sentence: *the arms used different seed
   lists (20 and 30)*. The thirty rows and the `+20.0 pp` are the same as before, which is the point:
   the arithmetic did not change, the design did.
7. **Try to export.** On the refused pair the button is disabled and the reason is printed under it.
   On the honest pair it writes `comparison.bundle.json` beside the comparison.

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

**Not followable yet, and why.** `src/renderer/src/components/StationSurface.tsx` still renders the
morning brief as the Evaluate station's body, so step 1 lands on the brief rather than on this
station. The station is `src/renderer/src/stations/compare/EvaluateStation.tsx` and its tests pass
against it directly; mounting it is one import and one line in that router, which belongs to a file
this lane does not own.
