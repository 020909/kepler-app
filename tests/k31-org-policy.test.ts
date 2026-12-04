import { createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { armRefusal } from '../src/main/deploy/arm.ts';
import { canonicalJson } from '../src/main/claim/index.ts';
import { armerRefusal, policyOf, providerRefusal, readOrgPolicy, remoteRefusal, ORG_FILE, type OrgPolicy } from '../src/main/org/index.ts';

/** What scripts/sign-org-policy.mjs does: Ed25519 over the canonical JSON of the policy without its signature. */
function signPolicy(policy: OrgPolicy, privateKey: KeyObject): Record<string, unknown> {
  const value = sign(null, Buffer.from(canonicalJson(policy), 'utf8'), privateKey).toString('base64');
  const publicKey = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
  return { ...policy, signature: { publicKey, value } };
}

async function project(body: unknown): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'kepler-org-'));
  await mkdir(path.join(root, '.kepler'), { recursive: true });
  await writeFile(path.join(root, ORG_FILE), typeof body === 'string' ? body : JSON.stringify(body));
  return root;
}

const READY = { acknowledged: true, envelopeFindings: 0, dryRunPassed: true };

describe('org policy (K31, M9)', () => {
  it('reads no policy as no restriction', async () => {
    const reading = await readOrgPolicy(await mkdtemp(path.join(tmpdir(), 'kepler-org-')));
    expect(reading.signature).toBe('none');
    expect(providerRefusal(reading.policy, { kind: 'anthropic', model: 'claude-x' })).toBeNull();
    expect(armRefusal(READY, { policy: reading.policy, actor: 'anyone' })).toBeNull();
  });

  it('applies an unsigned policy and says it is unsigned', async () => {
    const reading = await readOrgPolicy(await project({ version: 1, org: 'Acme', allowedProviders: ['local'] }));
    expect(reading.signature).toBe('unsigned');
    expect(reading.line).toBe('Acme policy · unsigned');
    expect(providerRefusal(reading.policy, { kind: 'anthropic', model: 'claude-x' })).toMatch(/allows local, not anthropic/);
    expect(providerRefusal(reading.policy, { kind: 'local', model: 'qwen2.5' })).toBeNull();
  });

  it('verifies a signed policy and catches an edit after signing', async () => {
    const { privateKey } = generateKeyPairSync('ed25519');
    const signed = signPolicy(policyOf({ org: 'Acme', allowedModels: ['claude-*'], cloud: true }), privateKey);
    const good = await readOrgPolicy(await project(signed));
    expect(good.signature).toBe('signed');
    expect(good.signer).not.toBeNull();
    expect(providerRefusal(good.policy, { kind: 'anthropic', model: 'claude-sonnet' })).toBeNull();
    expect(providerRefusal(good.policy, { kind: 'openai', model: 'gpt-5' })).toMatch(/does not allow the model gpt-5/);

    const edited = await readOrgPolicy(await project({ ...signed, allowedModels: ['*'] }));
    expect(edited.signature).toBe('invalid');
    expect(edited.problem).toMatch(/edited after signing/);
  });

  it('fails closed when the file is not JSON', async () => {
    const reading = await readOrgPolicy(await project('{ not json'));
    expect(reading.signature).toBe('invalid');
    expect(providerRefusal(reading.policy, { kind: 'openai', model: 'gpt' })).toMatch(/no hosted model/);
    expect(remoteRefusal(reading.policy, 'kaggle')).toMatch(/nothing is sent to Kaggle/);
    expect(armerRefusal(reading.policy, 'alice')).toMatch(/lets nobody arm/);
  });

  it('refuses hosted models when cloud is off, and remote jobs when remote compute is off', () => {
    const policy = policyOf({ org: 'Lab', cloud: false, remoteCompute: false });
    expect(providerRefusal(policy, { kind: 'gemini', model: 'gemini-2.5-flash' })).toBe("Lab's policy allows no hosted model, so the agent can use only a model on this machine");
    expect(providerRefusal(policy, { kind: 'local', model: 'qwen' })).toBeNull();
    expect(remoteRefusal(policy, 'kaggle')).toMatch(/keeps every job on this machine/);
    expect(remoteRefusal(policy, 'local')).toBeNull();
  });

  it('lets only named people arm hardware, ahead of the other checks', () => {
    const policy = policyOf({ org: 'Lab', armers: ['alice'] });
    expect(armRefusal(READY, { policy, actor: 'alice' })).toBeNull();
    expect(armRefusal(READY, { policy, actor: 'bob' })).toBe("this target is not armed: Lab's policy lets alice arm hardware, not bob");
    expect(armRefusal({ ...READY, acknowledged: false }, { policy, actor: 'alice' })).toMatch(/not acknowledged/);
  });

  it('verifies a policy signed by scripts/sign-org-policy.mjs', async () => {
    const root = await project({ version: 1, org: 'Acme', cloud: false, armers: ['alice'] });
    const keyFile = path.join(root, 'org-key.pem');
    const { privateKey } = generateKeyPairSync('ed25519');
    await writeFile(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }));
    execFileSync(process.execPath, [path.resolve('scripts/sign-org-policy.mjs'), path.join(root, ORG_FILE), keyFile]);
    const reading = await readOrgPolicy(root);
    expect(reading.signature).toBe('signed');
    expect(reading.line).toMatch(/^Acme policy · signed /);
    expect(armerRefusal(reading.policy, 'bob')).toMatch(/lets alice arm/);
  });
});
