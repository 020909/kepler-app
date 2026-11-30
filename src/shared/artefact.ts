/**
 * An artefact is one thing, declared before it is fetched.
 *
 * The collector used to decide what a job produced by matching its file names against a pattern,
 * which is fine for a take and wrong for a checkpoint: a LeRobot fine-tune writes
 * `model.safetensors`, `optimizer.pt` and `train_config.json`, and a pattern that names
 * `checkpoint.json` collects none of them. Widening the pattern would be worse rather than better —
 * a multi-gigabyte weights file is not something to pull blind because its name looks right.
 *
 * So the training side **declares** what it will produce: a path relative to the run's folder, the
 * bytes it will be, and a digest of its content. The collector fetches exactly those, verifies each
 * one, and refuses by name when the bytes it received are not the bytes that were promised.
 *
 * Two rules make the result a single object rather than a folder of files that happen to be there:
 *
 * - A file is only moved into place after its size and digest both match, so a truncated download
 *   never appears under the name it was meant to have.
 * - The record written beside them says which entries are present. A collection that fetched three
 *   of five says `partial` and names the two it does not have, because half a checkpoint that loads
 *   is the worst outcome this whole path can produce.
 *
 * The arithmetic and the sentences live here rather than in the collector so a surface and the
 * record cannot disagree about what is missing.
 */

/** The record the collector writes beside the artefact, and reads back when it resumes. */
export const ARTEFACT_RECORD = 'artefact.json';

export const ARTEFACT_VERSION = 1;

/** The layout LeRobot's own trainer writes, which is what a policy loader expects to find. */
export const LEROBOT_LAYOUT = 'lerobot-checkpoint';

export const LEROBOT_WEIGHTS = 'model.safetensors';

export const LEROBOT_TRAIN_CONFIG = 'train_config.json';

/** The policy's own configuration, which is what makes a folder loadable without translation. */
export const LEROBOT_CONFIG = 'config.json';

/** The files a LeRobot checkpoint directory holds, in the order a loader reads them. */
export const LEROBOT_CHECKPOINT_FILES: readonly string[] = [LEROBOT_WEIGHTS, LEROBOT_TRAIN_CONFIG, LEROBOT_CONFIG];

/** The two digest algorithms this build can verify. A manifest naming any other is refused. */
export type DigestAlgorithm = 'blake3' | 'sha256';

/** One declared file: where it goes, how big it is, and what it hashes to. */
export interface ArtefactEntry {
  /** Relative to the run's folder. Never absolute, never containing `..`. */
  readonly path: string;
  /** The exact byte length the job promises. A different length is a refusal, not a tolerance. */
  readonly bytes: number;
  /** `blake3:<hex>` or `sha256:<hex>`. */
  readonly digest: string;
}

/** What a job says it will produce. */
export interface ArtefactManifest {
  readonly version: number;
  /** The run the manifest belongs to, so a manifest cannot be paired with another run's folder. */
  readonly run: string;
  readonly layout: string;
  readonly entries: readonly ArtefactEntry[];
}

/** A manifest read from text: either the declaration, or the sentence saying why it cannot be used. */
export type ManifestReading =
  | { readonly ok: true; readonly manifest: ArtefactManifest }
  | { readonly ok: false; readonly reason: string };

const DIGEST = /^(blake3|sha256):([0-9a-f]{64})$/;

/** The parts of a digest, or null when it is not one this build can verify. */
export function readDigest(digest: string): { readonly algorithm: DigestAlgorithm; readonly hex: string } | null {
  const match = DIGEST.exec(digest.trim().toLowerCase());
  if (match === null) return null;
  return { algorithm: match[1] as DigestAlgorithm, hex: match[2]! };
}

/** A digest string from its parts, lower case, in the one spelling the record uses. */
export function digestOf(algorithm: DigestAlgorithm, hex: string): string {
  return `${algorithm}:${hex.toLowerCase()}`;
}

/**
 * Why a declared path cannot be written, or null when it can.
 *
 * A service does not get to choose a path on this disk. The rules are the same ones a tar extraction
 * needs: relative, no `..` segment, no empty segment, no backslash, and no drive letter — because the
 * one thing a remote job must never be able to do is write outside the folder it was given.
 */
export function artefactPathRefusal(path: string): string | null {
  if (path.trim() === '') return 'it names no file';
  if (path.startsWith('/')) return `it is an absolute path (${path}), so it would land outside the run's folder`;
  if (path.includes('\\')) return `it uses a backslash (${path}), which is a path separator on another machine`;
  if (/^[A-Za-z]:/.test(path)) return `it starts with a drive letter (${path}), which is a path on another machine`;
  const segments = path.split('/');
  if (segments.some((segment) => segment === '..')) return `it climbs out of the run's folder (${path})`;
  if (segments.some((segment) => segment === '' || segment === '.')) return `it has an empty segment (${path})`;
  return null;
}

/** A number with its thousands separated, written here because the ambient locale is not a format. */
export function byteCount(bytes: number): string {
  return String(bytes).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * A manifest, read strictly.
 *
 * Every rule that decides whether the artefact can be verified is checked here rather than at the
 * first file: a manifest with a duplicate path, an unreadable digest or a byte count that is not a
 * count is refused as a whole, because a collection that half-trusted its own declaration would be
 * the thing this module exists to prevent.
 */
export function parseArtefactManifest(text: string): ManifestReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    return { ok: false, reason: `the manifest is not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'the manifest is not an object' };
  }
  const record = parsed as Record<string, unknown>;
  if (record['version'] !== ARTEFACT_VERSION) {
    return {
      ok: false,
      reason: `the manifest is version ${String(record['version'])} and this build reads version ${ARTEFACT_VERSION}`,
    };
  }
  const run = record['run'];
  if (typeof run !== 'string' || run.trim() === '') return { ok: false, reason: 'the manifest names no run' };
  const layout = record['layout'];
  if (typeof layout !== 'string' || layout.trim() === '') return { ok: false, reason: 'the manifest names no layout' };
  const listed = record['entries'];
  if (!Array.isArray(listed) || listed.length === 0) {
    return { ok: false, reason: 'the manifest declares no files, so there is nothing to collect' };
  }
  const entries: ArtefactEntry[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of listed.entries()) {
    const entry = raw as Record<string, unknown> | null;
    const where = `the manifest's ${index + 1}${index === 0 ? 'st' : index === 1 ? 'nd' : index === 2 ? 'rd' : 'th'} file`;
    if (entry === null || typeof entry !== 'object') return { ok: false, reason: `${where} is not an object` };
    const path = entry['path'];
    if (typeof path !== 'string') return { ok: false, reason: `${where} names no path` };
    const refused = artefactPathRefusal(path);
    if (refused !== null) return { ok: false, reason: `${where} (${path}) cannot be written: ${refused}` };
    if (seen.has(path)) return { ok: false, reason: `${where} declares ${path} a second time, so one of the two would be lost` };
    seen.add(path);
    const bytes = entry['bytes'];
    if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) {
      return { ok: false, reason: `${where} (${path}) declares ${String(bytes)} bytes, which is not a byte count` };
    }
    const digest = entry['digest'];
    if (typeof digest !== 'string' || readDigest(digest) === null) {
      return {
        ok: false,
        reason: `${where} (${path}) declares the digest ${String(digest)}, which is not a blake3 or sha256 hex digest`,
      };
    }
    entries.push({ path, bytes, digest: digest.trim().toLowerCase() });
  }
  return { ok: true, manifest: { version: ARTEFACT_VERSION, run, layout, entries } };
}

/** The path one file of a LeRobot checkpoint takes inside the run's folder. */
export function lerobotCheckpointPath(step: number, name: string): string {
  return `checkpoint-${step}/${name}`;
}

/**
 * The declaration a LeRobot-shaped run makes, from what it measured as it wrote each file.
 *
 * The layout is LeRobot's own: a `checkpoint-<step>/` folder holding the weights, the training
 * config and the policy config. Writing it this way is the whole reason a collected run can be
 * pointed at a policy without a translation step.
 */
export function lerobotManifest(
  run: string,
  step: number,
  files: readonly { readonly name: string; readonly bytes: number; readonly digest: string }[],
): ArtefactManifest {
  return {
    version: ARTEFACT_VERSION,
    run,
    layout: LEROBOT_LAYOUT,
    entries: files.map((file) => ({
      path: lerobotCheckpointPath(step, file.name),
      bytes: file.bytes,
      digest: file.digest,
    })),
  };
}

/** Why one declared file did not arrive as declared. */
export type RefusalKind = 'missing' | 'size' | 'digest';

export interface ArtefactRefusal {
  readonly path: string;
  readonly kind: RefusalKind;
  /** What a person reads: the file, the two numbers, and which one came from the manifest. */
  readonly sentence: string;
}

/** One declared file and whether it is on disk. */
export interface CollectedEntry extends ArtefactEntry {
  readonly present: boolean;
  /** What is actually there, so a record of a partial collection says how far it got. */
  readonly bytesOnDisk: number | null;
}

/**
 * What the disk holds against what the manifest declared.
 *
 * `complete` means every declared entry is present and verified. `partial` is the only other answer,
 * and it is not a soft one: the refusals name each file that is missing, the wrong size, or the wrong
 * content, so an artefact that cannot be trusted says which part of it cannot.
 */
export interface CollectedArtefact {
  readonly run: string;
  readonly layout: string;
  readonly state: 'complete' | 'partial';
  readonly entries: readonly CollectedEntry[];
  readonly refusals: readonly ArtefactRefusal[];
}

/** The sentence for one refusal, built where both numbers are known. */
export function refusalSentence(
  kind: RefusalKind,
  entry: ArtefactEntry,
  actual: { readonly bytes?: number | null; readonly digest?: string | null } = {},
): string {
  if (kind === 'missing') {
    return `${entry.path} was declared at ${byteCount(entry.bytes)} bytes and was not offered by the job, so this artefact is partial`;
  }
  if (kind === 'size') {
    const got = actual.bytes ?? null;
    return got === null
      ? `${entry.path} could not be read back after it was written, so it cannot be verified`
      : `${entry.path} is ${byteCount(got)} bytes and the manifest declares ${byteCount(entry.bytes)}`;
  }
  const got = actual.digest ?? null;
  return got === null
    ? `${entry.path} has no digest this build could compute, so it cannot be verified against ${entry.digest}`
    : `${entry.path} is not the file the manifest declared: it hashes to ${got} and the manifest says ${entry.digest}`;
}

/** The sentence a surface shows for a collection, which is a claim about what is on disk. */
export function artefactSentence(collected: CollectedArtefact): string {
  const total = collected.entries.length;
  const present = collected.entries.filter((entry) => entry.present).length;
  const bytes = collected.entries.reduce((sum, entry) => sum + (entry.present ? (entry.bytesOnDisk ?? entry.bytes) : 0), 0);
  const size = bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
  const head = `${present} of ${total} files verified \u00b7 ${size}`;
  if (collected.state === 'complete') return head;
  const first = collected.refusals[0];
  const rest = collected.refusals.length - 1;
  return `${head} \u00b7 partial: ${first === undefined ? 'nothing arrived as declared' : first.sentence}${rest > 0 ? ` (and ${rest} more)` : ''}`;
}

/** The record the collector writes, as text: the manifest plus what is present, in one object. */
export function collectedRecord(collected: CollectedArtefact): string {
  return `${JSON.stringify(
    {
      version: ARTEFACT_VERSION,
      run: collected.run,
      layout: collected.layout,
      state: collected.state,
      entries: collected.entries,
      refusals: collected.refusals,
    },
    null,
    2,
  )}\n`;
}

/**
 * A record read back from disk, or null when it is not one.
 *
 * A file that says `complete` is only believed when every entry it lists is present: the two are
 * written together, and a record that disagreed with itself would be the exact failure this module
 * exists to make impossible.
 */
export function readCollectedRecord(text: string): CollectedArtefact | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  const entries = record['entries'];
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const collected: CollectedEntry[] = [];
  for (const raw of entries) {
    const entry = raw as Record<string, unknown> | null;
    if (entry === null || typeof entry !== 'object') return null;
    const { path, bytes, digest, present, bytesOnDisk } = entry as {
      path?: unknown;
      bytes?: unknown;
      digest?: unknown;
      present?: unknown;
      bytesOnDisk?: unknown;
    };
    if (typeof path !== 'string' || typeof bytes !== 'number' || typeof digest !== 'string') return null;
    if (typeof present !== 'boolean') return null;
    collected.push({
      path,
      bytes,
      digest,
      present,
      bytesOnDisk: typeof bytesOnDisk === 'number' ? bytesOnDisk : null,
    });
  }
  const refusals = Array.isArray(record['refusals']) ? (record['refusals'] as ArtefactRefusal[]) : [];
  const allPresent = collected.every((entry) => entry.present);
  return {
    run: typeof record['run'] === 'string' ? record['run'] : '',
    layout: typeof record['layout'] === 'string' ? record['layout'] : '',
    state: allPresent && record['state'] === 'complete' ? 'complete' : 'partial',
    entries: collected,
    refusals: allPresent ? [] : refusals,
  };
}
