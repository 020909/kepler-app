#!/usr/bin/env node
/**
 * Builds the bundles a registry capture has to be drawn over, and admits two of them.
 *
 * A hidden window on this machine has no lab and no store, so a capture of the empty registry
 * would prove nothing. What it must prove is that the panel reads the store this profile really
 * holds, so the bundles here are written by the application's own claim writer, bundle writer and
 * pin writer, and the two that are already in the store were admitted by the real admission
 * function. Everything the capture then presses goes through the live channels.
 *
 * It prints one JSON line naming the folders, which the capture harness reads.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *     scripts/seed-registry.mjs --profile <profile-directory>
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { writeBundle } from '../src/main/bundle/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';
import { pinReferenceSet } from '../src/main/pinning/index.ts';
import { admitBundle, registryDirectory } from '../src/main/registry/index.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--profile');
const profile = at === -1 ? null : args[at + 1];
if (profile === null) {
  console.error('seed-registry: needs --profile <directory>');
  process.exit(2);
}

const work = path.join(profile, 'capture');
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
  recordedAt: '2026-11-25T08:40:00.000Z',
};

async function pin(datasetRoot, entries, revision) {
  const pinned = await pinReferenceSet({
    datasetRoot,
    datasetRepo: 'demo/kepler-lab',
    datasetRevision: revision,
    entries,
    createdAt: '2026-11-25T07:00:00.000Z',
  });
  return { root: pinned.set.root, path: pinned.path };
}

const setOld = await pin(path.join(work, 'dataset-old'), [
  { episode: 0, hash: 'aa11bb22' },
  { episode: 1, hash: 'cc33dd44' },
  { episode: 2, hash: 'ee55ff66' },
], 'codebase-v3.0');

const setNew = await pin(path.join(work, 'dataset-new'), [
  { episode: 0, hash: 'aa11bb22' },
  { episode: 1, hash: 'cc33dd44' },
], 'codebase-v3.1');

async function claim(name, options) {
  const evidence = path.join(work, `${name}-eval_info.json`);
  await writeFile(evidence, `${JSON.stringify({ per_episode: options.episodes }, null, 2)}\n`);
  const rigFile = path.join(work, `${name}-rig.json`);
  await writeFile(rigFile, `${JSON.stringify(RIG, null, 2)}\n`);

  const written = await writeClaim({
    policyHash: options.policy,
    checkpointHash: options.checkpoint,
    referenceSetRoot: options.set.root,
    evidenceHash: 'blake3-eval-evidence',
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
  if (written.claim.status !== 'complete') {
    throw new Error(`seed-registry: ${name} is ${written.claim.status}: ${written.claim.incompleteReason}`);
  }

  const evidenceFiles = options.withSet === false ? [evidence, rigFile] : [options.set.path, evidence, rigFile];
  const bundle = await writeBundle({
    claim: written.claim,
    evidence: evidenceFiles,
    into: path.join(work, 'bundles', name),
    createdAt: options.writtenAt,
    human: { present: true, how: 'a seed a person ran at this machine' },
  });
  return bundle.directory;
}

const earlier = await claim('pusht-654-old', {
  policy: 'blake3-act-policy-654',
  checkpoint: 'blake3-checkpoint-654',
  set: setOld,
  episodes: [
    { episode: 0, success: true },
    { episode: 1, success: true },
    { episode: 2, success: false },
  ],
  successes: 327,
  trials: 500,
  low: 0.611,
  high: 0.694,
  writtenAt: '2026-11-24T16:02:00.000Z',
});

const across = await claim('pusht-612-v31', {
  policy: 'blake3-act-policy-612',
  checkpoint: 'blake3-checkpoint-612',
  set: setNew,
  episodes: [
    { episode: 0, success: true },
    { episode: 1, success: false },
  ],
  successes: 306,
  trials: 500,
  low: 0.573,
  high: 0.650,
  writtenAt: '2026-11-25T09:15:00.000Z',
});

/** The bundle the capture admits by pressing the picker and the admit button. */
const ready = await claim('pusht-660-v31', {
  policy: 'blake3-act-policy-660',
  checkpoint: 'blake3-checkpoint-660',
  set: setNew,
  episodes: [
    { episode: 0, success: true },
    { episode: 1, success: true },
  ],
  successes: 330,
  trials: 500,
  low: 0.597,
  high: 0.673,
  writtenAt: '2026-11-25T11:40:00.000Z',
});

/** And the one it must refuse: the claim names a set the bundle does not carry. */
const noSet = await claim('pusht-noset', {
  policy: 'blake3-act-policy-unset',
  checkpoint: 'blake3-checkpoint-660',
  set: setNew,
  withSet: false,
  episodes: [{ episode: 0, success: true }],
  successes: 318,
  trials: 500,
  low: 0.585,
  high: 0.662,
  writtenAt: '2026-11-25T12:05:00.000Z',
});

const into = registryDirectory(profile);
const seeded = [];
for (const bundle of [earlier, across]) {
  const answer = await admitBundle({ into, bundle, profile, at: '2026-11-25T12:30:00.000Z' });
  if (!answer.admitted) throw new Error(`seed-registry: ${bundle} was refused: ${answer.reason}`);
  seeded.push(answer.entry.address);
}

console.log(
  `KEPLER_REGISTRY_SEED=${JSON.stringify({ profile, into, ready, noSet, admitted: seeded })}`,
);
