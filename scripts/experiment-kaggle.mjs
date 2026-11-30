#!/usr/bin/env node
/**
 * The loop, on the free tier: a generated dataset to Kaggle, a fit that reads it, the weights home.
 *
 *   node --experimental-strip-types scripts/experiment-kaggle.mjs \
 *     --sentence "a table, a drawer and a red cup. pick up the red cup and put it in the drawer." \
 *     --folder ~/.capy/work/kepler-experiment --epochs 400
 *
 * This is the same `runExperiment` the window and the agent's tool call, with the real training port:
 * the dataset is uploaded as a Kaggle Dataset, the kernel reads it from `/kaggle/input/` and fits it on
 * a T4, and the checkpoint comes home to be rolled out on the sealed held-out scenes. Nothing here is
 * a second implementation of the loop — the rows it prints are the rows the run wrote.
 *
 * Two sentences are printed after the run and neither is a decoration:
 *
 * - **the quota before and after**, from the same `readQuota` the sweep's button uses, because the
 *   free tier is a budget and the point of counting it is that this run's hours show up in the next
 *   refusal;
 * - **the refusal for the next run**, computed by asking `quotaRefusal` for more hours than are left,
 *   which is the sentence a person would read if they tried to fit again with a week's worth of work.
 */
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { readQuota } from '../src/main/quota/index.ts';
import { runExperiment } from '../src/main/experiment/index.ts';
import { formatHours, quotaLine, quotaRefusal } from '../src/shared/quota.ts';
import { trialLines } from '../src/shared/experiment.ts';

const args = process.argv.slice(2);
const value = (name, fallback = null) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 || args[index + 1] === undefined ? fallback : args[index + 1];
};

const sentence = value('sentence', 'a table, a drawer and a red cup. pick up the red cup and put it in the drawer.');
const folder = path.resolve(value('folder', `${process.env['HOME']}/.capy/work/kepler-experiment`));
const profile = path.resolve(value('profile', `${process.env['HOME']}/.kepler`));
const epochs = Number(value('epochs', '400'));
const episodes = Number(value('episodes', '200'));
const heldOut = Number(value('held-out', '200'));
const seed = Number(value('seed', '41'));
const kernel = value('kernel', null);

await mkdir(folder, { recursive: true });
await mkdir(profile, { recursive: true });
const recordFile = path.join(folder, 'record.jsonl');

const bookFor = () => new AttemptBook({ file: path.join(profile, 'attempts.db') });
const before = readQuota(bookFor());
console.log(`quota before   ${quotaLine(before)}`);

const started = performance.now();
const trial = await runExperiment(
  {
    sentence,
    folder,
    episodes,
    heldOut,
    seed,
    epochs,
    ...(kernel === null ? {} : { kernel }),
    presence: { present: false, how: 'nobody: this command has no person in front of it', at: new Date().toISOString() },
    profile,
  },
  {
    record: {
      append: (row) => {
        void appendFile(recordFile, `${JSON.stringify({ ...row, at: new Date().toISOString() })}\n`);
      },
    },
  },
);

for (const line of trialLines(trial)) console.log(line);
console.log(`wall clock     ${((performance.now() - started) / 1000).toFixed(1)} s`);

const after = readQuota(bookFor());
console.log(`quota after    ${quotaLine(after)}  (${formatHours(after.spentHours)} h spent this week, it was ${formatHours(before.spentHours)} h)`);
const nextRun = quotaRefusal(after, Math.max(after.hoursPerRun, after.remainingHours + 1), 'the next fine-tune');
console.log(`next refusal   ${nextRun ?? 'nothing refused'}`);
process.exit(trial.stoppedAt === null ? 0 : 1);
