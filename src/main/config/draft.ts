/**
 * A change composed from a file on disk, and priced.
 *
 * Two things the resolver could already do and no surface could ask for, because the only way in was
 * a hash in a URL: a person could not open their own config and compose a change against it, and a
 * change that had been composed could not be priced without the surface assembling the bill's question
 * itself. Both live here, both take a path a person chose, and both refuse by name — a way in that
 * fails silently is worse than no way in, because it looks like the product has one.
 */
import { open, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { composeChange, type ChangeRefusal } from './change.ts';
import { computeBill } from '../bill/index.ts';
import type { Bill } from '../../shared/bill.ts';
import type { ComposedChange, ComposedChangeRequest } from '../../shared/change.ts';

export interface ChangeDraft {
  /** The file, resolved, so a surface prints the path the resolver will read. */
  readonly file: string;
  readonly bytes: number;
  readonly text: string;
  /** Lines, for the sentence a surface prints beside the draft. */
  readonly lines: number;
}

/**
 * The text of a config file a person picked.
 *
 * A file this build cannot read is refused with the reason and the path rather than an empty string,
 * because an empty draft composes into a change that looks like deleting everything.
 */
export async function readChangeDraft(file: string): Promise<ChangeDraft> {
  if (typeof file !== 'string' || file.trim() === '') {
    throw new Error('a change needs a file: nothing was named, so nothing was read');
  }
  const resolved = path.resolve(file);
  const stats = await stat(resolved).catch(() => null);
  if (stats === null) throw new Error(`there is no file at ${resolved}, so there is no config to change`);
  if (!stats.isFile()) throw new Error(`${resolved} is not a file, so there is no config to change`);

  const head = Buffer.alloc(Math.min(8192, stats.size));
  const handle = await open(resolved, 'r').catch(() => null);
  try {
    if (handle !== null) await handle.read(head, 0, head.length, 0);
  } finally {
    await handle?.close();
  }
  if (head.includes(0)) {
    throw new Error(`${resolved} holds binary data, and a change is composed against a config's text`);
  }

  const text = await readFile(resolved, 'utf8');
  return { file: resolved, bytes: stats.size, text, lines: text === '' ? 0 : text.split('\n').length };
}

export interface ChangePriceRequest {
  /** The change to price: a file, the text it would leave, and who wrote it. */
  readonly change: ComposedChangeRequest;
  /** The lab folder whose finished attempts are the history. */
  readonly root: string;
  /** The effect the change is meant to find, in success-rate points. Required: a bill prices an effect. */
  readonly effectPoints: number;
  readonly baselineRate?: number | null;
  /** Episodes in the dataset, when the caller knows: absent prices as unknown rather than as zero. */
  readonly datasetEpisodes?: number | null;
  /** Seconds one rollout takes, when the caller knows. */
  readonly rolloutSeconds?: number | null;
}

export interface ChangePrice {
  readonly change: ComposedChange;
  readonly bill: Bill;
}

/**
 * Compose, then price.
 *
 * The vocabulary question is read from band three rather than from the caller: a change that alters
 * the dataset's vocabulary forces a rerecord whatever the surface believes, and a bill computed from a
 * claim instead of from the composed change would be a bill for a different change.
 */
export async function priceChange(request: ChangePriceRequest): Promise<ChangePrice> {
  const composed = await composeChange(request.change).catch((error: unknown) => {
    /** A refused edit is a refusal with its sentence, never a band with a verdict beside it. */
    throw error as ChangeRefusal;
  });
  const bill = await computeBill({
    root: request.root,
    question: {
      datasetEpisodes: request.datasetEpisodes ?? null,
      rolloutSeconds: request.rolloutSeconds ?? null,
      changesVocabulary: composed.vocabulary.length > 0,
      effectPoints: request.effectPoints,
      baselineRate: request.baselineRate ?? null,
    },
  });
  return { change: composed, bill };
}
