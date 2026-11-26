/**
 * The registry: a local, content addressed store of admitted policies, and the conformance
 * suite that admits them.
 *
 * A bundle is a claim somebody else can check; an entry is that check having been run here,
 * and the record of it. So the store is the profile's own folder, one directory per bundle
 * under the merkle root of its files. That address is the whole design: the same bytes twice
 * are the same folder (an admission that writes nothing), a modified bundle hashes elsewhere
 * and is therefore a different policy rather than an edit to this one, and nothing in the
 * store is ever rewritten in place.
 *
 * The conformance suite is `kepler verify` plus the check that program cannot make: the claim
 * is held against the reference set it names, which has to be among the bundle's own files —
 * a root is not a path, so the set must travel with the claim or the claim cannot be checked
 * against the data it is about. The report is the same six lines the verifier prints, with
 * the set's refusal in the verdict when there is one.
 */
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { BundleManifest } from '../bundle/index.ts';
import { canonicalJson, describeNumber } from '../claim/index.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { ENVELOPE_FILE, fingerprint, verifyEnvelope, type EnvelopeSignature } from '../envelope/index.ts';
import { ATTESTATION_FILE, attestationRefusal, keyId as keyIdOf } from '../attestation/index.ts';
import { pinKey, pinOf, sayIdentity } from '../attestation/pins.ts';
import { leafHash, merkleRoot } from '../hashing/manifest.ts';
import { referenceRoot } from '../pinning/index.ts';
import { PIN_NAMES } from '../../shared/claim.ts';
import type { Claim } from '../../shared/claim.ts';
import {
  RIG_VERSION,
  RIG_VERSION_HOST_ONLY,
  upgradeRig,
  type AnyRigRecord,
  type RigRecord,
} from '../../shared/rig.ts';
import type { ReferenceSet } from '../../shared/pinning.ts';
import type { Admission, Conformance, PinAnswer, RegistryEntry, RegistryListing, StaleMark } from '../../shared/registry.ts';

/** Where the registry lives inside the profile, beside the ledger and the books. */
export function registryDirectory(userData: string): string {
  return path.join(userData, 'registry');
}

/** The mark a report is written under, and the date is the admission's, never the reader's. */
export function conformanceMethod(): string {
  return (
    'the bundle checked the way kepler verify checks one — every file against the manifest, the ' +
    'manifest root over those files, the claim id recomputed from its own content, and every ' +
    'assisted proposal matched to an egress row — plus the claim held against the reference set ' +
    'it names, whose root is recomputed from the set the bundle carries'
  );
}

/** Bare hex on both sides, because a `blake3-` prefix compared against bare hex is a false difference. */
function bareHex(value: string): string {
  return value.replace(/^blake3-/, '');
}

function line(label: string, value: string): string {
  return `${label.padEnd(9)}${value}`;
}

type FailureCode = 'bundle' | 'pins' | 'files' | 'root' | 'claim' | 'egress' | 'envelope' | 'attestation' | 'reference-set';

interface Failure {
  readonly code: FailureCode;
  readonly sentence: string;
}

interface Inspection {
  readonly lines: readonly string[];
  readonly ok: boolean;
  readonly failures: readonly Failure[];
  readonly manifest: BundleManifest | null;
  readonly claim: Claim | null;
  /** Where the set the claim names was found in the bundle, and its own root. */
  readonly set: { readonly file: string; readonly root: string } | null;
}

/** A JSON file in the bundle that reads as a reference set, or null when none does. */
function asReferenceSet(parsed: unknown): ReferenceSet | null {
  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as Partial<ReferenceSet>;
  if (typeof candidate.root !== 'string' || !Array.isArray(candidate.entries)) return null;
  if (typeof candidate.datasetRepo !== 'string' || typeof candidate.datasetRevision !== 'string') return null;
  return candidate as ReferenceSet;
}

/** One file's text as a rig, or null when it is not one: a record that will not parse is an absence. */
function rigFrom(text: string): RigRecord | null {
  try {
    return asRig(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/**
 * A JSON file in the bundle that reads as a rig, or null.
 *
 * Both record versions are a rig. A bundle written before the device shape carries version one,
 * and one written after carries version two with the device half; reading only the first would
 * call every current bundle rig-less, and reading only the second would forget the older ones. The
 * upgrade fills the device half with the nulls it never had, so the drawer draws either.
 */
function asRig(parsed: unknown): RigRecord | null {
  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as { version?: unknown; attemptId?: unknown; hostname?: unknown; platform?: unknown };
  if (candidate.version !== RIG_VERSION_HOST_ONLY && candidate.version !== RIG_VERSION) return null;
  if (typeof candidate.attemptId !== 'string') return null;
  if (typeof candidate.hostname !== 'string' || typeof candidate.platform !== 'string') return null;
  return upgradeRig(candidate as AnyRigRecord);
}

/**
 * Everything the conformance suite knows about one bundle folder.
 *
 * The six lines are the verifier's, reproduced in its order and its words so a person reading
 * the report in the drawer and a person running `kepler verify` are reading one document.
 */
export async function inspectBundle(directory: string, options: { readonly profile?: string } = {}): Promise<Inspection> {
  const name = path.basename(path.resolve(directory));
  let manifest: BundleManifest;
  let claim: Claim;
  try {
    manifest = JSON.parse(await readFile(path.join(directory, 'bundle.json'), 'utf8')) as BundleManifest;
    claim = JSON.parse(await readFile(path.join(directory, 'claim.json'), 'utf8')) as Claim;
  } catch (error) {
    const reason = `this folder is not a bundle: ${String((error as Error).message ?? error)}`;
    return {
      ok: false,
      failures: [{ code: 'bundle', sentence: reason }],
      manifest: null,
      claim: null,
      set: null,
      lines: [
        line('bundle', name),
        line('files', 'not read: this folder holds no readable bundle.json and claim.json pair'),
        line('root', 'not read'),
        line('claim', 'not read'),
        line('signed', 'not read'),
        line('verdict', `refused: ${reason}`),
      ],
    };
  }

  const failures: Failure[] = [];

  const pins = Array.isArray(claim.pins) ? claim.pins : [];
  const missing = PIN_NAMES.filter((pin) => !pins.some((entry) => entry.name === pin && entry.value !== ''));
  if (missing.length > 0) {
    failures.push({
      code: 'pins',
      sentence:
        pins.length === 0
          ? 'this claim is complete and names no pins, so there is nothing it pinned and nothing to have verified'
          : `this claim is missing ${missing.length} of its seven pins (${missing.join(', ')}), so the number it carries is not pinned to the thing it is about`,
    });
  }

  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    failures.push({
      code: 'files',
      sentence: 'this bundle lists no evidence, so there is nothing to verify and nothing it could prove',
    });
  }

  let matched = 0;
  for (const file of Array.isArray(manifest.files) ? manifest.files : []) {
    const target = path.join(directory, file.path);
    let actual: string;
    let size: number;
    try {
      const bytes = await readFile(target);
      actual = await hashBytes(bytes);
      size = (await stat(target)).size;
    } catch {
      failures.push({ code: 'files', sentence: `${file.path} is missing` });
      continue;
    }
    if (actual !== file.hash) {
      failures.push({ code: 'files', sentence: `${file.path} hashes ${actual}, and the manifest says ${file.hash}` });
    } else if (size !== file.size) {
      failures.push({ code: 'files', sentence: `${file.path} is ${size} bytes, and the manifest says ${file.size}` });
    } else {
      matched += 1;
    }
  }

  const files = Array.isArray(manifest.files) ? manifest.files : [];
  const root = await merkleRoot(await Promise.all(files.map((file) => leafHash(file))));
  if (root !== manifest.root) {
    failures.push({ code: 'root', sentence: `the manifest root is ${manifest.root}, and the files give ${root}` });
  }

  const { id: claimId, ...body } = claim;
  const recomputed = await hashBytes(new TextEncoder().encode(canonicalJson(body)));
  if (recomputed !== claimId) {
    failures.push({ code: 'claim', sentence: `the claim id is ${claimId}, and its content gives ${recomputed}` });
  }
  if (claimId !== manifest.claimId) {
    failures.push({ code: 'claim', sentence: 'the manifest names a different claim than the one inside it' });
  }
  if (claim.status !== 'complete') {
    failures.push({ code: 'claim', sentence: `the claim is ${claim.status}` });
  }

  const assisted = claim.assisted_by ?? [];
  const rows = manifest.egress ?? [];
  const unrecorded = assisted.filter((entry) => !rows.some((row) => row.proposal === entry.proposal));
  if (unrecorded.length > 0) {
    failures.push({
      code: 'egress',
      sentence: `the claim cites ${unrecorded.map((entry) => entry.proposal).join(', ')} with no egress row`,
    });
  }

  /**
   * The check `kepler verify` cannot make without becoming a different program: the claim is
   * held against the reference set it names. The set is looked for among the bundle's own
   * files, because a pinned root is not a path and a reader holding only a claim has nowhere
   * else to look.
   */
  const pinnedSet = bareHex(pins.find((entry) => entry.name === 'reference-set')?.value ?? '');
  let set: { file: string; root: string } | null = null;
  if (pinnedSet === '') {
    failures.push({
      code: 'reference-set',
      sentence: 'this claim names no reference set, so there is nothing to check its number against',
    });
  } else {
    for (const file of files) {
      if (!file.path.endsWith('.json')) continue;
      const parsed = await readFile(path.join(directory, file.path), 'utf8')
        .then((text) => JSON.parse(text) as unknown)
        .catch(() => null);
      const candidate = asReferenceSet(parsed);
      if (candidate === null || bareHex(candidate.root) !== pinnedSet) continue;
      const overEntries = await referenceRoot(candidate.datasetRepo, candidate.datasetRevision, candidate.entries);
      if (bareHex(overEntries) !== bareHex(candidate.root)) {
        failures.push({
          code: 'reference-set',
          sentence: `the reference set at ${file.path} says root ${candidate.root} and its own entries give ${overEntries}, so the set no longer matches the number it is under`,
        });
        break;
      }
      set = { file: file.path, root: candidate.root };
      break;
    }
    if (set === null && !failures.some((failure) => failure.code === 'reference-set')) {
      failures.push({
        code: 'reference-set',
        sentence: `the claim names reference set ${pinnedSet} and no file in this bundle carries it, so the claim cannot be checked against the set under it`,
      });
    }
  }

  /**
   * The envelope, in the verifier's own words and its own order. An unsigned bundle is refused
   * rather than passed with a note, because integrity is not authorship: a stranger who rewrote
   * every file and recomputed the root would otherwise be read as somebody who vouched.
   */
  const envelope = await readFile(path.join(directory, ENVELOPE_FILE), 'utf8')
    .then((text) => JSON.parse(text) as EnvelopeSignature)
    .catch(() => null);
  let signed = 'unsigned, or not covered by its own signature';
  if (envelope === null) {
    failures.push({
      code: 'envelope',
      sentence:
        'this bundle is unsigned: a manifest hash proves the files agree with each other and nothing about who wrote them',
    });
  } else {
    const check = verifyEnvelope(manifest, envelope);
    if (!check.ok && check.reason !== null) failures.push({ code: 'envelope', sentence: check.reason });
    else {
      signed = `ed25519 · ${envelope.signer} · fingerprint ${fingerprint(envelope.publicKey)} · signed ${envelope.signedAt} · signed, not notarized`;
      /**
       * And the attestation over it, in the verifier's own sentences. A manifest signature says the
       * files agree with each other; the statement says what was asserted about them and that a person
       * was at the machine to assert it. Without this check the drawer would print `verdict ok` over
       * bytes `kepler verify` refuses, which is the one thing this registry must never do.
       */
      const attestation = await readFile(path.join(directory, ATTESTATION_FILE), 'utf8')
        .then((text) => JSON.parse(text) as unknown)
        .catch(() => null);
      const refusal = attestationRefusal({
        attestation,
        publicKey: envelope.publicKey,
        facts: { root: manifest.root, claimId },
      });
      if (refusal !== null) failures.push({ code: 'attestation', sentence: refusal });
      /**
       * The identity sentence, appended to the signed line exactly as `kepler verify` appends it. It
       * comes from the same function both paths call, so the drawer cannot print a stronger claim
       * about a key than the program a stranger runs for the same bytes.
       */
      const signature = (attestation as { signatures?: readonly { keyid?: string }[] } | null)?.signatures?.[0];
      const attestationKey = signature?.keyid ?? keyIdOf(envelope.publicKey);
      const pin = options.profile === undefined ? null : pinOf(options.profile, attestationKey);
      signed = `${signed} · ${sayIdentity({ keyId: attestationKey, pin })}`;
    }
  }

  const intact = matched === files.length && root === manifest.root;
  const lines = [
    line('bundle', name),
    line('files', `${matched} of ${files.length} match the manifest`),
    line('root', intact ? `blake3-${manifest.root}` : 'does not match the files'),
    line('claim', `${claimId} · ${claim.status} · ${pins.length} of 7 pins`),
    line('signed', signed),
    line('verdict', failures.length === 0 ? 'ok' : `refused: ${failures.map((failure) => failure.sentence).join('; ')}`),
  ];

  return { lines, ok: failures.length === 0, failures, manifest, claim, set };
}

/** The report alone, which is what the surface shows and what the entry stores. */
export async function conformance(directory: string, options: { readonly profile?: string } = {}): Promise<Conformance> {
  const inspection = await inspectBundle(directory, options);
  return { lines: inspection.lines, ok: inspection.ok };
}

/** The rig the number was measured on, found in the bundle rather than asked of this machine. */
async function rigOf(directory: string, manifest: BundleManifest): Promise<RigRecord | null> {
  for (const file of manifest.files) {
    if (!file.path.endsWith('.json')) continue;
    const parsed = await readFile(path.join(directory, file.path), 'utf8')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => null);
    const rig = asRig(parsed);
    if (rig !== null) return rig;
  }
  return null;
}

const ABSENT_RIG = 'this entry carries no rig record, so the machine the number was measured on is not part of it';
const UNREADABLE_RIG = 'the rig record in this entry does not read as a rig, so the machine the number was measured on is not known';

/** The four pins that decide whether the number can be checked at all, in the order they are read. */
function refusalOf(inspection: Inspection): string {
  const order: readonly FailureCode[] = ['pins', 'reference-set', 'bundle', 'files', 'root', 'claim', 'egress', 'envelope', 'attestation'];
  const ordered = [...inspection.failures].sort((left, right) => order.indexOf(left.code) - order.indexOf(right.code));
  return ordered.map((failure) => failure.sentence).join('; ');
}

export interface AdmitOptions {
  /** The registry folder, which is `registryDirectory(userData)`. */
  readonly into: string;
  /** The bundle folder a person chose. */
  readonly bundle: string;
  /** The profile beside the store, where the pinned-key list lives. */
  readonly profile: string;
  /** Defaults to now; a test passes one so the mark's date is not the machine's. */
  readonly at?: string;
}

/**
 * Records the key that signed an admitted bundle, so the entry can say `pinned by you on <date>`
 * rather than `identity unverified`.
 *
 * The key id, the fingerprint and the label all come from the stored envelope and the stored entry,
 * never from the surface that pressed the button: a drawer that could name its own key would be able
 * to print an identity line `kepler verify` would not print for the same bytes.
 */
export async function pinAdmittedKey(options: {
  readonly into: string;
  readonly userData: string;
  readonly address: string;
  readonly at?: string;
}): Promise<PinAnswer> {
  if (!/^[0-9a-f]{8,}$/.test(options.address)) {
    return { pinned: null, reason: 'that is not an address in this registry' };
  }
  const folder = path.join(path.resolve(options.into), options.address);
  const stored = await readFile(path.join(folder, 'entry.json'), 'utf8')
    .then((text) => JSON.parse(text) as StoredEntry)
    .catch(() => null);
  if (stored === null) return { pinned: null, reason: 'no admitted policy lives at that address' };
  const envelope = await readFile(path.join(folder, 'bundle', ENVELOPE_FILE), 'utf8')
    .then((text) => JSON.parse(text) as { publicKey?: string })
    .catch(() => null);
  if (envelope === null || typeof envelope.publicKey !== 'string') {
    return { pinned: null, reason: 'these bytes are unsigned: there is no key to record' };
  }
  return {
    pinned: pinKey(options.userData, {
      keyId: keyIdOf(envelope.publicKey),
      label: `the key that signed claim ${stored.claimId}`,
      fingerprint: fingerprint(envelope.publicKey),
      ...(options.at === undefined ? {} : { at: options.at }),
    }),
    reason: null,
  };
}

/**
 * Runs the conformance suite over a bundle and stores it under its own address, or refuses
 * with the sentence the report ends on.
 *
 * Nothing is written until every check has passed, and what is written is staged and renamed
 * into place so a reader never finds half an entry. The stored bytes are checked again after
 * the copy: the report has to describe what is in the store, not what was in the person's
 * folder a moment before it moved.
 */
export async function admitBundle(options: AdmitOptions): Promise<Admission> {
  const at = options.at ?? new Date().toISOString();
  const source = path.resolve(options.bundle);
  const inspection = await inspectBundle(source, { profile: options.profile });
  if (!inspection.ok || inspection.manifest === null || inspection.claim === null || inspection.set === null) {
    return {
      admitted: false,
      entry: null,
      reason: refusalOf(inspection),
      report: inspection.lines,
      reused: false,
    };
  }

  const { manifest, claim, set } = inspection;
  const into = path.resolve(options.into);
  const address = bareHex(manifest.root);
  const folder = path.join(into, address);
  const existing = await readEntry(folder, at, options.profile).catch(() => null);
  if (existing !== null) {
    return { admitted: true, entry: existing, reason: null, report: inspection.lines, reused: true };
  }
  if ((await stat(folder).catch(() => null)) !== null) {
    return {
      admitted: false,
      entry: null,
      reason: `the registry holds a folder named ${address} that does not read as an entry, so nothing was overwritten: a person has to look at it first`,
      report: inspection.lines,
      reused: false,
    };
  }

  const rig = await rigOf(source, manifest);
  await mkdir(into, { recursive: true });
  const staging = path.join(into, `.staging-${process.pid}-${Date.now().toString(36)}`);
  await mkdir(staging, { recursive: true });
  try {
    await cp(source, path.join(staging, 'bundle'), { recursive: true });
    if (rig !== null) await writeFile(path.join(staging, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);

    const stored = await inspectBundle(path.join(staging, 'bundle'), { profile: options.profile });
    if (!stored.ok) {
      await rm(staging, { recursive: true, force: true });
      return {
        admitted: false,
        entry: null,
        reason: `the bundle changed while it was being copied, so what landed is not what was checked: ${refusalOf(stored)}`,
        report: stored.lines,
        reused: false,
      };
    }

    const entry = {
      version: 1 as const,
      address,
      claimId: claim.id,
      policy: claim.pins.find((pin) => pin.name === 'policy')?.value ?? null,
      referenceSetRoot: set.root,
      referenceSetFile: set.file,
      admittedAt: at,
      checkedAt: at,
      method: conformanceMethod(),
      report: stored.lines,
    };
    await writeFile(path.join(staging, 'entry.json'), `${JSON.stringify(entry, null, 2)}\n`);
    await rename(staging, folder);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }

  const stored = await readEntry(folder, at, options.profile);
  return { admitted: true, entry: stored, reason: null, report: stored.report, reused: false };
}

interface StoredEntry {
  readonly version: 1;
  readonly address: string;
  readonly claimId: string;
  readonly policy: string | null;
  readonly referenceSetRoot: string;
  readonly referenceSetFile: string;
  readonly admittedAt: string;
  readonly checkedAt: string;
  readonly method: string;
  readonly report: readonly string[];
}

/**
 * One entry, read back and re-checked.
 *
 * The report on disk is the mark the admission left. This re-runs the suite over the stored
 * bytes, because an entry whose subject changed after it was written is exactly what a
 * content addressed store is supposed to make impossible and therefore worth proving. A
 * mismatch is marked stale with the date it was first seen and the entry stays where it is:
 * deleting it would make a tampered entry indistinguishable from one that never existed.
 */
async function readEntry(folder: string, now: string, profile: string): Promise<RegistryEntry> {
  const stored = JSON.parse(await readFile(path.join(folder, 'entry.json'), 'utf8')) as StoredEntry;
  const stale = await readFile(path.join(folder, 'stale.json'), 'utf8')
    .then((text) => JSON.parse(text) as StaleMark)
    .catch(() => null);

  const inspection = await inspectBundle(path.join(folder, 'bundle'), { profile });
  const claim = inspection.claim;
  /**
   * Who signed it, in the only words this build has for that.
   *
   * The key id comes from the bundle's own envelope; whether anyone here trusts it comes from the
   * profile's pinned-key list. Both sentences come from one function, so the drawer cannot print a
   * stronger claim than `kepler verify` does for the same bytes.
   */
  const envelope = await readFile(path.join(folder, 'bundle', ENVELOPE_FILE), 'utf8')
    .then((text) => JSON.parse(text) as { publicKey?: string })
    .catch(() => null);
  const signingKeyId = envelope === null || typeof envelope.publicKey !== 'string' ? null : keyIdOf(envelope.publicKey);
  const pin = signingKeyId === null ? null : pinOf(profile, signingKeyId);
  const identity =
    signingKeyId === null
      ? 'unsigned: no key signed these bytes, so there is nobody to name'
      : sayIdentity({ keyId: signingKeyId, pin });
  const number = claim === null ? null : claim.number;
  const rigText = await readFile(path.join(folder, 'rig.json'), 'utf8').catch(() => null);
  const rig = rigText === null ? null : rigFrom(rigText);
  let mark = stale;
  if (!inspection.ok && mark === null) {
    mark = { since: now, reason: inspection.failures.map((failure) => failure.sentence).join('; ') };
    await writeFile(path.join(folder, 'stale.json'), `${JSON.stringify(mark, null, 2)}\n`);
  }

  return {
    version: 1,
    address: stored.address,
    claimId: stored.claimId,
    policy: stored.policy,
    writtenAt: claim?.writtenAt ?? null,
    interval: number === null ? null : describeNumber(number),
    referenceSetRoot: stored.referenceSetRoot,
    referenceSetFile: stored.referenceSetFile,
    rig,
    rigAbsence: rig !== null ? null : rigText === null ? ABSENT_RIG : UNREADABLE_RIG,
    admittedAt: stored.admittedAt,
    checkedAt: stored.checkedAt,
    method: stored.method,
    identity,
    keyId: signingKeyId,
    pinnedAt: pin?.pinnedAt ?? null,
    report: stored.report,
    files: (inspection.manifest?.files ?? []).map((file) => ({ path: file.path, hash: file.hash, size: file.size })),
    pins: claim?.pins ?? [],
    status: mark === null ? 'verified' : 'stale',
    stale: mark,
  };
}

/**
 * Every entry the store holds, newest admission first.
 *
 * A folder that does not read as an entry is named in the answer rather than skipped: a
 * registry that quietly lists fewer policies than it holds is the same defect as a claim
 * ledger that skips the line it could not parse.
 */
export async function readRegistry(
  into: string,
  options: { readonly now?: string; readonly profile: string },
): Promise<RegistryListing> {
  const now = options.now ?? new Date().toISOString();
  const directory = path.resolve(into);
  const entries: RegistryEntry[] = [];
  const unreadable: string[] = [];
  for (const name of await readdir(directory).catch(() => [] as string[])) {
    if (name.startsWith('.')) continue;
    const folder = path.join(directory, name);
    const entry = await readEntry(folder, now, options.profile).catch(() => null);
    if (entry === null) {
      unreadable.push(name);
      continue;
    }
    entries.push(entry);
  }
  entries.sort((left, right) => (left.admittedAt < right.admittedAt ? 1 : left.admittedAt > right.admittedAt ? -1 : 0));
  return { entries, unreadable };
}
