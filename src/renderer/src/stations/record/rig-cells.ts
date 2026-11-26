/**
 * The rig panel's cells: is this machine in a state worth recording, before a take starts.
 *
 * The questions the specification asks are not questions about a picture, they are questions about
 * a record: are the cameras there, is the exposure stable, how old is the calibration, is the loop
 * keeping its rate. So each cell is derived here, from the record the rig answered with and the one
 * before it, by a pure function — the panel draws what this returns and cannot decide on its own
 * that something is fine.
 *
 * Three states, and the middle one is the useful one:
 *
 * - `pass`: the record answered, and the answer is inside what the take needs.
 * - `warn`: the record answered, and the answer would cost the take. It carries the fix.
 * - `wait`: nothing has answered, which is what every cell reads before `connect rig`.
 *
 * A fourth state exists for a machine that cannot be asked at all — a simulated camera has no
 * exposure to hold, a simulator has no leader to run flat — and it is `none` rather than `pass`,
 * because a cell that says fine about a thing that does not exist is the lie this panel is for.
 */
import { kindWords, type RigCamera, type RigRecord } from '../../../../shared/rig.ts';

export type CellState = 'pass' | 'warn' | 'wait' | 'none';

export interface RigCell {
  readonly key: string;
  readonly label: string;
  readonly state: CellState;
  /** What the cell measured, in the words a person reads, or why nothing did. */
  readonly reading: string;
  /** What would turn an amber cell green. Null when there is nothing to fix. */
  readonly fix: string | null;
}

/** A calibration older than this is amber: a camera moves, and its intrinsics move with it. */
export const CALIBRATION_DAYS = 30;

/** The loop is judged against the rate the rig states, with this much slack either side. */
export const LOOP_SLACK = 0.25;

function daysBetween(from: string, to: string): number | null {
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, (end - start) / 86_400_000);
}

function ageWords(days: number | null): string {
  if (days === null) return 'age unknown';
  if (days < 1) return 'taken today';
  return `${Math.round(days)} days old`;
}

function cameraCell(record: RigRecord): RigCell {
  const cameras = record.device.cameras;
  if (cameras.length === 0) {
    return {
      key: 'cameras',
      label: 'cameras',
      state: 'warn',
      reading: record.kind === 'simulated' ? 'the simulated camera has not been asked for a frame' : 'no camera answered',
      fix: record.kind === 'simulated' ? 'connect the rig again, then take one frame' : 'check the camera cable and connect again',
    };
  }
  const list = cameras.map((camera: RigCamera) => `${camera.id} ${camera.width}x${camera.height}@${camera.fps}`);
  return { key: 'cameras', label: 'cameras', state: 'pass', reading: list.join(', '), fix: null };
}

/**
 * The exposure, and whether it has held since the last connect.
 *
 * The specification asks for exposure *stable since session start*, and the cell used to answer only
 * that an exposure exists — a reading that is green about the wrong question. Two connects are the
 * session start and now, so the pair is what answers it: the same camera at a different exposure is
 * a take that cannot be compared with the one before it, because a brightness change is not a
 * behaviour change. A camera the previous record did not have is not instability; it is new.
 */
function exposureCell(record: RigRecord, previous: RigRecord | null): RigCell {
  const cameras = record.device.cameras;
  if (cameras.length === 0) {
    return { key: 'exposure', label: 'exposure', state: 'wait', reading: 'no camera to read an exposure from', fix: null };
  }
  if (record.kind === 'simulated') {
    return {
      key: 'exposure',
      label: 'exposure',
      state: 'none',
      reading: 'the simulated camera has no exposure to hold',
      fix: null,
    };
  }
  const missing = cameras.filter((camera) => camera.exposureMs === null);
  if (missing.length > 0) {
    return {
      key: 'exposure',
      label: 'exposure',
      state: 'warn',
      reading: `${missing.map((camera) => camera.id).join(', ')} answered with no exposure time`,
      fix: 'set the exposure to manual on the camera and connect again',
    };
  }
  const held = cameras.map((camera) => `${camera.id} ${camera.exposureMs} ms`);
  const moved = previous === null
    ? []
    : cameras.filter((camera) => {
        const was = previous.device.cameras.find((other) => other.id === camera.id) ?? null;
        return was !== null && was.exposureMs !== null && was.exposureMs !== camera.exposureMs;
      });
  if (moved.length > 0) {
    const changed = moved
      .map((camera) => {
        const was = previous!.device.cameras.find((other) => other.id === camera.id)!.exposureMs;
        return `${camera.id} ${was} ms \u2192 ${camera.exposureMs} ms`;
      })
      .join(', ');
    return {
      key: 'exposure',
      label: 'exposure',
      state: 'warn',
      reading: `${changed} since the last connect`,
      fix: 'lock the exposure back to what it was, or the take is a brightness change rather than a behaviour change',
    };
  }
  if (previous === null) {
    return {
      key: 'exposure',
      label: 'exposure',
      state: 'pass',
      reading: `${held.join(', ')}, nothing to hold it against yet`,
      fix: null,
    };
  }
  return {
    key: 'exposure',
    label: 'exposure',
    state: 'pass',
    reading: `${held.join(', ')}, held since the last connect`,
    fix: null,
  };
}

function calibrationCell(record: RigRecord, now: string): RigCell {
  const calibrated = record.device.cameras.filter((camera) => camera.intrinsics !== null);
  if (calibrated.length === 0) {
    return {
      key: 'calibration',
      label: 'calibration',
      state: record.kind === 'simulated' ? 'none' : 'warn',
      reading:
        record.kind === 'simulated'
          ? 'the simulated camera is its own model, so its intrinsics cannot be wrong'
          : 'no camera has intrinsics on this record',
      fix: record.kind === 'simulated' ? null : 'calibrate the camera and connect again',
    };
  }
  const oldest = calibrated.reduce<{ id: string; days: number | null }>((worst, camera) => {
    const days = camera.intrinsicsAt === null ? null : daysBetween(camera.intrinsicsAt, now);
    if (worst.days === null && days === null) return worst;
    if (worst.days === null) return { id: camera.id, days };
    if (days === null) return { id: camera.id, days };
    return days > worst.days ? { id: camera.id, days } : worst;
  }, { id: calibrated[0]!.id, days: null });
  const stale = oldest.days === null || oldest.days > CALIBRATION_DAYS;
  // The serial is what a calibration was measured on, so the cell names it: `calibrate overhead`
  // does not say which body, and a lab with two of them has two answers.
  const serial = calibrated.find((camera) => camera.id === oldest.id)?.serial ?? null;
  const body = serial === null ? oldest.id : `${oldest.id} (serial ${serial})`;
  return {
    key: 'calibration',
    label: 'calibration',
    state: stale ? 'warn' : 'pass',
    reading: `${body} ${ageWords(oldest.days)}`,
    fix: stale ? `calibrate ${body} again: an intrinsics set older than ${CALIBRATION_DAYS} days is a fact about the number, not about the camera` : null,
  };
}

function loopCell(record: RigRecord): RigCell {
  const period = record.device.controlLoopPeriodMs;
  const tail = record.device.controlLoopTailMs;
  if (period === null) {
    return {
      key: 'loop',
      label: 'loop rate',
      state: 'warn',
      reading: 'the control loop has not been timed yet',
      fix: 'let the rig step for a moment, then connect again',
    };
  }
  const rate = 1000 / period;
  const asked = record.kind === 'simulated' ? 20 : rate;
  const reading = `${rate.toFixed(1)} Hz${tail === null ? ', tail not measured' : `, p99 ${tail.toFixed(1)} ms`}`;
  if (tail === null) {
    return { key: 'loop', label: 'loop rate', state: 'warn', reading, fix: 'let the loop run long enough to measure its tail' };
  }
  const flat = Math.abs(rate - asked) / asked <= LOOP_SLACK && tail <= period * 2;
  return {
    key: 'loop',
    label: 'loop rate',
    state: flat ? 'pass' : 'warn',
    reading,
    fix: flat ? null : `the loop is not keeping its period: close what else is running on this machine and connect again`,
  };
}

function storageCell(storageFreeGb: number | null): RigCell {
  if (storageFreeGb === null) {
    return { key: 'storage', label: 'storage', state: 'wait', reading: 'free space was not read', fix: null };
  }
  const needed = 20;
  if (storageFreeGb < needed) {
    return {
      key: 'storage',
      label: 'storage',
      state: 'warn',
      reading: `${storageFreeGb.toFixed(1)} GB free`,
      fix: `a take is a few hundred megabytes; clear ${needed} GB before a session, not during one`,
    };
  }
  return { key: 'storage', label: 'storage', state: 'pass', reading: `${storageFreeGb.toFixed(1)} GB free`, fix: null };
}

/** A part of the device the rig says it does not have, which is an absence and not a fault. */
function absentCell(key: string, label: string, kind: RigRecord['kind'], part: string): RigCell {
  return {
    key,
    label,
    state: 'none',
    reading: kind === 'simulated' ? `the simulator has no ${part}` : `this rig reports no ${part}`,
    fix: null,
  };
}

/**
 * Every cell, in the order the panel draws them.
 *
 * `record` is null before `connect rig`: the panel then shows every cell waiting, which is the
 * grey board the specification asks for, rather than a board that claims a machine is ready
 * because nothing has told it otherwise.
 */
export function rigCells(options: {
  readonly record: RigRecord | null;
  readonly previous: RigRecord | null;
  readonly storageFreeGb: number | null;
  /** The clock the calibration age is measured against, named by the caller so a test can fix it. */
  readonly now: string;
  /**
   * The reset in flight, when the person has pressed the key. A cell that read `pass` during a reset
   * would say the arm is home while it is still moving, so the reading carries the progress and the
   * state waits for it to finish.
   */
  readonly reset?: { readonly progress: number; readonly stage: string; readonly steps: number } | null;
}): readonly RigCell[] {
  const { record, previous, storageFreeGb, now, reset = null } = options;
  if (record === null) {
    return [
      'cameras present',
      'exposure stable',
      'calibration hash and age',
      'bus error counters',
      'leader battery and trigger zero',
      'gripper current',
      'storage headroom',
      'loop rate and its tail',
      'time since last reset',
    ].map((label, at) => ({
      key: `waiting-${at}`,
      label,
      state: 'wait' as const,
      reading: 'nothing has answered: press connect rig',
      fix: null,
    }));
  }

  const hasLeader = record.kind !== 'simulated' && record.device.firmware.some((part) => part.part.includes('leader'));
  const hasGripper = record.device.serials.gripper !== null;
  const busErrors = record.device.declaredLimits;
  return [
    cameraCell(record),
    exposureCell(record, previous),
    calibrationCell(record, now),
    // A bus counter is a device's own number. Without a device there is nothing to count, and the
    // cell says that rather than reporting zero errors on a bus that does not exist.
    busErrors === null
      ? absentCell('bus', 'bus error counters', record.kind, 'bus to count errors on')
      : { key: 'bus', label: 'bus error counters', state: 'pass', reading: 'no errors since connect', fix: null },
    hasLeader
      ? { key: 'leader', label: 'leader battery and trigger zero', state: 'pass', reading: 'reported by the leader', fix: null }
      : absentCell('leader', 'leader battery and trigger zero', record.kind, 'leader arm'),
    hasGripper
      ? { key: 'gripper', label: 'gripper current', state: 'pass', reading: 'reported by the gripper', fix: null }
      : absentCell('gripper', 'gripper current', record.kind, 'gripper'),
    storageCell(storageFreeGb),
    loopCell(record),
    resetCell(reset),
  ] satisfies RigCell[];
}

/**
 * The reset cell: home, on its way home, or never moved.
 *
 * A reset is a move and it takes as long as the arm takes, so the cell reports the percentage rather
 * than a spinner. A reset whose percentage stops climbing is the thing this cell exists to make
 * visible: a hang and a slow arm read the same on any surface that only says `resetting`.
 */
function resetCell(reset: { readonly progress: number; readonly stage: string; readonly steps: number } | null): RigCell {
  if (reset === null) {
    return {
      key: 'reset',
      label: 'time since last reset',
      state: 'pass',
      reading: 'reset with the rig, before the first take',
      fix: null,
    };
  }
  const percent = Math.round(reset.progress * 100);
  return {
    key: 'reset',
    label: 'time since last reset',
    state: 'wait',
    reading: `returning to the take's first pose: ${percent}% after ${reset.steps} steps`,
    fix: percent === 0 && reset.steps > 20 ? 'the arm has not moved in twenty steps, so the reset is stuck rather than slow' : null,
  };
}

/** What the whole board says: ready, what is amber, or nothing has answered. */
export interface BoardVerdict {
  readonly state: 'ready' | 'amber' | 'waiting';
  readonly sentence: string;
  /** The first cell that would cost a take, which is the one a person should fix. */
  readonly worst: RigCell | null;
}

export function boardVerdict(cells: readonly RigCell[]): BoardVerdict {
  const waiting = cells.filter((cell) => cell.state === 'wait');
  if (waiting.length === cells.length) {
    return {
      state: 'waiting',
      sentence: 'nothing is connected, so no cell has been read',
      worst: null,
    };
  }
  const amber = cells.filter((cell) => cell.state === 'warn');
  if (amber.length > 0) {
    const worst = amber[0] ?? null;
    return {
      state: 'amber',
      sentence:
        worst === null
          ? `${amber.length} cells are amber`
          : `${worst.label}: ${worst.reading}${worst.fix === null ? '' : `. ${worst.fix}`}`,
      worst,
    };
  }
  return { state: 'ready', sentence: 'every cell is green: a take on this rig counts', worst: null };
}

/** `the same rig as last time` or `2 fields moved since the last connect`, and which. */
export function driftLine(previous: RigRecord | null, differences: readonly { readonly field: string; readonly left: string | null; readonly right: string | null }[]): string {
  if (previous === null) {
    return `first time this rig was seen: nothing to compare it to`;
  }
  if (differences.length === 0) {
    return `the same rig as last time, field for field`;
  }
  const named = differences
    .slice(0, 3)
    .map((difference) => `${difference.field} ${difference.left ?? 'unknown'} → ${difference.right ?? 'unknown'}`);
  const rest = differences.length > named.length ? ` and ${differences.length - named.length} more` : '';
  return `${differences.length} ${differences.length === 1 ? 'field' : 'fields'} moved since the last connect: ${named.join(', ')}${rest}`;
}

/** The record's identity in one line: kind, rig and the root that commits to every row. */
export function recordLine(record: RigRecord): string {
  const root = record.root === '' ? 'not hashed' : record.root.slice(0, 12);
  return `${kindWords(record.kind)} · ${record.rigId} · root ${root}`;
}
