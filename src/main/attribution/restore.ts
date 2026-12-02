/**
 * Going back to one second before the failure, and proving the machine came back to the same state.
 *
 * An ablation is only counterfactual if it starts where the failed run stood: replaying one second
 * from a state that is not the logged one measures a different episode. So the snapshot is taken from
 * the log rather than from a fresh reset — the frame at or before `t_div - 1 s`, with the hash that
 * frame recorded — and the restore is checked against that hash before any ablation is allowed to
 * use it.
 *
 * The restore itself is injected. In the application it is the MuJoCo session's own restore, which
 * answers with a state hash computed by the same code that wrote the log; in a test it is any
 * function with the same shape, which is why the check can be proved without opening a simulator.
 */
import { readFile } from 'node:fs/promises';
import type { StepLogFrame } from '../sim/step-log.ts';

/** The frame an ablation starts from, named by the hash the log recorded for it. */
export interface DivergencePoint {
  readonly t: number;
  readonly frame: number;
  readonly hash: string;
  readonly qpos: readonly number[];
  readonly qvel: readonly number[];
}

export type SnapshotPick =
  | { readonly ok: true; readonly point: DivergencePoint; readonly sentence: string }
  | { readonly ok: false; readonly point: null; readonly sentence: string };

/** How far before the divergence the ablation starts. One second, as the plan fixes it. */
export const LEAD_SECONDS = 1;

/**
 * The last frame at or before `tDiv - lead`.
 *
 * A log that starts after that instant cannot answer: the run had already diverged at its first kept
 * frame, so there is no pre-failure state in it, and the refusal says so rather than silently
 * starting from the first frame and measuring a failure with the cause already in it.
 */
export function snapshotBeforeDivergence(
  log: readonly StepLogFrame[],
  tDiv: number,
  lead: number = LEAD_SECONDS,
): SnapshotPick {
  if (log.length === 0) {
    return { ok: false, point: null, sentence: 'the step log is empty, so there is no state to restore before the divergence' };
  }
  const cut = tDiv - lead;
  let chosen: { readonly frame: StepLogFrame; readonly index: number } | null = null;
  for (const [index, frame] of log.entries()) {
    if (frame.t <= cut && (chosen === null || frame.t >= chosen.frame.t)) chosen = { frame, index };
  }
  if (chosen === null) {
    const first = log[0]!;
    return {
      ok: false,
      point: null,
      sentence: `the log's first kept frame is at t=${first.t.toFixed(3)} s and the snapshot has to be at t=${cut.toFixed(3)} s, so this log starts after the instant before the divergence`,
    };
  }
  return {
    ok: true,
    point: { t: chosen.frame.t, frame: chosen.index, hash: chosen.frame.hash, qpos: chosen.frame.qpos, qvel: chosen.frame.qvel },
    sentence: `restoring from t=${chosen.frame.t.toFixed(3)} s (frame ${chosen.index}), ${(tDiv - chosen.frame.t).toFixed(3)} s before the divergence`,
  };
}

export interface RestoreCheck {
  readonly ok: boolean;
  readonly logged: string;
  readonly restored: string;
  readonly sentence: string;
}

/**
 * Restore the frame and compare the machine's hash with the one the log recorded.
 *
 * A mismatch is not a warning. It means the world that failed cannot be recreated, so every ablation
 * run from it would be about a different episode, and the honest answer is to refuse the
 * counterfactual rather than report a ranking from a state nobody was in.
 */
export async function restoreAndVerify(
  pick: SnapshotPick,
  restore: (point: DivergencePoint) => Promise<{ readonly hash: string }>,
): Promise<RestoreCheck> {
  if (!pick.ok) return { ok: false, logged: '', restored: '', sentence: pick.sentence };
  const restored = await restore(pick.point);
  const ok = restored.hash === pick.point.hash;
  return {
    ok,
    logged: pick.point.hash,
    restored: restored.hash,
    sentence: ok
      ? `restored t=${pick.point.t.toFixed(3)} s and the state hash matches the log (${pick.point.hash})`
      : `the restore gave ${restored.hash} and the log says ${pick.point.hash} at t=${pick.point.t.toFixed(3)} s, so the failed episode cannot be recreated and no ablation may run from it`,
  };
}

/**
 * A run's step log, read as frames. One line that is not a frame refuses the whole read, because a
 * reader that skips what it cannot parse reports a shorter run than the one that happened.
 */
export async function readStepLogFrame(file: string): Promise<readonly StepLogFrame[]> {
  const text = await readFile(file, 'utf8');
  const frames: StepLogFrame[] = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new Error(`${file} line ${index + 1} is not JSON, so this step log cannot be read`);
    }
    const frame = parsed as Partial<StepLogFrame>;
    if (typeof frame.t !== 'number' || !Array.isArray(frame.qpos) || typeof frame.hash !== 'string') {
      throw new Error(`${file} line ${index + 1} is JSON but not a frame: it has no time, state or hash`);
    }
    frames.push({
      t: frame.t,
      qpos: frame.qpos,
      qvel: Array.isArray(frame.qvel) ? frame.qvel : [],
      hash: frame.hash,
      ...(Array.isArray(frame.tool) ? { tool: frame.tool } : {}),
    });
  }
  return frames;
}
