/**
 * The attestation: a DSSE envelope over what a claim asserts, and the two things it proves.
 *
 * #85's envelope signs a manifest, which proves a bundle's files agree with each other and that the
 * holder of a key wrote them. It cannot be handed to a stranger as an attestation, because nothing in
 * it says *what* was asserted — the statement is the manifest, which is a file list.
 *
 * So this is the trust root the row was missing: a **DSSE envelope** over an **in-toto statement**,
 * whose subject is the evidence root and whose predicate carries the three facts a stranger needs and
 * cannot recompute without the bundle —
 *
 * - the **claim hash**, so the assertion is identified by its own bytes;
 * - the **evidence root**, so the files the claim was measured on are identified by theirs;
 * - the **recompute result**, so what `kepler verify` measured is signed rather than left for the
 *   reader to take on trust.
 *
 * The predicate's schema is written out and signed with it (`predicateType` plus a documented key
 * list), which is the in-toto rule: a predicate a verifier cannot interpret is a predicate it must
 * ignore, and an ignored predicate is a signature over nothing.
 *
 * **What this does not prove, and will never print: who the signer is.** There is no CA here and no
 * Sigstore trust root reachable from a machine with no network, so identity is a *pin*: a key is
 * trusted because a person recorded it on this machine. `sayIdentity` is the only place that sentence
 * is built, and it never says "verified identity" for a key nobody pinned.
 */
import { createHash, createPublicKey, sign, verify } from 'node:crypto';
import type { BundleManifest } from '../bundle/index.ts';
import { canonicalJson, type EnvelopeKey } from '../envelope/index.ts';
import type { Claim } from '../../shared/claim.ts';

/** The file an attestation travels in, beside the signed manifest. */
export const ATTESTATION_FILE = 'attestation.dsse.json';

/** DSSE's own media type for an in-toto statement. The `payloadType` a verifier keys off. */
export const DSSE_PAYLOAD_TYPE = 'application/vnd.in-toto+json';

/** The in-toto statement's type, and the predicate's, which are URLs rather than free text. */
export const STATEMENT_TYPE = 'https://in-toto.io/Statement/v1';
export const PREDICATE_TYPE = 'https://kepler.dev/attestation/claim/v1';

/**
 * What the predicate carries, in the order it is written.
 *
 * The layout is part of the claim: a verifier has to read the same three fields this build wrote, so
 * the list is exported and printed by the verifier one line at a time.
 */
export const PREDICATE_FIELDS = ['claim', 'evidence', 'recompute', 'signedBy'] as const;

/** What `kepler verify` measured, which the signature then covers. */
export interface RecomputeResult {
  /** True when every file hashed as the manifest said, the root recomputed and the claim id matched. */
  readonly ok: boolean;
  /** The number of files the manifest lists and the number that matched. */
  readonly files: number;
  readonly matched: number;
  /** The recomputed root and claim id, so a reader can compare rather than trust. */
  readonly root: string;
  readonly claimId: string;
  /** The sentence the verifier would print, so the signature covers the verdict as well as the facts. */
  readonly verdict: string;
}

/** The in-toto statement this build signs. */
export interface Statement {
  readonly _type: typeof STATEMENT_TYPE;
  readonly subject: readonly { readonly name: string; readonly digest: { readonly blake3: string } }[];
  readonly predicateType: typeof PREDICATE_TYPE;
  readonly predicate: {
    readonly claim: { readonly id: string; readonly status: string; readonly pins: number };
    readonly evidence: { readonly root: string; readonly files: number };
    readonly recompute: RecomputeResult;
    readonly signedBy: {
      readonly signer: string;
      readonly fingerprint: string;
      /** Whether a person was at the machine, and how they were asked. `kepler verify` refuses a no. */
      readonly human: { readonly present: boolean; readonly how: string };
    };
  };
}

/** A DSSE envelope: the payload and the signatures over its pre-authentication encoding. */
export interface DsseEnvelope {
  readonly payloadType: string;
  /** base64 of the statement's canonical JSON. */
  readonly payload: string;
  readonly signatures: readonly { readonly keyid: string; readonly sig: string }[];
}

/**
 * DSSE's pre-authentication encoding, byte for byte.
 *
 * `DSSEv1 <len(type)> <type> <len(payload)> <payload>`, with the lengths in ASCII decimal. It exists
 * so that a signature can never be moved from one envelope to another by concatenation, and a
 * verifier that builds it differently is verifying a different document.
 */
export function pae(payloadType: string, payload: Uint8Array): Buffer {
  const type = Buffer.from(payloadType, 'utf8');
  return Buffer.concat([
    Buffer.from(`DSSEv1 ${type.length} `, 'utf8'),
    type,
    Buffer.from(` ${payload.length} `, 'utf8'),
    Buffer.from(payload),
  ]);
}

/** The fingerprint the envelope's `keyid` carries: the same one the manifest's signature prints. */
export function keyId(publicKey: string): string {
  return createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex').slice(0, 16);
}

/** The statement for a bundle, from the facts it and its recompute actually carry. */
export function statementOf(options: {
  readonly claim: Claim;
  readonly manifest: BundleManifest;
  readonly recompute: RecomputeResult;
  readonly signer: string;
  readonly fingerprint: string;
  readonly name: string;
  readonly human: { readonly present: boolean; readonly how: string };
}): Statement {
  return {
    _type: STATEMENT_TYPE,
    subject: [{ name: options.name, digest: { blake3: options.manifest.root } }],
    predicateType: PREDICATE_TYPE,
    predicate: {
      claim: { id: options.claim.id, status: options.claim.status, pins: options.claim.pins?.length ?? 0 },
      evidence: { root: options.manifest.root, files: options.manifest.files.length },
      recompute: options.recompute,
      signedBy: { signer: options.signer, fingerprint: options.fingerprint, human: options.human },
    },
  };
}

/**
 * Sign a statement into a DSSE envelope.
 *
 * This is the only function in the build that produces a signature, and it takes a key rather than
 * asking for one: the caller has to have obtained that key through `signingKey`, which on macOS is the
 * login keychain and therefore a prompt. Nothing here reaches for a key of its own, which is what keeps
 * "the agent cannot sign without a human" a property of the code rather than something a lane
 * remembers. `tests/attestation.test.ts` asserts that no other source file imports `node:crypto`'s
 * `sign`, so a second signing path cannot appear quietly.
 */
export function signStatement(statement: Statement, key: EnvelopeKey, publicKey: string): DsseEnvelope {
  const payload = Buffer.from(canonicalJson(statement), 'utf8');
  const signature = sign(null, pae(DSSE_PAYLOAD_TYPE, payload), key.privateKey);
  return {
    payloadType: DSSE_PAYLOAD_TYPE,
    payload: payload.toString('base64'),
    signatures: [{ keyid: keyId(publicKey), sig: signature.toString('base64') }],
  };
}

/**
 * Why the attestation behind these bytes is refused, in the words `kepler verify` prints, or null
 * when it stands.
 *
 * This rule exists twice by necessity: `kepler verify` is a standalone program a stranger runs with
 * plain node on a machine with nothing installed, and it cannot import this module. So the sentences
 * here are the same sentences, and `tests/registry.test.ts` holds the registry's report to the
 * verifier's output over the same bundles, refusal included. Where they disagree, the tests are red.
 *
 * The rule that must never be relaxed is the human one. A signature an agent can make on its own is
 * a signature a stranger should not credit, so a statement that does not say a person was at the
 * machine is refused by name rather than accepted with a smaller claim.
 */
export function attestationRefusal(options: {
  readonly attestation: unknown;
  readonly publicKey: string | null;
  readonly facts: { readonly root: string; readonly claimId: string };
}): string | null {
  if (options.attestation === null || typeof options.attestation !== 'object') {
    return 'this bundle carries no attestation: a signature over a manifest names the files and not what was asserted about them';
  }
  const envelope = options.attestation as Partial<DsseEnvelope>;
  if (envelope.payloadType !== DSSE_PAYLOAD_TYPE) {
    return `the attestation's payloadType is ${String(envelope.payloadType)}, and this program reads ${DSSE_PAYLOAD_TYPE}`;
  }
  const signature = Array.isArray(envelope.signatures) ? envelope.signatures[0] : undefined;
  if (signature === undefined) return 'the attestation carries no signature';
  const read = statementIn(envelope as DsseEnvelope);
  if (read.statement === null) return read.refusal;
  if (options.publicKey === null) {
    return 'the attestation names no key to check it against, and an unverifiable attestation is a document rather than evidence';
  }
  let covered = false;
  try {
    const key = createPublicKey({ key: Buffer.from(options.publicKey, 'base64'), format: 'der', type: 'spki' });
    covered = verify(
      null,
      pae(DSSE_PAYLOAD_TYPE, Buffer.from(String(envelope.payload ?? ''), 'base64')),
      key,
      Buffer.from(String(signature.sig ?? ''), 'base64'),
    );
  } catch (error) {
    return `the attestation's key does not parse: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (!covered) {
    return 'the attestation signature does not cover its payload: the statement was edited after signing';
  }
  const predicate = read.statement.predicate ?? ({} as Statement['predicate']);
  if (predicate.evidence?.root !== options.facts.root) {
    return `the signed evidence root is ${String(predicate.evidence?.root)}, and these files give ${options.facts.root}`;
  }
  if (predicate.claim?.id !== options.facts.claimId) {
    return `the signed claim id is ${String(predicate.claim?.id)}, and the claim inside is ${options.facts.claimId}`;
  }
  if (predicate.signedBy?.human?.present !== true) {
    return 'the signed statement says no person was at the machine, so this signature records a key rather than a decision: a signature an agent can make is one a stranger should not trust';
  }
  if (predicate.recompute?.ok !== true) {
    return 'the signed statement records a recompute that did not pass, so what it attests is a failed check rather than a measured result';
  }
  return null;
}

/** The statement inside an envelope, or the reason it is not a statement this build understands. */
export function statementIn(envelope: DsseEnvelope): { statement: Statement | null; refusal: string | null } {
  if (envelope.payloadType !== DSSE_PAYLOAD_TYPE) {
    return { statement: null, refusal: `the envelope's payloadType is ${envelope.payloadType}, and this build signs and reads ${DSSE_PAYLOAD_TYPE}` };
  }
  try {
    const parsed = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8')) as Statement;
    if (parsed._type !== STATEMENT_TYPE) {
      return { statement: null, refusal: `the statement's type is ${String(parsed._type)}, and this build reads ${STATEMENT_TYPE}` };
    }
    if (parsed.predicateType !== PREDICATE_TYPE) {
      return { statement: null, refusal: `the predicate's type is ${String(parsed.predicateType)}, and this build reads ${PREDICATE_TYPE}` };
    }
    return { statement: parsed, refusal: null };
  } catch (error) {
    return { statement: null, refusal: `the payload is not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
}
