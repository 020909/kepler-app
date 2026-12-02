// @vitest-environment node
/**
 * The two-step install: reveal the verified dmg, and never replace the bundle.
 *
 * The first half is the surface's own contract — the check answers `offline` on a machine with no
 * network, and the reveal refuses a path that is not a dmg. The second half is a guard over the
 * module's source: nothing in `src/main/update/` may name the application's own path, because a
 * module that cannot locate the bundle cannot write over it. That is the mechanical version of
 * `docs/updates.md`'s "no code path replaces the app bundle", and it fails if somebody adds one.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { registerUpdateIpc, UPDATE_CHECK, UPDATE_REVEAL } from '../src/main/update/register.ts';

interface Handled {
  readonly channel: string;
  readonly handler: (event: unknown, request?: never) => Promise<unknown>;
}

function ipcDouble(): { ipc: { handle: (channel: string, handler: Handled['handler']) => void }; handled: Handled[] } {
  const handled: Handled[] = [];
  return {
    handled,
    ipc: { handle: (channel, handler) => { handled.push({ channel, handler }); } },
  };
}

const base = { currentVersion: '0.9.0', signed: false, manifestUrl: 'https://example.invalid/update.json', publicKeyPem: null } as const;

describe('the update channels', () => {
  it('answers offline on a machine with no network, and shows a verified dmg in Finder', async () => {
    const revealed: string[] = [];
    const { ipc, handled } = ipcDouble();
    registerUpdateIpc(ipc as never, { ...base, reveal: (file) => revealed.push(file) });
    expect(handled.map((entry) => entry.channel)).toEqual([UPDATE_CHECK, UPDATE_REVEAL]);

    const check = handled[0] as Handled;
    const offline = (await check.handler({})) as { status: string; sentence: string };
    // No network in this test process: the fetch fails, and the answer says so rather than
    // claiming the build is current.
    expect(['offline', 'failed']).toContain(offline.status);
    expect(offline.status).not.toBe('up-to-date');

    const reveal = handled[1] as Handled;
    const shown = (await reveal.handler({}, { version: '0.9.1', path: '/tmp/Kepler.dmg' } as never)) as { ok: boolean; sentence: string };
    expect(shown.ok).toBe(true);
    expect(shown.sentence).toContain('drag it to Applications');
    expect(revealed).toEqual(['/tmp/Kepler.dmg']);

    const refused = (await reveal.handler({}, { version: '0.9.1', path: '/etc/passwd' } as never)) as { ok: boolean; sentence: string };
    expect(refused.ok).toBe(false);
    expect(refused.sentence).toContain('an update is a dmg and nothing else');
    expect(revealed).toHaveLength(1);
  });
});

describe('the updater cannot reach the application bundle', () => {
  it('has no module that names the app path, copies over a file, or relaunches', () => {
    const folder = path.resolve(process.cwd(), 'src/main/update');
    const files = readdirSync(folder).filter((entry) => entry.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(4);

    const forbidden = [
      /app\.getAppPath/,
      /process\.execPath/,
      /resourcesPath/,
      /renameSync/,
      /copyFileSync/,
      /cpSync/,
      /app\.relaunch/,
      /execFileSync\(\s*'(cp|ditto|mv)'/,
    ];
    const offenders = files.flatMap((file) => {
      const source = readFileSync(path.join(folder, file), 'utf8');
      return forbidden.filter((pattern) => pattern.test(source)).map((pattern) => `${file} matches ${String(pattern)}`);
    });
    expect(offenders).toEqual([]);
  });
});
