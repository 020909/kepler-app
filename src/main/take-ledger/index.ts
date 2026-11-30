/**
 * The ledger over one dataset, read from the dataset's own metadata and the folder's judgements.
 *
 * Two records answer this question and neither of them can be skipped. The dataset's metadata says
 * how many takes it holds, what rate it declares and which channels carry frames; the folder's own
 * verdict ledger says which takes a person kept and why they rejected the rest. So the counts come
 * from one and the judgements from the other, and a take nobody judged is reported as unjudged
 * rather than counted as kept.
 *
 * The read is the take table's read, budgeted and bounded, because a ledger is a summary of the
 * same rows the table shows and a summary that read more than the table would be a different
 * answer rather than a shorter one.
 */
import { readDatasetIndex } from '../lerobot/index.ts';
import { readTakeTable } from '../takes/index.ts';
import {
  cadenceOf,
  countsOf,
  ledgerAbsence,
  ledgerLine,
  reasonLine,
  reasonsOf,
  type CadenceReading,
  type LedgerReason,
  type LedgerTake,
  type TakeLedgerCounts,
} from '../../shared/take-ledger.ts';

export interface TakeLedgerView {
  readonly root: string;
  readonly counts: TakeLedgerCounts;
  /** `50 takes · 41 kept · 9 rejected · 2 stalls`. */
  readonly line: string;
  readonly reasons: readonly LedgerReason[];
  readonly reasonLine: string;
  readonly cadence: readonly CadenceReading[];
  /** One entry per take read, which is what the wall's ledger column prints from. */
  readonly takes: readonly LedgerTake[];
  /** How many takes were read and how many the dataset holds, so a partial read says so. */
  readonly read: number;
  readonly total: number;
  /** Why there is no ledger, in the sentence a person reads. Null when the read succeeded. */
  readonly absence: string | null;
}

export interface TakeLedgerOptions {
  readonly root: string;
  /** The judgement in force per episode, from the folder's own ledger. */
  readonly verdicts?: ReadonlyMap<number, { readonly value: string; readonly reason: string | null }>;
  readonly limit?: number;
  readonly budgetMs?: number;
}

const EMPTY: TakeLedgerCounts = { started: 0, kept: 0, rejected: 0, unjudged: 0, stalls: 0 };

/** The ledger for one dataset, or the sentence saying why there is none. */
export async function readTakeLedger(options: TakeLedgerOptions): Promise<TakeLedgerView> {
  const root = options.root.trim();
  if (root === '') {
    return {
      root: '',
      counts: EMPTY,
      line: ledgerLine(EMPTY),
      reasons: [],
      reasonLine: reasonLine([]),
      cadence: [],
      takes: [],
      read: 0,
      total: 0,
      absence: 'no dataset is open, so there is no ledger to count',
    };
  }

  const verdicts = options.verdicts;
  const index = await readDatasetIndex(root).catch(() => null);

  /**
   * A recorded session's own rows, folded in underneath a person's judgement.
   *
   * The recorder knows which takes it kept, which the operator threw away and which a crash cut
   * short, and it wrote them into the dataset's metadata. Reading those here is what makes a
   * recorded corpus count the same way an imported one does: `4 takes · 1 kept · 3 rejected`, with
   * the reasons named rather than the three failures silently absent from the count. A person's
   * verdict, when there is one, still wins — the recorder made a fact, not a judgement.
   */
  const recorded = new Map<number, { readonly value: string; readonly reason: string | null }>();
  for (const take of index?.info.recorded?.takes ?? []) {
    if (take.status === 'kept') recorded.set(take.index, { value: 'pass', reason: null });
    else if (take.status === 'discarded') recorded.set(take.index, { value: 'fail', reason: take.reason ?? 'operator-discarded' });
    else if (take.status === 'incomplete') recorded.set(take.index, { value: 'fail', reason: 'cut-short' });
  }

  /** What a take's verdict is: a person's if there is one, else what the recorder wrote, else none. */
  const joined = new Map<number, { readonly value: string; readonly reason: string | null }>();
  for (const [episode, verdict] of recorded) joined.set(episode, verdict);
  for (const [episode, verdict] of verdicts ?? []) joined.set(episode, verdict);

  const table = await readTakeTable(root, {
    ...(options.limit === undefined ? {} : { limit: options.limit }),
    ...(options.budgetMs === undefined ? {} : { budgetMs: options.budgetMs }),
    ...(joined.size === 0 ? {} : { verdicts: new Map([...joined].map(([episode, verdict]) => [episode, verdict.value])) }),
  });

  const takes: LedgerTake[] = table.rows.map((row) => ({
    take: row.take_id,
    verdict: joined.get(row.take_id)?.value ?? row.verdict,
    reason: joined.get(row.take_id)?.reason ?? null,
    stalled: row.stalled,
  }));
  const counts = countsOf(takes);
  const reasons = reasonsOf(takes);

  const cadence =
    index === null ? [] : cadenceOf(table.rows, index.info.videoKeys, index.info.fps);

  return {
    root,
    counts,
    line: ledgerLine(counts),
    reasons,
    reasonLine: reasonLine(reasons),
    cadence,
    takes,
    read: table.read,
    total: table.total,
    absence: ledgerAbsence(table.absence, counts),
  };
}
