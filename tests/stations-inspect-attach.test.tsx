// @vitest-environment jsdom
/**
 * A range of the timeline, handed to the agent as a question that cannot move.
 *
 * The failure this test exists to prevent is quiet: if the agent's question were the live cursor, a
 * person would mark frames 3 to 9, keep scrubbing to find the next thing, and the question would
 * silently become frames 20 to 9. So the range is marked, attached, and then the cursor is moved
 * several times before the assertion — and the assertion is that the attached sentence still names
 * the frames it named when it was attached.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InspectStation } from '../src/renderer/src/stations/inspect/InspectStation.tsx';
import { attachedRange, attachRange, clearAttached } from '../src/renderer/src/stations/inspect/attachment.ts';
import { resetTime, setTime } from '../src/renderer/src/stations/inspect/timeline.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INDICES = Array.from({ length: 30 }, (_, index) => index);

describe('attaching a range to the agent', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearAttached();
    resetTime();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    clearAttached();
    resetTime();
  });

  it('keeps the question it was given, whatever the cursor does afterwards', async () => {
    await act(async () => root.render(<InspectStation episode={{ id: 'ep-7', indices: INDICES }} />));

    const attach = container.querySelector('[data-inspect-attach]') as HTMLButtonElement;
    expect(attach.disabled, 'a range needs both ends').toBe(true);

    act(() => setTime(3));
    await act(async () => (container.querySelector('[data-inspect-mark="in"]') as HTMLButtonElement).click());
    act(() => setTime(9));
    await act(async () => (container.querySelector('[data-inspect-mark="out"]') as HTMLButtonElement).click());
    await act(async () => attach.click());

    const attached = container.querySelector('[data-inspect-attached]');
    expect(attached?.getAttribute('data-inspect-attached')).toBe('in ep-7, frames 3 to 9 (7 frames)');

    // Later navigation is not allowed to change the question.
    for (const frame of [20, 4, 27]) act(() => setTime(frame));
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[data-inspect-attached]')?.getAttribute('data-inspect-attached')).toBe(
      'in ep-7, frames 3 to 9 (7 frames)',
    );
    expect(attachedRange()?.question).toBe('in ep-7, frames 3 to 9 (7 frames)');
    expect(attachedRange()?.frames).toBe(7);
  });

  it('sorts a range marked backwards rather than refusing it', () => {
    const one = attachRange({ episode: 'ep-7', from: 12, to: 4, at: new Date('2026-12-02T05:00:00Z') });
    expect(one.from).toBe(4);
    expect(one.to).toBe(12);
    expect(one.frames).toBe(9);
    expect(Object.isFrozen(one)).toBe(true);
  });
});
