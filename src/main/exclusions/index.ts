/**
 * The exclusion ledger: the only writes this product makes to a dataset, and they are rows.
 *
 * A repair appends one line to `.kepler/exclusions.jsonl` and never touches the dataset's
 * own files. The set a claim is measured over is then the pin minus the rows in force, so
 * the ledger and the pin together reconstruct the view, and a restore is another line rather
 * than a deletion. Nothing here overwrites anything, and `write: false` computes the row
 * without appending it, which is what a preview is.
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { canonicalJson } from '../claim/index.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { pinFileFor } from '../pinning/index.ts';
import { readReferenceSet } from '../pinning/index.ts';
import { viewOfSet } from '../../shared/exclusion.ts';
import type {
  ExcludedEpisode,
  ExclusionKind,
  ExclusionReason,
  ExclusionRow,
  ReferenceView,
} from '../../shared/exclusion.ts';
import type { ReferenceSet } from '../../shared/pinning.ts';

export const EXCLUSION_LEDGER = path.join('.kepler', 'exclusions.jsonl');

export function exclusionLedgerPath(datasetRoot: string): string {
  return path.join(datasetRoot, EXCLUSION_LEDGER);
}

/** Every row, oldest first. A missing ledger is an empty one: no exclusions yet is a state. */
export async function readExclusions(datasetRoot: string): Promise<ExclusionRow[]> {
  const text = await readFile(exclusionLedgerPath(datasetRoot), 'utf8').catch(() => '');
  const rows: ExclusionRow[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    rows.push(JSON.parse(line) as ExclusionRow);
  }
  return rows;
}

export interface ReadViewOptions {
  readonly datasetRoot: string;
  readonly setRoot: string;
}

/** The pinned set and the view it now describes, or null when the set was never pinned. */
export async function readView(options: ReadViewOptions): Promise<{ pinned: ReferenceSet; view: ReferenceView } | null> {
  const pinned = await readReferenceSet(pinFileFor(options.datasetRoot, options.setRoot)).catch(() => null);
  if (pinned === null) return null;
  const rows = await readExclusions(options.datasetRoot);
  return { pinned, view: viewOfSet(pinned, rows) };
}

export interface ExclusionRecordOptions {
  readonly datasetRoot: string;
  readonly setRoot: string;
  readonly episode: number;
  readonly kind: ExclusionKind;
  readonly reason: ExclusionReason;
  readonly actor: string;
  /** Set on a restore: the row being put back in force. */
  readonly reverses?: string | null;
  /** Defaults to now; a caller passes one to keep a ledger row reproducible. */
  readonly at?: string;
  /** False computes the row and appends nothing. A dry run that wrote the row would make the real call a duplicate. */
  readonly write?: boolean;
}

export interface ExclusionRecord {
  readonly row: ExclusionRow;
  readonly path: string;
  readonly view: ReferenceView;
}

/**
 * One row, with the view it produces. The row's id is the hash of its content, so the same
 * repair recorded twice is the same row and a reader can tell a repeat from a second opinion.
 */
export async function recordExclusion(options: ExclusionRecordOptions): Promise<ExclusionRecord> {
  const content = {
    version: 1 as const,
    setRoot: options.setRoot,
    episode: options.episode,
    kind: options.kind,
    reason: options.reason,
    actor: options.actor,
    at: options.at ?? new Date().toISOString(),
    reverses: options.reverses ?? null,
  };
  const row: ExclusionRow = {
    ...content,
    id: await hashBytes(new TextEncoder().encode(canonicalJson(content))),
  };

  const read = await readView({ datasetRoot: options.datasetRoot, setRoot: options.setRoot });
  if (read === null) throw new Error(`no reference set is pinned at ${options.setRoot}`);
  const rows = await readExclusions(options.datasetRoot);
  const view = viewOfSet(read.pinned, [...rows, row]);

  const ledger = exclusionLedgerPath(options.datasetRoot);
  if (options.write === false) return { row, path: ledger, view };
  await mkdir(path.dirname(ledger), { recursive: true });
  await appendFile(ledger, `${canonicalJson(row)}\n`);
  return { row, path: ledger, view };
}

/** The episode that a restore would put back, so a caller does not have to fold the rows itself. */
export function excludedEpisode(view: ReferenceView, episode: number): ExcludedEpisode | null {
  return view.excluded.find((entry) => entry.episode === episode) ?? null;
}
