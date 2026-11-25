import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FossilIndexView } from '../src/shared/fossil.ts';
import { buildIterations, changedSince, iterationLine, shortDate } from '../src/shared/iteration.ts';
import { IterationStrip } from '../src/renderer/src/components/IterationStrip.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function attempt(id: number, policy: string, datasetRepo: string, startedAtMs: number) {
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
      datasetRepo,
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

function evaluation(id: number, attemptId: number, checkpointId: string | null, rollouts: number, successes: number) {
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

function index(overrides: Partial<FossilIndexView> = {}): FossilIndexView {
  return {
    root: '/lab',
    indexFile: '/lab/index.json',
    files: [],
    notes: [],
    attempts: [attempt(412, 'act', 'me/pusht', Date.UTC(2026, 10, 12))],
    evaluations: [evaluation(1, 412, 'a11f3c9', 40, 27), evaluation(2, 412, 'a11f3c9', 10, 7)],
    totals: { attempts: 1, evaluations: 2, rollouts: 50 },
    ms: 1,
    ...overrides,
  } as FossilIndexView;
}

describe('the iteration joins what the index keeps apart', () => {
  it('makes one iteration per checkpoint, and adds the rollouts of both evaluations', () => {
    const iterations = buildIterations(index());
    expect(iterations).toHaveLength(1);
    expect(iterations[0].id).toBe('#412');
    expect(iterations[0].rollouts).toBe(50);
    expect(iterations[0].policy).toBe('act');
    expect(iterations[0].evaluations).toEqual([1, 2]);
    expect(iterations[0].checkpointId).toBe('a11f3c9');
  });

  it('keeps two evaluations with no checkpoint apart rather than merging them', () => {
    const iterations = buildIterations(
      index({ evaluations: [evaluation(1, 412, null, 40, 27), evaluation(2, 412, null, 10, 7)] }),
    );
    // Two evaluations with no digest are two experiments, not one measured twice.
    expect(iterations).toHaveLength(2);
  });

  it('reads as the row a person scans, with a date that does not depend on the machine', () => {
    const iteration = buildIterations(index())[0];
    // The date is asserted against what `shortDate` produces from the same instant rather
    // than a literal retyped here, so the test cannot pass in one timezone and fail in
    // another: the row and the expectation come from one function.
    expect(shortDate(iteration.at)).toBe('12 Nov');
    expect(iterationLine(iteration)).toBe(
      `#412 \u00b7 50 rollouts \u00b7 act \u00b7 68% [54, 79] \u00b7 ${shortDate(iteration.at)}`,
    );
    expect(shortDate(null)).toBe('date unknown');
    // One instant, two zones, one date: the parts are taken in UTC.
    expect(shortDate('2026-11-12T00:30:00Z')).toBe(shortDate('2026-11-12T23:30:00Z'));
  });

  it('says what changed since the previous iteration, and nothing when nothing moved', () => {
    const earlier = buildIterations(index())[0];
    const later = buildIterations(
      index({
        attempts: [attempt(413, 'diffusion', 'me/pusht', Date.UTC(2026, 10, 14))],
        evaluations: [evaluation(3, 413, 'b71c2ee', 50, 40)],
      }),
    )[0];
    expect(changedSince(later, earlier)).toContain('the policy changed from act to diffusion');
    expect(changedSince(later, earlier)).toContain('the checkpoint moved from a11f3c9 to b71c2ee');
    expect(changedSince(earlier, earlier)).toBeNull();
  });
});

describe('the strip', () => {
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
    useKeplerStore.setState({ fossils: { status: 'idle' }, iterationId: null });
  });

  it('says there are no iterations rather than showing an empty band', () => {
    act(() => root.render(<IterationStrip />));
    expect(container.querySelector('.strip-note')?.textContent).toBe('No iterations yet.');
    expect(container.querySelectorAll('.strip-iteration').length).toBe(0);
  });

  it('renders one row per iteration and selects the one a person presses', () => {
    act(() => {
      useKeplerStore.setState({
        fossils: { status: 'ready', root: '/lab', index: index() },
        iterationId: null,
      });
    });
    act(() => root.render(<IterationStrip />));
    const rows = [...container.querySelectorAll('.strip-iteration')];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('#412');
    // The first iteration is the selection when nobody has chosen one.
    expect(rows[0].getAttribute('aria-pressed')).toBe('true');

    act(() => (rows[0] as HTMLButtonElement).click());
    expect(useKeplerStore.getState().iterationId).toBe('#412');
  });
});
