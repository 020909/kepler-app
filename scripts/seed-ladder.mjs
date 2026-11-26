#!/usr/bin/env node
/**
 * Builds the suites and the registry entries a ladder capture has to be drawn over.
 *
 * A hidden window on this machine holds no registry and no suite, so a capture over an empty page
 * would prove nothing. Everything here is written by the application's own writers — the pin, the
 * claim, the bundle, the admission and the suite file — so the page the capture photographs is the
 * page a person would open, and the gate the capture presses reads exactly these files.
 *
 * Three entries: two claims over the suite's reference set (so the ladder has two rungs with real
 * intervals and machines) and one over a different set, which is the refusal the gate must name.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *     scripts/seed-ladder.mjs --profile <profile-directory>
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { writeBundle } from '../src/main/bundle/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';
import { admitBundle, registryDirectory } from '../src/main/registry/index.ts';
import { writeSuite } from '../src/main/suites/index.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--profile');
const profile = at === -1 ? null : args[at + 1];
if (profile === null) {
  console.error('seed-ladder: needs --profile <directory>');
  process.exit(2);
}

const work = path.join(profile, 'capture-ladder');
await mkdir(work, { recursive: true });

const RIG = {
  version: 1,
  attemptId: 'eval-0',
  hostname: 'lab-desk',
  platform: 'darwin 25.0.0',
  arch: 'x64',
  cpu: 'Intel(R) Core(TM) i5-8500B CPU @ 3.00GHz',
  cores: 6,
  memoryGb: 16,
  python: '3.11.9',
  pythonPath: '/Users/lab/.venv/bin/python',
  torch: null,
  gpu: null,
  recordedAt: '2026-11-24T18:40:00.000Z',
};

async function pin(name, revision) {
  const pinned = await pinReferenceSet({
    datasetRoot: path.join(work, `${name}-dataset`),
    datasetRepo: 'demo/kepler-lab',
    datasetRevision: revision,
    entries: [
      { episode: 0, hash: 'aa11bb22' },
      { episode: 1, hash: 'cc33dd44' },
      { episode: 2, hash: 'ee55ff66' },
    ],
    createdAt: '2026-11-24T07:00:00.000Z',
  });
  return pinned;
}

async function admit(name, options) {
  const evidence = path.join(work, `${name}-eval_info.json`);
  await writeFile(evidence, `${JSON.stringify({ per_episode: options.episodes }, null, 2)}\n`);
  const rigFile = path.join(work, `${name}-rig.json`);
  await writeFile(rigFile, `${JSON.stringify(RIG, null, 2)}\n`);

  const written = await writeClaim({
    policyHash: options.policy,
    checkpointHash: options.checkpoint,
    referenceSetRoot: options.pin.set.root,
    evidenceHash: `blake3-${name}-evidence`,
    number: {
      metric: 'success rate',
      successes: options.successes,
      trials: options.trials,
      rate: options.successes / options.trials,
      low: options.low,
      high: options.high,
      confidence: 0.95,
      method: 'wilson-score',
      reported: options.successes / options.trials,
      recomputed: options.successes / options.trials,
    },
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig-digest',
    assistedBy: null,
    proposals: [],
    into: path.join(work, `${name}-claims`),
    writtenAt: options.writtenAt,
  });
  if (written.claim.status !== 'complete') throw new Error(`seed-ladder: ${name}: ${written.claim.incompleteReason}`);

  const bundle = await writeBundle({
    claim: written.claim,
    evidence: [options.pin.path, evidence, rigFile],
    into: path.join(work, 'bundles', name),
    createdAt: options.writtenAt,
    human: { present: true, how: 'a seed a person ran at this machine' },
  });
  const admitted = await admitBundle({ into: registryDirectory(profile), bundle: bundle.directory, profile, at: options.writtenAt });
  if (!admitted.admitted) throw new Error(`seed-ladder: ${name} was refused: ${admitted.reason}`);
  return admitted.entry.address;
}

const thisSet = await pin('v3', 'codebase-v3.0');
const otherSet = await pin('other', 'codebase-v3.1');

const oldest = await admit('act-654', {
  policy: 'blake3-act-policy-654',
  checkpoint: 'blake3-checkpoint-654',
  pin: thisSet,
  episodes: [
    { episode: 0, success: true },
    { episode: 1, success: true },
    { episode: 2, success: false },
  ],
  successes: 327,
  trials: 500,
  low: 0.611,
  high: 0.694,
  writtenAt: '2026-11-24T19:02:00.000Z',
});

const newer = await admit('act-660', {
  policy: 'blake3-act-policy-660',
  checkpoint: 'blake3-checkpoint-660',
  pin: thisSet,
  episodes: [
    { episode: 0, success: true },
    { episode: 1, success: true },
    { episode: 2, success: true },
  ],
  successes: 186,
  trials: 300,
  low: 0.564,
  high: 0.681,
  writtenAt: '2026-11-25T09:41:00.000Z',
});

const elsewhere = await admit('act-612', {
  policy: 'blake3-act-policy-612',
  checkpoint: 'blake3-checkpoint-612',
  pin: otherSet,
  episodes: [
    { episode: 0, success: true },
    { episode: 1, success: false },
    { episode: 2, success: false },
  ],
  successes: 306,
  trials: 500,
  low: 0.573,
  high: 0.650,
  writtenAt: '2026-11-25T10:15:00.000Z',
});

const tasks = thisSet.set.entries.map((entry) => ({
  episode: entry.episode,
  initial: entry.hash,
  task: 'push the T block onto the target',
}));

/** The version a release is refused on: three policies, two of them not claims about this set. */
await writeSuite(profile, {
  version: 1,
  id: 'pusht-core',
  suiteVersion: 'v3',
  name: 'pusht-core at v3',
  referenceSetRoot: thisSet.set.root,
  tasks,
  policies: ['blake3-act-policy-654', 'blake3-act-policy-660', 'blake3-act-policy-612'],
  createdAt: '2026-11-24T18:00:00.000Z',
});

/** And the version it may go out on: the one policy whose claim is over these initial states. */
await writeSuite(profile, {
  version: 1,
  id: 'pusht-core',
  suiteVersion: 'v2',
  name: 'pusht-core at v2',
  referenceSetRoot: thisSet.set.root,
  tasks,
  policies: ['blake3-act-policy-654'],
  createdAt: '2026-11-25T11:00:00.000Z',
});

console.log(
  `KEPLER_LADDER_SEED=${JSON.stringify({
    profile,
    root: thisSet.set.root,
    other: otherSet.set.root,
    admitted: { oldest, newer, elsewhere },
    refused: { id: 'pusht-core', suiteVersion: 'v3' },
    passes: { id: 'pusht-core', suiteVersion: 'v2' },
  })}`,
);
