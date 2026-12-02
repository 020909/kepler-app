// @vitest-environment node
/**
 * The four actions the Updates and diagnostics row owes, run as the channels a surface calls.
 *
 * The row's own test is the first one here: **the check reads the signed manifest.** The feed is a
 * manifest signed with a key generated in this process, so a passing read means the bytes were
 * fetched, the signature verified against the public key, and the version compared — not that a
 * handler exists. A changed byte in the same feed fails, which is the other half of that claim.
 *
 * The other three are the row's other requirements: which channel this build is on, opening the log
 * folder, and the bundle. The bundle is checked by an independent reader (`unzip -t`) rather than by
 * this repository's own writer, because a zip that only this code can open is not a zip.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DIAGNOSTICS_EXPORT,
  DIAGNOSTICS_OPEN_LOGS,
  UPDATE_CHANNEL,
  diagnosticsName,
  registerDiagnosticsIpc,
  type DiagnosticsDeps,
} from '../src/main/ipc/diagnostics.ts';
import { UPDATE_CHECK, registerUpdateIpc } from '../src/main/update/register.ts';
import { canonicalManifest, type UpdateManifest } from '../src/main/update/manifest.ts';
import { appendLogLine, installLogFile, logDirectory, logFile, readLogTail } from '../src/main/log/index.ts';
import { zipOf } from '../src/main/diagnostics/zip.ts';

type Handler = (event: unknown, request?: unknown) => unknown;

function stubIpc(): { readonly ipcMain: Parameters<typeof registerDiagnosticsIpc>[0]; readonly handlers: Map<string, Handler> } {
  const handlers = new Map<string, Handler>();
  const ipcMain = {
    handle: (channel: string, handler: Handler) => {
      handlers.set(channel, handler);
    },
  } as unknown as Parameters<typeof registerDiagnosticsIpc>[0];
  return { ipcMain, handlers };
}

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const signingKey = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const manifest: UpdateManifest = {
  version: '0.9.1',
  channel: 'stable',
  url: 'https://example.invalid/Kepler.dmg',
  sha256: 'b'.repeat(64),
  minimumVersion: '0.9.0',
  notes: 'the diagnostics bundle',
};

function profile(): string {
  return mkdtempSync(path.join(tmpdir(), 'kepler-diagnostics-'));
}

function deps(userData: string, overrides: Partial<DiagnosticsDeps> = {}): DiagnosticsDeps {
  return {
    userData,
    version: '0.9.0-beta.1',
    commit: 'd6782a9fb00000000000000000000000000000abc',
    signed: false,
    feed: false,
    safeMode: { on: false, sentence: '' },
    platform: 'darwin x64',
    runtime: { electron: '33.0.0', chrome: '130.0.0', node: '20.0.0' },
    openFolder: () => undefined,
    choosePath: async () => null,
    now: () => Date.parse('2026-12-02T22:35:00.000Z'),
    ...overrides,
  };
}

describe('the update check reads the signed manifest', () => {
  const feed = (body: unknown): typeof fetch => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

  it('verifies the signature and compares the version, through the registered channel', async () => {
    const { ipcMain, handlers } = stubIpc();
    registerUpdateIpc(ipcMain as unknown as Parameters<typeof registerUpdateIpc>[0], {
      currentVersion: '0.9.0',
      signed: true,
      manifestUrl: 'https://example.invalid/update.json',
      publicKeyPem: publicPem,
      reveal: () => undefined,
    });
    const check = handlers.get(UPDATE_CHECK);
    expect(check, 'the check channel is registered').toBeTypeOf('function');

    const signedFeed = { manifest, signature: sign(null, Buffer.from(canonicalManifest(manifest), 'utf8'), signingKey).toString('base64') };
    const original = globalThis.fetch;
    globalThis.fetch = feed(signedFeed);
    try {
      const answer = (await check?.(null)) as { readonly status: string; readonly manifest: UpdateManifest | null };
      expect(answer.status).toBe('available');
      expect(answer.manifest?.version).toBe('0.9.1');

      // One changed byte is not the manifest that was signed, and the check refuses rather than offers.
      globalThis.fetch = feed({ manifest: { ...manifest, version: '9.9.9' }, signature: signedFeed.signature });
      const tampered = (await check?.(null)) as { readonly status: string; readonly manifest: UpdateManifest | null };
      expect(tampered.status).toBe('failed');
      expect(tampered.manifest).toBeNull();
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('the update channel read', () => {
  it('answers manual for an unsigned build and stable for a signed one', async () => {
    for (const [signed, channel] of [[false, 'manual'], [true, 'stable']] as const) {
      const { ipcMain, handlers } = stubIpc();
      registerDiagnosticsIpc(ipcMain, deps(profile(), { signed, feed: signed }));
      const view = (await handlers.get(UPDATE_CHANNEL)?.(null)) as { readonly channel: string; readonly version: string; readonly signed: boolean; readonly feed: boolean };
      expect(view.channel).toBe(channel);
      expect(view.signed).toBe(signed);
      expect(view.version).toBe('0.9.0-beta.1');
      // The channel is decided from the signature, never from the feed: an unsigned build with a
      // feed is still manual.
      expect(view.feed).toBe(signed);
    }
  });
});

describe('opening the logs folder', () => {
  it('creates the folder, opens that exact path, and names it in the sentence', async () => {
    const userData = profile();
    const opened: string[] = [];
    const { ipcMain, handlers } = stubIpc();
    registerDiagnosticsIpc(ipcMain, deps(userData, { openFolder: (directory) => opened.push(directory) }));

    const answer = (await handlers.get(DIAGNOSTICS_OPEN_LOGS)?.(null)) as { readonly ok: boolean; readonly path: string; readonly sentence: string };
    expect(answer.ok).toBe(true);
    expect(answer.path).toBe(logDirectory(userData));
    expect(opened).toEqual([logDirectory(userData)]);
    expect(existsSync(logDirectory(userData))).toBe(true);
    expect(answer.sentence).toContain(logDirectory(userData));

    // The log itself may not exist yet on a fresh profile; the folder is what this action owns.
    expect(existsSync(logFile(userData))).toBe(false);
  });
});

describe('the diagnostics bundle', () => {
  it('writes one zip holding the build, the log and the crash reports, where the person chose', async () => {
    const userData = profile();
    const out = mkdtempSync(path.join(tmpdir(), 'kepler-bundle-'));
    // A log with a line in it, and a crash report beside it.
    appendLogLine(userData, '2026-12-02T22:34:00.000Z log kepler 0.9.0-beta.1 started');
    appendLogLine(userData, '2026-12-02T22:34:01.000Z error the fetch failed with sk-abcdefghijklmnopqrstuvwx');
    mkdirSync(path.join(userData, 'crashes'), { recursive: true });
    writeFileSync(path.join(userData, 'crashes', 'crash-abc123.txt'), 'kind main\nmessage boom\nid crash-abc123\n');

    const target = path.join(out, 'chosen.zip');
    const { ipcMain, handlers } = stubIpc();
    registerDiagnosticsIpc(ipcMain, deps(userData, { choosePath: async () => target }));

    const answer = (await handlers.get(DIAGNOSTICS_EXPORT)?.(null, {})) as {
      readonly ok: boolean;
      readonly path: string | null;
      readonly bytes: number;
      readonly entries: readonly string[];
      readonly sentence: string;
    };

    expect(answer.ok, answer.sentence).toBe(true);
    expect(answer.path).toBe(target);
    expect(answer.bytes).toBeGreaterThan(200);
    expect(answer.entries).toEqual(['README.txt', 'build-info.json', 'kepler.log', 'crashes/crash-abc123.txt']);
    expect(answer.sentence).toContain(target);
    expect(answer.sentence).toContain('2 log lines');
    expect(answer.sentence).toContain('1 crash report');

    // An independent reader: if this passes, a person's machine can open it.
    const listed = execFileSync('unzip', ['-Z1', target], { encoding: 'utf8' }).trim().split('\n');
    expect(listed).toEqual(answer.entries);
    execFileSync('unzip', ['-t', target], { encoding: 'utf8' });

    const info = execFileSync('unzip', ['-p', target, 'build-info.json'], { encoding: 'utf8' });
    const parsed = JSON.parse(info) as { readonly version: string; readonly channel: string; readonly logLines: number; readonly crashReports: readonly string[] };
    expect(parsed.version).toBe('0.9.0-beta.1');
    expect(parsed.channel).toBe('manual');
    expect(parsed.logLines).toBe(2);
    expect(parsed.crashReports).toEqual(['crashes/crash-abc123.txt']);

    // The log is redacted on the way in, and the crash report is the file as written.
    const log = execFileSync('unzip', ['-p', target, 'kepler.log'], { encoding: 'utf8' });
    expect(log).toContain('started');
    expect(log).not.toContain('sk-abcdefghijklmnopqrstuvwx');
    expect(log).toContain('[redacted]');
    const crash = execFileSync('unzip', ['-p', target, 'crashes/crash-abc123.txt'], { encoding: 'utf8' });
    expect(crash).toBe('kind main\nmessage boom\nid crash-abc123\n');

    const readme = execFileSync('unzip', ['-p', target, 'README.txt'], { encoding: 'utf8' });
    expect(readme).toContain('Nothing was sent anywhere by writing this file');
    expect(readme).toContain('1 crash report(s)');
  });

  it('writes nothing when the save dialog was closed, and says so', async () => {
    const { ipcMain, handlers } = stubIpc();
    registerDiagnosticsIpc(ipcMain, deps(profile(), { choosePath: async () => null }));
    const answer = (await handlers.get(DIAGNOSTICS_EXPORT)?.(null, {})) as { readonly ok: boolean; readonly path: string | null; readonly sentence: string };
    expect(answer.ok).toBe(false);
    expect(answer.path).toBeNull();
    expect(answer.sentence).toContain('save dialog was closed');
  });

  it('does not create a second zip when the same export runs twice', async () => {
    const userData = profile();
    const out = mkdtempSync(path.join(tmpdir(), 'kepler-bundle-'));
    const { ipcMain, handlers } = stubIpc();
    registerDiagnosticsIpc(ipcMain, deps(userData, { choosePath: async () => path.join(out, 'twice.zip') }));
    await handlers.get(DIAGNOSTICS_EXPORT)?.(null, {});
    const first = readFileSync(path.join(out, 'twice.zip'));
    await handlers.get(DIAGNOSTICS_EXPORT)?.(null, {});
    expect(readFileSync(path.join(out, 'twice.zip')).equals(first)).toBe(true);
  });

  it('names the file from the instant it was asked for, in the person\'s own folder', () => {
    expect(diagnosticsName(Date.parse('2026-12-02T22:35:00.000Z'))).toBe('kepler-diagnostics-2026-12-02-2235.zip');
  });

  it('gives one profile the same bytes for the same entries, whatever the clock says', () => {
    const entries = [{ name: 'a.txt', data: 'one' }, { name: 'nested/b.txt', data: 'two' }];
    const at = new Date(Date.parse('2026-12-02T22:35:00.000Z'));
    expect(zipOf(entries, at).equals(zipOf(entries, at))).toBe(true);
  });
});

describe('the log file', () => {
  it('copies what the console prints into the profile, and gives the console back', () => {
    const userData = profile();
    const printed: unknown[][] = [];
    const original = console.log;
    const undo = installLogFile(userData, () => Date.parse('2026-12-02T23:00:00.000Z'));
    try {
      console.log('kepler-hello: a line the bundle will carry');
      // The tee hands the line to whatever was there before it, so a script parsing stdout is blind
      // to the file. The spy below replaces that writer after installation, which is the same order
      // a real process sees.
    } finally {
      undo();
    }
    console.log = (...args: unknown[]) => printed.push(args);
    try {
      console.log('kepler-after: not in the file');
    } finally {
      console.log = original;
    }

    const tail = readLogTail(userData, 10);
    expect(tail.some((line) => line.includes('kepler-hello: a line the bundle will carry'))).toBe(true);
    expect(tail[0]).toContain('2026-12-02T23:00:00.000Z');
    expect(tail.some((line) => line.includes('kepler-after'))).toBe(false);
    expect(printed).toHaveLength(1);
  });

  it('reports no lines for a profile that has written none, rather than inventing one', () => {
    expect(readLogTail(profile(), 10)).toEqual([]);
  });
});
