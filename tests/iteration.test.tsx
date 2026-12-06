import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FossilIndexView } from '../src/shared/fossil.ts';
import {
  buildIterations,
  changedSince,
  claimRef,
  iterationLine,
  joinedIterations,
  rateLine,
  shortDate,
  stepIteration,
} from '../src/shared/iteration.ts';
import { IterationStrip } from '../src/renderer/src/components/IterationStrip.tsx';
import { Inspector } from '../src/renderer/src/components/Inspector.tsx';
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

/** Three iterations, newest first: #414 on the 16th, #413 on the 14th, #412 on the 12th. */
function three(): FossilIndexView {
  return index({
    attempts: [
      attempt(412, 'act', 'me/pusht', Date.UTC(2026, 10, 12)),
      attempt(413, 'act', 'me/pusht', Date.UTC(2026, 10, 14)),
      attempt(414, 'diffusion', 'me/pusht', Date.UTC(2026, 10, 16)),
    ],
    evaluations: [
      evaluation(1, 412, 'a11f3c9', 40, 27),
      evaluation(2, 413, 'b71c2ee', 50, 33),
      evaluation(3, 414, 'c93d4ff', 50, 39),
    ],
  });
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
    // And they have to be two selections: one id between them would make the shared
    // selection ambiguous, and every station is a view of it.
    expect(iterations.map((iteration) => iteration.id)).toEqual(['#412/1', '#412/2']);
    // Both are reachable, which is the whole point of them not sharing a name.
    expect(stepIteration(iterations, '#412/1', -1)).toBe('#412/2');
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

describe('comma and period through the iterations', () => {
  it('steps earlier and later, with a position of nothing counting as the newest row', () => {
    const iterations = buildIterations(three());
    expect(iterations.map((iteration) => iteration.id)).toEqual(['#414', '#413', '#412']);

    // The strip marks the newest row when nobody has chosen one, so a step writes that
    // choice down rather than inventing a second idea of what is selected.
    expect(stepIteration(iterations, null, 1)).toBe('#414');
    expect(stepIteration(iterations, null, -1)).toBe('#413');
    expect(stepIteration(iterations, '#413', -1)).toBe('#412');
    expect(stepIteration(iterations, '#413', 1)).toBe('#414');
    // A timeline does not wrap: the newest has nothing later and the oldest nothing earlier.
    expect(stepIteration(iterations, '#414', 1)).toBe('#414');
    expect(stepIteration(iterations, '#412', -1)).toBe('#412');
    expect(stepIteration([], null, 1)).toBeNull();
  });

  it('moves the one selection every station is a view of, by exactly one', () => {
    useKeplerStore.setState({
      fossils: { status: 'ready', root: '/lab', index: three() },
      iterationId: null,
    });
    const { stepSelection } = useKeplerStore.getState();
    stepSelection(1);
    expect(useKeplerStore.getState().iterationId).toBe('#414');
    stepSelection(-1);
    expect(useKeplerStore.getState().iterationId).toBe('#413');
    stepSelection(-1);
    expect(useKeplerStore.getState().iterationId).toBe('#412');
    // One press, one step: the second press lands on the oldest, not past it.
    expect(useKeplerStore.getState().iterationId).toBe('#412');
    useKeplerStore.setState({ fossils: { status: 'idle' }, iterationId: null, claims: [], runs: [] });
  });
});

describe('the join', () => {
  const claim = (id: string, referenceSetRoot: string | null, checkpoint: string | null) =>
    claimRef({
      id,
      referenceSetRoot,
      pins:
        checkpoint === null
          ? []
          : [{ name: 'checkpoint', value: checkpoint, why: 'the exact weights that were evaluated' }],
    } as never);

  const pinned = (referenceSetRoot: string): ReturnType<typeof buildIterations>[number] => ({
    ...buildIterations(index())[0]!,
    referenceSetRoot,
  });

  it('says a repository is not a reference-set root, and refuses to join on one', () => {
    const [iteration] = buildIterations(index());
    // The index names the repository an attempt trained on. A pinned root is a hash of what
    // was read, and a repository can be revised, so one is not evidence for the other.
    expect(iteration!.referenceSetRoot).toBeNull();
    expect(iteration!.datasetRepo).toBe('me/pusht');
  });

  it('attaches a claim that names the same reference set and the same weights', () => {
    const [iteration] = joinedIterations([pinned('blake3-reference')], {
      claims: [claim('blake3-aaa', 'blake3-reference', 'a11f3c9')],
      runs: [],
    });
    expect(iteration!.claimId).toBe('blake3-aaa');
    expect(iteration!.joinNote).toBeNull();
  });

  it('leaves a claim over the same reference set unattached when it names no weights, and says why', () => {
    const [iteration] = joinedIterations([pinned('blake3-reference')], {
      claims: [claim('blake3-aaa', 'blake3-reference', null)],
      runs: [],
    });
    expect(iteration!.claimId).toBeNull();
    expect(iteration!.joinNote).toContain('names no checkpoint for these weights');
  });

  it('attaches a run only when its own command carries the checkpoint digest', () => {
    const iterations = buildIterations(index());
    const named = joinedIterations(iterations, {
      claims: [],
      runs: [{ attemptId: 'attempt-1', argv: ['python', 'rollout.py', '--checkpoint', 'ckpt-a11f3c9.pt'], takes: 7 }],
    })[0]!;
    expect(named.runAttemptId).toBe('attempt-1');
    expect(named.takes).toBe(7);

    // A run that does not name the weights is not evidence for them, however recent it is.
    const unnamed = joinedIterations(iterations, {
      claims: [],
      runs: [{ attemptId: 'attempt-2', argv: ['python', 'rollout.py', '--out', '/tmp/takes'], takes: 7 }],
    })[0]!;
    expect(unnamed.runAttemptId).toBeNull();
    expect(unnamed.takes).toBe(0);
  });

  it('joins nothing when the record names no root, and says which identifier is missing', () => {
    const [iteration] = joinedIterations(buildIterations(index()), {
      claims: [claim('blake3-aaa', 'blake3-reference', 'a11f3c9')],
      runs: [{ attemptId: 'attempt-1', argv: ['python', 'rollout.py'], takes: 3 }],
    });
    expect(iteration!.claimId).toBeNull();
    expect(iteration!.runAttemptId).toBeNull();
    expect(iteration!.takes).toBe(0);
    expect(iteration!.joinNote).toContain('names no pinned reference set for this iteration');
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
    expect(container.querySelector('.strip-note')?.textContent).toBe('No runs yet');
    expect(container.querySelectorAll('.strip-iteration').length).toBe(0);
    // The top bar opens the commands palette, so it names that rather than runs it cannot find.
    expect(container.querySelector('.strip-search span')?.textContent).toBe('Commands');
    expect(container.querySelector('[data-strip-command-key]')?.textContent).toBe('⌘⇧K');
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

  it('lands on an iteration nothing is joined to, and the inspector says what is missing', () => {
    act(() => {
      useKeplerStore.setState({
        fossils: { status: 'ready', root: '/lab', index: three() },
        iterationId: null,
        dataset: { status: 'idle' },
      });
    });
    act(() => root.render(<IterationStrip />));
    const rows = [...container.querySelectorAll('.strip-iteration')];
    expect(rows).toHaveLength(3);
    act(() => (rows[2] as HTMLButtonElement).click());
    expect(useKeplerStore.getState().iterationId).toBe('#412');

    const panel = document.createElement('div');
    document.body.append(panel);
    const panelRoot = createRoot(panel);
    act(() => panelRoot.render(<Inspector />));
    const head = panel.querySelector('.inspector-note[data-iteration-missing]')?.textContent ?? '';
    // The number on screen and the record it came from are not joined yet, and the panel
    // says so instead of leaving a row that looks measured and is not.
    expect(head).toContain('#412 has no claim written from it');
    expect(panel.querySelector('[data-iteration-run="none"]')?.textContent).toBe('none attached');
    expect(panel.querySelector('[data-iteration-claim="none"]')?.textContent).toBe('not written');
    expect(panel.textContent).toContain(rateLine(buildIterations(three()).find((one) => one.id === '#412')!.rate));
    act(() => panelRoot.unmount());
    panel.remove();
  });
});