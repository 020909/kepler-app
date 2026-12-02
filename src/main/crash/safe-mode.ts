/**
 * Safe mode: the boot that gives up the three things most likely to be the reason the last one died.
 *
 * The decision is made from three facts and nothing else: an explicit ask (`--safe-mode` or
 * `KEPLER_SAFE_MODE=1`), a fatal marker left by the previous run, or neither. A fatal marker is a
 * crash file the main process wrote on its way out, so a build that crashed on the GPU process or on
 * the 3D viewport comes back with the GPU process and the viewport off rather than dying the same
 * way twice.
 *
 * The marker is consumed by the boot that reads it. A safe-mode launch that then runs to a clean
 * quit must leave the next launch normal, so the state is one boot wide and the reason it happened
 * is kept in the marker's own history file rather than in a flag that lives forever.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type SafeModeReason = 'asked' | 'previous-crash' | 'none';

export interface SafeModeInput {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The profile's `crashes/` folder, where a fatal main crash leaves its marker. */
  readonly crashesDir: string;
}

export interface SafeMode {
  readonly on: boolean;
  readonly reason: SafeModeReason;
  /** What the surface prints. Empty when safe mode is off and there is nothing to say. */
  readonly sentence: string;
  readonly disabled: { readonly gpu: boolean; readonly viewport: boolean; readonly agent: boolean };
}

const OFF: SafeMode['disabled'] = { gpu: false, viewport: false, agent: false };

/** The marker a fatal main crash writes, and the file that records it was acted on. */
export const FATAL_MARKER = 'fatal.json';

export function safeModeSentence(marker: { readonly id?: string; readonly at?: string } | null): string {
  const when = marker?.at === undefined ? 'the last run' : `the last run (${marker.at})`;
  return `safe mode: ${when} ended in a fatal crash${marker?.id === undefined ? '' : ` ${marker.id}`}, so this launch runs without the GPU process, without the 3D viewport and without the agent. Nothing is wrong with your files; a normal launch is one quit away.`;
}

export function decideSafeMode(input: SafeModeInput): SafeMode {
  const asked = input.argv.includes('--safe-mode') || input.env['KEPLER_SAFE_MODE'] === '1';
  const markerFile = path.join(input.crashesDir, FATAL_MARKER);
  let marker: { readonly id?: string; readonly at?: string } | null = null;
  if (existsSync(markerFile)) {
    try {
      const parsed = JSON.parse(readFileSync(markerFile, 'utf8')) as { readonly id?: string; readonly at?: string };
      marker = parsed;
      // Consumed here rather than at quit, so a launch that never quits cleanly cannot leave a
      // machine stuck in safe mode forever. The history file beside it keeps the reason.
      mkdirSync(input.crashesDir, { recursive: true });
      writeFileSync(path.join(input.crashesDir, 'fatal.seen.json'), JSON.stringify({ ...parsed, seenAt: new Date().toISOString() }), { mode: 0o600 });
      renameSync(markerFile, path.join(input.crashesDir, `${FATAL_MARKER}.consumed`));
    } catch {
      marker = null;
    }
  }
  if (asked) {
    return { on: true, reason: 'asked', sentence: 'safe mode: started because it was asked for, so this launch runs without the GPU process, without the 3D viewport and without the agent.', disabled: { gpu: true, viewport: true, agent: true } };
  }
  if (marker !== null) {
    return { on: true, reason: 'previous-crash', sentence: safeModeSentence(marker), disabled: { gpu: true, viewport: true, agent: true } };
  }
  return { on: false, reason: 'none', sentence: '', disabled: OFF };
}

/** What the boot does with the decision, kept beside it so the two cannot disagree. */
export function safeModeBoot(safe: SafeMode): { readonly disableHardwareAcceleration: boolean; readonly showViewport: boolean; readonly enableAgent: boolean } {
  return { disableHardwareAcceleration: safe.disabled.gpu, showViewport: !safe.disabled.viewport, enableAgent: !safe.disabled.agent };
}
