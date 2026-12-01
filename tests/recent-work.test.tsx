// @vitest-environment jsdom
/**
 * The recent-work strip on Home.
 *
 * It is the record's own last runs, not a second list: three rows at most, the rate with its
 * interval, the rollouts behind it, and a take count only when the record joined one. Pressing a
 * row is the same selection every station already reads.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoopStation } from '../src/renderer/src/stations/loop/LoopStation.tsx';
import { IDLE_LOOP, useLoopRun } from '../src/renderer/src/state/loop-run.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { FossilIndexView } from '../src/shared/fossil.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function attempt(id: number, policy: string, startedAtMs: number) {
  return {
    id,
    kind: 'train' as const,
    job: `job-${id}`,
    path: `outputs/train/${id}`,
    stamp: null,
    startedAtMs,
    clockSource: 'file-time' as const,
    order: id,
    config: {
      datasetRepo: 'me/pusht',
      datasetRevision: null,
      policyType: policy,
      batchSize: null,
      steps: null,
      seed: null,
      resume: null,
      evalFreq: null,
      outputDir: null,
      jobName: null,
    },
    file: `outputs/train/${id}/train_config.json`,
  };
}

function evaluation(id: number, attemptId: number, checkpointId: string, rollouts: number, successes: number) {
  return {
    id,
    attemptId,
    file: `outputs/eval/${id}`,
    rollouts,
    successes,
    rate: (successes / rollouts) * 100,
    seedMin: null,
    seedMax: null,
    seedsContiguous: false,
    checkpointId,
    evalSeconds: null,
    statedRate: null,
  };
}

function index(): FossilIndexView {
  return {
    root: '/lab',
    indexFile: '/lab/index.json',
    files: [],
    notes: [],
    attempts: [
      attempt(412, 'act', Date.UTC(2026, 10, 12)),
      attempt(414, 'diffusion', Date.UTC(2026, 10, 16)),
    ],
    evaluations: [
      evaluation(1, 412, 'a11f3c9', 50, 34),
      evaluation(2, 414, 'c93d4ff', 50, 39),
    ],
    totals: { attempts: 2, evaluations: 2, rollouts: 100 },
    ms: 1,
  } as FossilIndexView;
}

describe('the recent work on Home', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (): Promise<void> => {
    await act(async () => root.render(<LoopStation />));
  };

  beforeEach(() => {
    useLoopRun.setState({ ...IDLE_LOOP });
    useKeplerStore.setState({ fossils: { status: 'idle' }, claims: [], runs: [], iterationId: null, station: 'loop' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (globalThis as unknown as { kepler?: unknown }).kepler;
    useKeplerStore.setState({ fossils: { status: 'idle' }, claims: [], runs: [], iterationId: null, station: 'loop' });
  });

  it('shows nothing on a machine whose record holds no runs', async () => {
    await render();
    expect(container.querySelector('[data-recent-work]')).toBeNull();
  });

  it('shows the last runs with the rate and its denominator', async () => {
    act(() => useKeplerStore.setState({ fossils: { status: 'ready', root: '/lab', index: index() } }));
    await render();
    const strip = container.querySelector('[data-recent-work]');
    expect(strip?.getAttribute('data-recent-work')).toBe('2');
    const rows = [...container.querySelectorAll('.loop-recent-row')];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('#414');
    expect(rows[0]?.textContent).toContain('diffusion');
    expect(rows[0]?.textContent).toContain('78%');
    expect(rows[0]?.textContent).toContain('50 rollouts');
    expect(rows[0]?.getAttribute('title')).toContain('#414');
  });

  it('opens the run a person presses, through the one selection every station reads', async () => {
    act(() => useKeplerStore.setState({ fossils: { status: 'ready', root: '/lab', index: index() } }));
    await render();
    const rows = [...container.querySelectorAll('.loop-recent-row')];
    act(() => (rows[0] as HTMLButtonElement).click());
    expect(useKeplerStore.getState().iterationId).toBe('#414');
    expect(useKeplerStore.getState().station).toBe('evaluate');
  });

  it('shows a take count only when the record joined one to the run', async () => {
    act(() =>
      useKeplerStore.setState({
        fossils: { status: 'ready', root: '/lab', index: index() },
        runs: [{ attemptId: 'run-1', argv: ['python', '--checkpoint', 'c93d4ff'], takes: 8 }],
      }),
    );
    await render();
    expect(container.querySelector('.loop-recent-row')?.textContent).toContain('8 takes');
  });
});
