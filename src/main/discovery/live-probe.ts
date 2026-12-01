import { WorkspaceCache } from './cache.ts';
import type { LiveProbeEvent, LiveProbeResult, LiveProbeStatusView } from '../../shared/live-probe.ts';

/** The source a live probe reads. It must honour the signal in `events`. */
export interface LiveProbeSource {
  /** Start the source and make it ready to emit. */
  connect(): Promise<void>;
  /** What the source says about calibration, or null when it does not say. */
  calibration(): Promise<boolean | null>;
  /** The events, bounded by the caller's stop and by the signal. */
  events(signal: AbortSignal): AsyncIterable<LiveProbeEvent>;
  /** Stop the source and release its process or device. */
  close(): Promise<void>;
}

export interface LiveProbeRequest {
  /** The project the result attaches to. */
  readonly root: string;
  /** The app-data cache directory from B5. */
  readonly cacheDir: string;
  /** How many events to measure before stopping. */
  readonly maxEvents?: number;
  /** Wall-clock bound, including the source's close. */
  readonly timeoutMs?: number;
  /** Foreground cancellation. */
  readonly signal?: AbortSignal;
}

const DEFAULT_MAX_EVENTS = 50;
const DEFAULT_TIMEOUT_MS = 10_000;

function calibrationState(value: boolean | null): LiveProbeResult['calibration'] {
  return value === true ? 'available' : value === false ? 'unavailable' : 'unknown';
}

/**
 * Run one foreground live probe and attach its result to the project's cache identity.
 *
 * It is bounded by N events and a wall clock, and it is cancellable. The source's event iterator
 * receives the signal; a source that ignores it can still hang, which is why the source contract
 * says `must honour`. No result is queued: a late answer from a cancelled probe is the caller's
 * problem, and the caller is the foreground.
 */
export async function runLiveProbe(source: LiveProbeSource, request: LiveProbeRequest): Promise<LiveProbeResult> {
  const maxEvents = request.maxEvents ?? DEFAULT_MAX_EVENTS;
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const abort = (): void => controller.abort();
  if (request.signal?.aborted === true) controller.abort();
  else request.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const startedAt = new Date().toISOString();
  const started = performance.now();
  let startupMs: number | null = null;
  let shutdownMs: number | null = null;
  let events = 0;
  let errors = 0;
  let calibration: LiveProbeResult['calibration'] = 'unknown';

  try {
    await source.connect();
    calibration = calibrationState(await source.calibration());
    try {
      for await (const event of source.events(controller.signal)) {
        if (controller.signal.aborted) break;
        if (startupMs === null) startupMs = Math.round(performance.now() - started);
        events += 1;
        if (event.error !== null) errors += 1;
        if (event.calibrated === true) calibration = 'available';
        else if (event.calibrated === false) calibration = 'unavailable';
        if (events >= maxEvents) break;
      }
    } catch {
      errors += 1;
    }
  } catch {
    errors += 1;
  } finally {
    const stop = performance.now();
    try {
      await source.close();
      shutdownMs = Math.round(performance.now() - stop);
    } catch {
      shutdownMs = null;
    }
    clearTimeout(timer);
    request.signal?.removeEventListener('abort', abort);
  }

  const result: LiveProbeResult = {
    version: 1,
    root: request.root,
    startedAt,
    finishedAt: new Date().toISOString(),
    events,
    errors,
    errorRate: events === 0 ? (errors > 0 ? 1 : 0) : errors / events,
    startupMs,
    shutdownMs,
    calibration,
    cancelled: request.signal?.aborted === true && !timedOut,
    timedOut,
  };
  await new WorkspaceCache(request.cacheDir).writeProbe(request.root, result);
  return result;
}

/** The status the panel may show; it never returns the measurements. */
export async function probeStatus(root: string, cacheDir: string): Promise<LiveProbeStatusView> {
  const read = await new WorkspaceCache(cacheDir).readProbe(root);
  if (read.state === 'miss') return { state: 'none', sentence: read.reason, checkedAt: null };
  if (read.state === 'stale') return { state: 'stale', sentence: read.reason, checkedAt: read.cachedAt };
  const probe = read.probe;
  if (probe.timedOut || probe.cancelled) {
    return { state: 'degraded', sentence: probe.timedOut ? 'the last live probe timed out' : 'the last live probe was cancelled', checkedAt: probe.finishedAt };
  }
  if (probe.errorRate > 0.1) {
    return { state: 'degraded', sentence: `${(probe.errorRate * 100).toFixed(0)}% of the last probe's events errored`, checkedAt: probe.finishedAt };
  }
  return { state: 'ok', sentence: `the last live probe read ${probe.events} events with ${probe.calibration} calibration`, checkedAt: probe.finishedAt };
}
