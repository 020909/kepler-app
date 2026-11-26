/**
 * The lanes a run's own folder can support (spec 2.9).
 *
 * A LeRobot training run writes one JSON object per step as it goes, and the numbers that matter for
 * reading a stall are all in it: the loss, the step time, and — when the dataloader is the thing
 * holding the loop up — the fraction of the step spent waiting on it. This reads that file, puts the
 * run's numbers above the fold and the machine's below it, and hands the whole thing to the verdict
 * that says whether the box is starving the model.
 *
 * The machine's lanes come from the sampler, not from the file: they are facts about this laptop
 * taken while the panel is open, and a file cannot contain them.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { laneVerdict, type Lane, type LaneReport, type LaneSample } from '../../shared/lanes.ts';
import type { MachineSample } from '../machine/index.ts';

/** The file a run writes its per-step numbers to, relative to the attempt's own folder. */
export const METRICS_FILE = 'metrics.jsonl';


interface StepRow {
  readonly step: number;
  readonly t: number;
  readonly values: Readonly<Record<string, number>>;
}

/** The columns a step row can carry, and the lane each becomes. */
const COLUMNS: readonly { readonly id: string; readonly label: string; readonly unit: string; readonly row: 'above' | 'below' }[] = [
  { id: 'loss', label: 'loss', unit: '', row: 'above' },
  { id: 'step_s', label: 'step', unit: 's', row: 'below' },
  { id: 'dataloader_wait', label: 'dataloader', unit: 's', row: 'below' },
  { id: 'gpu_util', label: 'gpu', unit: '%', row: 'below' },
  { id: 'gpu_mem_gb', label: 'gpu memory', unit: 'GB', row: 'below' },
];

/**
 * The rows in a metrics file.
 *
 * A row is one JSON object; `step` orders them, and the time is the row's own `t_ms` when the run
 * recorded one, otherwise the sum of the step times so far — which is what the run spent, not what
 * the clock said, and the difference matters when the file is read the morning after.
 */
export function rowsOf(text: string): StepRow[] {
  const rows: StepRow[] = [];
  let elapsed = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      continue;
    }
    const step = typeof parsed['step'] === 'number' && Number.isFinite(parsed['step']) ? parsed['step'] : rows.length;
    const stepTime = typeof parsed['step_s'] === 'number' && Number.isFinite(parsed['step_s']) ? parsed['step_s'] : null;
    if (stepTime !== null) elapsed += stepTime * 1000;
    const declared = typeof parsed['t_ms'] === 'number' && Number.isFinite(parsed['t_ms']) ? parsed['t_ms'] : null;
    const values: Record<string, number> = {};
    for (const column of COLUMNS) {
      const value = parsed[column.id];
      if (typeof value === 'number' && Number.isFinite(value)) values[column.id] = value;
    }
    rows.push({ step, t: declared ?? elapsed, values });
  }
  return rows;
}

/** The lanes a run's file supports, in the order the panel draws them. */
export function lanesOf(rows: readonly StepRow[]): Lane[] {
  const lanes: Lane[] = [];
  for (const column of COLUMNS) {
    const samples: LaneSample[] = rows
      .filter((row) => row.values[column.id] !== undefined)
      .map((row) => ({ t: row.t, value: row.values[column.id]! }));
    if (samples.length === 0) continue;
    lanes.push({ id: column.id, label: column.label, row: column.row, unit: column.unit, samples });
  }
  return lanes;
}

/** The machine's own lanes, from the samples taken while the panel has been open. */
export function machineLanes(samples: readonly MachineSample[], zero: number): Lane[] {
  const lanes: Lane[] = [];
  const at = (sample: MachineSample): number => sample.at - zero;
  if (samples.length > 0) {
    lanes.push({
      id: 'host_cpu',
      label: 'host cpu',
      row: 'below',
      unit: '%',
      samples: samples.map((sample) => ({ t: at(sample), value: sample.hostCpu })),
    });
  }
  const withGpu = samples.filter((sample) => sample.gpuUtil !== null);
  if (withGpu.length > 0) {
    lanes.push({
      id: 'gpu_util',
      label: 'gpu',
      row: 'below',
      unit: '%',
      samples: withGpu.map((sample) => ({ t: at(sample), value: sample.gpuUtil! })),
    });
    const memory = withGpu.filter((sample) => sample.gpuMemGb !== null);
    if (memory.length > 0) {
      lanes.push({
        id: 'gpu_mem_gb',
        label: 'gpu memory',
        row: 'below',
        unit: 'GB',
        samples: memory.map((sample) => ({ t: at(sample), value: sample.gpuMemGb! })),
      });
    }
  }
  return lanes;
}

/**
 * The whole report: the run's lanes, the machine's, and what the two together say.
 *
 * A folder with no metrics file answers with the sentence naming the file it looked for, because "no
 * metrics" and "no run here" are different facts and the reader is about to be told one of them.
 */
export async function readLanes(
  attemptRoot: string,
  machine: readonly MachineSample[] = [],
): Promise<LaneReport> {
  const started = Date.now();
  const file = path.join(attemptRoot, METRICS_FILE);
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) {
    return {
      attemptRoot,
      lanes: [],
      verdict: { state: 'unclear', sentence: `${file} is not there, so this run recorded no per-step numbers to draw` },
      window: { from: 0, to: 0 },
      absence: `${file} is not there, so this run recorded no per-step numbers to draw`,
      elapsedMs: Date.now() - started,
    };
  }
  const rows = rowsOf(text);
  const runLanes = lanesOf(rows);
  if (runLanes.length === 0) {
    return {
      attemptRoot,
      lanes: [],
      verdict: { state: 'unclear', sentence: `${file} holds no row with a number in it, so there is no lane to draw` },
      window: { from: 0, to: 0 },
      absence: `${file} holds no row with a number in it, so there is no lane to draw`,
      elapsedMs: Date.now() - started,
    };
  }
  const last = rows[rows.length - 1]!;
  /**
   * The machine's readings are taken now, which is after every step the file records, so they are
   * anchored to the end of the run's own timeline rather than to the epoch. Placing them by their
   * wall clock would put them a lifetime to the right of the run and every lane would read the
   * honest-looking em dash of a sample that is nowhere near the playhead.
   */
  const anchor = machine.length === 0 ? 0 : machine[0]!.at - last.t;
  const machineAt = machineLanes(machine, anchor);
  const lanes = [...runLanes, ...machineAt.filter((one) => !runLanes.some((lane) => lane.id === one.id))];
  return {
    attemptRoot,
    lanes,
    verdict: laneVerdict(lanes),
    // The window is the run's own extent: the machine's later readings are drawn where they were
    // taken, and they do not stretch the axis the run is read against.
    window: {
      from: rows[0]?.t ?? 0,
      to: last.t,
    },
    absence: null,
    elapsedMs: Date.now() - started,
  };
}
