import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RigPanel } from '../src/renderer/src/stations/record/RigPanel.tsx';
import { boardVerdict, driftLine, rigCells, recordLine, type RigCell } from '../src/renderer/src/stations/record/rig-cells.ts';
import { collectRig } from '../src/main/rig/index.ts';
import { emptyDevice, type RigDevice, type RigRecord } from '../src/shared/rig.ts';
import type { RigConnectReport } from '../src/main/rig/session.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).REACT_ACT_ENVIRONMENT = true;

/** A simulated rig's device half, as `sim/rig.py` answers it. */
const SIM_DEVICE: RigDevice = {
  ...emptyDevice(),
  declaredLimits: [
    { joint: 'effector.x', declared: [0, 512], observed: [4, 508] },
    { joint: 'effector.y', declared: [0, 512], observed: [6, 511] },
  ],
  cameras: [
    {
      id: 'overhead',
      serial: null,
      width: 340,
      height: 340,
      fps: 10,
      exposureMs: null,
      intrinsics: { fx: 0.664, fy: 0.664, cx: 170, cy: 170, width: 340, height: 340, distortion: [] },
      intrinsicsAt: '2026-11-26T00:00:00.000Z',
      extrinsic: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    },
  ],
  controlLoopPeriodMs: 50.2,
  controlLoopTailMs: 61.1,
  clockDomain: 'monotonic (time.perf_counter): one clock for every channel, no device clock',
  realtimePosture: 'not real time',
  kernel: 'Darwin 25.0.0',
};

async function recordAt(overrides: Partial<RigRecord> = {}): Promise<RigRecord> {
  return collectRig({
    attemptId: null,
    python: null,
    device: SIM_DEVICE,
    kind: 'simulated',
    now: new Date('2026-11-26T00:00:00.000Z'),
    ...overrides,
  });
}

function report(record: RigRecord, previous: RigRecord | null = null): RigConnectReport {
  return {
    ok: true,
    refusal: null,
    record,
    previous,
    drift: [],
    capabilities: { joints: 2, gripper: false, cameras: ['overhead'], reset: true, capture: true, sendAction: true, simulation: true },
    storageFreeGb: 240.5,
  };
}

describe('the board before a take', () => {
  it('is grey, not green, when nothing has answered', () => {
    const cells = rigCells({ record: null, previous: null, storageFreeGb: null, now: '2026-11-26T00:00:00.000Z' });
    expect(cells).toHaveLength(9);
    expect(cells.every((cell) => cell.state === 'wait')).toBe(true);
    expect(boardVerdict(cells).state).toBe('waiting');
    expect(boardVerdict(cells).sentence).toContain('No robot connected');
  });

  it('calls a missing part absent rather than fine, and says the arm is simulated', async () => {
    const record = await recordAt();
    const cells = rigCells({ record, previous: null, storageFreeGb: 240.5, now: record.recordedAt });
    const byKey = new Map(cells.map((cell) => [cell.key, cell]));
    // The simulator has no leader, no gripper and no exposure to hold: each is `none`, not `pass`.
    expect(byKey.get('leader')?.state).toBe('none');
    expect(byKey.get('leader')?.reading).toContain('the simulator has no leader arm');
    expect(byKey.get('gripper')?.state).toBe('none');
    expect(byKey.get('exposure')?.state).toBe('none');
    expect(byKey.get('cameras')?.state).toBe('pass');
    expect(byKey.get('loop')?.state).toBe('pass');
    expect(boardVerdict(cells).state).toBe('ready');
  });

  it('names the amber cell and what would fix it, in the cell itself', async () => {
    const stale = await recordAt({
      device: {
        ...SIM_DEVICE,
        cameras: [{ ...SIM_DEVICE.cameras[0]!, intrinsicsAt: '2026-01-01T00:00:00.000Z' }],
      },
    });
    const cells = rigCells({ record: stale, previous: null, storageFreeGb: 240.5, now: '2026-11-26T00:00:00.000Z' });
    const calibration = cells.find((cell) => cell.key === 'calibration');
    expect(calibration?.state).toBe('warn');
    expect(calibration?.reading).toContain('329 days old');
    expect(calibration?.fix).toContain('calibrate overhead again');
    const verdict = boardVerdict(cells);
    expect(verdict.state).toBe('amber');
    expect(verdict.sentence).toContain('calibration');
    expect(verdict.sentence).toContain('calibrate overhead again');
  });

  it('answers whether the exposure held since the last connect, not merely that one exists', async () => {
    const setExposure = (ms: number | null): RigDevice => ({
      ...SIM_DEVICE,
      cameras: [{ ...SIM_DEVICE.cameras[0]!, exposureMs: ms }],
    });
    const first = await recordAt({ kind: 'device', device: setExposure(8) });
    const held = await recordAt({ kind: 'device', device: setExposure(8), recordedAt: '2026-11-26T01:00:00.000Z' });
    const moved = await recordAt({ kind: 'device', device: setExposure(12), recordedAt: '2026-11-26T01:00:00.000Z' });

    const atFirst = rigCells({ record: first, previous: null, storageFreeGb: 240.5, now: first.recordedAt });
    expect(atFirst.find((cell) => cell.key === 'exposure')?.reading).toBe('overhead 8 ms, nothing to hold it against yet');

    const atHeld = rigCells({ record: held, previous: first, storageFreeGb: 240.5, now: held.recordedAt });
    expect(atHeld.find((cell) => cell.key === 'exposure')).toMatchObject({
      state: 'pass',
      reading: 'overhead 8 ms, held since the last connect',
    });

    const atMoved = rigCells({ record: moved, previous: first, storageFreeGb: 240.5, now: moved.recordedAt });
    expect(atMoved.find((cell) => cell.key === 'exposure')).toMatchObject({
      state: 'warn',
      reading: 'overhead 8 ms \u2192 12 ms since the last connect',
    });
    expect(boardVerdict(atMoved).state).toBe('amber');
    expect(boardVerdict(atMoved).sentence).toContain('exposure');
  });

  it('names the camera body a calibration belongs to, because a lab with two of them has two answers', async () => {
    const serialised = await recordAt({
      device: {
        ...SIM_DEVICE,
        cameras: [
          {
            ...SIM_DEVICE.cameras[0]!,
            serial: 'OV9782-0417',
            intrinsicsAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    });
    const cells = rigCells({ record: serialised, previous: null, storageFreeGb: 240.5, now: '2026-11-26T00:00:00.000Z' });
    const calibration = cells.find((cell) => cell.key === 'calibration');
    expect(calibration?.reading).toBe('overhead (serial OV9782-0417) 329 days old');
    expect(calibration?.fix).toContain('calibrate overhead (serial OV9782-0417) again');
  });

  it('is amber on a full disk, because a take writes a few hundred megabytes', async () => {
    const record = await recordAt();
    const cells = rigCells({ record, previous: null, storageFreeGb: 3.2, now: record.recordedAt });
    expect(cells.find((cell) => cell.key === 'storage')?.state).toBe('warn');
    expect(boardVerdict(cells).state).toBe('amber');
  });

  it('says what moved since the last time this rig was seen', async () => {
    const before = await recordAt();
    const after = await recordAt({
      device: { ...SIM_DEVICE, controlLoopPeriodMs: 66.3, controlLoopTailMs: 120.0 },
    });
    expect(driftLine(null, [])).toContain('first time this rig was seen');
    expect(driftLine(before, [])).toBe('the same rig as last time, field for field');
    const drift = [
      { field: 'controlLoop', left: '50.20', right: '66.30' },
      { field: 'cameras', left: 'overhead 340x340 at 10 Hz', right: 'overhead 340x340 at 5 Hz' },
    ];
    expect(driftLine(before, drift)).toBe(
      '2 fields moved since the last connect: controlLoop 50.20 → 66.30, cameras overhead 340x340 at 10 Hz → overhead 340x340 at 5 Hz',
    );
    expect(recordLine(after)).toContain('simulated · sim-');
  });
});

describe('the panel a person reaches', () => {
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
    delete (window as { kepler?: unknown }).kepler;
    vi.restoreAllMocks();
  });

  it('connects through the bridge, never through a hash, and draws the record it answered with', async () => {
    const record = await recordAt();
    const rigConnect = vi.fn(async () => report(record));
    (window as unknown as { kepler: unknown }).kepler = { rigConnect };

    act(() => root.render(<RigPanel />));
    // Before the press the board is the grey one, and nothing has been asked of the rig.
    expect(container.querySelectorAll('[data-cell-state="wait"]')).toHaveLength(9);
    expect(rigConnect).not.toHaveBeenCalled();

    const button = container.querySelector('[data-rig-connect]') as HTMLButtonElement;
    expect(button.textContent).toBe('Connect robot');
    await act(async () => {
      button.click();
      await Promise.resolve();
    });

    expect(rigConnect).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-rig-panel]')?.getAttribute('data-rig-panel')).toBe('ready');
    expect(container.querySelector('[data-rig-kind]')?.textContent).toContain('simulated');
    expect(container.querySelectorAll('[data-fact]')).toHaveLength(24);
    expect(container.querySelector('[data-fact="armSerial"]')?.textContent).toContain('unknown');
    expect(container.querySelector('[data-fact="armSerial"]')?.textContent).toContain('the arm is simulated');
    expect(container.querySelector('[data-rig-verdict]')?.textContent).toContain('every cell is green');
    expect(container.querySelector('[data-rig-drift]')?.textContent).toContain('first time this rig was seen');
  });

  it('prints the refusal when the rig will not connect, and keeps the board grey', async () => {
    const rigConnect = vi.fn(async () => ({
      ok: false,
      refusal: 'no interpreter for the rig: the simulation environment has not been built on this machine',
      record: null,
      previous: null,
      drift: [],
      capabilities: null,
      storageFreeGb: null,
    }));
    (window as unknown as { kepler: unknown }).kepler = { rigConnect };

    act(() => root.render(<RigPanel />));
    const button = container.querySelector('[data-rig-connect]') as HTMLButtonElement;
    await act(async () => {
      button.click();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-rig-refusal]')?.textContent).toContain('has not been built');
    expect(container.querySelectorAll('[data-cell-state="wait"]')).toHaveLength(9);
    expect(container.querySelector('[data-rig-panel]')?.getAttribute('data-rig-panel')).toBe('waiting');
  });

  it('draws the drift on a second connect against the record it held', async () => {
    const before = await recordAt();
    const after = await recordAt({ device: { ...SIM_DEVICE, controlLoopPeriodMs: 66.3, controlLoopTailMs: 121.0 } });
    const rigConnect = vi.fn(async () => ({
      ...report(after, before),
      drift: [{ field: 'controlLoop', left: '50.20', right: '66.30', bothAbsent: false }],
    }));
    (window as unknown as { kepler: unknown }).kepler = { rigConnect };

    act(() => root.render(<RigPanel />));
    await act(async () => {
      (container.querySelector('[data-rig-connect]') as HTMLButtonElement).click();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-rig-drift]')?.textContent).toBe(
      '1 field moved since the last connect: controlLoop 50.20 → 66.30',
    );
  });
});

describe('a cell is what it says', () => {
  it('has a fix only when there is something to fix', async () => {
    const record = await recordAt();
    const cells: readonly RigCell[] = rigCells({ record, previous: null, storageFreeGb: 240.5, now: record.recordedAt });
    for (const cell of cells) {
      if (cell.state === 'pass' || cell.state === 'none') expect(cell.fix).toBeNull();
      if (cell.state === 'warn') expect(cell.fix).not.toBeNull();
    }
  });
});
