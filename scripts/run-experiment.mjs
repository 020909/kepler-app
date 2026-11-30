#!/usr/bin/env node
/**
 * The loop, from a command line: one sentence in, one trial and one bundle out.
 *
 * The application's own call is `kepler:experiment:run` through the same composer; this is the same
 * function with a file for a record instead of the transcript, which is what lets the loop be proved
 * on a machine without opening a window. The rows it prints are the rows it wrote.
 *
 *   pnpm experiment --sentence "make the SO-101 pick up the red cup and put it in the drawer" \
 *                   --folder ~/.capy/work/kepler-experiment
 *
 * `--presence ask` puts the signing question to whoever is at the machine; without it the run
 * records that nobody was, and the bundle it writes is refused by `kepler verify` for exactly that
 * reason — which is the honest outcome for a command nobody is sitting in front of.
 */
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { requestHuman } from '../src/main/attestation/presence.ts';
import { runExperiment, signTrial, writeTrial } from '../src/main/experiment/index.ts';
import { trialLines } from '../src/shared/experiment.ts';
import { findVerifier } from '../src/main/verifier/index.ts';

const args = process.argv.slice(2);
const value = (name, fallback = null) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 || args[index + 1] === undefined ? fallback : args[index + 1];
};

/**
 * `--sign-only <folder>`: finish a claim a run already wrote, now that a person is here.
 *
 * This is the resume the run's own refusal points at, and it is deliberately a separate command: the
 * run that measured the number and the person who authorises it are two decisions, and a single
 * command that did both would let one of them be assumed.
 */
const signOnly = value('sign-only');
const sentence = signOnly === null ? (value('sentence') ?? '') : '';
if (signOnly !== null) {
  const presence = value('presence', 'ask') === 'none' ? { present: false, how: 'nobody: asked not to', at: new Date().toISOString(), absent: null } : await requestHuman({ what: `Kepler is about to sign the claim in ${signOnly}` });
  /**
   * The same resolver the application uses, so this command works from any folder rather than only
   * from the repository root, and so the two paths cannot come to disagree about where the signer is.
   */
  const verifier = findVerifier({ here: path.dirname(new URL(import.meta.url).pathname), cwd: process.cwd() });
  if (verifier === null) {
    console.error('sign: there is no verifier in this checkout: looked for bin/kepler-verify.mjs beside out/');
    process.exit(1);
  }
  const answer = await signTrial({ folder: signOnly, presence: { present: presence.present, how: presence.how }, verifier });
  if (answer.verify !== null) console.log(`verify        ${answer.verify}`);
  console.log(`sign          ${answer.sentence}`);
  process.exit(answer.verified ? 0 : 1);
}

if (sentence === null || sentence.trim() === '') {
  console.error('usage: pnpm experiment --sentence "<what to do>" [--folder <folder>] [--episodes 200] [--held-out 200] [--seed 7] [--mode kinematic|physics] [--python <venv>] [--fit-python <venv>] [--checkpoint <file>] [--presence none|ask]');
  process.exit(2);
}

const folder = path.resolve(value('folder', `${process.env['HOME']}/.capy/work/kepler-experiment`));
await mkdir(folder, { recursive: true });
const recordFile = path.join(folder, 'record.jsonl');

const presence =
  value('presence', 'none') === 'ask'
    ? await requestHuman({ what: 'Kepler is about to sign the claim this run writes' })
    : { present: false, how: 'nobody: this command has no person in front of it', at: new Date().toISOString(), absent: null };

const started = performance.now();
const trial = await runExperiment(
  {
    sentence,
    folder,
    episodes: Number(value('episodes', '200')),
    heldOut: Number(value('held-out', '200')),
    seed: Number(value('seed', '7')),
    ...(value('mode') === null ? {} : { mode: value('mode') }),
    ...(value('python') === null ? {} : { python: value('python') }),
    ...(value('fit-python') === null ? {} : { fitPython: value('fit-python') }),
    ...(value('checkpoint') === null ? {} : { checkpoint: value('checkpoint') }),
    presence: { present: presence.present, how: presence.how },
    profile: value('profile', path.join(process.env['HOME'] ?? '', '.kepler')),
  },
  {
    record: {
      append: (row) => {
        void appendFile(recordFile, `${JSON.stringify({ ...row, at: new Date().toISOString() })}\n`);
      },
    },
  },
);

const file = await writeTrial(folder, trial);
for (const line of trialLines(trial)) console.log(line);
console.log(`record        ${recordFile}`);
console.log(`trial         ${file}`);
console.log(`elapsed       ${((performance.now() - started) / 1000).toFixed(1)} s`);
process.exit(trial.stoppedAt === null ? 0 : 1);
