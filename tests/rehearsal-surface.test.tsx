import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RehearsalCheck } from '../src/renderer/src/stations/brief/RehearsalCheck.tsx';
import type { RehearsalReport } from '../src/shared/rehearsal.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HELD: RehearsalReport = {
  lines: [
    'claim 1     accepted  the published number: 7 of 7 pins · 65.4% [61.1%, 69.4%] · wilson-score',
    'claim 2     accepted  a claim that carries a model proposal: 1 proposal cited',
    'claim 3     refused   an unpinned reference set: a claim that cannot name its episodes is not a claim',
    'claim 4     refused   a comparison inside the noise: cannot separate these two arms',
    'claim 5     refused   a number that moved after the run started: the number moved',
    'claim 6     refused   evidence that does not resolve: the manifest hashes a file that is not there',
  ],
  sentence: 'held: 4 refused, 2 accepted, and the product said what it should on all 6',
  held: true,
  broken: [],
  folder: '/profile/rehearsal',
};

describe('the rehearsal in the window', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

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

  it('starts with the button and the sentence that says where it runs, and no lines', async () => {
    act(() => root.render(<RehearsalCheck />));
    await settle();
    expect(container.querySelector('[data-rehearsal]')?.getAttribute('data-rehearsal')).toBe('idle');
    expect(container.querySelector('[data-rehearsal-run]')?.textContent).toBe('run the six claims');
    expect(container.textContent).toContain('this app’s scratch folder rather than the one that is open');
    expect(container.querySelectorAll('[data-rehearsal-line]')).toHaveLength(0);
  });

  it('prints the six lines the channel answered, and the verdict under them', async () => {
    const rehearse = vi.fn(async () => HELD);
    (window as unknown as { kepler: unknown }).kepler = { rehearse };
    act(() => root.render(<RehearsalCheck />));
    await settle();
    await act(async () => {
      (container.querySelector('[data-rehearsal-run]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();

    expect(rehearse).toHaveBeenCalledTimes(1);
    const lines = [...container.querySelectorAll('[data-rehearsal-line]')].map((one) => one.textContent);
    expect(lines).toEqual(HELD.lines);
    expect(container.querySelector('[data-rehearsal-verdict]')?.textContent).toBe(`rehearsal ${HELD.sentence}`);
    expect(container.querySelector('[data-rehearsal]')?.getAttribute('data-rehearsal')).toBe('held');
    expect(container.querySelector('[data-rehearsal-folder]')?.textContent).toBe('/profile/rehearsal');
  });

  it('marks a broken rehearsal rather than printing a green verdict over it', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      rehearse: vi.fn(async () => ({
        ...HELD,
        held: false,
        sentence: 'claim 6 should have been refused',
        broken: [{ number: 6, sentence: 'the verifier accepted a bundle whose evidence is gone' }],
      })),
    };
    act(() => root.render(<RehearsalCheck />));
    await settle();
    await act(async () => {
      (container.querySelector('[data-rehearsal-run]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-rehearsal-verdict]')?.getAttribute('data-rehearsal-verdict')).toBe('broken');
  });

  it('says so when this build exposes no channel rather than doing nothing', async () => {
    act(() => root.render(<RehearsalCheck />));
    await settle();
    await act(async () => {
      (container.querySelector('[data-rehearsal-run]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-rehearsal-refusal]')?.textContent).toBe(
      'this build exposes no channel to run the rehearsal',
    );
  });
});
