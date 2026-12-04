#!/usr/bin/env node
/**
 * Sign a lab's `.kepler/org.json` (K31, M9): Ed25519 over the canonical JSON of the policy without
 * its `signature` field, which is the form Kepler verifies (src/main/org/index.ts).
 *
 *   openssl genpkey -algorithm ed25519 -out org-key.pem        # once, kept by the lab
 *   node scripts/sign-org-policy.mjs .kepler/org.json org-key.pem
 *
 * The file is rewritten in place with `signature: { publicKey, value }`. The private key never goes
 * into the file or the repository.
 */
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [file, keyFile] = process.argv.slice(2);
if (!file || !keyFile) {
  console.error('usage: node scripts/sign-org-policy.mjs <org.json> <ed25519-private-key.pem>');
  process.exit(2);
}
const canonical = (value) =>
  value === null || typeof value !== 'object'
    ? JSON.stringify(value)
    : Array.isArray(value)
      ? `[${value.map(canonical).join(',')}]`
      : `{${Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
const raw = JSON.parse(readFileSync(file, 'utf8'));
const strings = (value) => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : null);
const bool = (value) => (typeof value === 'boolean' ? value : null);
const policy = {
  version: 1,
  org: typeof raw.org === 'string' ? raw.org : null,
  allowedProviders: strings(raw.allowedProviders),
  allowedModels: strings(raw.allowedModels),
  cloud: bool(raw.cloud),
  telemetry: bool(raw.telemetry),
  armers: strings(raw.armers),
  remoteCompute: bool(raw.remoteCompute),
};
const key = createPrivateKey(readFileSync(keyFile));
const value = sign(null, Buffer.from(canonical(policy), 'utf8'), key).toString('base64');
const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64');
writeFileSync(file, `${JSON.stringify({ ...policy, signature: { publicKey, value } }, null, 2)}\n`);
console.log(`signed ${file} · key …${publicKey.slice(-16)}`);
