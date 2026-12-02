// @vitest-environment node
/**
 * The renderer recovery: the reload that gets a window back, its bound, and the sentence after it.
 *
 * Three things are asserted here and none of them needs Electron. A single death is answered with a
 * reload. A burst is answered with reloads only up to the bound, because a reload that is answered
 * by another death is a loop rather than a recovery. And a boot that follows a renderer death says
 * what happened once — the marker is consumed, so a launch that never mentions it again is not a
 * launch that forgot.
 *
 * The timestamps are integers rather than dates so the window arithmetic is the thing under test,
 * and the marker files are real because the interesting part of the boot decision is that it moves
 * them, exactly as `decideSafeMode` does with the fatal marker.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RENDERER_MARKER,
  RENDERER_RELOAD_LIMIT,
  RENDERER_RELOAD_WINDOW_MS,
  decideRendererNotice,
  decideRendererRecovery,
} from '../src/main/crash/recovery.ts';

let crashes: string;

beforeEach(() => {
  crashes = mkdtempSync(path.join(tmpdir(), 'kepler-renderer-recovery-'));
});

afterEach(() => {
  rmSync(crashes, { recursive: true, force: true });
});

const at = (ms: number) => ({ at: ms, reason: 'killed' });

describe('the renderer recovery decision', () => {
  it('reloads once for a renderer that died once, and says what took it', () => {
    const decision = decideRendererRecovery({ deaths: [at(1_000)], now: 1_000, report: '/profile/crashes/crash-abc123.txt' });
    expect(decision.reload).toBe(true);
    expect(decision.count).toBe(1);
    expect(decision.sentence).toContain('renderer stopped (reason: killed)');
    expect(decision.sentence).toContain('reloaded the page');
    expect(decision.sentence).toContain('/profile/crashes/crash-abc123.txt');
  });

  it('reloads again for a second death inside the window, and warns that it is the last try', () => {
    const decision = decideRendererRecovery({ deaths: [at(1_000), at(5_000)], now: 5_000, report: null });
    expect(decision.reload).toBe(true);
    expect(decision.count).toBe(2);
    expect(decision.sentence).toContain('stopped again');
    expect(decision.sentence).toContain('quit and reopen Kepler');
  });

  it('stops reloading at the bound, because a third reload would be the loop', () => {
    const deaths = [at(1_000), at(5_000), at(9_000)];
    const decision = decideRendererRecovery({ deaths, now: 9_000, report: '/profile/crashes/crash-def456.txt' });
    expect(decision.reload).toBe(false);
    expect(decision.count).toBe(deaths.length);
    expect(decision.sentence).toContain('stopped 3 times');
    expect(decision.sentence).toContain('stopped reloading it');
    expect(decision.sentence).toContain('/profile/crashes/crash-def456.txt');
  });

  it('forgets deaths older than the window, so a crash days apart is a first crash again', () => {
    const now = 10 * RENDERER_RELOAD_WINDOW_MS;
    const decision = decideRendererRecovery({ deaths: [at(1_000), at(2_000), at(now)], now, report: null });
    expect(decision.reload).toBe(true);
    expect(decision.count).toBe(1);
  });

  it('takes the bound as an argument, so the policy is one number and not a scattered constant', () => {
    const deaths = [at(1_000), at(2_000)];
    expect(decideRendererRecovery({ deaths, now: 2_000, report: null, limit: 1 }).reload).toBe(false);
    expect(decideRendererRecovery({ deaths, now: 2_000, report: null, limit: RENDERER_RELOAD_LIMIT }).reload).toBe(true);
  });
});

describe('the sentence on the boot after a renderer death', () => {
  const marker = (file: string, body: unknown): void => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(body));
  };

  it('says nothing on a machine with no marker', () => {
    expect(decideRendererNotice(crashes)).toEqual({ sentence: '', report: null });
  });

  it('names the renderer, when it happened, and where the report is, exactly once', () => {
    const report = path.join(crashes, 'crash-abc123.txt');
    writeFileSync(report, 'kind renderer\n');
    marker(path.join(crashes, RENDERER_MARKER), { id: 'crash-abc123', at: '2026-12-02T10:00:00.000Z', reason: 'killed', file: 'crash-abc123.txt' });

    const first = decideRendererNotice(crashes);
    expect(first.report).toBe(report);
    expect(first.sentence).toContain('reason: killed');
    expect(first.sentence).toContain('2026-12-02T10:00:00.000Z');
    expect(first.sentence).toContain(report);

    const second = decideRendererNotice(crashes);
    expect(second).toEqual({ sentence: '', report: null });
    expect(existsSync(path.join(crashes, RENDERER_MARKER))).toBe(false);
    expect(existsSync(path.join(crashes, 'renderer.seen.json'))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(crashes, 'renderer.seen.json'), 'utf8'))).toMatchObject({ id: 'crash-abc123' });
  });

  it('does not mention a marker a previous boot already spoke about', () => {
    marker(path.join(crashes, RENDERER_MARKER), { id: 'crash-old', at: '2026-12-01T09:00:00.000Z', reason: 'crashed', file: 'crash-old.txt' });
    marker(path.join(crashes, 'renderer.seen.json'), { id: 'crash-newer', at: '2026-12-02T09:00:00.000Z' });
    expect(decideRendererNotice(crashes)).toEqual({ sentence: '', report: null });
  });

  it('does not turn an unreadable marker into a sentence or a boot that stalls', () => {
    mkdirSync(crashes, { recursive: true });
    writeFileSync(path.join(crashes, RENDERER_MARKER), 'not json');
    expect(decideRendererNotice(crashes)).toEqual({ sentence: '', report: null });
  });
});
