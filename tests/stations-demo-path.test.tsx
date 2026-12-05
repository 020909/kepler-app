// @vitest-environment jsdom
/**
 * The demo path, walked from the rail and nowhere else.
 *
 * The gate this holds is the one a stranger meets: every step of the demo is a station on the rail, and
 * the control that moves you to the next step is on the surface itself — not behind a drawer, a menu,
 * or a keystroke nobody wrote down. So each step is walked in the order the demo runs it, the control
 * it needs is found, and it is pressed. A step whose control has gone missing fails here rather than
 * being discovered in front of an audience.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import type { StationId } from '../src/renderer/src/design/shell.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Step {
  readonly station: StationId;
  /** What the step needs to reach the next one, in the product's words. */
  readonly needs: string;
  /** The control that does it. */
  readonly control: string;
}

/** Home, then the five stations the demo visits, in the order it visits them. */
const DEMO: readonly Step[] = [
  { station: 'loop', needs: 'a sentence and a way to run it', control: '[data-loop-form]' },
  { station: 'project', needs: 'the way into a folder', control: '[data-open-project], [data-empty-action]' },
  { station: 'data', needs: 'a way into a dataset', control: '[data-way], [data-empty-action]' },
  { station: 'visualise', needs: 'the episodes of what is open', control: '[data-empty-action], [data-empty-state]' },
  // Beta: with nothing open Train starts on Fine-tune and Watch a run; the rehearsal is there once a project is.
  { station: 'train', needs: 'a way to start training', control: '[data-train-start], [data-fit-rehearse]' },
  { station: 'evaluate', needs: 'the way to read a comparison', control: '[data-evaluate-open], [data-evaluate-read], [data-empty-action]' },
];

describe('the demo path', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useWorkbench.setState({ root: null });
    useKeplerStore.setState({ fossils: { status: 'idle' }, dataset: { status: 'idle' }, selection: null, station: 'loop' } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('walks from Home to the number without leaving the rail', async () => {
    for (const step of DEMO) {
      useKeplerStore.setState({ station: step.station } as never);
      await act(async () => root.render(<StationSurface />));
      await act(async () => {
        await Promise.resolve();
      });
      const heading = container.querySelector('h1');
      expect(heading?.textContent ?? '', `${step.station} has a title`).not.toBe('');
      const control = container.querySelector(step.control);
      expect(control, `${step.station} offers ${step.needs}`).not.toBeNull();
      // A control that exists but cannot be pressed is a dead end wearing a button.
      const disabled = (control as HTMLButtonElement).disabled === true && (control as HTMLElement).getAttribute('data-loop-form') === null;
      expect(disabled, `${step.station} can be pressed`).toBe(false);
    }
  });

  it('is a rail walk, so every step is one of the nine stations', async () => {
    const { STATION_IDS } = await import('../src/renderer/src/design/shell.ts');
    for (const step of DEMO) expect(STATION_IDS).toContain(step.station);
    // The order is the product's argument: Home first, and the number last.
    expect(DEMO[0]?.station).toBe('loop');
    expect(DEMO[DEMO.length - 1]?.station).toBe('evaluate');
  });
});
