// @vitest-environment node
/**
 * The bounded live probe: N events, a time bound, cancellation, and the cache attachment.
 *
 * The test source honours the signal and can be told to be slow, to error or to refuse to connect,
 * which is what lets the foreground/cancel/timeout cases be deterministic without a device.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceCache } from '../src/main/discovery/cache.ts';
import { probeStatus, runLiveProbe, type LiveProbeSource } from '../src/main/discovery/live-probe.ts';
import type { LiveProbeEvent } from '../src/shared/live-probe.ts';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

class Source implements LiveProbeSource {
  constructor(
    private readonly options: {
      readonly events: number;
      readonly delayMs?: number;
      readonly errorAt?: number;
      readonly calibratedAt?: number;
      readonly calibration?: boolean | null;
      readonly refuse?: boolean;
    },
  ) {}

  async connect(): Promise<void> {
    if (this.options.refuse === true) throw new Error('the source refused the connection');
  }

  async calibration(): Promise<boolean | null> {
    return this.options.calibration === undefined ? null : this.options.calibration;
  }

  async *events(signal: AbortSignal): AsyncIterable<LiveProbeEvent> {
    for (let index = 0; index < this.options.events; index += 1) {
      await sleep(this.options.delayMs ?? 0);
      if (signal.aborted) return;
      yield {
        at: index,
        error: index === this.options.errorAt ? 'the event carried an error' : null,
        calibrated: index === this.options.calibratedAt ? false : null,
      };
    }
  }

  async close(): Promise<void> {
    await sleep(1);
  }
}

let root: string;
let cacheDir: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-probe-root-'));
  cacheDir = await mkdtemp(path.join(tmpdir(), 'kepler-probe-cache-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(cacheDir, { recursive: true, force: true });
});

describe('the bounded live probe', () => {
  it('measures N events, the error rate, calibration, startup and shutdown', async () => {
    const result = await runLiveProbe(new Source({ events: 10, errorAt: 1, calibratedAt: 2 }), {
      root,
      cacheDir,
      maxEvents: 3,
    });
    expect(result.events).toBe(3);
    expect(result.errors).toBe(1);
    expect(result.errorRate).toBeCloseTo(1 / 3, 6);
    expect(result.calibration).toBe('unavailable');
    expect(result.startupMs).not.toBeNull();
    expect(result.shutdownMs).not.toBeNull();
    expect(result.cancelled).toBe(false);
    expect(result.timedOut).toBe(false);
  });

  it('attaches the result to the project cache and exposes status only', async () => {
    await runLiveProbe(new Source({ events: 4, calibration: true }), { root, cacheDir, maxEvents: 4 });
    const cached = await new WorkspaceCache(cacheDir).readProbe(root);
    expect(cached.state).toBe('hit');
    const status = await probeStatus(root, cacheDir);
    expect(status.state).toBe('ok');
    expect(status.sentence).toContain('4 events');
    expect(status.checkedAt).not.toBeNull();
  });

  it('cancels when the foreground signal fires', async () => {
    const controller = new AbortController();
    const source = new Source({ events: 100, delayMs: 10 });
    setTimeout(() => controller.abort(), 30);
    const result = await runLiveProbe(source, { root, cacheDir, maxEvents: 100, signal: controller.signal });
    expect(result.cancelled).toBe(true);
    expect(result.timedOut).toBe(false);
    expect(result.events).toBeLessThan(100);
  });

  it('times out and caches the timeout as degraded status', async () => {
    const result = await runLiveProbe(new Source({ events: 100, delayMs: 10 }), {
      root,
      cacheDir,
      maxEvents: 100,
      timeoutMs: 40,
    });
    expect(result.timedOut).toBe(true);
    expect((await probeStatus(root, cacheDir)).state).toBe('degraded');
  });

  it('counts a refused connection as an error and a degraded status', async () => {
    const result = await runLiveProbe(new Source({ events: 1, refuse: true }), { root, cacheDir });
    expect(result.events).toBe(0);
    expect(result.errors).toBe(1);
    expect(result.errorRate).toBe(1);
    expect((await probeStatus(root, cacheDir)).state).toBe('degraded');
  });
});
