/**
 * The code revision a remote fit ran, not just the dataset it read.
 *
 * A kernel is pushed as **source text**, so the job that runs on the service is whatever this build
 * had in memory at the moment of the push. That is what makes a result reproducible and also what
 * makes it unprovable: `checkpoint.json` used to name the data it fitted and say nothing about the
 * trainer that fitted it, so two checkpoints from one dataset could not be told apart by their
 * records.
 *
 * So the revision is a digest of the exact text that was pushed, computed here, embedded in the
 * kernel, and checked **on the far side** before the fit starts: a kernel whose `train.py` does not
 * hash to the digest it was pushed with refuses to train, because a silently mangled script is a
 * result about a different program. The same digest then travels into `run.json`, so the record says
 * which revision produced the number.
 */
import { createHash } from 'node:crypto';

/** The two scripts a fit kernel pushes, named where the kernel writes them. */
export const PUSHED_TRAINER = 'sim/train.py';
export const PUSHED_ROLLOUT = 'sim/rollout.py';

export interface RevisionEntry {
  /** The script's path in the repository, which is also the name the kernel writes. */
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface CodeRevision {
  /** One digest over every pushed file, so a run is named by one short string. */
  readonly hash: string;
  readonly files: readonly RevisionEntry[];
}

/** The digest of one script, as the kernel recomputes it on the other side. */
export function sha256Of(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * The revision of what is about to be pushed.
 *
 * The order is the paths' own, because the same two files pushed in a different order are the same
 * revision and a digest that depended on insertion order would name the same code twice.
 */
export function codeRevision(files: readonly { readonly path: string; readonly text: string }[]): CodeRevision {
  const entries = [...files]
    .map((file) => ({ path: file.path, bytes: Buffer.byteLength(file.text, 'utf8'), sha256: sha256Of(file.text) }))
    .sort((one, two) => (one.path < two.path ? -1 : one.path > two.path ? 1 : 0));
  const canonical = entries.map((entry) => `${entry.path}\u0000${entry.sha256}`).join('\n');
  return { hash: createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16), files: entries };
}

/** The sentence a surface or a record shows, which names the revision and what it covers. */
export function revisionSentence(revision: CodeRevision): string {
  const names = revision.files.map((file) => `${file.path} (${file.sha256.slice(0, 12)})`).join(', ');
  return `revision ${revision.hash} over ${names}`;
}

/**
 * The Python the kernel runs before it trains, so the digest is checked rather than trusted.
 *
 * `hashlib` and not a re-implementation: the same library that produced the digest on this side
 * recomputes it on the other, and a mismatch stops the job with the two values in the sentence.
 */
export function revisionCheck(sources: { readonly trainer: string; readonly rollout: string }): string {
  const revision = codeRevision([
    { path: PUSHED_TRAINER, text: sources.trainer },
    { path: PUSHED_ROLLOUT, text: sources.rollout },
  ]);
  const expected = Object.fromEntries(revision.files.map((file) => [file.path.split('/').pop() ?? file.path, file.sha256]));
  return [
    'import hashlib',
    `CODE_REVISION = ${JSON.stringify(revision.hash)}`,
    `CODE_DIGESTS = ${JSON.stringify(expected)}`,
    'for _name, _want in CODE_DIGESTS.items():',
    '    _got = hashlib.sha256(pathlib.Path(_name).read_bytes()).hexdigest()',
    '    if _got != _want:',
    '        print(json.dumps({"kind": "refused", "reason": f"{_name} hashes to {_got[:12]} and was pushed as {_want[:12]}, so this job would train a different program"}), flush=True)',
    '        raise SystemExit(3)',
  ].join('\n');
}
