/**
 * A renderer that dies leaves a window nothing can draw into, and the reload is what gets it back.
 *
 * The main process survives a renderer kill, so the failure a person sees is not a crash dialog: it
 * is a frame that stops answering. A reload restores the station from the profile, so the two
 * decisions this file makes are the two halves of that recovery. In the run, how many reloads a
 * burst of deaths may cause before the reloads would themselves become the loop. On the next boot,
 * whether the crash directory holds a renderer report the last launch has not yet mentioned.
 *
 * Both are decided from files and timestamps alone, the same way `decideSafeMode` decides, so both
 * can be tested without Electron and neither can disagree with the other about what happened.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The marker a renderer death leaves, and the file that records it was mentioned to a person. */
export const RENDERER_MARKER = 'renderer.json';
export const RENDERER_SEEN = 'renderer.seen.json';

/** How many reloads one burst of renderer deaths may cause before reloading stops itself. */
export const RENDERER_RELOAD_LIMIT = 2;

/** How long a death keeps counting towards that bound. */
export const RENDERER_RELOAD_WINDOW_MS = 60_000;

export interface RendererDeath {
  readonly at: number;
  /** What Electron said took it: `killed`, `crashed`, `oom`, `launch-failed`. */
  readonly reason: string;
}

export interface RecoveryDecision {
  /** Whether this death should be answered with a reload. */
  readonly reload: boolean;
  /** How many deaths fall inside the window, this one included. */
  readonly count: number;
  /** What the reloaded page — or the record, when there is no page — says happened. */
  readonly sentence: string;
}

export interface RendererMarker {
  readonly id?: string;
  readonly at?: string;
  readonly reason?: string;
  /** The report's file name inside `crashes/`, so a sentence can name it. */
  readonly file?: string;
}

export interface RendererNotice {
  readonly sentence: string;
  readonly report: string | null;
}

const NONE: RendererNotice = { sentence: '', report: null };

/**
 * Reload, or stop reloading.
 *
 * A renderer that is killed once is restored. One that dies again inside the window gets one more
 * attempt, because a second death is often the same transient cause — a driver, a wedged GPU
 * process — and a page that comes back is worth more than a page that does not. A third death in
 * the same minute is a reload loop waiting to happen, so the bound is where reloading stops and the
 * sentence says so instead of the window cycling forever.
 */
export function decideRendererRecovery(input: {
  readonly deaths: readonly RendererDeath[];
  readonly now: number;
  readonly report: string | null;
  readonly limit?: number;
  readonly windowMs?: number;
}): RecoveryDecision {
  const limit = input.limit ?? RENDERER_RELOAD_LIMIT;
  const windowMs = input.windowMs ?? RENDERER_RELOAD_WINDOW_MS;
  const recent = input.deaths.filter((death) => input.now - death.at <= windowMs);
  const count = recent.length;
  const reason = recent[recent.length - 1]?.reason ?? 'unknown';
  const where = input.report === null ? '' : ` The crash report is ${input.report}.`;
  if (count > limit) {
    return {
      reload: false,
      count,
      sentence: `the window's renderer stopped ${count} times in ${Math.round(windowMs / 1000)} s, most recently because it was ${reason}, so Kepler has stopped reloading it rather than reload it in a loop. Quit and reopen Kepler; nothing on your disk is lost.${where}`,
    };
  }
  return {
    reload: true,
    count,
    sentence:
      count <= 1
        ? `the window's renderer stopped (reason: ${reason}) and Kepler reloaded the page, so you are back where you were.${where}`
        : `the window's renderer stopped again (reason: ${reason}) and Kepler reloaded the page a second time. If this keeps happening, quit and reopen Kepler.${where}`,
  };
}

/**
 * What the next boot owes a person about the renderer the last launch lost.
 *
 * The marker is written where the death happens and consumed by the boot that mentions it, so the
 * sentence is said once rather than every launch from then on. A marker older than the last one
 * mentioned is not news: it is a marker a previous boot already spoke about, which is the case a
 * restored profile or a copied crash folder produces.
 */
export function decideRendererNotice(crashesDir: string): RendererNotice {
  const markerFile = path.join(crashesDir, RENDERER_MARKER);
  if (!existsSync(markerFile)) return NONE;
  let marker: RendererMarker;
  try {
    marker = JSON.parse(readFileSync(markerFile, 'utf8')) as RendererMarker;
  } catch {
    return NONE;
  }
  const seenFile = path.join(crashesDir, RENDERER_SEEN);
  let seenAt: string | null = null;
  if (existsSync(seenFile)) {
    try {
      seenAt = (JSON.parse(readFileSync(seenFile, 'utf8')) as { readonly at?: string }).at ?? null;
    } catch {
      seenAt = null;
    }
  }
  try {
    mkdirSync(crashesDir, { recursive: true });
    writeFileSync(seenFile, JSON.stringify({ ...marker, seenAt: new Date().toISOString() }), { mode: 0o600 });
    renameSync(markerFile, path.join(crashesDir, `${RENDERER_MARKER}.consumed`));
  } catch {
    return NONE;
  }
  if (typeof marker.at !== 'string') return NONE;
  if (seenAt !== null && marker.at <= seenAt) return NONE;
  const report = typeof marker.file === 'string' ? path.join(crashesDir, marker.file) : null;
  const reason = typeof marker.reason === 'string' ? marker.reason : 'unknown';
  return {
    sentence: `the last launch lost the process that draws the window (reason: ${reason}, at ${marker.at}) and Kepler reloaded it then. The crash report is ${report ?? "in the profile's crashes folder"}. Nothing on your disk is wrong.`,
    report,
  };
}
