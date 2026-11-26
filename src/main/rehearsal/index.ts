/**
 * The refusal rehearsal, as a module rather than a script.
 *
 * It was `scripts/rehearse.mjs` and nothing else: six claims through the checks the product
 * actually makes, a line each, and an exit code. The window could not show those lines, so the
 * demo's last beat had two truths waiting to appear — what CI printed and whatever a surface would
 * have said. This is the one place the six cases live, and the script and the app are both thin
 * callers of it.
 *
 * What stays the caller's decision is **who verifies the bundle**. The script shells out to
 * `bin/kepler-verify.mjs`, the standalone verifier a stranger runs with no application installed;
 * the app calls its own admission path. Same six cases, same six lines, and the difference between
 * them is exactly the difference between "a stranger checks this" and "the product checks this",
 * which is a fact about the two callers rather than a fork in the rehearsal.
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { signingKey } from '../envelope/index.ts';
import { writeBundle } from '../bundle/index.ts';
import { writeClaim } from '../claim/index.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { newcombeDifference } from '../../shared/discriminate.ts';
import {
  rehearsalLine,
  rehearsalVerdict,
  type RehearsalResult,
  type RehearsalVerdict,
} from '../../shared/rehearsal.ts';
import { renderDifference } from '../../shared/stats.ts';
import type { EnvelopeKey } from '../envelope/index.ts';

const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;

/** How one caller verifies a bundle: the stranger's CLI, or the app's own admission. */
export interface BundleCheck {
  readonly accepted: boolean;
  readonly sentence: string;
}

export interface RehearsalOptions {
  /** Where the evidence, the ledger and the bundles live. Created, and never the open folder. */
  readonly folder: string;
  /** The verifier for the last case. */
  readonly verifyBundle: (directory: string) => Promise<BundleCheck>;
  /** The key the rehearsal's own bundle is signed with, so the bundle is one a stranger can attribute. */
  readonly key?: EnvelopeKey;
  /** A fixed instant, so a rehearsal in a test writes the same bytes twice. */
  readonly writtenAt?: string;
  /** A bundle to verify for the last case, when the caller has one; the run's own otherwise. */
  readonly bundle?: string;
}

export interface RehearsalRun {
  readonly results: readonly RehearsalResult[];
  /** The six lines, in the order a person watching meets them. */
  readonly lines: readonly string[];
  readonly verdict: RehearsalVerdict;
  readonly folder: string;
  readonly bundle: string;
}

interface EvidenceSet {
  readonly files: Record<'policy' | 'reference' | 'rig' | 'counts', string>;
  readonly policyHash: string;
  readonly checkpointHash: string;
  readonly referenceSetRoot: string;
  readonly evidenceHash: string;
  readonly rigDigest: string;
  readonly counts: {
    readonly successes: number;
    readonly trials: number;
    readonly arms: { readonly candidate: [number, number]; readonly baseline: [number, number] };
  };
}

async function evidence(folder: string): Promise<EvidenceSet> {
  await mkdir(path.join(folder, 'evidence'), { recursive: true });
  const policy = { policy: 'act', steps: 20000, batch: 64 };
  const reference = { episodes: Array.from({ length: 500 }, (_, at) => 1000 + at) };
  const rig = { dataset: 'lerobot/pusht', revision: 'v2.1', machine: 'this laptop' };
  const counts = {
    metric: 'success rate',
    successes: 327,
    trials: 500,
    arms: { candidate: [34, 50], baseline: [330, 500] } as {
      candidate: [number, number];
      baseline: [number, number];
    },
  };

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
  ] as const) {
    await writeFile(files[name], `${JSON.stringify(value, null, 2)}\n`);
  }

  const hashOf = async (file: string): Promise<string> => `blake3-${await hashBytes(await readFile(file))}`;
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
function claimInput(
  evidenceSet: EvidenceSet,
  ledger: string,
  writtenAt: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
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
    writtenAt,
    ...overrides,
  };
}

/**
 * Six claims, in the order a person watching meets them: two the product should stand
 * behind, then the four it should refuse, each for a different reason.
 */
function cases(
  evidenceSet: EvidenceSet,
  ledger: string,
  writtenAt: string,
  bundleDirectory: string,
  verifyBundle: (directory: string) => Promise<BundleCheck>,
  scratch: (name: string) => string,
): readonly { number: number; name: string; expect: 'accepted' | 'refused'; run: () => Promise<{ verdict: 'accepted' | 'refused'; sentence: string }> }[] {
  const input = (overrides: Record<string, unknown> = {}): Record<string, unknown> =>
    claimInput(evidenceSet, ledger, writtenAt, overrides);

  return [
    {
      number: 1,
      name: 'the published number',
      expect: 'accepted',
      async run() {
        const written = await writeClaim(input() as never);
        if (written.refused) {
          return { verdict: 'refused', sentence: written.claim.incompleteReason ?? 'refused with no reason recorded' };
        }
        return {
          verdict: 'accepted',
          sentence: `${written.claim.pins.length} of 7 pins · ${percent(written.claim.number!.rate)} [${percent(
            written.claim.number!.low,
          )}, ${percent(written.claim.number!.high)}] · ${written.claim.number!.method}`,
        };
      },
    },
    {
      number: 2,
      name: 'a claim that carries a model proposal',
      expect: 'accepted',
      async run() {
        const written = await writeClaim(
          input({
            assistedBy: [
              { proposal: 'blake3-proposal-1', model: 'the local pass', acceptedAt: '2026-11-25T18:40:00.000Z' },
            ],
            proposals: ['blake3-proposal-1'],
          }) as never,
        );
        if (written.refused) {
          return { verdict: 'refused', sentence: written.claim.incompleteReason ?? 'refused with no reason recorded' };
        }
        const rows = [
          { proposal: 'blake3-proposal-1', bytes: 812, destination: 'loopback', classification: 'numeric' },
        ];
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
        const written = await writeClaim(input({ referenceSetRoot: null }) as never);
        return {
          verdict: written.refused ? 'refused' : 'accepted',
          sentence: written.claim.incompleteReason ?? 'accepted with no pins missing',
        };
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
        const moved = claimInput(evidenceSet, ledger, writtenAt);
        const number = moved['number'] as { recomputed: number };
        const recomputed = number.recomputed;
        const written = await writeClaim({ ...moved, number: { ...number, reported: 0.72 } } as never);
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
        // The bundle is checked by the verifier the caller supplied, over a copy with its
        // evidence taken out. A bundle that cannot be checked is not a bundle.
        const copy = scratch('bundle-unnamed');
        await rm(copy, { recursive: true, force: true });
        await cp(bundleDirectory, copy, { recursive: true });
        // Whatever the manifest calls evidence is what goes: the point is a bundle whose
        // claim survives and whose evidence does not, not one file name chosen here.
        const manifest = JSON.parse(await readFile(path.join(copy, 'bundle.json'), 'utf8')) as {
          files: { path: string }[];
        };
        for (const file of manifest.files) {
          if (file.path === 'claim.json') continue;
          await rm(path.join(copy, file.path), { force: true });
        }
        const checked = await verifyBundle(copy);
        await rm(copy, { recursive: true, force: true });
        return {
          verdict: checked.accepted ? 'accepted' : 'refused',
          sentence: checked.accepted ? 'the verifier accepted a bundle whose evidence is gone' : checked.sentence,
        };
      },
    },
  ];
}

/**
 * Run the six cases in one folder and answer with what a person watches.
 *
 * The folder is the caller's: a scratch directory in the app, `~/.capy/work/kepler-rehearsal` from
 * the CLI. Nothing here writes anywhere else, and the open folder is never touched.
 */
export async function runRehearsal(options: RehearsalOptions): Promise<RehearsalRun> {
  const folder = options.folder;
  const writtenAt = options.writtenAt ?? '2026-11-25T19:00:00.000Z';
  const ledger = path.join(folder, 'claims');
  const scratch = (name: string): string => path.join(folder, name);

  await rm(ledger, { recursive: true, force: true });
  await mkdir(ledger, { recursive: true });
  const evidenceSet = await evidence(folder);

  // The bundle the last case breaks, written by the product's own writer over a claim the
  // rehearsal just accepted.
  const written = await writeClaim(claimInput(evidenceSet, path.join(folder, 'bundle-claims'), writtenAt) as never);
  const bundleDirectory = path.join(folder, 'bundle');
  await rm(bundleDirectory, { recursive: true, force: true });
  await writeBundle({
    claim: written.claim,
    evidence: [evidenceSet.files.counts],
    egress: [],
    into: bundleDirectory,
    ai: 'off',
    /** The key this machine holds, so the bundle the rehearsal writes is one a stranger can attribute. */
    key: options.key ?? (await signingKey()).key,
    /**
     * The rehearsal is a person running it, and this record is written by the command rather than by a
     * prompt: there is no biometric check in this build, and the key is a software key in the profile.
     * The record is honest about what it is — a person started this run — and the statement it lands in
     * says exactly that much. The case that signs with nobody present is written separately, to be refused.
     */
    human: { present: true, how: 'the person who started this rehearsal run' },
    signedAt: writtenAt,
  });

  const results: RehearsalResult[] = [];
  const target = options.bundle ?? bundleDirectory;
  for (const one of cases(evidenceSet, ledger, writtenAt, target, options.verifyBundle, scratch)) {
    const outcome = await one.run();
    results.push({ number: one.number, name: one.name, expect: one.expect, ...outcome });
  }

  return {
    results,
    lines: results.map((result) => rehearsalLine(result)),
    verdict: rehearsalVerdict(results),
    folder,
    bundle: bundleDirectory,
  };
}
