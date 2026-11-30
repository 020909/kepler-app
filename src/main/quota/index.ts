/**
 * The quota as this machine knows it.
 *
 * The arithmetic is in `src/shared/quota.ts`; this only hands it the sessions the attempt book
 * recorded. That is the whole source: a GPU attempt's own start and end are the only evidence this
 * build has of how long a card was held, and a session that has not ended still counts, because
 * Kaggle bills the open session and not the cell.
 *
 * A machine with no GPU run yet answers a budget with a declared estimate per run, and the sentence
 * that quotes it says which it is. That distinction is the point: an estimate dressed as a
 * measurement is how a person finds out at hour 29 that the number was invented.
 */
import { quotaWindow, sessionsOf, type QuotaWindow } from '../../shared/quota.ts';
import type { AttemptBook } from '../attempts/index.ts';

/** The budget as of now, from every GPU row the book holds. */
export function readQuota(book: AttemptBook, now: Date = new Date()): QuotaWindow {
  return quotaWindow(sessionsOf(book.gpuRecords()), now);
}
