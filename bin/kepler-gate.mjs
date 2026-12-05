#!/usr/bin/env node
/**
 * kepler gate: fail a build when a checkpoint is worse than the baseline, and only when it is.
 *
 *   node --experimental-strip-types bin/kepler-gate.mjs <baseline> <candidate> [--non-inferior N] [--markdown file]
 *
 * Each of <baseline> and <candidate> is a Kepler result folder, an Isaac Lab-Arena experiment
 * folder, a kepler_rows.jsonl (task, episode, seed, success per line) or a folder holding one, or
 * an Inspect Robots log. Both must cover the same starts; episodes are compared pair by pair.
 *
 *   default            fail when the candidate is worse with 95% confidence
 *   --non-inferior N   fail unless the candidate is shown to be no more than N points worse
 *   --markdown file    write the report as Markdown (it is also appended to $GITHUB_STEP_SUMMARY)
 *
 *   exit 0  passed
 *   exit 1  failed the rule
 *   exit 3  the two could not be compared (different starts, benchmarks or seeds), or a usage error
 */
import { appendFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gate } from '../src/main/ci/gate.ts';

const args = process.argv.slice(2);
const positional = [];
let points = null;
let markdownFile = null;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--non-inferior') points = Number(args[++i]);
  else if (args[i] === '--markdown') markdownFile = args[++i] ?? null;
  else positional.push(args[i]);
}
if (positional.length !== 2) {
  console.error('kepler gate: give a baseline and a candidate, for example: kepler-gate.mjs results/main results/pr');
  process.exit(3);
}

try {
  const result = await gate(path.resolve(positional[0]), path.resolve(positional[1]), points === null ? { kind: 'regression' } : { kind: 'non-inferior', points });
  console.log(result.line);
  if (markdownFile !== null) await writeFile(markdownFile, result.markdown);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${result.markdown}\n`);
  process.exit(result.exit);
} catch (error) {
  console.error(`kepler gate: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(3);
}
