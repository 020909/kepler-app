#!/usr/bin/env node
/**
 * Write the bundle the verifier checks, with the application's own writer.
 *
 * The demo's last object is a claim somebody else can check with no application, no network
 * and no Python. The verifier exists (`bin/kepler-verify.mjs`); what did not exist was a
 * producer inside the product, so this script calls `writeClaim` and `writeBundle` themselves
 * rather than assembling JSON. The files are built by the same code path a person's bundle
 * would be, over the committed demo fixture, and the sentence on stage is exactly that.
 *
 * It runs on Node's type stripping rather than a bundler: `pnpm demo:bundle`.
 */
import { execFile } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { signingKey } from '../src/main/envelope/index.ts';
import { writeBundle } from '../src/main/bundle/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const into = path.join(homedir(), '.capy/work/kepler-demo-workspace/bundle');

/**
 * The numbers are the lab's five hundred, which is the claim the demo actually made: the
 * interval is Wilson's over the seeds that were really run.
 */
const written = await writeClaim({
  policyHash: 'blake3-demo-policy',
  checkpointHash: 'blake3-demo-checkpoint',
  referenceSetRoot: 'blake3-demo-reference',
  evidenceHash: 'blake3-demo-evidence',
  number: {
    metric: 'success rate',
    successes: 327,
    trials: 500,
    rate: 0.654,
    low: 0.611,
    high: 0.694,
    confidence: 0.95,
    method: 'wilson-score',
    reported: 0.654,
    recomputed: 0.654,
  },
  design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
  rigDigest: 'blake3-demo-rig',
  assistedBy: null,
  proposals: [],
  into: path.join(into, 'claims'),
});

await rm(into, { recursive: true, force: true });
await mkdir(into, { recursive: true });

/**
 * The key this machine signs with, from the login keychain — created the first time a bundle is
 * written. The bundle carries the public half; the private half never leaves the keychain.
 */
const signing = await signingKey();
if (signing.note !== null) console.log(`demo-bundle: ${signing.note}`);
const bundle = await writeBundle({
  claim: written.claim,
  evidence: [path.join(root, 'fixtures/demo/log/2025-11-25/14-02-11_pusht_image.log')],
  egress: [],
  into,
  ai: 'off',
  key: signing.key,
  human: { present: true, how: 'a person ran the demo fixture script at this machine' },
});

console.log(`demo-bundle: ${written.claim.id} · ${written.claim.status} · ${bundle.directory}`);
const verified = await run(process.execPath, [path.join(root, 'bin/kepler-verify.mjs'), bundle.directory], {
  cwd: root,
});
for (const line of verified.stdout.trim().split('\n')) console.log(`demo-bundle: ${line}`);
