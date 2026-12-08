/**
 * The Kyros Labs account, in the main process (7 Dec 2026).
 *
 * Every call goes to one host, the account server named in `shared/account.ts`, and only when the
 * person presses something: nothing here runs at launch except reading whether a session exists.
 *
 * Ways in:
 * - **Email.** The server mails a sign-in link (and a 6-digit code when its template carries one).
 *   The link opens the browser, which comes back to a loopback page on this Mac; the code can be
 *   typed instead. Both end in the same session.
 * - **GitHub / Google.** PKCE through the system browser, back to the same loopback page.
 * - **The browser (the default).** "Sign in" opens kyroslabs.tech/signin with a one-time `state`.
 *   The site signs the person in by any of the above, then sends the browser to the loopback
 *   page's handoff path with the state and a refresh token in the URL fragment (never sent to any
 *   server). The page posts them to this process, which checks the state and at once refreshes the
 *   token, so the copy the site held stops working.
 *
 * The secret is the refresh token. It lives in the login keychain (`kepler-account`) and nowhere
 * else; the access token stays in this process's memory. Who is signed in (name, email, avatar) is
 * not a secret and is cached in the profile so the sidebar can draw it offline.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  ACCOUNT_CALLBACK_PATH,
  ACCOUNT_CALLBACK_PORT,
  ACCOUNT_CALLBACK_URL,
  ACCOUNT_HANDOFF_PATH,
  ACCOUNT_SERVER,
  ACCOUNT_SIGNIN_URL,
  isEmail,
  type AccountAnswer,
  type AccountMethods,
  type AccountState,
  type AccountUser,
  type OAuthProvider,
} from '../../shared/account.ts';

export const ACCOUNT_SERVICE = 'kepler-account';
const TIMEOUT_MS = 12_000;
/** How long the loopback page waits for a link or a provider to send the browser back. */
const CALLBACK_WAIT_MS = 15 * 60_000;
const AVATAR_LIMIT = 256 * 1024;
const HANDOFF_BODY_LIMIT = 8 * 1024;
const LOOPBACK_ORIGIN = `http://127.0.0.1:${String(ACCOUNT_CALLBACK_PORT)}`;

export interface SecretStore {
  readonly read: () => Promise<string | null>;
  readonly write: (secret: string) => Promise<void>;
  readonly clear: () => Promise<void>;
}

export interface AccountDeps {
  readonly profile: string;
  readonly secrets: SecretStore;
  readonly openExternal: (url: string) => Promise<void>;
  readonly fetch?: typeof fetch;
  /** Told whenever who is signed in changes, so every window can redraw. */
  readonly onChange?: (account: AccountState) => void;
  /** Bring Kepler forward after the browser hands a sign-in back. */
  readonly focus?: () => void;
  /** The site page "Sign in" opens; a test or a local site build may point elsewhere. */
  readonly signinUrl?: string;
}

interface Session {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: number;
  readonly user: AccountUser;
}

interface ServerSession {
  readonly access_token?: string;
  readonly refresh_token?: string;
  readonly expires_in?: number;
  readonly expires_at?: number;
  readonly user?: ServerUser;
}

interface ServerUser {
  readonly id?: string;
  readonly email?: string;
  readonly app_metadata?: { readonly provider?: string };
  readonly user_metadata?: Record<string, unknown>;
}

function base64url(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function pkcePair(): { readonly verifier: string; readonly challenge: string } {
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** The server's error body, as one sentence a person can act on. */
function complaint(body: unknown, status: number): string {
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>;
    const said = text(record['msg']) ?? text(record['error_description']) ?? text(record['message']) ?? text(record['error']);
    if (said !== null) {
      if (/rate limit|too many/i.test(said)) return 'Too many tries. Wait a minute, then try again.';
      if (/expired|invalid/i.test(said) && /otp|token|code/i.test(said)) return 'That code did not work. It may have expired; send a new one.';
      return said.endsWith('.') ? said : `${said}.`;
    }
  }
  return `The account server answered ${String(status)}.`;
}

export class AccountService {
  private session: Session | null = null;
  private local = false;
  private callback: Server | null = null;
  private callbackTimer: NodeJS.Timeout | null = null;
  /** The verifier the pending link or provider was started with. */
  private pending: { verifier: string } | null = null;
  /** The one-time state "Sign in" sent the browser off with. */
  private handoffState: string | null = null;
  private readonly fetcher: typeof fetch;

  constructor(private readonly deps: AccountDeps) {
    this.fetcher = deps.fetch ?? fetch;
    this.local = this.readCache()?.local === true;
  }

  private cachePath(): string {
    return path.join(this.deps.profile, 'account.json');
  }

  private readCache(): { user?: AccountUser; local?: boolean } | null {
    try {
      return JSON.parse(readFileSync(this.cachePath(), 'utf8')) as { user?: AccountUser; local?: boolean };
    } catch {
      return null;
    }
  }

  private writeCache(value: { user?: AccountUser; local?: boolean } | null): void {
    try {
      if (value === null) {
        rmSync(this.cachePath(), { force: true });
        return;
      }
      mkdirSync(this.deps.profile, { recursive: true });
      writeFileSync(this.cachePath(), JSON.stringify(value, null, 2), { mode: 0o600 });
    } catch {
      // The cache is a convenience for drawing the sidebar offline; the keychain is the account.
    }
  }

  private async call(pathname: string, init: { method: 'GET' | 'POST'; body?: unknown; token?: string; query?: Record<string, string> }): Promise<{ status: number; body: unknown }> {
    const url = new URL(`/auth/v1${pathname}`, ACCOUNT_SERVER.url);
    for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, value);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await this.fetcher(url, {
        method: init.method,
        headers: {
          apikey: ACCOUNT_SERVER.publishableKey,
          'content-type': 'application/json',
          ...(init.token === undefined ? {} : { authorization: `Bearer ${init.token}` }),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: controller.signal,
      });
      const raw = await response.text();
      let body: unknown = null;
      try {
        body = raw === '' ? null : JSON.parse(raw);
      } catch {
        body = raw;
      }
      return { status: response.status, body };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Which ways in the server has switched on. Read when the sign-in sheet opens, never at launch. */
  async methods(): Promise<AccountMethods> {
    try {
      const answer = await this.call('/settings', { method: 'GET' });
      const external = (answer.body as { external?: Record<string, boolean> } | null)?.external ?? {};
      return { email: external['email'] === true, github: external['github'] === true, google: external['google'] === true, reachable: answer.status === 200 };
    } catch {
      return { email: false, github: false, google: false, reachable: false };
    }
  }

  private async userFrom(raw: ServerUser | undefined): Promise<AccountUser> {
    const meta = raw?.user_metadata ?? {};
    const avatarUrl = text(meta['avatar_url']) ?? text(meta['picture']);
    return {
      id: raw?.id ?? 'unknown',
      email: text(raw?.email),
      name: text(meta['full_name']) ?? text(meta['name']) ?? text(meta['user_name']),
      avatar: avatarUrl === null ? null : await this.avatar(avatarUrl),
      provider: text(raw?.app_metadata?.provider),
    };
  }

  /** The provider's picture as a data URL, small images from https only. */
  private async avatar(url: string): Promise<string | null> {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') return null;
      const response = await this.fetcher(parsed, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const type = response.headers.get('content-type') ?? '';
      if (!response.ok || !/^image\/(png|jpeg|gif|webp)/.test(type)) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > AVATAR_LIMIT) return null;
      return `data:${type.split(';')[0]};base64,${bytes.toString('base64')}`;
    } catch {
      return null;
    }
  }

  private async adopt(raw: ServerSession): Promise<AccountState> {
    if (raw.access_token === undefined || raw.refresh_token === undefined) throw new Error('The account server sent no session.');
    const user = await this.userFrom(raw.user);
    const expiresAt = raw.expires_at !== undefined ? raw.expires_at * 1000 : Date.now() + (raw.expires_in ?? 3600) * 1000;
    this.session = { accessToken: raw.access_token, refreshToken: raw.refresh_token, expiresAt, user };
    await this.deps.secrets.write(raw.refresh_token);
    this.local = false;
    this.writeCache({ user });
    const state: AccountState = { state: 'signed-in', user, offline: false };
    this.deps.onChange?.(state);
    return state;
  }

  /** Who is signed in. Refreshes a stale session; offline, it answers from the cache. */
  async status(): Promise<AccountState> {
    if (this.session !== null && this.session.expiresAt - Date.now() > 60_000) {
      return { state: 'signed-in', user: this.session.user, offline: false };
    }
    const refresh = this.session?.refreshToken ?? (await this.deps.secrets.read().catch(() => null));
    if (refresh === null || refresh === '') return this.local ? { state: 'local' } : { state: 'signed-out' };
    try {
      const answer = await this.call('/token', { method: 'POST', query: { grant_type: 'refresh_token' }, body: { refresh_token: refresh } });
      if (answer.status === 200) return await this.adopt(answer.body as ServerSession);
      if (answer.status === 400 || answer.status === 401) {
        // The server no longer accepts this session: it was signed out elsewhere or revoked.
        await this.forget();
        return { state: 'signed-out' };
      }
    } catch {
      // Offline: fall through to the cached name, marked offline.
    }
    const cached = this.readCache()?.user;
    return cached === undefined ? { state: 'signed-out' } : { state: 'signed-in', user: cached, offline: true };
  }

  /** Mail a sign-in link (and code). The loopback page starts so the link can come back here. */
  async sendEmail(email: string): Promise<AccountAnswer> {
    const address = email.trim();
    if (!isEmail(address)) return { ok: false, line: 'That does not look like an email address.' };
    const pair = pkcePair();
    this.pending = { verifier: pair.verifier };
    const listening = await this.listen();
    try {
      const answer = await this.call('/otp', {
        method: 'POST',
        query: listening ? { redirect_to: ACCOUNT_CALLBACK_URL } : {},
        body: { email: address, create_user: true, code_challenge: pair.challenge, code_challenge_method: 's256' },
      });
      if (answer.status >= 200 && answer.status < 300) return { ok: true, line: `Check ${address}. Open the link on this Mac, or type the code.` };
      return { ok: false, line: complaint(answer.body, answer.status) };
    } catch {
      return { ok: false, line: 'The account server could not be reached. Check your connection, or continue locally.' };
    }
  }

  /** The 6-digit code from the email (6 to 10 accepted, in case the server length changes). */
  async verifyCode(email: string, code: string): Promise<AccountAnswer> {
    const token = code.replace(/\s+/g, '');
    if (!/^\d{6,10}$/.test(token)) return { ok: false, line: 'The code is the digits in the email.' };
    try {
      const answer = await this.call('/verify', { method: 'POST', body: { type: 'email', email: email.trim(), token } });
      if (answer.status !== 200) return { ok: false, line: complaint(answer.body, answer.status) };
      const account = await this.adopt(answer.body as ServerSession);
      this.stopListening();
      return { ok: true, line: 'Signed in.', account };
    } catch (error) {
      return { ok: false, line: error instanceof Error ? error.message : 'Sign-in did not finish.' };
    }
  }

  /** "Sign in": the Kyros Labs site in the browser, handing the session back to the loopback page. */
  async browser(): Promise<AccountAnswer> {
    if (!(await this.listen())) return { ok: false, line: `Port ${String(ACCOUNT_CALLBACK_PORT)} is busy, so the browser has nowhere to come back to.` };
    const state = base64url(randomBytes(24));
    this.handoffState = state;
    const url = new URL(this.deps.signinUrl ?? ACCOUNT_SIGNIN_URL);
    url.searchParams.set('state', state);
    url.searchParams.set('port', String(ACCOUNT_CALLBACK_PORT));
    await this.deps.openExternal(url.toString());
    return { ok: true, line: 'Finish signing in in your browser.' };
  }

  /** The browser's handoff: a matching one-time state and a refresh token, made this Mac's own. */
  async handoff(state: string, refreshToken: string): Promise<AccountState> {
    const expected = this.handoffState;
    const same = expected !== null && state.length === expected.length && timingSafeEqual(Buffer.from(state), Buffer.from(expected));
    if (!same) throw new Error('This sign-in was not started from this Kepler. Click Sign in in Kepler again.');
    this.handoffState = null;
    if (refreshToken === '') throw new Error('The browser sent no session. Click Sign in in Kepler again.');
    // Refreshing rotates the token: the copy the site held is dead from here on.
    const answer = await this.call('/token', { method: 'POST', query: { grant_type: 'refresh_token' }, body: { refresh_token: refreshToken } });
    if (answer.status !== 200) throw new Error(complaint(answer.body, answer.status));
    const account = await this.adopt(answer.body as ServerSession);
    this.deps.focus?.();
    return account;
  }

  /** GitHub or Google, in the system browser, back to the loopback page. */
  async oauth(provider: OAuthProvider): Promise<AccountAnswer> {
    const pair = pkcePair();
    this.pending = { verifier: pair.verifier };
    if (!(await this.listen())) return { ok: false, line: `Port ${String(ACCOUNT_CALLBACK_PORT)} is busy, so the browser has nowhere to come back to. Use email instead.` };
    const url = new URL('/auth/v1/authorize', ACCOUNT_SERVER.url);
    url.searchParams.set('provider', provider);
    url.searchParams.set('redirect_to', ACCOUNT_CALLBACK_URL);
    url.searchParams.set('code_challenge', pair.challenge);
    url.searchParams.set('code_challenge_method', 's256');
    await this.deps.openExternal(url.toString());
    return { ok: true, line: 'Finish in your browser. Kepler updates when you are back.' };
  }

  private async exchange(code: string): Promise<AccountState> {
    const verifier = this.pending?.verifier;
    if (verifier === undefined) throw new Error('No sign-in was waiting for this link. Start again from Kepler.');
    const answer = await this.call('/token', { method: 'POST', query: { grant_type: 'pkce' }, body: { auth_code: code, code_verifier: verifier } });
    if (answer.status !== 200) throw new Error(complaint(answer.body, answer.status));
    this.pending = null;
    return this.adopt(answer.body as ServerSession);
  }

  /** The loopback page. True when it is listening (or already was). */
  private listen(): Promise<boolean> {
    if (this.callback !== null) {
      this.armTimer();
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const server = createServer((request, response) => {
        const url = new URL(request.url ?? '/', ACCOUNT_CALLBACK_URL);
        if (url.pathname === ACCOUNT_HANDOFF_PATH) {
          this.serveHandoff(request, response);
          return;
        }
        if (url.pathname !== ACCOUNT_CALLBACK_PATH) {
          response.writeHead(404).end();
          return;
        }
        const code = url.searchParams.get('code');
        const failure = url.searchParams.get('error_description') ?? url.searchParams.get('error');
        const reply = (ok: boolean, line: string): void => {
          response.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
          response.end(page(ok, line));
        };
        if (code === null) {
          reply(false, failure ?? 'This link carried no sign-in. Start again from Kepler.');
          return;
        }
        void this.exchange(code)
          .then(() => {
            reply(true, 'You are signed in to Kepler. You can close this tab.');
            this.stopListening();
          })
          .catch((error: unknown) => reply(false, error instanceof Error ? error.message : 'Sign-in did not finish.'));
      });
      server.once('error', () => resolve(false));
      server.listen(ACCOUNT_CALLBACK_PORT, '127.0.0.1', () => {
        this.callback = server;
        this.armTimer();
        resolve(true);
      });
    });
  }

  /** GET draws the page that reads the fragment; POST (from that page only) finishes the sign-in. */
  private serveHandoff(request: IncomingMessage, response: ServerResponse): void {
    const json = (status: number, body: { ok: boolean; line: string }): void => {
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    if (request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
      response.end(handoffPage());
      return;
    }
    if (request.method !== 'POST' || request.headers.origin !== LOOPBACK_ORIGIN || !(request.headers['content-type'] ?? '').startsWith('application/json')) {
      json(403, { ok: false, line: 'Refused.' });
      return;
    }
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > HANDOFF_BODY_LIMIT) request.destroy();
      else chunks.push(chunk);
    });
    request.on('end', () => {
      let state = '';
      let token = '';
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
        state = typeof body['state'] === 'string' ? body['state'] : '';
        token = typeof body['refresh_token'] === 'string' ? body['refresh_token'] : '';
      } catch {
        json(400, { ok: false, line: 'The browser sent something Kepler could not read.' });
        return;
      }
      void this.handoff(state, token)
        .then(() => {
          json(200, { ok: true, line: 'You are signed in to Kepler. You can close this tab.' });
          this.stopListening();
        })
        .catch((error: unknown) => json(400, { ok: false, line: error instanceof Error ? error.message : 'Sign-in did not finish.' }));
    });
  }

  private armTimer(): void {
    if (this.callbackTimer !== null) clearTimeout(this.callbackTimer);
    this.callbackTimer = setTimeout(() => this.stopListening(), CALLBACK_WAIT_MS);
    this.callbackTimer.unref();
  }

  private stopListening(): void {
    if (this.callbackTimer !== null) clearTimeout(this.callbackTimer);
    this.callbackTimer = null;
    this.callback?.close();
    this.callback = null;
  }

  /** Keep using Kepler with no account. Remembered, and undone by signing in. */
  continueLocally(): AccountState {
    this.local = true;
    this.writeCache({ local: true });
    const state: AccountState = { state: 'local' };
    this.deps.onChange?.(state);
    return state;
  }

  private async forget(): Promise<void> {
    this.session = null;
    await this.deps.secrets.clear().catch(() => undefined);
    this.writeCache(null);
  }

  async signOut(): Promise<AccountState> {
    const token = this.session?.accessToken;
    if (token !== undefined) {
      await this.call('/logout', { method: 'POST', query: { scope: 'local' }, token }).catch(() => undefined);
    }
    await this.forget();
    this.stopListening();
    const state: AccountState = { state: 'signed-out' };
    this.deps.onChange?.(state);
    return state;
  }

  dispose(): void {
    this.stopListening();
  }
}

function page(ok: boolean, line: string): string {
  const safe = line.replace(/[&<>"']/g, (ch) => `&#${String(ch.charCodeAt(0))};`);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Kepler</title><style>
  html{color-scheme:dark light}body{margin:0;height:100vh;display:grid;place-items:center;font:15px -apple-system,system-ui,sans-serif;background:Canvas;color:CanvasText}
  main{text-align:center;max-width:420px;padding:24px}h1{font-size:20px;font-weight:600;margin:0 0 8px}p{margin:0;opacity:.7}
  </style></head><body><main><h1>${ok ? 'Signed in' : 'Sign-in did not finish'}</h1><p>${safe}</p></main></body></html>`;
}

/** Reads the fragment the site put in the URL, clears it from history, and hands it to Kepler. */
function handoffPage(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Kepler</title><meta name="referrer" content="no-referrer"><style>
  html{color-scheme:dark light}body{margin:0;height:100vh;display:grid;place-items:center;font:15px -apple-system,system-ui,sans-serif;background:Canvas;color:CanvasText}
  main{text-align:center;max-width:420px;padding:24px}h1{font-size:20px;font-weight:600;margin:0 0 8px}p{margin:0;opacity:.7}
  </style></head><body><main><h1 id="t">Signing in…</h1><p id="l">Handing your sign-in to Kepler.</p></main><script>
  (function(){
    var h=new URLSearchParams(location.hash.slice(1));
    history.replaceState(null,'',location.pathname);
    fetch('${ACCOUNT_HANDOFF_PATH}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({state:h.get('state')||'',refresh_token:h.get('refresh_token')||''})})
      .then(function(r){return r.json()})
      .then(function(a){document.getElementById('t').textContent=a.ok?'Signed in':'Sign-in did not finish';document.getElementById('l').textContent=a.line})
      .catch(function(){document.getElementById('t').textContent='Sign-in did not finish';document.getElementById('l').textContent='Kepler stopped waiting. Click Sign in in Kepler again.'});
  })();
  </script></body></html>`;
}
