import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WristGate } from '../src/renderer/src/stations/record/WristGate.tsx';
import { motionReference, wristGate, type GateBuffer, type JointSample } from '../src/renderer/src/stations/record/wrist-gate.ts';
import type { FrameSample } from '../src/renderer/src/stations/record/capture-health.ts';
import { collectRig } from '../src/main/rig/index.ts';
import { emptyDevice, type RigDevice, type RigRecord } from '../src/shared/rig.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).REACT_ACT_ENVIRONMENT = true;

const SIM_DEVICE: RigDevice = {
  ...emptyDevice(),
  cameras: [
    {
      id: 'overhead',
      serial: null,
      width: 340,
      height: 340,
      fps: 10,
      exposureMs: null,
      intrinsics: { fx: 1.5, fy: 1.5, cx: 170, cy: 170, width: 340, height: 340, distortion: [] },
      intrinsicsAt: '2026-11-26T00:00:00.000Z',
      extrinsic: null,
    },
  ],
  controlLoopPeriodMs: 50,
  controlLoopTailMs: 61,
};

async function record(device: RigDevice = SIM_DEVICE): Promise<RigRecord> {
  return collectRig({ attemptId: null, python: null, device, kind: 'simulated', now: new Date('2026-11-26T00:00:00.000Z') });
}

const NOW = Date.parse('2026-11-26T12:00:00.000Z');

function frames(count: number, gapMs = 100): FrameSample[] {
  return Array.from({ length: count }, (_value, at) => ({
    index: at + 1,
    madeAt: at * gapMs,
    seenAt: at * gapMs,
    path: `/frames/overhead-${String(at + 1).padStart(6, '0')}.png`,
  }));
}

/** A joint stream that sweeps, so nothing reads as a stall and the motion has a spectrum. */
function joints(count: number, options: { readonly stillFrom?: number; readonly lateAt?: number; readonly lateBy?: number } = {}): JointSample[] {
  return Array.from({ length: count }, (_value, at) => {
    const still = options.stillFrom !== undefined && at >= options.stillFrom;
    const q = still ? [0.5, 0.25] : [Math.sin(at / 7) * 0.6 + 0.1, Math.cos(at / 5) * 0.3];
    return { at: at * 50 + (options.lateAt === at ? (options.lateBy ?? 0) : 0), q };
  });
}

function buffer(overrides: Partial<GateBuffer> = {}): GateBuffer {
  return { frames: frames(20), joints: joints(39), coverage: 0.97, succeeded: true, ...overrides };
}

const INTERVAL = 100;

describe('the gate at the wrist', () => {
  it('reads nine checks and says which ones this rig cannot judge', async () => {
    const verdict = wristGate({ buffer: buffer(), record: await record(), intervalMs: INTERVAL, reference: null, now: NOW });
    expect(verdict.cells).toHaveLength(9);
    expect(verdict.cells.map((entry) => entry.id)).toEqual(['skew', 'gaps', 'margin', 'stall', 'motion', 'start', 'success', 'object', 'calibration']);
    const state = (id: string) => verdict.cells.find((entry) => entry.id === id)?.state;
    expect(state('skew')).toBe('pass');
    expect(state('gaps')).toBe('pass');
    expect(state('stall')).toBe('pass');
    expect(state('success')).toBe('pass');
    expect(state('calibration')).toBe('pass');
    // The three the rig genuinely cannot supply read grey, never green.
    expect(state('margin')).toBe('none');
    expect(state('start')).toBe('none');
    expect(state('object')).toBe('none');
    expect(state('motion')).toBe('wait');
    expect(verdict.verdict).toBe('wait');
    expect(verdict.cells.find((entry) => entry.id === 'margin')?.reading).toContain('declares no joint limits');
  });

  it('judges the start of a take against the start distribution the rig measured', async () => {
    // The rig's own answer at connect: both joints start near the middle of the arena, spread 8 px.
    const distribution = {
      samples: 24,
      joints: [
        { joint: 'effector.x', mean: 250, sd: 8 },
        { joint: 'effector.y', mean: 250, sd: 8 },
      ],
    };
    const begins = (q: readonly [number, number]) =>
      buffer({ joints: joints(39).map((sample, at) => (at === 0 ? { ...sample, q: [...q] } : sample)) });

    const inside = wristGate({
      buffer: begins([256, 250]),
      record: await record(),
      intervalMs: INTERVAL,
      reference: null,
      startDistribution: distribution,
      now: NOW,
    });
    const start = inside.cells.find((entry) => entry.id === 'start');
    expect(start?.state).toBe('pass');
    expect(start?.reading).toBe('effector.x 0.8 \u03c3 from where takes begin here (24 starts)');

    const outside = wristGate({
      buffer: begins([410, 250]),
      record: await record(),
      intervalMs: INTERVAL,
      reference: null,
      startDistribution: distribution,
      now: NOW,
    });
    const moved = outside.cells.find((entry) => entry.id === 'start');
    expect(moved?.state).toBe('warn');
    expect(moved?.reading).toBe('effector.x 20.0 \u03c3 from where takes begin here (24 starts)');
    expect(moved?.fix).toContain('the take began where this rig does not start');
    expect(outside.verdict).toBe('amber');
  });

  it('turns the skew amber past thirty three milliseconds and names what to check', async () => {
    const late = wristGate({
      buffer: buffer({ frames: frames(20).map((frame, at) => (at === 19 ? { ...frame, seenAt: frame.seenAt + 120 } : frame)) }),
      record: await record(),
      intervalMs: INTERVAL,
      reference: null,
      now: NOW,
    });
    const skew = late.cells.find((entry) => entry.id === 'skew');
    expect(skew?.state).toBe('warn');
    expect(skew?.reading).toContain('120 ms against 33');
    expect(skew?.fix).toContain('exposure');
    expect(late.verdict).toBe('amber');
  });

  it('judges a frame gap against the camera interval rather than against the strip', async () => {
    const gapped = frames(20).map((frame, at) => (at >= 10 ? { ...frame, madeAt: frame.madeAt + 260 } : frame));
    const verdict = wristGate({ buffer: buffer({ frames: gapped }), record: await record(), intervalMs: INTERVAL, reference: null, now: NOW });
    const cell = verdict.cells.find((entry) => entry.id === 'gaps');
    expect(cell?.state).toBe('warn');
    expect(cell?.reading).toContain('limit 150');
    expect(cell?.fix).toContain('skipped a beat');
  });

  it('calls a still arm a stall window, not a slow motion', async () => {
    const verdict = wristGate({ buffer: buffer({ joints: joints(40, { stillFrom: 20 }) }), record: await record(), intervalMs: INTERVAL, reference: null, now: NOW });
    const cell = verdict.cells.find((entry) => entry.id === 'stall');
    expect(cell?.state).toBe('warn');
    expect(cell?.reading).toContain('samples still');
  });

  it('judges motion against the reference take, and warns when the second take is rougher', async () => {
    const first = buffer();
    const reference = motionReference(first);
    expect(reference).not.toBeNull();
    const steady = wristGate({ buffer: first, record: await record(), intervalMs: INTERVAL, reference, now: NOW });
    expect(steady.cells.find((entry) => entry.id === 'motion')?.state).toBe('pass');

    const rough = buffer({
      joints: joints(39).map((sample, at) => (at % 3 === 0 ? { ...sample, q: sample.q.map((value) => value + (at % 2 === 0 ? 0.4 : -0.4)) } : sample)),
    });
    const judged = wristGate({ buffer: rough, record: await record(), intervalMs: INTERVAL, reference, now: NOW });
    const motion = judged.cells.find((entry) => entry.id === 'motion');
    expect(motion?.state).toBe('warn');
    expect(motion?.fix).toContain('dropped chunk');
  });

  it('takes the success predicate from the environment, and says a failed take is a failure example', async () => {
    const verdict = wristGate({
      buffer: buffer({ coverage: 0.62, succeeded: false }),
      record: await record(),
      intervalMs: INTERVAL,
      reference: null,
      now: NOW,
    });
    const cell = verdict.cells.find((entry) => entry.id === 'success');
    expect(cell?.state).toBe('warn');
    expect(cell?.reading).toContain('62%');
    expect(cell?.fix).toContain('failure example');
  });

  it('says a rig with no wrist camera cannot judge the object rather than passing it', async () => {
    const verdict = wristGate({ buffer: buffer(), record: await record(), intervalMs: INTERVAL, reference: null, now: NOW });
    const cell = verdict.cells.find((entry) => entry.id === 'object');
    expect(cell?.state).toBe('none');
    expect(cell?.reading).toContain('no wrist camera');
    expect(cell?.reading).toContain('one overhead camera');
  });

  it('turns the calibration amber when the intrinsics are older than a month', async () => {
    const old = { ...SIM_DEVICE, cameras: SIM_DEVICE.cameras.map((camera) => ({ ...camera, intrinsicsAt: '2026-09-01T00:00:00.000Z' })) };
    const verdict = wristGate({ buffer: buffer(), record: await record(old), intervalMs: INTERVAL, reference: null, now: NOW });
    const cell = verdict.cells.find((entry) => entry.id === 'calibration');
    expect(cell?.state).toBe('warn');
    expect(cell?.fix).toContain('Recalibrate'.toLowerCase());
  });

  it('reads grey rather than green when a record carries no intrinsics at all', async () => {
    const bare = { ...SIM_DEVICE, cameras: SIM_DEVICE.cameras.map((camera) => ({ ...camera, intrinsics: null, intrinsicsAt: null })) };
    const verdict = wristGate({ buffer: buffer(), record: await record(bare), intervalMs: INTERVAL, reference: null, now: NOW });
    expect(verdict.cells.find((entry) => entry.id === 'calibration')?.state).toBe('wait');
  });
});

describe('the gate under the strip', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('never blocks the keep key, and puts the arm back when it is pressed', async () => {
    const reset = vi.fn().mockResolvedValue({ ok: true, value: { joints: [] } });
    (window as unknown as { kepler: unknown }).kepler = { rigReset: reset };
    const recordValue = await record();
    const take = buffer({ coverage: 0.4, succeeded: false });

    await act(async () => {
      root.render(<WristGate buffer={take} record={recordValue} intervalMs={INTERVAL} now={NOW} />);
    });

    expect(container.querySelector('[data-wrist-gate]')?.getAttribute('data-wrist-gate')).toBe('amber');
    const keep = container.querySelector('[data-gate-keep]') as HTMLButtonElement;
    expect(keep.getAttribute('data-gate-keep')).toBe('amber');
    expect(keep.disabled).toBe(false);
    expect(container.querySelectorAll('[data-gate-cell]')).toHaveLength(9);

    await act(async () => {
      keep.click();
    });

    expect(reset).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-gate-keep-tried]')?.getAttribute('data-gate-keep-tried')).toBe('yes');
    expect(container.querySelector('[data-gate-kept]')?.getAttribute('data-gate-kept')).toBe('amber');
    // The take becomes the reference for the next one, so a second take has something to be judged by.
    expect(container.querySelector('[data-gate-kept]')?.textContent).toContain('reference for the next one');
  });

  it('prints the fix for the first amber square in one sentence', async () => {
    const recordValue = await record();
    await act(async () => {
      root.render(<WristGate buffer={buffer({ coverage: 0.4, succeeded: false })} record={recordValue} intervalMs={INTERVAL} now={NOW} />);
    });
    const fix = container.querySelector('[data-gate-fix]');
    expect(fix?.textContent).toContain('success predicate');
    expect(fix?.textContent).toContain('failure example');
    expect(container.querySelector('[data-gate-sentence]')?.textContent).toContain('still works');
  });

  it('says the arm was not put back when the window has no bridge', async () => {
    const recordValue = await record();
    await act(async () => {
      root.render(<WristGate buffer={buffer()} record={recordValue} intervalMs={INTERVAL} now={NOW} />);
    });
    const keep = container.querySelector('[data-gate-keep]') as HTMLButtonElement;
    await act(async () => {
      keep.click();
    });
    expect(container.querySelector('[data-gate-error]')?.textContent).toContain('no bridge');
  });
});
