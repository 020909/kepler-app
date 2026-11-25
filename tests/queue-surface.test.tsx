import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FitPanel } from '../src/renderer/src/stations/train/FitPanel.tsx';
import type { QueueRow } from '../src/main/queue/index.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function row(overrides: Partial<QueueRow> = {}): QueueRow {
  return {
    attemptId: '413',
    state: 'running',
    service: 'local',
    lines: 9,
    lastSeenAt: null,
    take: null,
    note: null,
    recordedAt: '2026-11-25T13:59:00.000Z',
    ...overrides,
  };
}

describe('the queue', () => {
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
    delete (window as unknown as { kepler?: unknown }).kepler;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('says which fact it has when no channel is wired, rather than showing an empty list', async () => {
    await act(async () => {
      root.render(<FitPanel />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-queue]')?.getAttribute('data-queue')).toBe('empty');
    expect(container.querySelector('[data-fit-sentence]')?.textContent).toBe(
      'nothing to show: this build exposes no queue channel',
    );
  });

  it('lists a local run and a service run differently, because they answer differently', async () => {
    const rows = [
      row(),
      row({
        attemptId: 'fit-pusht-m9x',
        service: 'kaggle',
        state: 'running',
        lines: 12,
        lastSeenAt: '2026-11-25T14:02:11.000Z',
      }),
    ];
    (window as unknown as { kepler: unknown }).kepler = { queue: vi.fn(async () => rows) };
    await act(async () => {
      root.render(<FitPanel />);
      await Promise.resolve();
    });

    const listed = [...container.querySelectorAll('.queue-row')];
    expect(listed).toHaveLength(2);
    expect(container.querySelector('[data-queue-count]')?.textContent).toBe('2 attempts \u00b7 1 on a service');

    const [local, remote] = listed as HTMLElement[];
    // A local run answers by existing: there is no last time to print, and printing the read
    // time would be a number about the panel rather than about the job.
    expect(local!.querySelector('.queue-where')?.textContent).toBe('this machine');
    expect(local!.querySelector('.queue-seen')?.textContent).toBe('answers by existing');
    expect(remote!.querySelector('.queue-where')?.textContent).toBe('kaggle');
    expect(remote!.querySelector('.queue-seen')?.textContent).toBe('last seen 14:02:11');
  });

  it('prints the service’s own word beside a state it does not recognise', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      queue: vi.fn(async () => [row({ service: 'kaggle', state: 'running', note: 'kaggle says: Running' })]),
    };
    await act(async () => {
      root.render(<FitPanel />);
      await Promise.resolve();
    });
    const one = container.querySelector('.queue-row') as HTMLElement;
    expect(one.querySelector('.queue-state')?.textContent).toBe('running');
    expect(one.querySelector('[data-queue-note]')?.textContent).toBe('kaggle says: Running');
    // A job nobody can see is not a failure, and it is not silent either.
    expect(one.getAttribute('title')).toContain('kaggle says: Running');
  });

  it('stops asking when the read fails, and says what the failure was', async () => {
    vi.useFakeTimers();
    const queue = vi.fn(async () => {
      throw new Error('the book is locked');
    });
    (window as unknown as { kepler: unknown }).kepler = { queue };
    await act(async () => {
      root.render(<FitPanel />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-fit-sentence]')?.textContent).toBe(
      'the queue could not be read: the book is locked',
    );
    await act(async () => {
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
    });
    expect(queue).toHaveBeenCalledTimes(1);
  });

  it('reads again on its own, so a list open on screen is not a list from ten minutes ago', async () => {
    vi.useFakeTimers();
    const queue = vi.fn(async () => [row()]);
    (window as unknown as { kepler: unknown }).kepler = { queue };
    await act(async () => {
      root.render(<FitPanel />);
      await Promise.resolve();
    });
    expect(queue).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(queue).toHaveBeenCalledTimes(2);
    expect(container.querySelector('.fit-state')?.textContent).toMatch(/^queue as of \d\d:\d\d:\d\d UTC$/);
  });
});
