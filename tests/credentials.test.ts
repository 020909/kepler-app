// @vitest-environment node
/**
 * The person's own credential: in the keychain, on stdin, and nowhere else.
 *
 * The environment variables were how tonight's numbers were produced, and they are a developer's
 * path — a stranger who installs the dmg cannot set them. So the credential moved into the login
 * keychain, and these tests hold four rules in place: an item round-trips and is replaced rather than
 * duplicated, a surface learns presence and owner but never the key, a missing credential refuses
 * *before* anything is sent, and the secret never rides in an argv where `ps` can read it.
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
 */
function fakeKeychain(): { run: KeychainRun; calls: Call[]; items: Map<string, { account: string; secret: string }> } {
  const calls: Call[] = [];
  const items = new Map<string, { account: string; secret: string }>();
  const answer = (code: number, stdout = '', stderr = ''): KeychainAnswer => ({ code, stdout, stderr });
  const flag = (args: readonly string[], name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args[at + 1];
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
      items.set(word('-s'), { account: word('-a'), secret: word('-w') });
      return answer(0);
    }
    if (args[0] === 'find-generic-password') {
      const item = items.get(service);
      if (item === undefined) return answer(44, '', 'could not be found in the keychain');
      if (args.includes('-w')) return answer(0, `${item.secret}\n`);
      return answer(0, `    "acct"<blob>="${item.account}"\n`);
    }
    if (args[0] === 'delete-generic-password') {
      const item = items.get(service);
      if (item === undefined || (account !== '' && item.account !== account)) {
        return answer(44, '', 'could not be found in the keychain');
      }
      items.delete(service);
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

    /** One item, because the keychain keys on service *and* account and `-U` matches both. */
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
