// @vitest-environment node
/**
 * The person's own credential: in the keychain, on stdin, and nowhere else.
 *
 * The environment variables were how tonight's numbers were produced, and they are a developer's
 * path — a stranger who installs the dmg cannot set them. So the credential moved into the login
 * keychain, and these tests hold five rules in place: an item round-trips and is replaced rather than
 * duplicated, a second account does not delete the first, a read and a presence check name the
 * account they mean rather than taking whichever item `security` finds first, a surface learns
 * presence and owner but never the key, a missing credential refuses *before* anything is sent, and
 * the secret never rides in an argv where `ps` can read it.
 *
 * The keychain is an in-memory `security` with the same argument shapes and the same item keying, so
 * the suite neither spawns a process nor writes over the credential the person using this machine
 * actually saved — and the last rule, that the secret is passed on stdin, is asserted on the recorded
 * arguments rather than trusted.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RemoteJob } from '../src/shared/remote.ts';
import type { KeychainAnswer, KeychainRun } from '../src/main/keychain/index.ts';
import { credentialStatus, forgetInKeychain, keychainCredential, storeInKeychain } from '../src/main/credentials/index.ts';

const SERVICE = 'kepler-kaggle';
const SECRET = 'not-a-real-kaggle-key-1234';

interface Call {
  readonly args: readonly string[];
  readonly input: string | undefined;
}

/**
 * `security`, in memory: the three verbs this build uses, keyed the way the real one keys an item —
 * on service *and* account — and returning the real one's failure code for a missing item.
 *
 * The keying matters as much as the verbs. A fake that keyed on the service alone would pass a
 * single-account build and a multi-account one alike, which is how the defect this suite now holds
 * shut survived: `find-generic-password -s` answers with the first item it finds, so a service with
 * two items cannot be read by naming the service and hoping.
 */
function fakeKeychain(): { run: KeychainRun; calls: Call[]; items: Map<string, { account: string; secret: string }> } {
  const calls: Call[] = [];
  const items = new Map<string, { account: string; secret: string }>();
  const keyOf = (service: string, account: string): string => `${service}\u0000${account}`;
  const answer = (code: number, stdout = '', stderr = ''): KeychainAnswer => ({ code, stdout, stderr });
  const flag = (args: readonly string[], name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args[at + 1];
  };
  /** The first item under the service, in insertion order, which is what `-s` alone answers. */
  const firstUnder = (service: string): { account: string; secret: string } | undefined => {
    for (const [key, item] of items) if (key.startsWith(`${service}\u0000`)) return item;
    return undefined;
  };
  const run: KeychainRun = async (args, input) => {
    calls.push({ args: [...args], input });
    const service = flag(args, '-s') ?? '';
    const account = flag(args, '-a') ?? '';
    if (args[0] === '-i') {
      /** The interpreter form: one command line on stdin, the secret inside it and never in an argv. */
      const words = (input ?? '').trim().split(' ');
      const word = (name: string): string => {
        const at = words.indexOf(name);
        return at === -1 ? '' : (words[at + 1] ?? '').replace(/^"|"$/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      };
      if (words[0] !== 'add-generic-password') return answer(1, '', `unexpected command ${String(words[0])}`);
      items.set(keyOf(word('-s'), word('-a')), { account: word('-a'), secret: word('-w') });
      return answer(0);
    }
    if (args[0] === 'find-generic-password') {
      const item = account === '' ? firstUnder(service) : items.get(keyOf(service, account));
      if (item === undefined) return answer(44, '', 'could not be found in the keychain');
      if (args.includes('-w')) return answer(0, `${item.secret}\n`);
      return answer(0, `    "acct"<blob>="${item.account}"\n`);
    }
    if (args[0] === 'delete-generic-password') {
      if (account === '') {
        const item = firstUnder(service);
        if (item === undefined) return answer(44, '', 'could not be found in the keychain');
        items.delete(keyOf(service, item.account));
        return answer(0);
      }
      if (!items.delete(keyOf(service, account))) return answer(44, '', 'could not be found in the keychain');
      return answer(0);
    }
    return answer(1, '', `unexpected verb ${String(args[0])}`);
  };
  return { run, calls, items };
}

let workspace: string;
let keychain: ReturnType<typeof fakeKeychain>;
const job: RemoteJob = { env: 'gym_pusht/PushT-v0', episodes: 1, seed: 1000, policy: 'expert', params: { contact: 65 } };

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-credential-'));
});

afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('the keychain item', () => {
  it('keeps a credential and hands it back, and forgets it when asked', async () => {
    keychain = fakeKeychain();
    expect(await keychainCredential(keychain.run)).toBeNull();

    await storeInKeychain({ username: 'somebody', key: SECRET }, keychain.run);
    expect(await keychainCredential(keychain.run)).toEqual({ username: 'somebody', key: SECRET });

    expect(await forgetInKeychain(keychain.run)).toBe(true);
    expect(await keychainCredential(keychain.run)).toBeNull();
    expect(await forgetInKeychain(keychain.run)).toBe(false);
  });

  it('replaces an item rather than adding a second one, even under a new username', async () => {
    keychain = fakeKeychain();
    await storeInKeychain({ username: 'first', key: SECRET }, keychain.run);
    await storeInKeychain({ username: 'second', key: `${SECRET}-second` }, keychain.run);

    /**
     * One item, because this service holds exactly one and `storeInKeychain` clears it before the
     * write. A changed username is a different (service, account) pair, so without that clear the
     * old username's item would survive and `find-generic-password -s` would answer with whichever
     * it found first. A service that holds several accounts, such as the provider keys, keeps them
     * by doing the opposite: a write deletes only its own account.
     */
    expect([...keychain.items.values()]).toEqual([{ account: 'second', secret: `${SECRET}-second` }]);
    expect(await keychainCredential(keychain.run)).toEqual({ username: 'second', key: `${SECRET}-second` });
  });

  it('passes the secret on stdin and never in an argv', async () => {
    keychain = fakeKeychain();
    await storeInKeychain({ username: 'somebody', key: SECRET }, keychain.run);

    const write = keychain.calls.find((call) => call.args[0] === '-i');
    expect(write).toBeDefined();
    /** A process listing is readable by anything running as this person: the key is not in one. */
    expect(write?.args.join(' ')).toBe('-i');
    /** The interpreter gets the whole command on stdin, and `-w` takes the secret from there. */
    expect(write?.input).toBe(`add-generic-password -U -a "somebody" -s "${SERVICE}" -w "${SECRET}"\n`);

    /** Reading it back asks for the secret through `-w`, and the value arrives on stdout. */
    expect(await keychainCredential(keychain.run)).toEqual({ username: 'somebody', key: SECRET });
    const reads = keychain.calls.filter((call) => call.args[0] === 'find-generic-password');
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) {
      expect(read.args.join(' ')).not.toContain(SECRET);
      expect(read.input).toBeUndefined();
    }
  });

  it('refuses an empty half instead of saving one', async () => {
    keychain = fakeKeychain();
    await expect(storeInKeychain({ username: '  ', key: SECRET }, keychain.run)).rejects.toThrow(/needs an account and a secret/);
    await expect(storeInKeychain({ username: 'somebody', key: ' ' }, keychain.run)).rejects.toThrow(/needs an account and a secret/);
    expect(keychain.items.size).toBe(0);
  });

  it('keeps the provider key and the Kaggle key in separate items', async () => {
    const { writeSecret, readSecret, clearSecrets } = await import('../src/main/keychain/index.ts');
    keychain = fakeKeychain();
    await storeInKeychain({ username: 'somebody', key: SECRET }, keychain.run);
    await writeSecret('kepler-provider-key', 'somebody', 'provider-secret', keychain.run);

    expect(await readSecret('kepler-provider-key', { run: keychain.run })).toBe('provider-secret');
    expect(await keychainCredential(keychain.run)).toEqual({ username: 'somebody', key: SECRET });

    /** Forgetting one credential is not forgetting the other. */
    expect(await clearSecrets(SERVICE, keychain.run)).toBe(true);
    expect(await readSecret('kepler-provider-key', { run: keychain.run })).toBe('provider-secret');
  });
});

/**
 * One service, two accounts, which is what the provider keys are: `kepler-provider-key` holds one
 * item per provider, and the defect these tests hold shut was that saving the second one deleted the
 * first and that reading the second one answered with the first.
 */
describe('the keychain with two accounts under one service', () => {
  const PROVIDERS = 'kepler-provider-key';
  const ANTHROPIC = 'sk-ant-not-a-real-key-1234';
  const OPENAI = 'sk-openai-not-a-real-key-5678';

  it('saving a second account leaves the first readable, and both are present', async () => {
    const { writeSecret, readSecret, hasSecret } = await import('../src/main/keychain/index.ts');
    keychain = fakeKeychain();

    await writeSecret(PROVIDERS, 'anthropic', ANTHROPIC, keychain.run);
    await writeSecret(PROVIDERS, 'openai', OPENAI, keychain.run);

    /** Two items, because a write deletes its own account and no other. */
    expect([...keychain.items.values()]).toEqual([
      { account: 'anthropic', secret: ANTHROPIC },
      { account: 'openai', secret: OPENAI },
    ]);
    expect(await readSecret(PROVIDERS, { account: 'anthropic', run: keychain.run })).toBe(ANTHROPIC);
    expect(await readSecret(PROVIDERS, { account: 'openai', run: keychain.run })).toBe(OPENAI);
    expect(await hasSecret(PROVIDERS, { account: 'anthropic', run: keychain.run })).toBe(true);
    expect(await hasSecret(PROVIDERS, { account: 'openai', run: keychain.run })).toBe(true);
    expect(await hasSecret(PROVIDERS, { account: 'nobody', run: keychain.run })).toBe(false);
  });

  it('names the account to security rather than taking whichever item it finds first', async () => {
    const { writeSecret, readSecret, hasSecret } = await import('../src/main/keychain/index.ts');
    keychain = fakeKeychain();
    await writeSecret(PROVIDERS, 'anthropic', ANTHROPIC, keychain.run);
    await writeSecret(PROVIDERS, 'openai', OPENAI, keychain.run);
    keychain.calls.length = 0;

    expect(await readSecret(PROVIDERS, { account: 'openai', run: keychain.run })).toBe(OPENAI);
    expect(await hasSecret(PROVIDERS, { account: 'openai', run: keychain.run })).toBe(true);

    /** `-a` is the whole fix: without it the answer is whichever item `security` reached first. */
    const reads = keychain.calls.filter((call) => call.args[0] === 'find-generic-password');
    expect(reads).toHaveLength(2);
    for (const read of reads) {
      expect(read.args).toContain('-a');
      expect(read.args[read.args.indexOf('-a') + 1]).toBe('openai');
      expect(read.args.join(' ')).not.toContain(OPENAI);
    }
    /** Presence is answered without reading the secret out at all. */
    expect(reads[1]?.args).not.toContain('-w');
  });

  it('deletes one account and leaves the other, and clearSecrets removes them all', async () => {
    const { writeSecret, readSecret, hasSecret, deleteSecret, clearSecrets } = await import(
      '../src/main/keychain/index.ts'
    );
    keychain = fakeKeychain();
    await writeSecret(PROVIDERS, 'anthropic', ANTHROPIC, keychain.run);
    await writeSecret(PROVIDERS, 'openai', OPENAI, keychain.run);

    expect(await deleteSecret(PROVIDERS, { account: 'anthropic', run: keychain.run })).toBe(true);
    expect(await hasSecret(PROVIDERS, { account: 'anthropic', run: keychain.run })).toBe(false);
    expect(await readSecret(PROVIDERS, { account: 'openai', run: keychain.run })).toBe(OPENAI);

    expect(await clearSecrets(PROVIDERS, keychain.run)).toBe(true);
    expect(keychain.items.size).toBe(0);
    expect(await hasSecret(PROVIDERS, { run: keychain.run })).toBe(false);
  });

  it('re-saving an account replaces it rather than adding a third', async () => {
    const { writeSecret, readSecret } = await import('../src/main/keychain/index.ts');
    keychain = fakeKeychain();
    await writeSecret(PROVIDERS, 'anthropic', ANTHROPIC, keychain.run);
    await writeSecret(PROVIDERS, 'openai', OPENAI, keychain.run);
    await writeSecret(PROVIDERS, 'openai', `${OPENAI}-rotated`, keychain.run);

    expect(keychain.items.size).toBe(2);
    expect(await readSecret(PROVIDERS, { account: 'openai', run: keychain.run })).toBe(`${OPENAI}-rotated`);
    expect(await readSecret(PROVIDERS, { account: 'anthropic', run: keychain.run })).toBe(ANTHROPIC);
  });
});

describe('what a surface may know', () => {
  it('says who and where, and carries no part of the key', async () => {
    keychain = fakeKeychain();
    await storeInKeychain({ username: 'somebody', key: SECRET }, keychain.run);

    const status = await credentialStatus({}, keychain.run);
    expect(status).toEqual({ present: true, username: 'somebody', source: 'keychain' });
    /** The signature is the rule: there is no field the key could travel in. */
    expect(Object.keys(status).sort()).toEqual(['present', 'source', 'username']);
    expect(JSON.stringify(status)).not.toContain(SECRET);
    expect(JSON.stringify(status)).not.toContain(SECRET.slice(0, 6));
  });

  it('is absent when nothing is there, rather than throwing', async () => {
    keychain = fakeKeychain();
    expect(await credentialStatus({}, keychain.run)).toEqual({ present: false, username: null, source: null });
  });

  it('reads the environment first, so a developer path still works', async () => {
    keychain = fakeKeychain();
    await storeInKeychain({ username: 'keychain-owner', key: SECRET }, keychain.run);
    const status = await credentialStatus({ KAGGLE_USERNAME: 'env-owner', KAGGLE_KEY: 'env-key' }, keychain.run);
    expect(status).toEqual({ present: true, username: 'env-owner', source: 'environment' });
  });
});

describe('the credential the driver reads', () => {
  it('reads the keychain when neither a variable nor a file is there', async () => {
    const { readKaggleCredential } = await import('../src/main/remote/kaggle.ts');
    keychain = fakeKeychain();
    await storeInKeychain({ username: 'somebody', key: SECRET }, keychain.run);
    const saved = [process.env['KAGGLE_USERNAME'], process.env['KAGGLE_KEY']] as const;
    delete process.env['KAGGLE_USERNAME'];
    delete process.env['KAGGLE_KEY'];
    try {
      expect(await readKaggleCredential(workspace, keychain.run)).toEqual({ username: 'somebody', key: SECRET });
    } finally {
      if (saved[0] !== undefined) process.env['KAGGLE_USERNAME'] = saved[0];
      if (saved[1] !== undefined) process.env['KAGGLE_KEY'] = saved[1];
    }
  });

  it('refuses by naming all three places, and sends nothing anywhere', async () => {
    const { KaggleDriver, readKaggleCredential } = await import('../src/main/remote/kaggle.ts');
    keychain = fakeKeychain();
    const saved = [process.env['KAGGLE_USERNAME'], process.env['KAGGLE_KEY']] as const;
    delete process.env['KAGGLE_USERNAME'];
    delete process.env['KAGGLE_KEY'];

    let calls = 0;
    const driver = new KaggleDriver({
      slug: 'somebody/kepler-fit-none',
      runner: 'print(1)',
      credential: () => readKaggleCredential(workspace, keychain.run),
      fetch: (async () => {
        calls += 1;
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });

    try {
      const refused = await driver.submit(job, workspace).then(() => null).catch((error: unknown) => error as Error);
      expect(refused).not.toBeNull();
      expect(refused?.message).toContain('no Kaggle credential');
      expect(refused?.message).toContain('Kaggle credentials');
      expect(refused?.message).toContain('KAGGLE_USERNAME and KAGGLE_KEY');
      expect(refused?.message).toContain(path.join(workspace, '.kaggle', 'kaggle.json'));
      expect(refused?.message).toContain('nothing was sent anywhere');
      /** The refusal is before the first request, which is the whole point of refusing. */
      expect(calls).toBe(0);
    } finally {
      if (saved[0] !== undefined) process.env['KAGGLE_USERNAME'] = saved[0];
      if (saved[1] !== undefined) process.env['KAGGLE_KEY'] = saved[1];
    }
  });

  it('keeps the key out of every failure it raises, even when the service quotes it back', async () => {
    const { KaggleDriver } = await import('../src/main/remote/kaggle.ts');
    keychain = fakeKeychain();
    await storeInKeychain({ username: 'somebody', key: SECRET }, keychain.run);

    const sent: string[] = [];
    const driver = new KaggleDriver({
      slug: 'somebody/kepler-fit-revoked',
      runner: 'print(1)',
      credential: async () => ({ username: 'somebody', key: SECRET }),
      fetch: (async (url: string, init: RequestInit) => {
        /** Only the path and method are kept: the header carries the key by necessity, and is not a record. */
        sent.push(`${String(url)} ${init.method ?? 'GET'}`);
        return new Response(`invalid credentials: ${SECRET}`, { status: 403 });
      }) as unknown as typeof fetch,
    });

    const failed = await driver.submit(job, workspace).then(() => null).catch((error: unknown) => error as Error);
    expect(failed).not.toBeNull();
    /** Kaggle's own words, with the key it quoted back replaced rather than repeated. */
    expect(failed?.message).toContain('403');
    expect(failed?.message).toContain('invalid credentials');
    expect(failed?.message).toContain('[redacted]');
    expect(failed?.message).not.toContain(SECRET);
    expect(sent).toEqual(['https://www.kaggle.com/api/v1/kernels/push POST']);
  });
});
