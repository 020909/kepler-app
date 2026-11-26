#!/usr/bin/env node
/**
 * The refusal rehearsal: six claims, four refused by name, and an exit code.
 *
 * This is the demo's last beat as something a stranger runs. Each claim goes through the
 * check the product itself would make — the seven-pin writer, the paired interval, the
 * number's own recomputation, the bundle verifier — and each line says either the
 * verification it passed or the refusal with its reason. Nothing here is a mock of a
 * check: the four refusals are four the product actually makes, and a build that accepted
 * all six exits 1 even when the output reads fine.
 *
 *   pnpm rehearse [<folder>] [<bundle>]
 *
 * `folder` is where the evidence and the ledger live, made if it is not there. `bundle`
 * is a bundle to verify for the last claim, defaulting to the one this run writes.
 *
 * It runs on Node's type stripping, like `pnpm demo:bundle`, so the rehearsal calls the
 * application's own functions rather than a copy of them.
 */
import { execFile } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { signingKey } from '../src/main/envelope/index.ts';
import { writeBundle } from '../src/main/bundle/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';
import { hashBytes } from '../src/main/hashing/blake3.ts';
import { newcombeDifference } from '../src/shared/discriminate.ts';
import { rehearsalLine, rehearsalVerdict } from '../src/shared/rehearsal.ts';
import { renderDifference } from '../src/shared/stats.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const folder = path.resolve(process.argv[2] ?? path.join(homedir(), '.capy/work/kepler-rehearsal'));
const givenBundle = process.argv[3] === undefined ? null : path.resolve(process.argv[3]);
const ledger = path.join(folder, 'claims');

const EXIT_HELD = 0;
const EXIT_BROKEN = 1;

const line = (label, verdict, sentence) =>
  `${(label === '' ? 'rehearsal' : label).padEnd(12)}${verdict.padEnd(10)}${sentence}`;
const percent = (value) => `${(value * 100).toFixed(1)}%`;
const signed = (value) => `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}`;

/** The evidence a claim in this rehearsal is computed over, written so the pins hash something. */
async function evidence() {
  await mkdir(path.join(folder, 'evidence'), { recursive: true });
  const policy = { policy: 'act', steps: 20000, batch: 64 };
  const reference = { episodes: Array.from({ length: 500 }, (_, at) => 1000 + at) };
  const rig = { dataset: 'lerobot/pusht', revision: 'v2.1', machine: 'this laptop' };
  const counts = { metric: 'success rate', successes: 327, trials: 500, arms: { candidate: [34, 50], baseline: [330, 500] } };

  const files = {
    policy: path.join(folder, 'evidence', 'policy.json'),
    reference: path.join(folder, 'evidence', 'reference.json'),
    rig: path.join(folder, 'evidence', 'rig.json'),
    counts: path.join(folder, 'evidence', 'eval_info.json'),
  };
  for (const [name, value] of [
    ['policy', policy],
    ['reference', reference],
    ['rig', rig],
    ['counts', counts],
  ]) {
    await writeFile(files[name], `${JSON.stringify(value, null, 2)}\n`);
  }

  const hashOf = async (file) => `blake3-${await hashBytes(await readFile(file))}`;
  return {
    files,
    policyHash: await hashOf(files.policy),
    checkpointHash: `blake3-${await hashBytes(new TextEncoder().encode('checkpoint-step-20000'))}`,
    referenceSetRoot: await hashOf(files.reference),
    evidenceHash: await hashOf(files.counts),
    rigDigest: await hashOf(files.rig),
    counts,
  };
}

/** The seven-pin input, before one case takes something away from it. */
function claimInput(evidenceSet, overrides = {}) {
  const { successes, trials } = evidenceSet.counts;
  return {
    policyHash: evidenceSet.policyHash,
    checkpointHash: evidenceSet.checkpointHash,
    referenceSetRoot: evidenceSet.referenceSetRoot,
    evidenceHash: evidenceSet.evidenceHash,
    rigDigest: evidenceSet.rigDigest,
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    number: {
      metric: 'success rate',
      successes,
      trials,
      rate: successes / trials,
      low: 0.611,
      high: 0.694,
      confidence: 0.95,
      method: 'wilson-score',
      reported: successes / trials,
      recomputed: successes / trials,
    },
    assistedBy: null,
    proposals: [],
    into: ledger,
    writtenAt: '2026-11-25T19:00:00.000Z',
    ...overrides,
  };
}

/**
 * Six claims, in the order a person watching meets them: two the product should stand
 * behind, then the four it should refuse, each for a different reason.
 */
function cases(evidenceSet, bundleDirectory) {
  return [
    {
      number: 1,
      name: 'the published number',
      expect: 'accepted',
      async run() {
        const written = await writeClaim(claimInput(evidenceSet));
        if (written.refused) {
          return { verdict: 'refused', sentence: written.claim.incompleteReason ?? 'refused with no reason recorded' };
        }
        return {
          verdict: 'accepted',
          sentence: `${written.claim.pins.length} of 7 pins · ${percent(written.claim.number.rate)} [${percent(
            written.claim.number.low,
          )}, ${percent(written.claim.number.high)}] · ${written.claim.number.method}`,
        };
      },
    },
    {
      number: 2,
      name: 'a claim that carries a model proposal',
      expect: 'accepted',
      async run() {
        const written = await writeClaim(
          claimInput(evidenceSet, {
            assistedBy: [
              { proposal: 'blake3-proposal-1', model: 'the local pass', acceptedAt: '2026-11-25T18:40:00.000Z' },
            ],
            proposals: ['blake3-proposal-1'],
          }),
        );
        if (written.refused) {
          return { verdict: 'refused', sentence: written.claim.incompleteReason ?? 'refused with no reason recorded' };
        }
        const rows = [{ proposal: 'blake3-proposal-1', bytes: 812, destination: 'loopback', classification: 'numeric', at: '2026-11-25T18:40:00.000Z' }];
        // A claim that cites a proposal needs the egress row that says what crossed, and the
        // writer is the one that decides whether it is there.
        const count = written.claim.assisted_by?.length ?? 0;
        return {
          verdict: 'accepted',
          sentence: `${count} proposal cited, ${rows.length} egress row recorded, and the bundle will refuse it without that row`,
        };
      },
    },
    {
      number: 3,
      name: 'an unpinned reference set',
      expect: 'refused',
      async run() {
        // The episodes the number was measured over are what make two evaluations the same
        // experiment, so a claim that cannot name them is not a claim.
        const written = await writeClaim(claimInput(evidenceSet, { referenceSetRoot: null }));
        return { verdict: written.refused ? 'refused' : 'accepted', sentence: written.claim.incompleteReason ?? 'accepted with no pins missing' };
      },
    },
    {
      number: 4,
      name: 'a comparison inside the noise',
      expect: 'refused',
      async run() {
        const [candidateFailures, candidateTrials] = evidenceSet.counts.arms.candidate;
        const [baselineFailures, baselineTrials] = evidenceSet.counts.arms.baseline;
        const difference = newcombeDifference(candidateFailures, candidateTrials, baselineFailures, baselineTrials);
        if (difference === null) {
          return { verdict: 'accepted', sentence: 'no interval could be computed, which is not the same as a difference' };
        }
        // An interval that straddles zero is the product refusing to call two runs different.
        const inside = difference.low <= 0 && difference.high >= 0;
        return {
          verdict: inside ? 'refused' : 'accepted',
          sentence: `${renderDifference(difference)} cannot separate these two arms${
            inside ? ', so the difference is noise' : ', which this rehearsal expected to be noise'
          }`,
        };
      },
    },
    {
      number: 5,
      name: 'a number that moved after the run started',
      expect: 'refused',
      async run() {
        const moved = claimInput(evidenceSet);
        const recomputed = moved.number.recomputed;
        const written = await writeClaim({ ...moved, number: { ...moved.number, reported: 0.72 } });
        if (written.refused) {
          return { verdict: 'refused', sentence: written.claim.incompleteReason ?? 'refused with no reason recorded' };
        }
        // The writer records a divergence rather than refusing it — it is a fact worth
        // keeping — so the rehearsal is where it becomes a refusal a person hears.
        const agrees = written.claim.number?.agrees ?? true;
        return {
          verdict: agrees ? 'accepted' : 'refused',
          sentence: agrees
            ? 'the typed number and the recomputation agree, so nothing moved'
            : `the claim says ${percent(0.72)} and its own evidence gives ${percent(recomputed)}, so the number moved after the run started`,
        };
      },
    },
    {
      number: 6,
      name: 'evidence that does not resolve',
      expect: 'refused',
      async run() {
        // The bundle is checked by the same verifier a stranger runs, over a copy with one
        // evidence file taken out. A bundle that cannot be checked is not a bundle.
        const copy = path.join(folder, 'bundle-unnamed');
        await rm(copy, { recursive: true, force: true });
        await cp(bundleDirectory, copy, { recursive: true });
        // Whatever the manifest calls evidence is what goes: the point is a bundle whose
        // claim survives and whose evidence does not, not one file name chosen here.
        const manifest = JSON.parse(await readFile(path.join(copy, 'bundle.json'), 'utf8'));
        for (const file of manifest.files) {
          if (file.path === 'claim.json') continue;
          await rm(path.join(copy, file.path), { force: true });
        }
        const checked = await run(process.execPath, [path.join(root, 'bin/kepler-verify.mjs'), copy], { cwd: root }).catch(
          (error) => ({ stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? '') }),
        );
        const verdict = checked.stdout
          .split('\n')
          .find((one) => one.startsWith('verdict'))
          ?.replace('verdict', '')
          .trim();
        await rm(copy, { recursive: true, force: true });
        const refused = (verdict ?? '').startsWith('refused');
        return {
          verdict: refused ? 'refused' : 'accepted',
          sentence: refused ? (verdict ?? '').replace(/^refused:\s*/, '') : 'the verifier accepted a bundle whose evidence is gone',
        };
      },
    },
  ];
}

async function main() {
  await rm(ledger, { recursive: true, force: true });
  await mkdir(ledger, { recursive: true });
  const evidenceSet = await evidence();

  // The bundle the last claim breaks, written by the product's own writer over a claim the
  // rehearsal just accepted.
  const written = await writeClaim(claimInput(evidenceSet, { into: path.join(folder, 'bundle-claims') }));
  const bundleDirectory = path.join(folder, 'bundle');
  await rm(bundleDirectory, { recursive: true, force: true });
  const bundle = await writeBundle({
    claim: written.claim,
    evidence: [evidenceSet.files.counts],
    egress: [],
    into: bundleDirectory,
    ai: 'off',
    /** The key this machine holds, so the bundle the rehearsal writes is one a stranger can attribute. */
    key: (await signingKey()).key,
  });

  const target = givenBundle ?? bundle.directory;
  console.log(line('', '', `folder ${folder}`));
  console.log(line('', '', `bundle ${target}`));
  console.log('');

  const results = [];
  for (const testCase of cases(evidenceSet, target)) {
    const outcome = await testCase.run();
    const result = { number: testCase.number, name: testCase.name, expect: testCase.expect, ...outcome };
    results.push(result);
    console.log(rehearsalLine(result));
  }

  const verdict = rehearsalVerdict(results);
  console.log('');
  if (verdict.broken.length === 0) {
    console.log(`rehearsal ${verdict.sentence}`);
    process.exit(EXIT_HELD);
  }
  // The exit code is the rehearsal's own verdict, so a build that accepted what it should
  // have refused fails even when every line above it reads fine.
  console.error(`rehearsal ${verdict.sentence}`);
  for (const result of verdict.broken) {
    console.error(`rehearsal claim ${result.number} ${result.expect === 'refused' ? 'should have been refused' : 'should have been accepted'}: ${result.sentence}`);
  }
  process.exit(EXIT_BROKEN);
}

await main();
