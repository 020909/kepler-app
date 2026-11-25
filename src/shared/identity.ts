/**
 * The identity of an artefact, as the rest of Kepler refers to it.
 *
 * A root is a BLAKE3 hash over a Merkle tree: leaves are files named by their
 * relative path, their length and their content hash, and nothing in the tree
 * carries an absolute path or a timestamp, so two copies of one artefact at two
 * places on a disk have one identity.
 */

export interface ManifestEntry {
  /** Relative, forward slashes, and part of the identity. */
  readonly path: string;
  readonly size: number;
  /** BLAKE3 of the file's bytes, hex. */
  readonly hash: string;
}

export interface TreeHash {
  /** Rendered through `renderRoot`. */
  readonly root: string;
  readonly algorithm: 'blake3';
  readonly entries: readonly ManifestEntry[];
  /** Lines that name which slice of the files is meant, such as an episode's row range. */
  readonly header: readonly string[];
  readonly files: number;
  readonly bytes: number;
  readonly ms: number;
  /** Symlinks and special files, named rather than followed. */
  readonly skipped: readonly string[];
  /** Paths that could not be read. Named, never silently dropped. */
  readonly unreadable: readonly string[];
  /**
   * False when anything was unreadable: the root then covers what could be read
   * and the manifest says what it missed, because a hash that quietly covers less
   * than it claims is worse than no hash.
   */
  readonly complete: boolean;
}

export interface MerkleProof {
  readonly leaf: string;
  readonly index: number;
  readonly count: number;
  /**
   * One entry per level. A null is a level where the node was carried up
   * unchanged because it had no partner, so no combination happened there.
   */
  readonly siblings: readonly (string | null)[];
  readonly root: string;
}

export function renderRoot(hash: string): string {
  return `b3:${hash}`;
}
