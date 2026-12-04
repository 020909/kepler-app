/**
 * The pairing audit.
 *
 * The seed range is the only record of which initial conditions a number was
 * measured over, so the audit intersects the two ranges, measures both arms on the
 * intersection alone, and runs McNemar's exact test on the pairs that disagree.
 * When the intersection is empty there is no comparison, and it says so rather
 * than comparing two disjoint samples.
 */
import Database from 'better-sqlite3';
import type { PairingCaveat, PairingOutcome, PairingRefusal, PairingReport } from '../../shared/pairing.ts';
import type { ClusterAnswer, ClusterCount, ClusterDeclaration } from '../../shared/cluster.ts';
import { clusterWilson, mcnemar, tango } from '../stats/index.ts';

interface ArmRow {
  readonly id: number;
  readonly attempt_id: number;
  readonly file: string;
  readonly dataset_repo: string | null;
  readonly dataset_revision: string | null;
}

interface RolloutRow {
  readonly seed: number;
  readonly success: number;
}

function loadArm(db: Database.Database, id: number): ArmRow {
  const row = db
    .prepare(
      `SELECT e.id, e.attempt_id, e.file, a.dataset_repo, a.dataset_revision
         FROM evaluation e JOIN attempt a ON a.id = e.attempt_id
        WHERE e.id = ?`,
    )
    .get(id) as ArmRow | undefined;
  if (!row) {
    throw new Error(`Kepler has no evaluation ${id} in this index`);
  }
  return row;
}

function loadRollouts(db: Database.Database, id: number): Map<number, boolean> {
  const rows = db
    .prepare('SELECT seed, success FROM rollout WHERE evaluation_id = ? ORDER BY seed')
    .all(id) as RolloutRow[];
  const byseed = new Map<number, boolean>();
  for (const row of rows) {
    if (row.seed < 0) continue;
    byseed.set(row.seed, row.success === 1);
  }
  return byseed;
}

export interface PairOptions {
  readonly indexFile: string;
  readonly candidateId: number;
  readonly baselineId: number;
  readonly confidence?: number;
  /** The clusters over the shared seeds, when the caller knows how the episodes were nested. */
  readonly clusters?: ClusterDeclaration;
}

/**
 * The candidate's cluster-robust interval over the shared seeds the clusters name.
 *
 * The counts are read off the rollouts rather than declared, and the groups have to cover the
 * shared seeds exactly: a cluster interval over 37 of the 40 seeds the comparison was measured
 * on would be an interval for a different number, printed beside this one.
 */
async function clusterOver(
  declaration: ClusterDeclaration,
  shared: readonly number[],
  candidate: Map<number, boolean>,
): Promise<ClusterAnswer> {
  const sharedSet = new Set(shared);
  const seen = new Map<number, string>();
  const counts: ClusterCount[] = [];
  for (const group of declaration.groups) {
    let successes = 0;
    let trials = 0;
    for (const seed of group.seeds) {
      if (!sharedSet.has(seed)) continue;
      const already = seen.get(seed);
      if (already !== undefined) {
        throw new Error(
          `the seed ${String(seed)} is named by two clusters, ${JSON.stringify(already)} and ${JSON.stringify(group.label)}: a seed counted in two places is a trial counted twice`,
        );
      }
      seen.set(seed, group.label);
      trials += 1;
      if (candidate.get(seed) === true) successes += 1;
    }
    if (trials > 0) counts.push({ label: group.label, successes, trials });
  }
  const missing = shared.filter((seed) => !seen.has(seed));
  if (missing.length > 0) {
    throw new Error(
      `the clusters name ${String(shared.length - missing.length)} of the ${String(shared.length)} shared seeds, so the cluster interval would be over a different number than the comparison`,
    );
  }
  return clusterWilson({
    unit: declaration.unit,
    nesting: declaration.nesting,
    clusters: counts,
  });
}

export async function pairEvaluations(options: PairOptions): Promise<PairingReport> {
  const confidence = options.confidence ?? 0.95;
  const refusals: PairingRefusal[] = [];
  const caveats: PairingCaveat[] = [];

  const db = new Database(options.indexFile, { readonly: true });
  let candidateRollouts: Map<number, boolean>;
  let baselineRollouts: Map<number, boolean>;
  let candidate: ArmRow;
  let baseline: ArmRow;
  try {
    candidate = loadArm(db, options.candidateId);
    baseline = loadArm(db, options.baselineId);
    candidateRollouts = loadRollouts(db, options.candidateId);
    baselineRollouts = loadRollouts(db, options.baselineId);
  } finally {
    db.close();
  }

  const shared = [...candidateRollouts.keys()]
    .filter((seed) => baselineRollouts.has(seed))
    .sort((a, b) => a - b);

  /**
   * The task guard. A changed task set means the two arms were not scored on the
   * same question, and no interval repairs that. When neither file states the
   * dataset, the audit runs and says the task set is unknown rather than pretending
   * it matched; the claim writer is where an unknown sample becomes a refusal.
   */
  const candidateKnown = candidate.dataset_repo !== null && candidate.dataset_revision !== null;
  const baselineKnown = baseline.dataset_repo !== null && baseline.dataset_revision !== null;
  if (candidateKnown && baselineKnown) {
    if (
      candidate.dataset_repo !== baseline.dataset_repo ||
      candidate.dataset_revision !== baseline.dataset_revision
    ) {
      refusals.push({
        code: 'task-set-changed',
        message: `the candidate was scored on ${candidate.dataset_repo} at ${candidate.dataset_revision}, and the baseline on ${baseline.dataset_repo} at ${baseline.dataset_revision}, so they are not answers to the same question`,
      });
    }
  } else {
    caveats.push({
      code: 'task-set-unknown',
      message: 'neither evaluation records the dataset it was scored on, so the task set is unknown rather than checked',
    });
  }

  if (candidateRollouts.size === 0 || baselineRollouts.size === 0) {
    refusals.push({
      code: 'no-rollouts',
      message: 'one of the two evaluations has no rollouts in the index, so nothing can be paired',
    });
  } else if (shared.length === 0) {
    refusals.push({
      code: 'no-shared-seeds',
      message: 'the two evaluations share no seeds, so they cannot be paired: an unpaired comparison doubles the robot hours for one answer',
    });
  }

  const bothPass = shared.filter((seed) => candidateRollouts.get(seed) === true && baselineRollouts.get(seed) === true).length;
  const bothFail = shared.filter((seed) => candidateRollouts.get(seed) === false && baselineRollouts.get(seed) === false).length;
  const candidateOnly = shared.filter((seed) => candidateRollouts.get(seed) === true && baselineRollouts.get(seed) === false).length;
  const baselineOnly = shared.filter((seed) => candidateRollouts.get(seed) === false && baselineRollouts.get(seed) === true).length;

  const counts = {
    candidateSeeds: candidateRollouts.size,
    baselineSeeds: baselineRollouts.size,
    shared: shared.length,
    bothPass,
    bothFail,
    candidateOnly,
    baselineOnly,
  };

  if (shared.length > 0 && (shared.length < candidateRollouts.size || shared.length < baselineRollouts.size)) {
    caveats.push({
      code: 'uneven-coverage',
      message: `${shared.length} seeds are shared out of ${candidateRollouts.size} and ${baselineRollouts.size}, so the comparison is measured on the intersection and not on either whole run`,
    });
  }

  if (refusals.length > 0 || shared.length === 0) {
    return {
      candidateId: options.candidateId,
      baselineId: options.baselineId,
      sharedSeeds: shared,
      counts,
      rates: {
        candidate: 0,
        baseline: 0,
        difference: 0,
        low: 0,
        high: 0,
        confidence,
        method: 'tango-paired-score',
      },
      mcnemar: null,
      outcome: null,
      refusals,
      caveats,
    };
  }

  const candidateSuccesses = bothPass + candidateOnly;
  const baselineSuccesses = bothPass + baselineOnly;
  /**
   * The two arms ran on the same seeds, so the difference is a paired one (K31, outside review O6):
   * Tango's score interval uses the discordant pairs, where Newcombe's hybrid interval, used here
   * before K31, treated the arms as two independent samples.
   */
  const difference = await tango({ aOnly: baselineOnly, bOnly: candidateOnly, pairs: shared.length, confidence });
  const test = await mcnemar(candidateOnly, baselineOnly);
  const clustered = options.clusters === undefined ? null : await clusterOver(options.clusters, shared, candidateRollouts);

  const outcome: PairingOutcome =
    difference.low > 0 ? 'candidate-better' : difference.high < 0 ? 'baseline-better' : 'indistinguishable';

  return {
    candidateId: options.candidateId,
    baselineId: options.baselineId,
    sharedSeeds: shared,
    counts,
    rates: {
      candidate: candidateSuccesses / shared.length,
      baseline: baselineSuccesses / shared.length,
      difference: difference.difference,
      low: difference.low,
      high: difference.high,
      confidence: difference.confidence,
      method: difference.method,
    },
    mcnemar: { p: test.p, method: test.method },
    correction: null,
    clustered,
    outcome,
    refusals,
    caveats,
  };
}
