// @vitest-environment node
/**
 * The Kyros Labs account (7 Dec 2026): what the main process sends, what it keeps, and what it
 * refuses, against a fake server. No test here reaches the network.
 */
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AccountService, pkcePair, type SecretStore } from '../src/main/account/index.ts';
import { ACCOUNT_SERVER, initialsOf, isEmail } from '../src/shared/account.ts';

function memorySecrets(initial: string | null = null): SecretStore & { value: string | null } {
  const store = {
    value: initial,
    read: async () => store.value,
    write: async (secret: string) => {
      store.value = secret;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

type Call = { url: URL; method: string; body: unknown; headers: Record<string, string> };

function fakeServer(answer: (call: Call) => { status: number; body: unknown }): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fake = (async (input: string | URL, init?: RequestInit) => {
    const call: Call = {
      url: new URL(String(input)),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
      headers: (init?.headers ?? {}) as Record<string, string>,
    };
    calls.push(call);
    const reply = answer(call);
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fetch: fake, calls };
}

const session = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_in: 3600,
  user: { id: 'u1', email: 'ada@lab.org', app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Ada Lovelace' } },
};

describe('the Kyros Labs account', () => {
  it('makes a PKCE pair whose challenge is the S256 of the verifier', () => {
    const pair = pkcePair();
    const expected = createHash('sha256').update(pair.verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(pair.challenge).toBe(expected);
    expect(pair.verifier.length).toBeGreaterThanOrEqual(43);
  });

  it('is signed out on a fresh Mac and reaches no server to say so', async () => {
    const server = fakeServer(() => ({ status: 500, body: {} }));
    const account = new AccountService({ profile: mkdtempSync(path.join(tmpdir(), 'acct-')), secrets: memorySecrets(), openExternal: async () => undefined, fetch: server.fetch });
    expect(await account.status()).toEqual({ state: 'signed-out' });
    expect(server.calls).toHaveLength(0);
  });

  it('refuses an address that is not one before sending anything', async () => {
    const server = fakeServer(() => ({ status: 200, body: {} }));
    const account = new AccountService({ profile: mkdtempSync(path.join(tmpdir(), 'acct-')), secrets: memorySecrets(), openExternal: async () => undefined, fetch: server.fetch });
    const answer = await account.sendEmail('not an email');
    expect(answer.ok).toBe(false);
    expect(server.calls).toHaveLength(0);
  });

  it('verifies a code, keeps only the refresh token as the secret, and caches who is signed in', async () => {
    const profile = mkdtempSync(path.join(tmpdir(), 'acct-'));
    const secrets = memorySecrets();
    const server = fakeServer((call) => (call.url.pathname === '/auth/v1/verify' ? { status: 200, body: session } : { status: 404, body: {} }));
    const account = new AccountService({ profile, secrets, openExternal: async () => undefined, fetch: server.fetch });
    const answer = await account.verifyCode('ada@lab.org', '123 456');
    expect(answer.ok).toBe(true);
    expect(answer.account).toMatchObject({ state: 'signed-in', user: { email: 'ada@lab.org', name: 'Ada Lovelace' } });
    expect(server.calls[0]!.url.origin).toBe(ACCOUNT_SERVER.url);
    expect(server.calls[0]!.headers['apikey']).toBe(ACCOUNT_SERVER.publishableKey);
    expect(server.calls[0]!.body).toEqual({ type: 'email', email: 'ada@lab.org', token: '123456' });
    expect(secrets.value).toBe('refresh-1');
    const cache = readFileSync(path.join(profile, 'account.json'), 'utf8');
    expect(cache).toContain('ada@lab.org');
    expect(cache).not.toContain('refresh-1');
    expect(cache).not.toContain('access-1');
  });

  it('answers from the cache, marked offline, when the server cannot be reached', async () => {
    const profile = mkdtempSync(path.join(tmpdir(), 'acct-'));
    const secrets = memorySecrets();
    let online = true;
    const server = fakeServer(() => {
      if (!online) throw new Error('offline');
      return { status: 200, body: { ...session, expires_in: 0 } };
    });
    const account = new AccountService({ profile, secrets, openExternal: async () => undefined, fetch: server.fetch });
    await account.verifyCode('ada@lab.org', '123456');
    online = false;
    const fresh = new AccountService({ profile, secrets, openExternal: async () => undefined, fetch: server.fetch });
    expect(await fresh.status()).toMatchObject({ state: 'signed-in', offline: true, user: { email: 'ada@lab.org' } });
  });

  it('forgets a session the server no longer accepts', async () => {
    const profile = mkdtempSync(path.join(tmpdir(), 'acct-'));
    const secrets = memorySecrets('stale');
    const server = fakeServer(() => ({ status: 400, body: { error_description: 'Invalid Refresh Token' } }));
    const account = new AccountService({ profile, secrets, openExternal: async () => undefined, fetch: server.fetch });
    expect(await account.status()).toEqual({ state: 'signed-out' });
    expect(secrets.value).toBeNull();
  });

  it('remembers Continue locally, and signing out clears the keychain item and the cache', async () => {
    const profile = mkdtempSync(path.join(tmpdir(), 'acct-'));
    const secrets = memorySecrets();
    const server = fakeServer((call) => (call.url.pathname === '/auth/v1/verify' ? { status: 200, body: session } : { status: 204, body: {} }));
    const account = new AccountService({ profile, secrets, openExternal: async () => undefined, fetch: server.fetch });
    account.continueLocally();
    expect(await new AccountService({ profile, secrets, openExternal: async () => undefined, fetch: server.fetch }).status()).toEqual({ state: 'local' });
    await account.verifyCode('ada@lab.org', '123456');
    expect(await account.signOut()).toEqual({ state: 'signed-out' });
    expect(secrets.value).toBeNull();
    expect(existsSync(path.join(profile, 'account.json'))).toBe(false);
  });

  it('reads which ways in the server has switched on', async () => {
    const server = fakeServer(() => ({ status: 200, body: { external: { email: true, github: false, google: true } } }));
    const account = new AccountService({ profile: mkdtempSync(path.join(tmpdir(), 'acct-')), secrets: memorySecrets(), openExternal: async () => undefined, fetch: server.fetch });
    expect(await account.methods()).toEqual({ email: true, github: false, google: true, reachable: true });
  });

  it('names a person by two letters and checks an address', () => {
    expect(initialsOf({ name: 'Ada Lovelace', email: null })).toBe('AL');
    expect(initialsOf({ name: null, email: 'ada@lab.org' })).toBe('AL');
    expect(isEmail('ada@lab.org')).toBe(true);
    expect(isEmail('ada@lab')).toBe(false);
  });
  it('signs in through the browser only with the state it sent, and rotates the token the site held', async () => {
    const secrets = memorySecrets();
    const opened: string[] = [];
    const server = fakeServer((call) =>
      call.url.pathname === '/auth/v1/token' && call.url.searchParams.get('grant_type') === 'refresh_token'
        ? { status: 200, body: { ...session, refresh_token: 'refresh-rotated' } }
        : { status: 404, body: {} },
    );
    const account = new AccountService({
      profile: mkdtempSync(path.join(tmpdir(), 'acct-')),
      secrets,
      openExternal: async (url) => {
        opened.push(url);
      },
      fetch: server.fetch,
      signinUrl: 'https://kyroslabs.tech/signin',
    });
    try {
      const answer = await account.browser();
      expect(answer.ok).toBe(true);
      const url = new URL(opened[0]!);
      expect(url.origin + url.pathname).toBe('https://kyroslabs.tech/signin');
      expect(url.searchParams.get('port')).toBe('54917');
      const state = url.searchParams.get('state')!;
      expect(state.length).toBeGreaterThanOrEqual(32);

      await expect(account.handoff('not-the-state', 'refresh-site')).rejects.toThrow(/not started from this Kepler/);
      expect(server.calls).toHaveLength(0);

      const signed = await account.handoff(state, 'refresh-site');
      expect(signed.state).toBe('signed-in');
      expect(server.calls[0]!.body).toEqual({ refresh_token: 'refresh-site' });
      expect(secrets.value).toBe('refresh-rotated');

      await expect(account.handoff(state, 'refresh-site')).rejects.toThrow(/not started from this Kepler/);
    } finally {
      account.dispose();
    }
  });
});
