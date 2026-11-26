/**
 * The divergence report (spec 2.14): two episodes held as one, aligned on event, with the ledger of
 * where they parted.
 *
 * The alignment and the band are `src/shared/events.ts`'s, unchanged, so the ledger a person reads in
 * the window is the one a test computes over synthetic frames.
 */
import {
  alignEvents,
  ledgerOf,
  ledgerSentence,
  segmentPair,
  type ArtefactPairRequest,
  type DivergenceReport,
} from '../../shared/events.ts';
import { readArtefactPair } from './index.ts';

export async function readDivergence(request: ArtefactPairRequest): Promise<DivergenceReport> {
  const pair = await readArtefactPair({ root: request.root, episodes: request.episodes });
  if (pair.refusal !== null) {
    return {
      left: pair.left.label,
      right: pair.right.label,
      leftEvents: [],
      rightEvents: [],
      pairs: [],
      leftOnly: 0,
      rightOnly: 0,
      meanSkew: 0,
      rows: [],
      sentence: pair.refusal,
      refusal: pair.refusal,
    };
  }
  const events = segmentPair(pair.left, pair.right);
  const alignment = alignEvents(events.left, events.right);
  const rows = ledgerOf(alignment, pair.left, pair.right);
  return {
    left: pair.left.label,
    right: pair.right.label,
    leftEvents: events.left,
    rightEvents: events.right,
    pairs: alignment.pairs,
    leftOnly: alignment.leftOnly.length,
    rightOnly: alignment.rightOnly.length,
    meanSkew: alignment.meanSkew,
    rows,
    sentence: ledgerSentence(rows, alignment),
    refusal: null,
  };
}
