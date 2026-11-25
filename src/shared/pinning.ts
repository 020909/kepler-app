/**
 * A reference set: the episodes a number was measured over, pinned.
 *
 * A result that does not name its reference set is a number about an afternoon, not
 * a result. Pinning is the act of writing down which episodes, in which order, at
 * which dataset revision — and hashing the list, so a later reader can tell whether
 * the sample they have is the sample the number came from.
 */

export interface ReferenceEntry {
  readonly episode: number;
  /** The hash of this episode's own slice. */
  readonly hash: string;
}

export interface ReferenceSet {
  readonly version: 1;
  /**
   * The merkle root over the ordered entries, with the dataset identity in the
   * header. Reordering the same episodes gives a different root, because order is
   * part of what was measured.
   */
  readonly root: string;
  readonly datasetRepo: string;
  readonly datasetRevision: string;
  readonly createdAt: string;
  readonly entries: readonly ReferenceEntry[];
}

export interface ReferenceSetFile {
  readonly set: ReferenceSet;
  /** Where the pin lives on disk. */
  readonly path: string;
  /** True when this exact root was already pinned and the file was not rewritten. */
  readonly reused: boolean;
}
