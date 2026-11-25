import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  episodesFromArgv,
  provisionalLine,
  shortRunLine,
  takeFrom,
  type Take,
} from '../src/shared/take.ts';
import { useLiveTakes, type LiveAttemptEvent } from '../src/renderer/src/state/liveTakes.ts';
import { TakesPanel } from '../src/renderer/src/stations/train/TakesPanel.tsx';
import { TAKES_FIXTURES } from '../src/renderer/src/stations/train/takes-fixtures.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function take(episode: number, coverage: number): Record<string, unknown> {
  return { kind: 'take', episode, success: false, reward: coverage, ms: 2000 + episode, steps: 300, take: `episode-${episode}.json` };
}

describe('a run in flight says what it knows and no more', () => {
  it('reads the episode count off its own command line', () => {
    expect(episodesFromArgv(['python', 'sim/rollout.py', '--episodes', '10', '--seed', '0'])).toBe(10);
    expect(episodesFromArgv(['python', 'sim/rollout.py', '--episodes=7'])).toBe(7);
    expect(episodesFromArgv(['python', 'sim/rollout.py'])).toBeNull();
  });

  it('calls a moving mean provisional, with the count in the sentence', () => {
    const takes: Take[] = [
      takeFrom(take(0, 0.4), { attemptId: 'attempt 415', at: '2026-11-25T09:00:00Z' }).take as Take,
      takeFrom(take(1, 0.5), { attemptId: 'attempt 415', at: '2026-11-25T09:00:01Z' }).take as Take,
    ];
    expect(provisionalLine(takes, 10)).toBe('coverage 0.45 so far, 2 of 10 takes');
    expect(provisionalLine([], 10)).toContain('0 of 10 takes so far');
    expect(provisionalLine([], null)).toContain('0 takes so far');
  });

  it('says when a run came back short, with the exit code beside it', () => {
    expect(shortRunLine(7, 10, 0)).toBe('7 of 10 takes came back, and the runner exited 0');
    expect(shortRunLine(7, 10, null)).toBe('7 of 10 takes came back, and its exit code was never recorded');
    // A complete run says nothing: there is no fact to report.
    expect(shortRunLine(10, 10, 0)).toBeNull();
    expect(shortRunLine(7, null, 0)).toBeNull();
  });
});

describe('the live hook appends in arrival order', () => {
  let listeners: ((event: LiveAttemptEvent) => void)[] = [];
  const emit = (event: LiveAttemptEvent): void => {
    for (const listener of listeners) listener(event);
  };

  beforeEach(() => {
    listeners = [];
    (window as unknown as { kepler: unknown }).kepler = {
      onAttemptEvent: (listener: (event: LiveAttemptEvent) => void) => {
        listeners.push(listener);
        return () => {
          listeners = listeners.filter((entry) => entry !== listener);
        };
      },
    };
  });

  afterEach(() => {
    delete (window as unknown as { kepler?: unknown }).kepler;
    vi.restoreAllMocks();
  });

  function Harness({ attemptId }: { attemptId: string }): React.ReactElement {
    const live = useLiveTakes(attemptId);
    return (
      <div>
        <span data-count>{live.takes.length}</span>
        <span data-running>{live.running ? 'yes' : 'no'}</span>
        <span data-exit>{live.exitCode === null ? 'none' : String(live.exitCode)}</span>
        <span data-order>{live.takes.map((entry) => entry.episode).join(',')}</span>
      </div>
    );
  }

  it('keeps takes in arrival order even when the episodes arrive out of order', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<Harness attemptId="attempt 415" />));

    act(() => {
      emit({ attemptId: 'attempt 415', at: '2026-11-25T09:00:00Z', event: take(3, 0.4) });
      emit({ attemptId: 'attempt 415', at: '2026-11-25T09:00:01Z', event: take(1, 0.5) });
      emit({ attemptId: 'attempt 415', at: '2026-11-25T09:00:02Z', event: take(2, 0.6) });
    });

    // Arrival order, not sorted by episode: a list that reorders under a cursor loses the
    // reader their place.
    expect(container.querySelector('[data-order]')?.textContent).toBe('3,1,2');
    expect(container.querySelector('[data-running]')?.textContent).toBe('yes');

    act(() => root.unmount());
    container.remove();
  });

  it('ignores another attempt\'s lines, and stops running when the child says it is done', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<Harness attemptId="attempt 415" />));

    act(() => {
      emit({ attemptId: 'attempt 999', at: '2026-11-25T09:00:00Z', event: take(0, 0.4) });
    });
    expect(container.querySelector('[data-count]')?.textContent).toBe('0');

    act(() => {
      emit({ attemptId: 'attempt 415', at: '2026-11-25T09:00:01Z', event: { kind: 'done', episodes: 10 } });
      emit({ attemptId: 'attempt 415', at: '2026-11-25T09:00:02Z', event: { kind: 'exit', code: 0 } });
    });
    expect(container.querySelector('[data-running]')?.textContent).toBe('no');
    expect(container.querySelector('[data-exit]')?.textContent).toBe('0');

    act(() => root.unmount());
    container.remove();
  });
});

describe('the panel while a run lands', () => {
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
    vi.restoreAllMocks();
  });

  it('prints the provisional line while running, not a final one', () => {
    const live = TAKES_FIXTURES.live;
    act(() => root.render(<TakesPanel takes={live.takes} live={live.live} />));
    const line = container.querySelector('[data-rollup]')?.textContent ?? '';
    expect(line).toContain('so far');
    expect(line).toContain('4 of 10 takes');
    expect(line).not.toContain('[');
    expect(container.querySelector('[data-rollup]')?.getAttribute('data-live')).toBe('yes');
  });

  it('says a finished run came back short', () => {
    const short = TAKES_FIXTURES.short;
    act(() => root.render(<TakesPanel takes={short.takes} live={short.live} />));
    expect(container.querySelector('[data-short]')?.textContent).toBe('7 of 10 takes came back, and the runner exited 0');
    expect(container.querySelector('[data-rollup]')?.getAttribute('data-live')).toBeNull();
  });

  it('renders the rows in the order it was given', () => {
    const unordered = [...TAKES_FIXTURES.measured.takes].reverse();
    act(() => root.render(<TakesPanel takes={unordered} />));
    const first = container.querySelector('.takes-row-line')?.textContent ?? '';
    expect(first).toContain(`episode ${unordered[0].episode}`);
  });
});

describe('a panel that arrives after the run started', () => {
  afterEach(() => {
    delete (window as unknown as { kepler?: unknown }).kepler;
    vi.restoreAllMocks();
  });

  function Harness({ attemptId }: { attemptId: string }): React.ReactElement {
    const live = useLiveTakes(attemptId);
    return (
      <div>
        <span data-count>{live.takes.length}</span>
        <span data-partial>{live.partial ? 'yes' : 'no'}</span>
        <span data-saw-start>{live.sawStart ? 'yes' : 'no'}</span>
        <span data-episode>{live.takes[0]?.episode ?? 'none'}</span>
      </div>
    );
  }

  it('reads the record once, and says the record carries only the last take', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      onAttemptEvent: () => () => undefined,
      attempt: () =>
        Promise.resolve({
          state: 'exited',
          endedAt: '2026-11-25T09:30:00Z',
          take: { episode: 9, success: false, reward: 0.45, ms: 3000 },
        }),
    };

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<Harness attemptId="attempt 415" />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-count]')?.textContent).toBe('1');
    expect(container.querySelector('[data-episode]')?.textContent).toBe('9');
    expect(container.querySelector('[data-partial]')?.textContent).toBe('yes');
    // It never saw the start line, so it will not claim the run came back short either.
    expect(container.querySelector('[data-saw-start]')?.textContent).toBe('no');

    act(() => root.unmount());
    container.remove();
  });

  it('never puts the record\'s take in front of a take that arrived by stream', async () => {
    let release: (() => void) | null = null;
    const record = new Promise<void>((resolve) => {
      release = resolve;
    });
    let listener: ((event: LiveAttemptEvent) => void) | null = null;
    (window as unknown as { kepler: unknown }).kepler = {
      onAttemptEvent: (next: (event: LiveAttemptEvent) => void) => {
        listener = next;
        return () => undefined;
      },
      attempt: async () => {
        await record;
        return {
          state: 'running',
          endedAt: null,
          take: { episode: 4, success: false, reward: 0.4, ms: 2000 },
        };
      },
    };

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<Harness attemptId="attempt 415" />);
      await Promise.resolve();
    });

    act(() => {
      listener?.({ attemptId: 'attempt 415', at: '2026-11-25T09:00:00Z', event: take(0, 0.4) });
    });
    await act(async () => {
      release?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    // The streamed take is the one shown, and the record's older take is not prepended to it.
    expect(container.querySelector('[data-count]')?.textContent).toBe('1');
    expect(container.querySelector('[data-episode]')?.textContent).toBe('0');
    expect(container.querySelector('[data-partial]')?.textContent).toBe('no');

    act(() => root.unmount());
    container.remove();
  });
});
