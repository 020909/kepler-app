// @vitest-environment node
/**
 * Safe mode, decided from a fatal marker rather than from a mood.
 *
 * The four cases are the four ways a boot can arrive: asked for on the command line, asked for in the
 * environment, asked for by the previous run's fatal crash, and not at all. Two of them are asserted
 * through the real marker file, because the interesting part is that the marker is consumed — a
 * launch that is always in safe mode is a launch that never tells the truth about why.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FATAL_MARKER, decideSafeMode, safeModeBoot } from '../src/main/crash/safe-mode.ts';
import { installCrashHandlers } from '../src/main/crash/install.ts';

let crashes: string;

beforeEach(() => {
  crashes = mkdtempSync(path.join(tmpdir(), 'kepler-safe-'));
});

afterEach(() => {
  rmSync(crashes, { recursive: true, force: true });
});

const clean = { argv: [] as string[], env: {} as Record<string, string | undefined>, crashesDir: '' };

describe('safe mode', () => {
  it('is off on a machine with nothing to explain, and says nothing', () => {
    const safe = decideSafeMode({ ...clean, crashesDir: crashes });
    expect(safe.on).toBe(false);
    expect(safe.reason).toBe('none');
    expect(safe.sentence).toBe('');
    expect(safeModeBoot(safe)).toEqual({ disableHardwareAcceleration: false, showViewport: true, enableAgent: true });
  });

  it('starts for an explicit ask, by flag or by environment', () => {
    const flag = decideSafeMode({ ...clean, argv: ['--safe-mode'], crashesDir: crashes });
    expect(flag.on).toBe(true);
    expect(flag.reason).toBe('asked');
    expect(flag.disabled).toEqual({ gpu: true, viewport: true, agent: true });

    const env = decideSafeMode({ ...clean, env: { KEPLER_SAFE_MODE: '1' }, crashesDir: crashes });
    expect(env.reason).toBe('asked');
    expect(safeModeBoot(env)).toEqual({ disableHardwareAcceleration: true, showViewport: false, enableAgent: false });
  });

  it('does not start safe mode for a stray rejection, and does for a fatal main crash', () => {
    const listeners = new Map<string, (...args: never[]) => void>();
    const emitter = { on: (event: string, listener: (...args: never[]) => void) => { listeners.set(event, listener); return emitter; } };
    const marker = path.join(crashes, FATAL_MARKER);
    let exits = 0;
    installCrashHandlers({ process: emitter, app: emitter, dir: crashes, version: '0.9.0', commit: 'abc1234', fatalMarker: marker, exit: () => { exits += 1; } });

    listeners.get('unhandledRejection')?.(new Error('a stray promise') as never);
    expect(existsSync(marker)).toBe(false);
    expect(decideSafeMode({ ...clean, crashesDir: crashes }).on).toBe(false);

    listeners.get('uncaughtException')?.(new Error('the window never came up') as never);
    expect(exits).toBe(1);
    expect(existsSync(marker)).toBe(true);
    const written = JSON.parse(readFileSync(marker, 'utf8')) as { id: string };
    expect(written.id).toMatch(/^crash-/);
  });

  it('reads the fatal marker once, names the crash, and leaves the next launch normal', () => {
    mkdirSync(crashes, { recursive: true });
    writeFileSync(path.join(crashes, FATAL_MARKER), JSON.stringify({ id: 'crash-0123456789ab', at: '2026-12-01T22:00:00.000Z' }));

    const first = decideSafeMode({ ...clean, crashesDir: crashes });
    expect(first.on).toBe(true);
    expect(first.reason).toBe('previous-crash');
    expect(first.sentence).toContain('crash-0123456789ab');
    expect(first.sentence).toContain('without the GPU process, without the 3D viewport and without the agent');
    expect(existsSync(path.join(crashes, 'fatal.seen.json'))).toBe(true);

    const second = decideSafeMode({ ...clean, crashesDir: crashes });
    expect(second.on).toBe(false);
    expect(second.reason).toBe('none');
  });

  it('does not get stuck in safe mode when the marker is unreadable', () => {
    mkdirSync(crashes, { recursive: true });
    writeFileSync(path.join(crashes, FATAL_MARKER), 'not json');
    const safe = decideSafeMode({ ...clean, crashesDir: crashes });
    expect(safe.on).toBe(false);
  });
});
