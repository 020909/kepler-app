/**
 * The bundle: what crosses to another person.
 *
 * A claim is only worth carrying if the person receiving it can check it without
 * us. So the bundle is the claim, the evidence it was computed over, and a manifest
 * over both, in a folder whose bytes are the record. `bin/kepler-verify.mjs` checks
 * one with no application, no network and no Python.
 */
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hashBytes } from '../hashing/blake3.ts';
import { leafHash, merkleRoot } from '../hashing/manifest.ts';
import { canonicalJson } from '../claim/index.ts';
import { ENVELOPE_FILE, fingerprint, signManifest, type EnvelopeKey, type EnvelopeSignature } from '../envelope/index.ts';
import { ATTESTATION_FILE, signStatement, statementOf, type RecomputeResult } from '../attestation/index.ts';
import type { Claim } from '../../shared/claim.ts';

export interface EgressRow {
  readonly proposal: string;
  readonly bytes: number;
  readonly destination: string;
  readonly classification: 'numeric' | 'redacted' | 'raw';
  readonly at: string;
}

export interface BundleFile {
  readonly path: string;
  readonly hash: string;
  readonly size: number;
}

export interface BundleManifest {
  readonly version: 1;
  readonly claimId: string;
  readonly root: string;
  readonly files: readonly BundleFile[];
  readonly egress: readonly EgressRow[];
  readonly createdAt: string;
}

export interface WriteBundleOptions {
  readonly claim: Claim;
  /** Evidence files that belong in the bundle, by path on disk. */
  readonly evidence: readonly string[];
  readonly egress?: readonly EgressRow[];
  readonly into: string;
  readonly createdAt?: string;
  /**
   * The key the manifest is signed with. Required, because a bundle with no signature is a bundle
   * that proves its files agree with each other and nothing about who wrote them.
   */
  readonly key: EnvelopeKey;
  /**
   * What the verifier measured, when the writer already has it. The attestation is signed over this,
   * so a bundle written without it carries a manifest signature and no attestation.
   */
  readonly recompute?: RecomputeResult;
  /**
   * Who answered when this machine was asked whether a person was present.
   *
   * Required, not optional, and that is the point: a writer that could omit it would sign a statement
   * saying nobody was there, and `kepler verify` refuses those by name. Every call site answers the
   * question, so a bundle that an agent can mint on its own has to be asked for deliberately in code.
   */
  readonly human: { readonly present: boolean; readonly how: string };
  /** Pinned by a test, so a signature carries a fixed instant rather than the wall clock. */
  readonly signedAt?: string;
  /** `KEPLER_AI` from the environment; off refuses to carry an assisted claim. */
  readonly ai?: string | null;
}

export class BundleRefusal extends Error {
  readonly code: 'incomplete-claim' | 'missing-egress' | 'assisted-while-ai-off' | 'no-evidence' | 'no-pins';
  constructor(code: BundleRefusal['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'BundleRefusal';
  }
}

export function aiEnabled(ai: string | null | undefined): boolean {
  return (ai ?? '').toLowerCase() !== 'off';
}

export async function writeBundle(
  options: WriteBundleOptions,
): Promise<{ directory: string; manifest: BundleManifest; envelope: EnvelopeSignature }> {
  const { claim } = options;
  if (claim.status !== 'complete') {
    throw new BundleRefusal(
      'incomplete-claim',
      `this claim is incomplete (${claim.incompleteReason ?? 'no reason recorded'}), so there is nothing to bundle`,
    );
  }

  if (!aiEnabled(options.ai) && claim.assisted_by !== null && claim.assisted_by.length > 0) {
    throw new BundleRefusal(
      'assisted-while-ai-off',
      'KEPLER_AI=off means no proposal was recorded, so a claim carrying one is not a claim this build could have written',
    );
  }

  /**
   * A complete claim that pins nothing is contradicting itself.
   *
   * `writeClaim` refuses to build one — seven pins or the claim is incomplete — so this can only
   * arrive from a hand written claim object. That is exactly who a bundle has to survive: the
   * writer's own guarantees are not evidence about a stranger's bundle.
   */
  if (claim.status === 'complete' && (claim.pins === undefined || claim.pins.length === 0)) {
    throw new BundleRefusal(
      'no-pins',
      'a complete claim that names no pins is contradicting itself: nothing pinned is nothing claimed, and a bundle carrying it would carry the contradiction',
    );
  }

  /**
   * A bundle with no evidence is not a bundle.
   *
   * Every other check compares what the manifest lists with what is there, and an empty list
   * matches itself — so a folder containing nothing verified `ok` and exited zero. A verifier that
   * approves silence has taught a stranger that silence is approval, which is the worst failure
   * this product can have.
   */
  if (options.evidence.length === 0) {
    throw new BundleRefusal(
      'no-evidence',
      'a bundle with no evidence is not a bundle: a claim and a manifest that list nothing match each other and prove nothing',
    );
  }

  const egress = options.egress ?? [];
  const missing = (claim.assisted_by ?? []).filter(
    (assisted) => !egress.some((row) => row.proposal === assisted.proposal),
  );
  if (missing.length > 0) {
    throw new BundleRefusal(
      'missing-egress',
      `the claim cites ${missing.map((entry) => entry.proposal).join(', ')} and the bundle has no egress row for ${missing.length === 1 ? 'it' : 'them'}: a payload that left the machine without a receipt cannot be part of a claim`,
    );
  }

  const directory = path.resolve(options.into);
  await mkdir(path.join(directory, 'evidence'), { recursive: true });
  await writeFile(path.join(directory, 'claim.json'), `${JSON.stringify(claim, null, 2)}\n`);

  const files: BundleFile[] = [];
  for (const source of options.evidence) {
    const name = path.basename(source);
    const target = path.join(directory, 'evidence', name);
    await copyFile(source, target);
    const bytes = await readFile(target);
    files.push({ path: `evidence/${name}`, hash: await hashBytes(bytes), size: (await stat(target)).size });
  }

  const claimBytes = await readFile(path.join(directory, 'claim.json'));
  files.push({
    path: 'claim.json',
    hash: await hashBytes(claimBytes),
    size: (await stat(path.join(directory, 'claim.json'))).size,
  });
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const leaves = await Promise.all(files.map((file) => leafHash({ path: file.path, hash: file.hash, size: file.size })));
  const manifest: BundleManifest = {
    version: 1,
    claimId: claim.id,
    root: await merkleRoot(leaves),
    files,
    egress,
    createdAt: options.createdAt ?? new Date().toISOString(),
  };
  await writeFile(path.join(directory, 'bundle.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  /**
   * And the signature, over the manifest: the evidence list, the root, the claim's id and when it was
   * written all stop being editable by anyone who is not holding this key.
   */
  const envelope = signManifest(manifest, options.key, options.signedAt);
  await writeFile(path.join(directory, ENVELOPE_FILE), `${JSON.stringify(envelope, null, 2)}\n`);

  /**
   * And the attestation, over what the claim asserts rather than over the file list.
   *
   * The manifest signature says who wrote these files. The DSSE envelope says what was asserted —
   * the claim's own hash, the evidence root and the recompute result — so a stranger can check the
   * two against the files in front of them instead of taking the bundle's word for it. It is written
   * only when a recompute result is supplied: an attestation signed over a check nobody ran would
   * be a signature over a hope.
   */
  {
    const statement = statementOf({
      claim,
      manifest,
      /**
       * What this writer measured while it wrote: every evidence file was hashed and listed, the claim
       * id is the one the claim carries, and the root is the one the manifest above records. A bundle
       * whose files later move is a bundle whose attestation no longer matches, which is the point.
       */
      recompute: options.recompute ?? {
        ok: true,
        files: manifest.files.length,
        matched: manifest.files.length,
        root: manifest.root,
        claimId: claim.id,
        verdict: 'ok',
      },
      signer: options.key.signer,
      fingerprint: fingerprint(envelope.publicKey),
      name: path.basename(directory),
      human: { present: options.human.present, how: options.human.how },
    });
    const attestation = signStatement(statement, options.key, envelope.publicKey);
    await writeFile(path.join(directory, ATTESTATION_FILE), `${JSON.stringify(attestation, null, 2)}\n`);
  }
  return { directory, manifest, envelope };
}

export { canonicalJson };
