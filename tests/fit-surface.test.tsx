import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FitPanel } from '../src/renderer/src/stations/train/FitPanel.tsx';
import {
  EMPTY_FIT,
  clockOf,
  fitBillLine,
  fitId,
  fitRefusal,
  fitRequest,
  lastSeenWord,
  queueLine,
  serviceWord,
  stillMoving,
} from '../src/renderer/src/stations/train/fit.ts';
import { fitAttemptId } from '../src/main/fit/index.ts';
import type { QueueRow } from '../src/main/queue/index.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DRAFT = { takes: '/tmp/takes', episodes: '10', epochs: '40', slug: 'aly/pusht-fit', gpu: true };

function row(overrides: Partial<QueueRow> = {}): QueueRow {
  return {
    attemptId: 'fit-pusht-fit-m9x',
    state: 'running',
    service: 'kaggle',
    lines: 12,
    lastSeenAt: '2026-11-25T14:02:11.000Z',
    take: null,
    note: null,
    recordedAt: '2026-11-25T13:59:00.000Z',
    ...overrides,
  };
}

describe('a fit before it is submitted', () => {
  it('refuses in a sentence that names the field, never with a disabled button', () => {
    expect(fitRefusal(EMPTY_FIT)).toBe('a fit needs a folder for its takes, and this one names none');
    expect(fitRefusal({ ...EMPTY_FIT, takes: '/tmp/takes' })).toContain('episodes has to be a whole number');
    expect(fitRefusal({ ...EMPTY_FIT, takes: '/tmp/takes', episodes: '0' })).toContain('above zero');
    expect(fitRefusal({ ...EMPTY_FIT, takes: '/tmp/takes', episodes: '10', epochs: 'x' })).toContain('epochs');
    // The kernel is the field that decides where the job runs, so a slug without an owner is refused.
    expect(fitRefusal({ ...DRAFT, slug: 'pusht-fit' })).toContain('owner/name');
    expect(fitRefusal(DRAFT)).toBeNull();
  });

  it('states what it will see rather than what it will score', () => {
    expect(fitBillLine(fitRequest(DRAFT))).toBe(
      '10 episodes \u00d7 40 epochs \u00b7 400 passes over the takes \u00b7 to aly/pusht-fit \u00b7 a GPU is asked for, and it spends quota',
    );
    expect(fitBillLine(fitRequest({ ...DRAFT, gpu: false }))).toContain('no GPU is asked for');
    // One of each reads as one, not as 1 episodes.
    expect(fitBillLine(fitRequest({ ...DRAFT, episodes: '1', epochs: '1' }))).toContain('1 episode \u00d7 1 epoch');
  });

  it('mints the identity the main process will accept, and the two rules agree', () => {
    const request = fitRequest(DRAFT);
    const mine = fitId(request, 'm9x');
    expect(mine).toBe('fit-pusht-fit-m9x');
    // The renderer cannot import the main module without dragging the remote driver in, so the
    // rule is written twice; this is what stops the two answers drifting apart.
    expect(mine).toBe(fitAttemptId(request, 'm9x'));
  });

  it('follows a fit only while its answer can still change', () => {
    for (const state of ['ready', 'starting', 'running', 'unknown']) expect(stillMoving(state)).toBe(true);
    for (const state of ['exited', 'refused']) expect(stillMoving(state)).toBe(false);
  });
});

describe('the queue row', () => {
  it('does not print a last-seen time for a local run, because it answers by existing', () => {
    expect(serviceWord(row({ service: 'local' }))).toBe('this machine');
    expect(lastSeenWord(row({ service: 'local', lastSeenAt: null }))).toBe('answers by existing');
    expect(lastSeenWord(row())).toBe('last seen 14:02:11');
    // A remote row nobody has heard from says that, rather than borrowing the moment of the read.
    expect(lastSeenWord(row({ lastSeenAt: null }))).toBe('not seen since it was recorded');
    // The clock is read in UTC, so the same row reads the same on every machine.
    expect(clockOf('2026-11-25T14:02:11.000Z')).toBe('14:02:11');
  });

  it('prints the service’s own word beside the state rather than mapping it', () => {
    const line = queueLine(row({ state: 'running', note: 'kaggle says: Running' }));
    // The id is in the line too; the parts this asserts are the service, the state and the note.
    expect(line).toContain('kaggle');
    expect(line).toContain('running');
    expect(line).toContain('kaggle says: Running');
    expect(line).toContain('12 lines');
  });
});

describe('the fit surface', () => {
  let container: HTMLDivElement;
  let root: Root;

  const type = (name: string, value: string): void => {
    const field = container.querySelector(`[name="${name}"]`) as HTMLInputElement | null;
    expect(field, `no field ${name}`).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, value);
      field!.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const press = (label: RegExp): void => {
    const button = [...container.querySelectorAll('button')].find((one) => label.test(one.textContent ?? ''));
    expect(button, `no button matching ${label}`).not.toBeUndefined();
    act(() => button!.click());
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('says what is missing instead of offering a submit that would do nothing', () => {
    act(() => root.render(<FitPanel />));
    expect(container.querySelector('[data-fit]')?.getAttribute('data-fit')).toBe('incomplete');
    expect(container.querySelector('[data-fit-refusal]')?.textContent).toContain('needs a folder for its takes');
    expect(container.querySelector('[data-fit-bill]')).toBeNull();
  });

  it('is two acts, and the bill is what the second act confirms', async () => {
    const submitFit = vi.fn(async () => ({ id: 'fit-pusht-fit-m9x', state: 'starting', lines: 0 }));
    (window as unknown as { kepler: unknown }).kepler = { submitFit, pollFit: vi.fn(async () => ({ id: 'x', state: 'exited', lines: 1 })) };
    act(() => root.render(<FitPanel />));
    type('takes', DRAFT.takes);
    type('episodes', DRAFT.episodes);
    type('epochs', DRAFT.epochs);
    type('slug', DRAFT.slug);
    const gpu = container.querySelector('[name="gpu"]') as HTMLInputElement;
    act(() => gpu.click());

    expect(container.querySelector('[data-fit]')?.getAttribute('data-fit')).toBe('ready');
    expect(container.querySelector('[data-fit-bill]')?.textContent).toContain('400 passes');

    press(/^Fit$/);
    // The first act spends nothing.
    expect(submitFit).not.toHaveBeenCalled();
    expect(container.querySelector('[data-fit-phase]')?.getAttribute('data-fit-phase')).toBe('confirm');
    expect(container.querySelector('[data-fit-bill]')?.textContent).toContain('aly/pusht-fit');

    await act(async () => {
      press(/Confirm submission/);
      await Promise.resolve();
    });
    expect(submitFit).toHaveBeenCalledTimes(1);
    const sent = submitFit.mock.calls[0]![0] as { attemptId: string; fit: Record<string, unknown> };
    expect(sent.attemptId.startsWith('fit-')).toBe(true);
    expect(sent.fit).toEqual({ takes: '/tmp/takes', episodes: 10, epochs: 40, slug: 'aly/pusht-fit', gpu: true });
  });

  it('says which fact it has when nothing is wired, and keeps the service’s words when it refuses', async () => {
    act(() => root.render(<FitPanel />));
    type('takes', DRAFT.takes);
    type('episodes', '10');
    type('epochs', '40');
    type('slug', DRAFT.slug);
    press(/^Fit$/);
    press(/Confirm submission/);
    expect(container.querySelector('[data-fit-sentence]')?.textContent).toBe(
      'nothing submitted: this build exposes no fit channel',
    );

    (window as unknown as { kepler: unknown }).kepler = {
      submitFit: vi.fn(async () => {
        throw new Error('the kernel is private');
      }),
    };
    press(/^Fit$/);
    await act(async () => {
      press(/Confirm submission/);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-fit-sentence]')?.textContent).toBe(
      'the fit was refused: the kernel is private',
    );
  });

  it('measures the checkpoint when the fit ends, and prints the comparison verbatim', async () => {
    vi.useFakeTimers();
    const pollFit = vi.fn(async () => ({ id: 'fit-pusht-fit-m9x', state: 'exited', lines: 9 }));
    const submitFit = vi.fn(async () => ({ id: 'fit-pusht-fit-m9x', state: 'starting', lines: 0 }));
    const scoreCheckpoint = vi.fn(async () => ({
      checkpoint: '/tmp/takes/fit-pusht-fit-m9x/checkpoint.json',
      comparison: {
        sentence: '9.7 points (\u221227.7 to 47.0), which these episodes cannot separate from noise',
        resolved: false,
      },
    }));
    (window as unknown as { kepler: unknown }).kepler = {
      submitFit,
      pollFit,
      scoreCheckpoint,
      queue: vi.fn(async () => []),
    };
    act(() => root.render(<FitPanel />));
    type('takes', '/tmp/takes');
    type('episodes', '10');
    type('epochs', '40');
    type('slug', DRAFT.slug);
    press(/^Fit$/);
    await act(async () => {
      press(/Confirm submission/);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(4000);
      await Promise.resolve();
    });
    // The id is minted at submit time, so it is read back rather than retyped.
    const sent = (submitFit.mock.calls[0]![0] as { attemptId: string }).attemptId;
    expect(scoreCheckpoint).toHaveBeenCalledWith(sent);
    const result = container.querySelector('[data-fit-score]');
    expect(result?.getAttribute('data-fit-score')).toBe('measured');
    // The result is the measured sentence, not a rate this surface computed for itself.
    expect(result?.textContent).toContain('which these episodes cannot separate from noise');
    expect(result?.textContent).toContain('inside the noise');
    // And the checkpoint is no longer described as unmeasured.
    expect(container.querySelector('[data-fit-progress]')?.textContent).toContain('has been driven through the environment');
  });

  it('says a checkpoint was not measured rather than reporting no difference', async () => {
    vi.useFakeTimers();
    (window as unknown as { kepler: unknown }).kepler = {
      submitFit: vi.fn(async () => ({ id: 'fit-pusht-fit-m9x', state: 'starting', lines: 0 })),
      pollFit: vi.fn(async () => ({ id: 'fit-pusht-fit-m9x', state: 'exited', lines: 9 })),
      scoreCheckpoint: vi.fn(async () => {
        throw new Error('fit-pusht-fit-m9x has not produced a checkpoint yet, so there is nothing to measure');
      }),
      queue: vi.fn(async () => []),
    };
    act(() => root.render(<FitPanel />));
    type('takes', '/tmp/takes');
    type('episodes', '10');
    type('epochs', '40');
    type('slug', DRAFT.slug);
    press(/^Fit$/);
    await act(async () => {
      press(/Confirm submission/);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(4000);
      await Promise.resolve();
    });
    const result = container.querySelector('[data-fit-score]');
    expect(result?.getAttribute('data-fit-score')).toBe('refused');
    expect(result?.textContent).toContain('has not produced a checkpoint yet');
  });

  it('stops asking when the fit reaches an end, and keeps asking while it has not', async () => {
    vi.useFakeTimers();
    const answers = [
      { id: 'fit-pusht-fit-m9x', state: 'starting', lines: 0 },
      { id: 'fit-pusht-fit-m9x', state: 'running', lines: 4 },
      { id: 'fit-pusht-fit-m9x', state: 'exited', lines: 9 },
    ];
    const pollFit = vi.fn(async () => answers.shift() ?? { id: 'fit-pusht-fit-m9x', state: 'exited', lines: 9 });
    (window as unknown as { kepler: unknown }).kepler = {
      submitFit: vi.fn(async () => ({ id: 'fit-pusht-fit-m9x', state: 'starting', lines: 0 })),
      pollFit,
    };
    act(() => root.render(<FitPanel />));
    type('takes', DRAFT.takes);
    type('episodes', '10');
    type('epochs', '40');
    type('slug', DRAFT.slug);
    press(/^Fit$/);
    await act(async () => {
      press(/Confirm submission/);
      await Promise.resolve();
    });

    for (let step = 0; step < 3; step += 1) {
      await act(async () => {
        vi.advanceTimersByTime(4000);
        await Promise.resolve();
      });
    }
    expect(pollFit).toHaveBeenCalledTimes(3);
    // The same panel becomes the row: the fit's own sentence says what is happening to it.
    expect(container.querySelector('[data-fit-progress]')?.getAttribute('data-fit-progress')).toBe('exited');
    expect(container.querySelector('[data-fit-progress]')?.textContent).toContain('3 polls');

    // Ten more ticks of the clock and no further questions: a poll loop on a finished job is a
    // clock running about work that is not happening.
    await act(async () => {
      vi.advanceTimersByTime(40_000);
      await Promise.resolve();
    });
    expect(pollFit).toHaveBeenCalledTimes(3);
  });
});
