/**
 * Enterprise controls without a server (K31, M9): `.kepler/org.json` in a project.
 *
 *   {
 *     "version": 1,
 *     "org": "Acme Robotics",
 *     "allowedProviders": ["local", "anthropic"],   // the agent may use only these
 *     "allowedModels": ["claude-*", "qwen2.5-*"],    // and only models matching these
 *     "cloud": false,                                // no hosted model at all
 *     "telemetry": false,
 *     "armers": ["alice", "bob"],                    // who may arm hardware (macOS user names)
 *     "remoteCompute": false,                        // no job goes to Kaggle
 *     "signature": { "publicKey": "<spki der base64>", "value": "<ed25519 base64>" }
 *   }
 *
 * Every field is a restriction: an absent field restricts nothing, so a policy can only make Kepler
 * stricter than it already is. The signature is an Ed25519 signature over the canonical JSON of the
 * policy without its `signature` field; a signed policy names the key it was signed with, so a lab
 * can tell its own policy from one someone edited. An unsigned policy still applies (it only takes
 * permissions away) and says it is unsigned.
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { canonicalJson } from '../claim/index.ts';

export interface OrgPolicy {
  readonly version: 1;
  readonly org: string | null;
  readonly allowedProviders: readonly string[] | null;
  readonly allowedModels: readonly string[] | null;
  readonly cloud: boolean | null;
  readonly telemetry: boolean | null;
  readonly armers: readonly string[] | null;
  /** false: no job leaves this machine for remote compute (Kaggle). */
  readonly remoteCompute: boolean | null;
}

export interface OrgReading {
  readonly policy: OrgPolicy | null;
  /** 'none' when there is no file, 'unsigned', 'signed' with a good signature, 'invalid' when it does not verify. */
  readonly signature: 'none' | 'unsigned' | 'signed' | 'invalid';
  /** The signing key's fingerprint, when signed. */
  readonly signer: string | null;
  readonly problem: string | null;
  readonly line: string;
}

export const ORG_FILE = path.join('.kepler', 'org.json');

const strings = (value: unknown): string[] | null => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : null);

export function policyOf(raw: Record<string, unknown>): OrgPolicy {
  return {
    version: 1,
    org: typeof raw['org'] === 'string' ? raw['org'] : null,
    allowedProviders: strings(raw['allowedProviders']),
    allowedModels: strings(raw['allowedModels']),
    cloud: typeof raw['cloud'] === 'boolean' ? raw['cloud'] : null,
    telemetry: typeof raw['telemetry'] === 'boolean' ? raw['telemetry'] : null,
    armers: strings(raw['armers']),
    remoteCompute: typeof raw['remoteCompute'] === 'boolean' ? raw['remoteCompute'] : null,
  };
}

function fingerprint(publicKey: KeyObject): string {
  return publicKey.export({ format: 'der', type: 'spki' }).toString('base64').slice(-16);
}

/** Kepler only verifies. A lab signs its policy with `node scripts/sign-org-policy.mjs <org.json> <ed25519-key.pem>`. */
export async function readOrgPolicy(root: string | null): Promise<OrgReading> {
  if (root === null) return { policy: null, signature: 'none', signer: null, problem: null, line: 'No org policy' };
  const text = await readFile(path.join(root, ORG_FILE), 'utf8').catch(() => null);
  if (text === null) return { policy: null, signature: 'none', signer: null, problem: null, line: 'No org policy' };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /** A policy that does not parse fails closed: nothing hosted, nobody arms. */
    const closed: OrgPolicy = { version: 1, org: null, allowedProviders: ['local'], allowedModels: null, cloud: false, telemetry: false, armers: [], remoteCompute: false };
    return { policy: closed, signature: 'invalid', signer: null, problem: `${ORG_FILE} is not JSON, so Kepler applies the strictest policy until it is fixed`, line: 'Org policy unreadable · strictest applied' };
  }
  const policy = policyOf(raw);
  const signature = raw['signature'] as { publicKey?: unknown; value?: unknown } | undefined;
  if (signature === undefined) {
    return { policy, signature: 'unsigned', signer: null, problem: null, line: `${policy.org ?? 'Org'} policy · unsigned` };
  }
  try {
    const key = createPublicKey({ key: Buffer.from(String(signature.publicKey), 'base64'), format: 'der', type: 'spki' });
    const ok = verify(null, Buffer.from(canonicalJson(policy), 'utf8'), key, Buffer.from(String(signature.value), 'base64'));
    return ok
      ? { policy, signature: 'signed', signer: fingerprint(key), problem: null, line: `${policy.org ?? 'Org'} policy · signed ${fingerprint(key)}` }
      : { policy, signature: 'invalid', signer: null, problem: `${ORG_FILE}'s signature does not match its contents: it was edited after signing`, line: 'Org policy · signature does not match' };
  } catch {
    return { policy, signature: 'invalid', signer: null, problem: `${ORG_FILE}'s signature cannot be read`, line: 'Org policy · signature unreadable' };
  }
}

function matches(pattern: string, value: string): boolean {
  const regex = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return regex.test(value);
}

/** Why this policy refuses this provider and model, or null when it allows them. */
export function providerRefusal(policy: OrgPolicy | null, provider: { readonly kind: string; readonly model: string }): string | null {
  if (policy === null) return null;
  const org = policy.org ?? 'this organisation';
  if (policy.cloud === false && provider.kind !== 'local') return `${org}'s policy allows no hosted model, so the agent can use only a model on this machine`;
  if (policy.allowedProviders !== null && !policy.allowedProviders.includes(provider.kind)) {
    return `${org}'s policy allows ${policy.allowedProviders.join(', ') || 'no provider'}, not ${provider.kind}`;
  }
  if (policy.allowedModels !== null && !policy.allowedModels.some((pattern) => matches(pattern, provider.model))) {
    return `${org}'s policy does not allow the model ${provider.model}`;
  }
  return null;
}

/** Why this person may not arm hardware under this policy, or null. */
export function armerRefusal(policy: OrgPolicy | null, actor: string): string | null {
  if (policy === null || policy.armers === null) return null;
  return policy.armers.includes(actor) ? null : `${policy.org ?? 'this organisation'}'s policy lets ${policy.armers.length === 0 ? 'nobody' : policy.armers.join(', ')} arm hardware, not ${actor}`;
}

/** Why this policy keeps a job on this machine, or null when remote compute is allowed. */
export function remoteRefusal(policy: OrgPolicy | null, runner: string): string | null {
  if (policy === null || runner === 'local' || policy.remoteCompute !== false) return null;
  return `${policy.org ?? 'this organisation'}'s policy keeps every job on this machine, so nothing is sent to Kaggle`;
}
