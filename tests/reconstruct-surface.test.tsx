/**
 * The reconstruction on screen, and the sentence that keeps it from being read as playback.
 *
 * The panel is the row's whole point: a surface that draws a model of a robot without saying it is a
 * model is the quietest lie in the field, so the test asserts the header of an assembled window
 * rather than the string function alone. The bridge is stubbed because this is a jsdom test of a
 * surface; the streams it answers with are six joints wide, which is the arm this build draws.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReconstructionPanel } from '../src/renderer/src/stations/compare/ReconstructionPanel.tsx';
import type { ReconstructionRead } from '../src/main/reconstruct/index.ts';
import type { ReconstructionStreams } from '../src/shared/reconstruction.ts';

const FPS = 10;

/** Twelve frames where the commanded arm leads the recorded one by two degrees: five millimetres at the jaw. */
function streams(): ReconstructionStreams {
  const rows = Array.from({ length: 12 }, (_, frame) => frame);
  return {
    fps: FPS,
    timestamps: rows.map((frame) => frame / FPS),
    actions: rows.map((frame) => Array.from({ length: 6 }, (_, joint) => 0.05 * joint + frame * 0.01 + 0.04)),
    states: rows.map((frame) => Array.from({ length: 6 }, (_, joint) => 0.05 * joint + frame * 0.01)),
  };
}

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
  delete (globalThis as unknown as { kepler?: unknown }).kepler;
});

function stubBridge(read: ReconstructionRead | Promise<never>): void {
  (globalThis as unknown as { kepler: unknown }).kepler = {
    reconstructRead: () => (read instanceof Promise ? read : Promise.resolve(read)),
  };
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe('the reconstruction on screen', () => {
  it('prints the tick it diverged on, and says beside it that this is not playback', async () => {
    stubBridge({ root: '/takes/so101', episode: 0, streams: streams(), refusal: null });
    await act(async () => root.render(<ReconstructionPanel root="/takes/so101" />));
    await settle();

    const sentence = container.querySelector('[data-reconstruct-sentence]')?.textContent ?? '';
    expect(sentence.startsWith('widest ')).toBe(true);
    expect(sentence.endsWith('kinematic reconstruction')).toBe(true);
    expect(sentence).toContain('first past 5.0 mm at ');
    expect(sentence).toContain('degrees per tick');
    expect(container.textContent).toContain('playback shows the recorded frames');
    expect(container.textContent).toContain('kinematic');
    expect(container.querySelector('[data-reconstruct="diverged"]')).not.toBeNull();
    // One mark per frame, at the frame's own separation, and the divergence marked as a scrub target.
    expect(container.querySelectorAll('.reconstruct-mark')).toHaveLength(12);
    expect(container.querySelector('[data-reconstruct-target]')?.textContent).toContain('scrub to');
  });

  it('says the model agrees for the whole take rather than drawing a zero', async () => {
    const quiet = streams();
    stubBridge({
      root: '/takes/so101',
      episode: 0,
      streams: { ...quiet, actions: quiet.states.map((pose) => [...pose]) },
      refusal: null,
    });
    await act(async () => root.render(<ReconstructionPanel root="/takes/so101" />));
    await settle();
    expect(container.querySelector('[data-reconstruct="within"]')).not.toBeNull();
    expect(container.textContent).toContain('the model and the recording agree for the whole take');
    expect(container.querySelectorAll('.reconstruct-mark.is-past')).toHaveLength(0);
  });

  it('prints the recording\u2019s refusal instead of an empty strip', async () => {
    stubBridge({
      root: '/takes/so101',
      episode: null,
      streams: null,
      refusal: 'this dataset records no action column, so there is no commanded stream to replay',
    });
    await act(async () => root.render(<ReconstructionPanel root="/takes/so101" />));
    await settle();
    expect(container.querySelector('[data-reconstruct-refusal]')?.textContent).toContain('no action column');
    expect(container.querySelector('.reconstruct-strip')).toBeNull();
  });

  it('draws nothing at all with no dataset open', async () => {
    await act(async () => root.render(<ReconstructionPanel root={null} />));
    expect(container.textContent).toBe('');
  });
});
