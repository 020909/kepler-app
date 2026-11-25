/**
 * The bill, priced from the project's own history.
 *
 * The arithmetic is in `src/shared/bill.ts` and is pure, so it can be read and tested without
 * a database. This reads the attempts out of a folder with the fossil reader the brief already
 * uses, and hands them over in the shape the arithmetic wants. Nothing here estimates a
 * duration the record does not carry: a `train_config.json` has no wall clock in it, and the
 * bill says so instead of printing zero hours.
 */
import type { AttemptTiming, Bill, BillKey, BillQuestion } from '../../shared/bill.ts';
import { billFor } from '../../shared/bill.ts';
import { ingestFossils } from '../fossil/index.ts';

export interface BillRequest {
  /** The lab folder the history is read from. */
  readonly root: string;
  /** The key to price. Defaults to the most frequent key in the history. */
  readonly key?: BillKey;
  readonly question: BillQuestion;
}

/**
 * The target a policy attempt belongs to: the class its config names, falling back to the
 * config's own name. Two attempts with different targets are different experiments even when
 * they share a dataset, which is why the key is a composite rather than a folder.
 */
function keyOf(config: { datasetRepo: string | null } | null, policyType: string | null, file: string): BillKey {
  const base = file.split('/').slice(-2, -1)[0] ?? file;
  return { target: policyType ?? base, datasetRepo: config?.datasetRepo ?? null };
}

export async function readAttempts(root: string): Promise<AttemptTiming[]> {
  const ingest = await ingestFossils({ root });
  const attempts: AttemptTiming[] = [];

  for (const attempt of ingest.attempts) {
    const key = keyOf(attempt.config, attempt.config?.policyType ?? null, attempt.file);
    attempts.push({
      key,
      /** A training directory states no duration, and this keeps it absent rather than zero. */
      wallSeconds: null,
      devices: 1,
      rollouts: 0,
      robotSeconds: 0,
      completed: attempt.kind === 'train' || attempt.kind === 'eval',
    });
  }

  for (const evaluation of ingest.evaluations) {
    const attempt = ingest.attempts.find((candidate) => candidate.id === evaluation.attemptId) ?? null;
    const key = keyOf(attempt?.config ?? null, attempt?.config?.policyType ?? null, evaluation.file);
    attempts.push({
      key,
      wallSeconds: null,
      devices: 1,
      rollouts: evaluation.rollouts,
      /** The evaluation's own seconds: this is the rig's time, measured by the run itself. */
      robotSeconds: evaluation.evalSeconds ?? 0,
      completed: true,
    });
  }

  return attempts;
}

/** The key the history is mostly about, so a panel with no selection still prices something true. */
export function dominantKey(attempts: readonly AttemptTiming[]): BillKey | null {
  const counts = new Map<string, { key: BillKey; count: number }>();
  for (const attempt of attempts) {
    const id = `${attempt.key.target}\u0000${attempt.key.datasetRepo ?? ''}`;
    const found = counts.get(id);
    if (found) found.count += 1;
    else counts.set(id, { key: attempt.key, count: 1 });
  }
  let best: { key: BillKey; count: number } | null = null;
  for (const entry of counts.values()) {
    if (best === null || entry.count > best.count) best = entry;
  }
  return best?.key ?? null;
}

export async function computeBill(request: BillRequest): Promise<Bill> {
  if (typeof request?.root !== 'string' || request.root.trim() === '') {
    throw new Error('Kepler needs a folder to price from');
  }
  if (typeof request.question?.effectPoints !== 'number' || !(request.question.effectPoints > 0)) {
    throw new Error('a bill prices an effect: say how many success-rate points the change is meant to find');
  }
  const attempts = await readAttempts(request.root);
  const key = request.key ?? dominantKey(attempts);
  if (key === null) {
    return billFor([], { target: 'unknown', datasetRepo: null }, request.question);
  }
  return billFor(attempts, key, request.question);
}
