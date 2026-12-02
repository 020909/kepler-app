// @vitest-environment jsdom
/**
 * A runtime finding opens the run at the frame it happened on.
 *
 * The finding is produced by K4's own `checkRuntime` over a trace this test builds, so the instant
 * on the row is the gate's instant and not one retyped here: a penetration 4 mm deep at 412 ms must
 * put the playhead on the frame whose timestamp is 412 ms. A finding that names no instant — a solver
 * flag, which is a statement about the run rather than one frame — says `whole run` instead of
 * pointing at frame zero and calling it evidence.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RuntimeLiePanel } from '../src/renderer/src/stations/spatial/RuntimeLiePanel.tsx';
import { checkRuntime, type RuntimeFrame, type RuntimeTrace } from '../src/shared/invariants/runtime.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STEP = 0.002;

/** 300 frames at 2 ms, with a 4 mm penetration on the frame at 412 ms and none elsewhere. */
function traceWithPenetration(): RuntimeTrace {
  const frames: RuntimeFrame[] = Array.from({ length: 300 }, (_, index) => ({
    t: Number((index * STEP).toFixed(3)),
    qpos: [0],
    qvel: [0],
    contactDepth: Math.abs(Number((index * STEP).toFixed(3)) - 0.412) < STEP / 2 ? 0.004 : 0.0002,
    contactCount: 1,
  }));
  return { frames, joints: [], channels: [] };
}

describe('the run findings panel', () => {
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

  const render = async (trace: RuntimeTrace | null, findings: ReturnType<typeof checkRuntime>): Promise<void> => {
    await act(async () => { root.render(<RuntimeLiePanel trace={trace} findings={findings} />); });
  };

  it('lands the playhead on the frame a penetration finding names', async () => {
    const trace = traceWithPenetration();
    const findings = checkRuntime({ trace });
    const penetration = findings.find((finding) => finding.code === 'CONTACT_PENETRATION_EXCEEDS');
    expect(penetration?.sentence).toContain('t=0.412 s');

    await render(trace, findings);
    const row = container.querySelector('[data-runtime-open="CONTACT_PENETRATION_EXCEEDS:contacts"]');
    expect(row?.textContent).toContain('412 ms');
    expect(container.querySelector('[data-runtime-playhead]')).toBeNull();

    await act(async () => { (row as HTMLButtonElement).click(); });
    const playhead = container.querySelector('[data-runtime-playhead]');
    expect(playhead?.getAttribute('data-runtime-playhead-t')).toBe('0.412');
    expect(playhead?.getAttribute('data-runtime-playhead')).toBe('206');
    expect(container.querySelector('[data-runtime-readout]')?.textContent).toBe('206 · 412 ms');
    expect(container.querySelector('[data-runtime-depth]')?.textContent).toBe('4.0 mm deep');
  });

  it('says a solver flag is about the whole run instead of pointing at frame zero', async () => {
    const trace: RuntimeTrace = { ...traceWithPenetration(), solverFlags: [{ subject: 'cup', sentence: 'the cup was pushed 4 mm out of the table in one substep' }] };
    const findings = checkRuntime({ trace });
    await render(trace, findings);
    const row = container.querySelector('[data-runtime-open="SOLVER_EJECTION:cup"]');
    expect(row?.textContent).toContain('whole run');
    await act(async () => { (row as HTMLButtonElement).click(); });
    expect(container.querySelector('[data-runtime-readout]')?.textContent).toBe('0 · 0 ms');
  });

  it('states the frame count a clean run was read from instead of a bare pass', async () => {
    const trace: RuntimeTrace = { frames: traceWithPenetration().frames.map((frame) => ({ ...frame, contactDepth: 0.0002 })), joints: [], channels: [] };
    const findings = checkRuntime({ trace });
    expect(findings).toEqual([]);
    await render(trace, findings);
    expect(container.querySelector('[data-runtime-lies]')?.getAttribute('data-runtime-lies')).toBe('clean');
    expect(container.querySelector('[data-runtime-note="clean"]')?.textContent).toBe('No blocking findings');
    expect(container.querySelector('[data-runtime-frames]')?.textContent).toBe('300 frames');
    expect(container.querySelector('[data-runtime-playhead]')).toBeNull();
  });

  it('has a first state: no run, an empty list and a sentence rather than a blank panel', async () => {
    await render(null, []);
    expect(container.querySelector('[data-runtime-lies]')?.getAttribute('data-runtime-lies')).toBe('absent');
    expect(container.querySelector('[data-runtime-note="no-run"]')?.textContent).toBe('No run in this project yet');
  });
});
