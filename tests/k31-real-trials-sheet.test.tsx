/**
 * K31: the Real robot sheet's keys: S, F and N score the current start and 1 to 5 say why a failure
 * happened, but never while a field or a list has focus, and never with a modifier held.
 */
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RealTrialsSheet } from '../src/renderer/src/stations/compare/RealTrials.tsx';

afterEach(() => {
  delete (window as { kepler?: unknown }).kepler;
  document.body.innerHTML = '';
});

const press = (key: string, target: EventTarget = window, extra: KeyboardEventInit = {}): void => {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...extra }));
  });
};

describe('the Real robot sheet', () => {
  it('scores with the keys, records why a start failed, and saves both', async () => {
    const saved = vi.fn(async (request: { trials: { success: boolean | null; mode?: string | null }[] }) => ({ id: 'rt-1', request }));
    (window as { kepler?: unknown }).kepler = { modelTestReal: saved, modelTestRealLive: async () => ({ line: 'live', sentence: '', decided: false }) };
    const host = document.createElement('div');
    document.body.append(host);
    await act(async () => createRoot(host).render(<RealTrialsSheet project={null} onSaved={() => undefined} earlier={[]} />));
    const details = host.querySelector('[data-real-trials]') as HTMLDetailsElement;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    const name = host.querySelector('input[aria-label="Checkpoint"]') as HTMLInputElement;
    /** Typing S in the name field types; it does not score. */
    press('s', name);
    press('s', window, { metaKey: true });
    press('s');
    press('f');
    press('2');
    press('n');
    expect(host.querySelector('[data-real-current]')?.textContent).toMatch(/4 of 10/);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(name, 'step 20000');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => (host.querySelector('[data-real-save]') as HTMLButtonElement).click());
    const trials = saved.mock.calls[0]![0].trials;
    expect(trials.slice(0, 3).map((trial) => [trial.success, trial.mode ?? null])).toEqual([
      [true, null],
      [false, 'dropped'],
      [null, null],
    ]);
  });
});
