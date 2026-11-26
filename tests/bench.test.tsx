import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BenchSheet } from '../src/renderer/src/stations/record/BenchSheet.tsx';
import {
  BENCH_PROBES,
  alternatingProtocol,
  benchAvailability,
  benchVerdict,
  commissioningLine,
  requiredPairs,
  type Commissioning,
} from '../src/shared/bench.ts';
import { collectRig } from '../src/main/rig/index.ts';
import { emptyDevice, type RigRecord } from '../src/shared/rig.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).REACT_ACT_ENVIRONMENT = true;

async function record(): Promise<RigRecord> {
  return collectRig({ attemptId: null, python: null, device: emptyDevice(), kind: 'simulated', now: new Date('2026-11-26T00:00:00.000Z') });
}

describe('the bench', () => {
  it('carries the four probes with the specification’s defaults', () => {
    expect(BENCH_PROBES.map((probe) => probe.id)).toEqual(['occlude', 'swap', 'lag', 'remove']);
    expect(BENCH_PROBES.find((probe) => probe.id === 'occlude')?.default).toBe('48 pixels');
    expect(BENCH_PROBES.find((probe) => probe.id === 'lag')?.default).toBe('0 to 12 frames');
    expect(BENCH_PROBES.find((probe) => probe.id === 'swap')?.default).toBe('wrist with overhead');
  });

  it('says which probes this rig cannot answer rather than reporting a zero for them', async () => {
    const availability = benchAvailability(await record(), 2);
    const byId = (id: string) => availability.find((row) => row.id === id);
    expect(byId('lag')?.can).toBe(true);
    expect(byId('occlude')?.can).toBe(false);
    expect(byId('occlude')?.reason).toContain('2 position values rather than an image');
    expect(byId('swap')?.reason).toContain('no cameras');
    expect(byId('remove')?.reason).toContain('no handle on it');
  });

  it('names a single camera as the reason rather than a missing one', async () => {
    const oneCamera = {
      ...(await record()),
      device: {
        ...emptyDevice(),
        cameras: [{ id: 'overhead', serial: null, width: 340, height: 340, fps: 10, exposureMs: null, intrinsics: null, intrinsicsAt: null, extrinsic: null }],
      },
    };
    const swap = benchAvailability(oneCamera, 2).find((row) => row.id === 'swap');
    expect(swap?.can).toBe(false);
    expect(swap?.reason).toBe('this rig has one camera, so there is no second stream to swap in');
  });

  it('lets an image observation and two cameras through', async () => {
    const withCameras = {
      ...(await record()),
      device: {
        ...emptyDevice(),
        cameras: [
          { id: 'overhead', serial: null, width: 340, height: 340, fps: 10, exposureMs: null, intrinsics: null, intrinsicsAt: null, extrinsic: null },
          { id: 'wrist', serial: null, width: 340, height: 340, fps: 10, exposureMs: null, intrinsics: null, intrinsicsAt: null, extrinsic: null },
        ],
      },
    };
    const availability = benchAvailability(withCameras, 96);
    expect(availability.find((row) => row.id === 'occlude')?.can).toBe(true);
    expect(availability.find((row) => row.id === 'swap')?.can).toBe(true);
  });

  it('turns two rates into a paired trial count, and refuses when they are the same', () => {
    const pairs = requiredPairs(0.7, 0.85);
    expect(pairs).not.toBeNull();
    expect(pairs!).toBeGreaterThan(20);
    expect(pairs!).toBeLessThan(400);
    // A smaller difference needs more pairs: that is the whole shape of a power calculation.
    expect(requiredPairs(0.7, 0.75)!).toBeGreaterThan(pairs!);
    expect(requiredPairs(0.8, 0.8)).toBeNull();
  });

  it('alternates the two conditions rather than blocking them', () => {
    const commissioning: Commissioning = {
      hypothesis: 'the block moves slower when the light is off',
      left: { label: 'light on', rate: 0.7 },
      right: { label: 'light off', rate: 0.85 },
      required: 3,
    };
    const protocol = alternatingProtocol(commissioning);
    expect(protocol).toHaveLength(6);
    expect(protocol).toEqual(['left', 'right', 'left', 'right', 'left', 'right']);
  });

  it('reads the overlay line the specification names', () => {
    const commissioning: Commissioning = {
      hypothesis: 'h',
      left: { label: 'a', rate: 0.7 },
      right: { label: 'b', rate: 0.85 },
      required: 20,
    };
    expect(commissioningLine({ commissioning, taken: 14, leftFailures: 7, rightFailures: 7 })).toBe('14 of 40 · paired · 7 and 7 failures');
  });

  it('names what a hypothesis would turn the answers into', () => {
    const availability = [{ id: 'lag' as const, can: true, reason: null }];
    const commissioning: Commissioning = {
      hypothesis: 'h',
      left: { label: 'light on', rate: 0.7 },
      right: { label: 'light off', rate: 0.85 },
      required: 20,
    };
    expect(benchVerdict(availability, null)).toContain('1 of 1 probes can run');
    expect(benchVerdict(availability, commissioning)).toContain('needs 40 trials');
  });
});

describe('the sheet', () => {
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
  });

  it('draws four rows, greys the three this rig cannot answer, and prints the commissioning line', async () => {
    await act(async () => {
      root.render(<BenchSheet record={await record()} observationWidth={2} />);
    });
    expect(container.querySelector('[data-bench-sheet]')?.getAttribute('data-bench-sheet')).toBe('commissioned');
    expect(container.querySelectorAll('[data-bench-row]')).toHaveLength(4);
    expect(container.querySelector('[data-bench-row="lag"]')?.getAttribute('data-bench-state')).toBe('ready');
    expect(container.querySelector('[data-bench-row="occlude"]')?.getAttribute('data-bench-state')).toBe('cannot');
    expect(container.querySelector('[data-bench-line]')?.textContent).toContain('paired');
    expect(container.querySelector('[data-bench-protocol]')?.textContent).toContain('alternating');
    expect(container.querySelector('[data-bench-declared]')?.textContent).toContain('not read from a hypothesis record');
  });
});
