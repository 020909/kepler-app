// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { METRICS_FILE, lanesOf, readLanes, rowsOf } from '../src/main/lanes/index.ts';
import { MachineSampler, sampleMachine } from '../src/main/machine/index.ts';
import {
  DASH_PERIODS,
  laneText,
  laneVerdict,
  placeAt,
  readAt,
  windowOf,
  type Lane,
} from '../src/shared/lanes.ts';

let workspace = '';

function lane(id: string, values: readonly number[], step = 1000): Lane {
  return {
    id,
    label: id,
    row: id === 'loss' ? 'above' : 'below',
    unit: '',
    samples: values.map((value, at) => ({ t: at * step, value })),
  };
}

/** A metrics folder in the shape a run writes: one object per line, one line per step. */
async function metrics(name: string, rows: readonly Record<string, number>[]): Promise<string> {
  const dir = path.join(workspace, name);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, METRICS_FILE), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
  return dir;
}

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-lanes-'));
});

afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('a lane draws samples and nothing between them', () => {
  it('reads the nearest sample and says how far away it was', () => {
    const one = lane('wrist_j1', [0.1, 0.2, 0.3], 1000);
    expect(readAt(one, 1000, 1000 / 30)).toEqual({ value: 0.2, distanceMs: 0, hollow: false });
    expect(readAt(one, 1300, 1000 / 30).hollow).toBe(true);
    expect(readAt(one, 1300, 1000 / 30).value).toBeNull();
  });

  it('holds the hollow band at one and a half frame periods', () => {
    const one = lane('wrist_j1', [1], 1000);
    const period = 100;
    expect(readAt(one, period * DASH_PERIODS - 1, period).hollow).toBe(false);
    expect(readAt(one, period * DASH_PERIODS + 1, period).hollow).toBe(true);
  });

  it('prints an em dash when no sample is near enough to claim', () => {
    const one = lane('wrist_j1', [12.345], 1000);
    expect(laneText(one, 0, 1000)).toBe('12.3');
    expect(laneText(one, 5000, 100)).toBe('\u2014');
    expect(laneText({ ...one, samples: [] }, 0, 1000)).toBe('\u2014');
  });

  it('shares one window across lanes, so two lanes cannot disagree about where time is', () => {
    const window = windowOf([lane('loss', [1, 2], 1000), lane('step_s', [1, 2, 3, 4], 1000)]);
    expect(window).toEqual({ from: 0, to: 3000 });
    expect(placeAt(window, 1500)).toBeCloseTo(0.5);
    expect(placeAt({ from: 5, to: 5 }, 5)).toBeNull();
  });
});

describe('the row that explains itself', () => {
  it('calls a rising step time with falling utilisation host bound, in the spec\'s own words', () => {
    const verdict = laneVerdict([lane('step_s', [0.2, 0.3, 0.4, 0.5, 0.6, 0.7], 1000), lane('gpu_util', [95, 90, 80, 70, 60, 50], 1000)]);
    expect(verdict.state).toBe('host-bound');
    expect(verdict.sentence).toBe('host bound, kernel launch');
  });

  it('calls a rising step time with steady utilisation accelerator bound, and says why', () => {
    const verdict = laneVerdict([lane('step_s', [0.2, 0.3, 0.4, 0.5, 0.6], 1000), lane('gpu_util', [90, 91, 92, 93, 94], 1000)]);
    expect(verdict.state).toBe('accelerator-bound');
    expect(verdict.sentence).toContain('the work grew rather than the box starving');
  });

  it('calls a rising loader wait host bound, because a run waiting on its loader is host bound', () => {
    const verdict = laneVerdict([lane('step_s', [0.3, 0.4, 0.5, 0.6, 0.7], 1000), lane('dataloader_wait', [0.02, 0.1, 0.2, 0.35, 0.5], 1000)]);
    expect(verdict.state).toBe('host-bound');
    expect(verdict.sentence).toBe('host bound, the loader is the bottleneck');
  });

  it('reads the host when the box has no accelerator, rather than refusing', () => {
    const verdict = laneVerdict([lane('step_s', [0.3, 0.45, 0.6, 0.8, 1.1], 1000), lane('host_cpu', [90, 80, 65, 50, 40], 1000)]);
    expect(verdict.state).toBe('host-bound');
    expect(verdict.sentence).toBe('host bound, kernel launch');
  });

  it('places the machine\'s readings at the end of the run, not a lifetime to its right', async () => {
    const dir = await metrics('anchored', Array.from({ length: 6 }, (_, at) => ({ step: at, step_s: 0.5, loss: 1 })));
    const machine = [
      { at: 1_700_000_000_000, hostCpu: 40, gpuUtil: null, gpuMemGb: null, gpuSource: null },
      { at: 1_700_000_002_000, hostCpu: 70, gpuUtil: null, gpuMemGb: null, gpuSource: null },
      { at: 1_700_000_004_000, hostCpu: 70, gpuUtil: null, gpuMemGb: null, gpuSource: null },
      { at: 1_700_000_006_000, hostCpu: 70, gpuUtil: null, gpuMemGb: null, gpuSource: null },
      { at: 1_700_000_008_000, hostCpu: 70, gpuUtil: null, gpuMemGb: null, gpuSource: null },
      { at: 1_700_000_010_000, hostCpu: 70, gpuUtil: null, gpuMemGb: null, gpuSource: null },
    ];
    const report = await readLanes(dir, machine);
    const host = report.lanes.find((one) => one.id === 'host_cpu');
    // Six steps of half a second put the run's end at 3000 ms, and the machine's first reading sits there.
    expect(host?.samples.map((sample) => sample.t)).toEqual([3000, 5000, 7000, 9000, 11_000, 13_000]);
    // A flat step time and a flat host are readable, and they say the run is not slowing down.
    expect(report.verdict.state).toBe('quiet');
  });

  it('refuses a verdict from fewer than five samples, because two points make any line', () => {
    const verdict = laneVerdict([lane('step_s', [0.2, 0.9], 1000), lane('gpu_util', [90, 40], 1000)]);
    expect(verdict.state).toBe('unclear');
    expect(verdict.sentence).toContain('fewer than 5 samples');
  });

  it('says nothing about which side is slow when no utilisation lane shares the axis', () => {
    const verdict = laneVerdict([lane('step_s', [0.2, 0.3, 0.4, 0.5, 0.6], 1000)]);
    expect(verdict.state).toBe('unclear');
    expect(verdict.sentence).toContain('no step time and utilisation share this axis');
  });
});

describe('reading a run\'s own file', () => {
  it('puts the loss above the fold and the step time below it', () => {
    const lanes = lanesOf(
      rowsOf(
        ['{"step":1,"loss":1.2,"step_s":0.4}', '{"step":2,"loss":1.1,"step_s":0.5}'].join('\n'),
      ),
    );
    expect(lanes.map((one) => one.id)).toEqual(['loss', 'step_s']);
    expect(lanes[0]?.row).toBe('above');
    expect(lanes[1]?.row).toBe('below');
    expect(lanes[1]?.samples.map((sample) => sample.t)).toEqual([400, 900]);
  });

  it('takes the run\'s own timestamps when it recorded them', () => {
    const rows = rowsOf('{"step":1,"loss":1,"step_s":0.4,"t_ms":10000}');
    expect(rows[0]?.t).toBe(10000);
  });

  it('reads a real folder through the reader, with the machine\'s lane beside it', async () => {
    const dir = await metrics('host-bound', Array.from({ length: 6 }, (_, at) => ({ step: at, loss: 2 - at * 0.1, step_s: 0.3 + at * 0.1 })));
    const machine = Array.from({ length: 6 }, (_, at) => ({
      at: 100_000 + at * 2000,
      hostCpu: 20,
      gpuUtil: 90 - at * 5,
      gpuMemGb: 8,
      gpuSource: 'nvidia-smi',
    }));
    const report = await readLanes(dir, machine);
    expect(report.absence).toBeNull();
    expect(report.lanes.map((one) => one.id)).toEqual(['loss', 'step_s', 'host_cpu', 'gpu_util', 'gpu_mem_gb']);
    expect(report.verdict.state).toBe('host-bound');
    // The times are what the run spent, summed from its own step times: 0.3 to 0.8 s over six steps.
    expect(report.window.to).toBe(3300);
  });

  it('names the file it looked for when the run recorded nothing', async () => {
    const report = await readLanes(path.join(workspace, 'quiet'));
    expect(report.lanes).toEqual([]);
    expect(report.absence).toContain(METRICS_FILE);
    expect(report.absence).toContain('is not there');
  });

  it('reads a file with no numbers as an absence rather than an empty lane', async () => {
    await mkdir(path.join(workspace, 'empty'), { recursive: true });
    await writeFile(path.join(workspace, 'empty', METRICS_FILE), '{"step":1}\nnot json\n', 'utf8');
    const report = await readLanes(path.join(workspace, 'empty'));
    expect(report.absence).toContain('holds no row with a number in it');
  });
});

describe('the machine is sampled by whoever owns the box', () => {
  it('answers a host reading with no accelerator invented', async () => {
    const sample = await sampleMachine(10);
    expect(sample.hostCpu).toBeGreaterThanOrEqual(0);
    expect(sample.hostCpu).toBeLessThanOrEqual(100);
    // This laptop has no nvidia-smi, so the GPU lanes are absent rather than zero.
    if (sample.gpuUtil === null) expect(sample.gpuSource).toBeNull();
  });

  it('keeps a bounded history and never runs two samplers at once', async () => {
    const sampler = new MachineSampler(5, 3);
    sampler.start(() => 1000);
    sampler.start(() => 1000);
    expect(sampler.running).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    sampler.stop();
    expect(sampler.running).toBe(false);
    expect(sampler.samples.length).toBeLessThanOrEqual(3);
  });
});
