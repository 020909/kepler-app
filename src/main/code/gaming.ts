/**
 * The refusals that stop a proposal from winning by changing the measurement.
 *
 * These are not style checks. A patch that edits the success predicate, deletes episodes from the
 * test set, or is applied to a file that changed since review is refused before a comparison is read,
 * because otherwise the number would be measuring the patch's own question.
 */
export interface ProposalRefusal {
  readonly code: 'PREDICATE_CHANGED' | 'TEST_LEAK' | 'STALE_PROPOSAL' | 'NEW_BLOCKING_LIE';
  readonly sentence: string;
}

export function predicateRefusal(changed: boolean): ProposalRefusal | null {
  return changed ? { code: 'PREDICATE_CHANGED', sentence: 'this patch changes the success predicate, so a comparison against it is not the same question' } : null;
}

export function leakageRefusal(overlap: readonly number[]): ProposalRefusal | null {
  return overlap.length === 0 ? null : { code: 'TEST_LEAK', sentence: `the patch would train on ${overlap.length} episode(s) in the test split: ${overlap.slice(0, 5).join(', ')}` };
}

export function staleRefusal(changedOnDisk: boolean): ProposalRefusal | null {
  return changedOnDisk ? { code: 'STALE_PROPOSAL', sentence: 'the file changed on disk after this proposal was reviewed; re-read it before accepting' } : null;
}

export function blockingLieRefusal(codes: readonly string[]): ProposalRefusal | null {
  return codes.length === 0 ? null : { code: 'NEW_BLOCKING_LIE', sentence: `this patch introduces ${codes.join(', ')}, which the pre-run gate would refuse` };
}
