// @vitest-environment node
/**
 * The two-step install: reveal the verified dmg, and never replace the bundle.
 *
 * The first half is the reveal's own contract — a dmg path is shown, anything else is refused by
 * name. The second half is a guard over the module's source: nothing in `src/main/update/` may name
 * the application's own path, because a module that cannot locate the bundle cannot write over it.
 * That is the mechanical version of `docs/updates.md`'s "no code path replaces the app bundle", and
 * it fails if somebody adds one.
 *
 * There is no channel in this file on purpose: `tests/channels.test.ts` refuses a registered channel
 * the preload never invokes, so the registrar ships with the preload methods it answers, in the same
 * change. The plan for this step is reported to the main process owner in
 * `Captain Kep/reports/KEPL-133.md`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { revealVerifiedUpdate } from '../src/main/update/reveal.ts';

describe('the manual install step', () => {
  it('shows a verified dmg in Finder and says the two things to do with it', () => {
    const revealed: string[] = [];
    const shown = revealVerifiedUpdate('0.9.1', '/tmp/Kepler.dmg', { reveal: (file) => revealed.push(file) });
    expect(shown.ok).toBe(true);
    expect(shown.sentence).toContain('drag it to Applications');
    expect(shown.sentence).toContain('never replaces itself');
    expect(revealed).toEqual(['/tmp/Kepler.dmg']);
  });

  it('refuses a path that is not a dmg rather than pointing Finder at it', () => {
    const revealed: string[] = [];
    const refused = revealVerifiedUpdate('0.9.1', '/etc/passwd', { reveal: (file) => revealed.push(file) });
    expect(refused.ok).toBe(false);
    expect(refused.sentence).toContain('an update is a dmg and nothing else');
    expect(revealed).toEqual([]);
  });

  it('names the file when Finder itself cannot be asked', () => {
    const result = revealVerifiedUpdate('0.9.1', '/tmp/Kepler.dmg', {
      reveal: () => {
        throw new Error('no Finder in this session');
      },
    });
    expect(result.ok).toBe(false);
    expect(result.sentence).toContain('/tmp/Kepler.dmg');
    expect(result.sentence).toContain('no Finder in this session');
  });
});

describe('the updater cannot reach the application bundle', () => {
  it('has no module that names the app path, copies over a file, or relaunches', () => {
    const folder = path.resolve(process.cwd(), 'src/main/update');
    const files = readdirSync(folder).filter((entry) => entry.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(3);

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
