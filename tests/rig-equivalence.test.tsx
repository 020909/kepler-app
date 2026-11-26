import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RigEquivalence } from '../src/renderer/src/stations/record/RigEquivalence.tsx';
import { driftSentence, rigEquivalence } from '../src/shared/rig-drift.ts';
import { collectRig } from '../src/main/rig/index.ts';
import { emptyDevice, type RigDevice, type RigRecord } from '../src/shared/rig.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-11-26T12:00:00.000Z');

function device(overrides: Partial<RigDevice> = {}): RigDevice {
  return {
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
        intrinsicsAt: '2026-11-20T00:00:00.000Z',
        extrinsic: null,
      },
    ],
    controlLoopPeriodMs: 50,
    controlLoopTailMs: 61,
    clockDomain: 'monotonic (time.perf_counter): one clock for every channel, no device clock',
    ...overrides,
  };
}

async function record(id: string, overrides: Partial<RigDevice> = {}): Promise<RigRecord> {
  const built = await collectRig({ attemptId: null, python: null, device: device(overrides), kind: 'simulated', now: new Date('2026-11-26T00:00:00.000Z') });
  return { ...built, rigId: id };
}

describe('rig equivalence', () => {
  it('calls two records of the same shape equivalent and says which differences are harmless', async () => {
    const left = await record('rig-a');
    const right = await record('rig-b', { controlLoopPeriodMs: 50, controlLoopTailMs: 61 });
    const compared = rigEquivalence(left, right);
    expect(compared.divergent).toBe(0);
    expect(compared.verdict).toBe('equivalent');
    expect(compared.sentence).toContain('every field that changes what a score means is the same');
  });

  it('marks a camera that sees a different field of view as a difference that matters', async () => {
    const left = await record('rig-a');
    const right = await record('rig-b', {
      cameras: [
        {
          id: 'overhead',
          serial: null,
          width: 340,
          height: 340,
          fps: 10,
          exposureMs: null,
          intrinsics: { fx: 2.4, fy: 2.4, cx: 170, cy: 170, width: 340, height: 340, distortion: [] },
          intrinsicsAt: '2026-11-20T00:00:00.000Z',
          extrinsic: null,
        },
      ],
    });
    const compared = rigEquivalence(left, right);
    expect(compared.verdict).toBe('apart');
    const intrinsics = compared.rows.find((row) => row.key === 'intrinsics');
    expect(intrinsics?.verdict).toBe('differs');
    expect(intrinsics?.matters).toBe(true);
    expect(compared.sentence).toContain('camera intrinsics first');
    expect(compared.sentence).toContain('does not carry to the other');
  });

  it('separates a differing core count from a differing control loop', async () => {
    const left = { ...(await record('rig-a')), cores: 8 };
    const right = { ...(await record('rig-b')), cores: 12 };
    const compared = rigEquivalence(left, right);
    const cores = compared.rows.find((row) => row.key === 'cores');
    expect(cores?.verdict).toBe('differs');
    expect(cores?.matters).toBe(false);
    expect(compared.divergent).toBe(0);
    expect(compared.verdict).toBe('equivalent');
  });

  it('reads a field neither record declares as unknown rather than the same', async () => {
    const left = await record('rig-a', { controlLoopPeriodMs: null, controlLoopTailMs: null });
    const right = await record('rig-b', { controlLoopPeriodMs: null, controlLoopTailMs: null });
    const compared = rigEquivalence(left, right);
    const period = compared.rows.find((row) => row.key === 'controlLoopPeriodMs');
    expect(period?.verdict).toBe('unknown');
    expect(period?.left).toBeNull();
  });

  it('dates the drift line from the newest calibration stamp on either rig', async () => {
    const left = await record('rig-a');
    const right = await record('rig-b');
    const compared = rigEquivalence(left, right);
    expect(compared.recalibrated).toBe('2026-11-20T00:00:00.000Z');
    // Twenty November at midnight to the twenty sixth at noon is six and a half days, and the line
    // rounds: the assertion is written from the arithmetic rather than from a guess at it.
    const days = Math.round((NOW - Date.parse('2026-11-20T00:00:00.000Z')) / 86_400_000);
    expect(driftSentence(compared, NOW)).toBe(`last calibration on either rig ${days} days ago (2026-11-20)`);
  });

  it('says the drift has no date when neither rig carries a stamp', async () => {
    const bare = { cameras: [] };
    const left = await record('rig-a', bare);
    const right = await record('rig-b', bare);
    const compared = rigEquivalence(left, right);
    expect(compared.recalibrated).toBeNull();
    expect(driftSentence(compared, NOW)).toContain('no date');
  });
});

describe('the equivalence panel', () => {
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

  it('draws two columns and marks only the differences that matter', async () => {
    const left = await record('rig-a');
    const right = await record('rig-b', { controlLoopTailMs: 140 });
    await act(async () => {
      root.render(<RigEquivalence left={left} right={right} now={NOW} />);
    });
    expect(container.querySelector('[data-rig-equivalence]')?.getAttribute('data-rig-equivalence')).toBe('apart');
    expect(container.querySelectorAll('[data-equivalence-row]').length).toBeGreaterThan(10);
    const tail = container.querySelector('[data-equivalence-row="controlLoopTailMs"]');
    expect(tail?.getAttribute('data-equivalence-verdict')).toBe('differs');
    expect(tail?.getAttribute('data-equivalence-matters')).toBe('yes');
    expect(container.querySelector('[data-equivalence-verdict]')?.textContent).toContain('does not carry to the other');
  });

  it('refuses to call a rig equivalent to itself', async () => {
    const one = await record('rig-a');
    await act(async () => {
      root.render(<RigEquivalence left={one} right={one} now={NOW} />);
    });
    expect(container.querySelector('[data-rig-equivalence]')?.getAttribute('data-rig-equivalence')).toBe('one-rig');
    expect(container.querySelector('[data-equivalence-verdict]')?.textContent).toContain('cannot answer whether two machines are comparable');
  });
});
