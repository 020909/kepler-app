#!/usr/bin/env node
/**
 * A profile with a history in it, so a capture of the index shows the index rather than an empty
 * drawer.
 *
 * This is not a fixture in the sense the audit warns about: nothing here is read by the window. It
 * writes a real attempt book, real rig files and real verdicts into a throwaway profile, the same way
 * the application writes them, and the capture then opens that profile and asks the live channel. What
 * a reviewer sees is the ranking over rows that went through the book's own writer.
 *
 *   node --experimental-strip-types scripts/seed-index.mjs <profileDir>
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { writeRig } from '../src/main/rig/index.ts';

const profile = path.resolve(process.argv[2] ?? '');
if (profile === '') {
  console.error('seed-index: name the profile directory');
  process.exit(2);
}

const { AttemptBook } = await import('../src/main/attempts/index.ts');
const { Ledger } = await import('../src/main/ai/ledger.ts');

const lab = path.join(profile, 'lab');
await mkdir(lab, { recursive: true });

/** Three configs, so the change vector has a parent to be different from. */
async function config(name, body) {
  const file = path.join(lab, name);
  await writeFile(file, `${JSON.stringify(body, null, 2)}\n`);
  return file;
}

const base = await config('fit-a.json', {
  training: { device: 'cpu', steps: 1000 },
  seed: 1,
  policy: { type: 'act' },
  dataset: { repo_id: 'me/pusht' },
});
const moved = await config('fit-b.json', {
  training: { device: 'cuda', steps: 1000 },
  seed: 1,
  policy: { type: 'act' },
  dataset: { repo_id: 'me/pusht' },
});
const reseeded = await config('fit-c.json', {
  training: { device: 'cuda', steps: 1000 },
  seed: 2,
  policy: { type: 'act' },
  dataset: { repo_id: 'me/pusht' },
});

/** A clock that steps a day at a time, so the record's own times give the parent ordering. */
let tick = Date.parse('2026-11-21T09:00:00.000Z');
const book = new AttemptBook({ file: path.join(profile, 'attempts.db'), clock: () => new Date((tick += 86_400_000)) });

const attempts = [
  { id: '901', config: base, out: 'fit-901', note: 'a rollout that never learned the push' },
  { id: '902', config: moved, out: 'fit-902', note: 'deferred to the GPU, and the loss stopped moving' },
  { id: '903', config: reseeded, out: 'fit-903', note: 'a rerun of 902 with a different seed' },
  { id: '904', config: base, out: 'fit-904', note: 'read me/pusht' },
];

for (const attempt of attempts) {
  book.plan({
    attemptId: attempt.id,
    argv: ['python', '-m', 'lerobot.scripts.train', '--policy.type=act', '--dataset.repo_id=me/pusht', '--out', path.join(lab, attempt.out)],
    cwd: lab,
    configFile: attempt.config,
  });
  book.exited(attempt.id, 0);
}

book.close();

/** Three rigs' worth of records, two on this machine and one that says nothing about itself. */
await writeRig(profile, {
  version: 1,
  attemptId: '901',
  hostname: 'laptop-a',
  platform: 'darwin 25.0.0',
  arch: 'x64',
  cpu: 'Intel(R) Core(TM) i5-1038NG7 CPU @ 2.00GHz',
  cores: 8,
  memoryGb: 16,
  python: '3.11.9',
  pythonPath: '/env/bin/python',
  torch: null,
  gpu: null,
  recordedAt: '2026-11-21T09:00:00.000Z',
});
await writeRig(profile, {
  version: 1,
  attemptId: '902',
  hostname: 'workstation-b',
  platform: 'linux 6.8.0',
  arch: 'x64',
  cpu: 'AMD EPYC 7B13',
  cores: 64,
  memoryGb: 256,
  python: '3.11.9',
  pythonPath: '/opt/env/bin/python',
  torch: '2.7.0',
  gpu: 'NVIDIA A100 · 550.54.15',
  recordedAt: '2026-11-22T09:00:00.000Z',
});

/** Two judgements on the folder the last attempt ran in, so the defect vocabulary has words in it. */
const ledger = new Ledger(path.join(profile, 'kepler.db'));
for (const episode of [4, 9]) {
  ledger.recordVerdict({
    root: lab,
    target: { kind: 'episode', id: episode },
    value: 'fail',
    reason: episode === 4 ? 'joint-lag' : 'grasp-slipped',
    actor: 'aly',
  });
}
ledger.close();

console.log(`seed-index: ${profile}`);
