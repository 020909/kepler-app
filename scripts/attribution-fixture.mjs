#!/usr/bin/env node
/**
 * The two step logs the attribution panel is photographed from, written by the modules that read them.
 *
 * The panel needs two runs on one clock, and no run has ever left a step log on this machine: the
 * physics experiments that write them need MuJoCo, which is not installed here. So the pair is the
 * same planted divergence `scripts/attribute-bench.mjs` measures — a 0.4 rad step at 1.2 s on one
 * joint — written as the frames a step log actually holds (`t`, `qpos`, `qvel`, `hash`), one line per
 * frame, in the format `src/main/attribution/restore.ts` reads back.
 *
 * The files are fixtures and everything drawn from them is labelled a recorded fixture: the numbers a
 * person reads in the panel are computed by `firstDivergence` and `attributionReport` from these two
 * files when the capture asks, not typed into it. Running this script rewrites the pair, and the
 * printout below is the divergence the judge should agree with `docs/attribution.json`.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *     --disable-warning=ExperimentalWarning scripts/attribution-fixture.mjs
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { firstDivergence } from '../src/main/attribution/align.ts';
import { attributionReport } from '../src/main/attribution/counterfactual.ts';

const root = path.resolve(import.meta.dirname, '..');
const folder = path.join(root, 'fixtures', 'attribution');
mkdirSync(folder, { recursive: true });

const hashOf = (qpos) => createHash('sha256').update(JSON.stringify(qpos)).digest('hex');

/** The same trace the bench plants: a 0.4 rad step at 1.2 s on joint 0, and a clean baseline. */
const trace = (jumpAt) =>
  Array.from({ length: 600 }, (_, index) => {
    const t = index / 100;
    const qpos = [0.1 * Math.sin(t) + (jumpAt !== null && t >= jumpAt ? 0.4 : 0)];
    const qvel = [0.1 * Math.cos(t)];
    return { t, qpos, qvel, hash: hashOf(qpos) };
  });

const failed = trace(1.2);
const baseline = trace(null);

/** The one row per ablation the panel ranks: latency flips every trial, friction one in six. */
const ablations = [
  { factor: 'observation latency', trials: 6, flips: 6 },
  { factor: 'friction', trials: 6, flips: 1 },
  { factor: 'sensor noise', trials: 6, flips: 0 },
];

const lines = (frames) => `${frames.map((frame) => JSON.stringify(frame)).join('\n')}\n`;
writeFileSync(path.join(folder, 'failed.jsonl'), lines(failed));
writeFileSync(path.join(folder, 'baseline.jsonl'), lines(baseline));
writeFileSync(path.join(folder, 'ablations.json'), `${JSON.stringify(ablations, null, 2)}\n`);

/** What the panel will read from these three files, printed so the fixture cannot drift unseen. */
const divergence = firstDivergence({ failed, baseline });
const report = attributionReport(divergence, ablations);
console.log(
  `attribution fixture: divergence t=${divergence.t?.toFixed(2) ?? 'none'} s, joint ${String(divergence.joint)}; ` +
    `verdict ${report.verdict}, lead ${report.causes[0]?.factor ?? 'none'}, ${report.causes[0]?.flips ?? 0} of ${report.causes[0]?.trials ?? 0}`,
);
if (divergence.t === null || report.verdict !== 'cause' || report.causes[0]?.factor !== 'observation latency') {
  process.exit(1);
}
