// @vitest-environment jsdom
/**
 * The welcome is answered once.
 *
 * It used to scan the machine on every boot and show the overlay again, because the phase lived
 * only in this window. The flag is now written when the welcome is dismissed, and Home reads the
 * stack answer through one store, so a person who picked ROS 2 sees ROS 2 without a restart.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdoption } from '../src/renderer/src/state/adoption.ts';
import { useStacks } from '../src/renderer/src/state/stacks.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe(): React.JSX.Element {
  const adoption = useAdoption();
  return (
    <div>
      <span data-phase>{adoption.phase}</span>
      <button type="button" data-dismiss onClick={adoption.dismiss}>dismiss</button>
    </div>
  );
}

describe('the first launch is answered once', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
    useStacks.setState({ stacks: null });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  const phase = (): string | null => container.querySelector('[data-phase]')?.textContent ?? null;

  it('does not scan again when the welcome was already dismissed', async () => {
    window.localStorage.setItem('kepler:onboarded', '2026-12-05T00:00:00.000Z');
    const adoption = vi.fn();
    (window as unknown as { kepler: unknown }).kepler = { adoption };

    await act(async () => root.render(<Probe />));

    expect(phase()).toBe('dismissed');
    expect(adoption).not.toHaveBeenCalled();
  });

  it('writes the flag and refreshes the stacks when dismissed', async () => {
    window.localStorage.setItem('kepler:stacks', JSON.stringify(['ros2']));

    await act(async () => root.render(<Probe />));
    expect(phase()).toBe('idle');

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-dismiss]')?.click();
    });

    expect(window.localStorage.getItem('kepler:onboarded')).not.toBeNull();
    expect(useStacks.getState().stacks).toEqual(['ros2']);
    expect(phase()).toBe('dismissed');
  });

  it('still shows a named capture even on a machine that finished onboarding', async () => {
    window.localStorage.setItem('kepler:onboarded', '2026-12-05T00:00:00.000Z');
    window.history.replaceState(null, '', '#adopt=found');

    await act(async () => root.render(<Probe />));

    expect(phase()).toBe('found');
  });
});
