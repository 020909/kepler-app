#!/usr/bin/env node
/**
 * The attribution bench: a planted divergence and three ablation verdicts.
 *
 * The failure is a 0.4 rad step at 1.2 s; the latency ablation flips every trial, friction one in
 * six, noise none. The coupled and insufficient cases must not be turned into a cause.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { firstDivergence } from '../src/main/attribution/align.ts';
import { attributionReport } from '../src/main/attribution/counterfactual.ts';

const root = path.resolve(import.meta.dirname, '..');
const trace = (jumpAt) => Array.from({ length: 600 }, (_, index) => { const t = index / 100; return { t, qpos: [0.1 * Math.sin(t) + (jumpAt !== null && t >= jumpAt ? 0.4 : 0)], qvel: [0], ctrl: [0], contactDepth: 0, contactCount: 0 }; });
const divergence = firstDivergence({ failed: trace(1.2), baseline: trace(null) });
const caused = attributionReport(divergence, [{ factor: 'observation latency', trials: 6, flips: 6 }, { factor: 'friction', trials: 6, flips: 1 }, { factor: 'sensor noise', trials: 6, flips: 0 }]);
const coupled = attributionReport(divergence, [{ factor: 'friction', trials: 6, flips: 0 }]);
const thin = attributionReport(divergence, [{ factor: 'friction', trials: 1, flips: 1 }]);
const document = {
  generatedAt: new Date().toISOString(),
  divergence: { t: divergence.t, signal: divergence.signal, sentence: divergence.sentence },
  caused: { verdict: caused.verdict, lead: caused.causes[0]?.factor ?? null, sentence: caused.sentence },
  coupled: { verdict: coupled.verdict },
  insufficient: { verdict: thin.verdict },
};
writeFileSync(path.join(root, 'docs', 'attribution.json'), `${JSON.stringify(document, null, 2)}\n`);
console.log(`attribution: divergence ${divergence.t?.toFixed(2) ?? 'none'} s; cause ${caused.causes[0]?.factor ?? 'none'}; coupled ${coupled.verdict}; thin ${thin.verdict}`);
const wrong = divergence.t === null || caused.verdict !== 'cause' || caused.causes[0]?.factor !== 'observation latency' || coupled.verdict !== 'coupled' || thin.verdict !== 'insufficient';
if (wrong) process.exit(1);
