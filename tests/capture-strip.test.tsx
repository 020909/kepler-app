import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaptureStrip } from '../src/renderer/src/stations/record/CaptureStrip.tsx';
import { cameraCountLine, policyInsetLine, stripHealth, type FrameSample } from '../src/renderer/src/stations/record/capture-health.ts';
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

async function record(): Promise<RigRecord> {
  return collectRig({ attemptId: null, python: null, device: SIM_DEVICE, kind: 'simulated', now: new Date('2026-11-26T00:00:00.000Z') });
}

function samples(count: number, gapMs: number, options: { readonly lateAt?: number; readonly lateBy?: number } = {}): FrameSample[] {
  return Array.from({ length: count }, (_value, at) => ({
    index: at + 1,
    madeAt: at * gapMs,
    seenAt: at * gapMs + (options.lateAt === at ? (options.lateBy ?? 0) : 0),
    path: `/frames/overhead-${String(at + 1).padStart(6, '0')}.png`,
  }));
}

describe('the badge on a camera', () => {
  it('counts what arrived, measures its cadence, and never invents a bus', () => {
    const health = stripHealth({
      samples: samples(8, 100),
      produced: 9,
      dropped: 1,
      bufferDepth: 12,
      measuredFps: 10,
      simulation: true,
    });
    expect(health.cadenceHz).toBeCloseTo(10, 1);
    expect(health.badge).toBe('1 dropped \u00b7 buffer 12 \u00b7 skew 0 ms \u00b7 10.0 Hz of 10');
    expect(health.busReading).toContain('no bus');
    expect(health.busReading).not.toContain('0 MB');
  });

  it('states a skew as the one late arrival rather than a mean that hides it', () => {
    const health = stripHealth({
      samples: samples(6, 100, { lateAt: 4, lateBy: 47 }),
      produced: 6,
      dropped: 0,
      bufferDepth: 6,
      measuredFps: 10,
      simulation: true,
    });
    expect(health.skewMs).toBeCloseTo(47, 0);
    expect(health.badge).toContain('skew 47 ms');
  });

  it('says a cadence is not measured when there are fewer than two samples', () => {
    const health = stripHealth({ samples: samples(1, 100), produced: 1, dropped: 0, bufferDepth: 1, measuredFps: 10, simulation: true });
    expect(health.cadenceHz).toBeNull();
    expect(health.skewMs).toBeNull();
    expect(health.badge).toContain('cadence not measured');
    expect(health.badge).toContain('skew not measured');
  });

  it('does not claim three cameras, and does not pretend one is three', () => {
    expect(cameraCountLine(1)).toBe('1 camera on this rig \u00b7 the strip shows what the rig has, and a rig with three shows three');
    expect(cameraCountLine(3)).toContain('3 cameras live');
  });

  it('names the decimation the policy receives rather than implying the camera size', () => {
    expect(policyInsetLine({ width: 340, height: 340, fps: 10, sourceWidth: 680 })).toBe(
      'policy sees this \u00b7 340x340 at 10 Hz, decimated 2x from the 680 px render',
    );
  });
});

describe('the strip a person reaches', () => {
  let container: HTMLDivElement;
  let root: Root;
  let rigRecord: RigRecord;

  beforeEach(async () => {
    rigRecord = await record();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as { kepler?: unknown }).kepler;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('asks the bridge for a folder and a frame, and draws the frame it was handed', async () => {
    const rigWatch = vi.fn(async () => '/tmp/kepler-rig-frames');
    const rigFrame = vi.fn(async (dir: string) => ({
      ok: true as const,
      value: { camera: 'overhead', index: 7, at: 350, path: `${dir}/overhead-000007.png` },
    }));
    const rigState = vi.fn(async () => ({
      ok: true as const,
      value: { at: 350, joints: [300, 300], gripper: null, episode: 1, frame: null, framesProduced: 7, framesDropped: 2, periods: [50, 51] },
    }));
    (window as unknown as { kepler: unknown }).kepler = { rigWatch, rigFrame, rigState };

    act(() => root.render(<CaptureStrip record={rigRecord} simulation />));
    expect(container.querySelector('[data-capture-strip]')?.getAttribute('data-capture-strip')).toBe('idle');

    await act(async () => {
      (container.querySelector('[data-capture-toggle]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(rigWatch).toHaveBeenCalledTimes(1);
    expect(rigFrame).toHaveBeenCalled();
    const frame = container.querySelector('[data-capture-frame]') as HTMLImageElement;
    expect(frame).not.toBeNull();
    expect(frame.getAttribute('src')).toContain('kepler-media://local/tmp/kepler-rig-frames/overhead-000007.png');
    expect(container.querySelector('[data-capture-badge]')?.textContent).toContain('overhead');
    expect(container.querySelector('[data-capture-bus]')?.textContent).toContain('no bus');
    expect(container.querySelector('[data-capture-inset]')).not.toBeNull();
    expect(container.querySelector('[data-capture-policy]')?.textContent).toContain('policy sees this');
    expect(container.querySelector('[data-capture-sentence]')?.textContent).toContain('simulated');
  });

  it('prints the rig\'s refusal when a frame cannot be had, and stops asking', async () => {
    const rigWatch = vi.fn(async () => '/tmp/kepler-rig-frames');
    const rigFrame = vi.fn(async () => ({ ok: false as const, refusal: 'no rig is connected' }));
    (window as unknown as { kepler: unknown }).kepler = { rigWatch, rigFrame };

    act(() => root.render(<CaptureStrip record={rigRecord} simulation />));
    await act(async () => {
      (container.querySelector('[data-capture-toggle]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-capture-refusal]')?.textContent).toContain('no rig is connected');
    const asked = rigFrame.mock.calls.length;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(rigFrame.mock.calls.length).toBe(asked);
  });

  it('says it has no camera rather than drawing an empty tile', async () => {
    const bare = await collectRig({ attemptId: null, python: null, kind: 'simulated', now: new Date('2026-11-26T00:00:00.000Z') });
    act(() => root.render(<CaptureStrip record={bare} simulation />));
    expect(container.querySelector('[data-capture-count]')?.textContent).toBe('no camera on this rig');
    expect(container.querySelector('[data-capture-tile]')).toBeNull();
  });
});
