import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewPanel } from '../src/renderer/src/components/ReviewPanel.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { NOT_REVIEWED, SIGNATURE_ABSENCE } from '../src/shared/review.ts';
import type { FossilIndexView } from '../src/shared/fossil.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/lab/lerobot/pusht';

const INDEX: FossilIndexView = {
  root: ROOT,
  indexFile: `${ROOT}/.kepler/index.json`,
  attempts: [],
  evaluations: [
    { id: 7, attemptId: 412, file: 'per_episode.json', rollouts: 50, successes: 34, rate: 68, seedMin: 1000, seedMax: 1049, seedsContiguous: true, checkpointId: null, evalSeconds: 41.2, statedRate: 68 },
    { id: 9, attemptId: 412, file: 'per_episode.json', rollouts: 50, successes: 27, rate: 54, seedMin: 1000, seedMax: 1049, seedsContiguous: true, checkpointId: null, evalSeconds: 39.8, statedRate: 54 },
  ],
  files: [],
  notes: [],
  totals: { attempts: 0, evaluations: 2, rollouts: 100 },
};

describe('the review panel', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ reviewOpen: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ reviewOpen: false, fossils: { status: 'idle' } });
    delete (window as unknown as { kepler?: unknown }).kepler;
    window.location.hash = '';
  });

  it('opens on Cmd Shift R, toggling so the same key leaves it', () => {
    expect(commandFor({ key: 'r', metaKey: true, shiftKey: true }, { station: 'code', tempo: 'take', typing: false })).toEqual({
      kind: 'review',
    });
    useKeplerStore.getState().setReviewOpen(!useKeplerStore.getState().reviewOpen);
    expect(useKeplerStore.getState().reviewOpen).toBe(false);
  });

  it('says no folder is open rather than showing an empty queue', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => {
      root.render(<ReviewPanel />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-review]')?.getAttribute('data-review')).toBe('empty');
    expect(container.querySelector('[data-review-summary]')?.textContent).toBe(
      'no folder is open, so there is nothing to review',
    );
    expect(container.querySelectorAll('[data-review-row]')).toHaveLength(0);
  });

  it('queues an unjudged episode above a settled claim, and spells out both absences', async () => {
    useKeplerStore.setState({ fossils: { status: 'ready', root: ROOT, index: INDEX } });
    const claims = vi.fn(async () => [
      {
        version: 1 as const,
        id: 'blake3-9f2c41ab77de',
        writtenAt: '2026-11-25T13:20:00.000Z',
        pins: [],
        missing: [],
        status: 'complete' as const,
        number: {
          metric: 'success rate',
          successes: 50,
          trials: 74,
          rate: 0.68,
          low: 0.54,
          high: 0.79,
          confidence: 0.95,
          method: 'wilson-score',
          reported: 0.68,
          recomputed: 0.68,
          agrees: true,
        },
        design: { pairing: 'unpaired' as const, stopping: 'fixed-horizon' as const, strata: 2, preregistered: true },
        referenceSetRoot: ROOT,
        assisted_by: null,
        proposals: [],
        incompleteReason: null,
        exclusions: [],
        exclusionsSentence: null,
      },
    ]);
    (window as unknown as { kepler: unknown }).kepler = { claims, verdicts: vi.fn(async () => []), attempts: vi.fn(async () => []) };
    await act(async () => {
      root.render(<ReviewPanel />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const rows = [...container.querySelectorAll('[data-review-row]')];
    expect(rows.map((row) => row.getAttribute('data-kind'))).toEqual(['episode', 'episode', 'claim']);
    expect(rows.map((row) => row.getAttribute('data-band'))).toEqual(['2', '2', '4']);
    // `not reviewed` is the sentence, in the row's own voice, and never a zero.
    expect(rows[0]!.textContent).toContain(NOT_REVIEWED);
    expect(rows[0]!.textContent).toContain('evidence a written claim rests on');
    // A claim carries the same sentence an episode does until somebody judges it.
    expect(rows[2]!.textContent).toContain(NOT_REVIEWED);
    expect(container.querySelector('[data-review-summary]')?.textContent).toBe(
      '3 waiting · 2 evidence a written claim rests on · 1 nothing written depends on it',
    );
  });

  it('takes a judged claim out of the queue and counts it in the footer', async () => {
    useKeplerStore.setState({ fossils: { status: 'ready', root: ROOT, index: INDEX } });
    const claimId = 'blake3-9f2c41ab77de';
    const claims = vi.fn(async () => [
      {
        version: 1 as const,
        id: claimId,
        writtenAt: '2026-11-25T13:20:00.000Z',
        pins: [{ name: 'evidence' as const, value: 'blake3-evidence', why: 'the takes' }],
        missing: [],
        status: 'complete' as const,
        number: {
          metric: 'success rate',
          successes: 50,
          trials: 74,
          rate: 0.68,
          low: 0.54,
          high: 0.79,
          confidence: 0.95,
          method: 'wilson-score',
          reported: 0.68,
          recomputed: 0.68,
          agrees: true,
        },
        design: { pairing: 'unpaired' as const, stopping: 'fixed-horizon' as const, strata: 2, preregistered: true },
        referenceSetRoot: ROOT,
        assisted_by: null,
        proposals: [],
        incompleteReason: null,
        exclusions: [],
        exclusionsSentence: null,
      },
    ]);
    const judged = {
      id: 'v-1',
      target: { kind: 'claim' as const, id: claimId, evidence: 'blake3-evidence' },
      value: 'fail' as const,
      reason: 'number-disagrees' as const,
      actor: 'aly',
      at: '2026-11-25T14:00:00.000Z',
      supersedes: null,
    };
    (window as unknown as { kepler: unknown }).kepler = {
      claims,
      verdicts: vi.fn(async () => [{ target: judged.target, current: judged, history: [judged] }]),
      attempts: vi.fn(async () => []),
    };
    await act(async () => {
      root.render(<ReviewPanel />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const rows = [...container.querySelectorAll('[data-review-row]')];
    // A decided claim is not somebody to see: it leaves the queue, and the footer says where it went.
    expect(rows.map((row) => row.getAttribute('data-kind'))).not.toContain('claim');
    expect(container.querySelector('[data-review-summary]')?.textContent).toContain('1 claim judged, in the feed');
  });

  describe('judging a claim from its row', () => {
    const claimId = 'blake3-9f2c41ab77de';

    const claim = {
      version: 1 as const,
      id: claimId,
      writtenAt: '2026-11-25T13:20:00.000Z',
      pins: [{ name: 'evidence' as const, value: 'blake3-evidence', why: 'the takes' }],
      missing: [],
      status: 'complete' as const,
      number: {
        metric: 'success rate',
        successes: 50,
        trials: 74,
        rate: 0.68,
        low: 0.54,
        high: 0.79,
        confidence: 0.95,
        method: 'wilson-score',
        reported: 0.68,
        recomputed: 0.68,
        agrees: true,
      },
      design: { pairing: 'unpaired' as const, stopping: 'fixed-horizon' as const, strata: 2, preregistered: true },
      referenceSetRoot: '/lab/lerobot/pusht',
      assisted_by: null,
      proposals: [],
      incompleteReason: null,
      exclusions: [],
      exclusionsSentence: null,
    };

    async function openPanel(): Promise<void> {
      useKeplerStore.setState({ fossils: { status: 'ready', root: '/lab/lerobot/pusht', index: INDEX } });
      (window as unknown as { kepler: unknown }).kepler = {
        claims: vi.fn(async () => [claim]),
        verdicts: vi.fn(async () => []),
        attempts: vi.fn(async () => []),
      };
      await act(async () => {
        root.render(<ReviewPanel />);
        await Promise.resolve();
        await Promise.resolve();
      });
    }

    /** The store's own writer, replaced with one that answers the way the channel does. */
    function stubWriter(answer: (input: unknown) => Promise<unknown>): ReturnType<typeof vi.fn> {
      const writer = vi.fn(answer);
      useKeplerStore.setState({ recordVerdict: writer as never });
      return writer;
    }

    it('offers the closed list of claim reasons, in a person’s words', async () => {
      await openPanel();
      const open = container.querySelector('[data-judge]') as HTMLButtonElement;
      expect(open.textContent).toBe('judge this claim');
      // An episode row records a judgement somewhere else, so it carries no control here.
      expect(container.querySelectorAll('[data-judge]')).toHaveLength(1);

      act(() => open.click());
      const reasons = [...container.querySelectorAll('[data-reason]')].map((button) => button.textContent);
      expect(reasons).toEqual([
        'the claim and its evidence agree',
        'the number and its own evidence disagree',
        'the claim names no evidence to stand on',
        'the claim is missing pins it needs',
        'the reference set moved after the number was written',
      ]);
    });

    it('records claim-holds as a pass, and the row leaves the queue for the feed', async () => {
      await openPanel();
      const writer = stubWriter(async (input: unknown) => ({
        id: 'v-1',
        ...(input as object),
        target: { kind: 'claim', id: claimId, evidence: 'blake3-evidence' },
        at: '2026-11-25T14:00:00.000Z',
        supersedes: null,
      }));

      act(() => (container.querySelector('[data-judge]') as HTMLButtonElement).click());
      await act(async () => {
        (container.querySelector('[data-reason="claim-holds"]') as HTMLButtonElement).click();
        await Promise.resolve();
      });
      expect(writer).toHaveBeenCalledWith(
        expect.objectContaining({
          target: { kind: 'claim', id: claimId, evidence: null },
          value: 'pass',
          reason: 'claim-holds',
          actor: 'operator',
        }),
      );

      // The row leaves the queue and the footer says where it went, because the record says so.
      expect(container.querySelectorAll(`[data-review-row="claim:${claimId}"]`)).toHaveLength(0);
      expect(container.querySelector('[data-review-summary]')?.textContent).toContain('1 claim judged, in the feed');
      const feed = [...container.querySelectorAll('[data-feed="verdict"]')].map((entry) => entry.textContent);
      expect(feed.some((line) => line?.includes('verdict pass'))).toBe(true);
    });

    it('records a reason that means the claim is wrong as a failure', async () => {
      await openPanel();
      const writer = stubWriter(async (input: unknown) => ({
        id: 'v-2',
        ...(input as object),
        target: { kind: 'claim', id: claimId, evidence: 'blake3-evidence' },
        at: '2026-11-25T14:01:00.000Z',
        supersedes: null,
      }));
      act(() => (container.querySelector('[data-judge]') as HTMLButtonElement).click());
      await act(async () => {
        (container.querySelector('[data-reason="number-disagrees"]') as HTMLButtonElement).click();
        await Promise.resolve();
      });
      expect(writer).toHaveBeenCalledWith(
        expect.objectContaining({ value: 'fail', reason: 'number-disagrees' }),
      );
    });

    it('shows the channel’s refusal and keeps the row when a judgement cannot be recorded', async () => {
      await openPanel();
      stubWriter(async () => {
        throw new Error('this folder holds no claim blake3-9f2c41ab77de, so there is nothing to judge');
      });

      act(() => (container.querySelector('[data-judge]') as HTMLButtonElement).click());
      await act(async () => {
        (container.querySelector('[data-reason="evidence-missing"]') as HTMLButtonElement).click();
        await Promise.resolve();
      });

      expect(container.querySelector('[data-review-refusal]')?.textContent).toContain('there is nothing to judge');
      // The row is still waiting, because nothing was recorded.
      expect(container.querySelectorAll('[data-review-row="claim:' + claimId + '"]')).toHaveLength(1);
    });
  });

  it('shows the record it read, with the interval on the claim line', async () => {
    useKeplerStore.setState({ fossils: { status: 'ready', root: ROOT, index: INDEX } });
    (window as unknown as { kepler: unknown }).kepler = {
      claims: vi.fn(async () => []),
      verdicts: vi.fn(async () => [
        {
          target: { kind: 'episode' as const, id: 7 },
          current: {
            id: 'v-2',
            target: { kind: 'episode' as const, id: 7 },
            value: 'pass' as const,
            reason: 'grasp-slipped' as const,
            actor: 'aly',
            at: '2026-11-25T18:58:11.000Z',
            supersedes: 'v-1',
          },
          history: [],
        },
      ]),
      attempts: vi.fn(async () => [
        { id: '413', state: 'exited' as const, plan: { argv: [], attemptId: '413', configFile: '/lab/rollout.json' }, recordedAt: '2026-11-25T18:40:00.000Z', exitCode: 0 },
      ]),
    };
    await act(async () => {
      root.render(<ReviewPanel />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const feed = [...container.querySelectorAll('[data-feed]')];
    expect(feed.map((entry) => entry.getAttribute('data-feed'))).toEqual(['verdict', 'attempt']);
    expect(feed[0]!.textContent).toContain('verdict pass · episode 7 · grasp-slipped · aly');
    // Stamped from UTC parts: the minute the record holds, not the reader's minute.
    expect(feed[0]!.textContent).toContain('25 Nov 18:58');
    expect(feed[1]!.textContent).toContain('attempt 413 · exited · rollout.json');
    // The judged episode is out of the queue and in the stream, which is where a decision belongs.
    expect(container.querySelectorAll('[data-review-row]')).toHaveLength(1);
    expect(container.querySelector('[data-feed-absence]')?.textContent).toBe(SIGNATURE_ABSENCE);
  });

  it('captures from the fixture without a ledger, in the four bands the record can produce', async () => {
    window.location.hash = '#review=fixture';
    await act(async () => {
      root.render(<ReviewPanel />);
      await Promise.resolve();
    });
    const rows = [...container.querySelectorAll('[data-review-row]')];
    expect(rows.map((row) => row.getAttribute('data-band'))).toEqual(['1', '2', '2', '3', '4']);
    expect(rows[0]!.textContent).toContain('a written claim the record contradicts');
    expect(rows[3]!.textContent).toContain('a refused claim');
    expect(rows[0]!.textContent).toContain('the author wrote 79.0% and this build recomputes 72.6%');
    // A judged episode (7) is history, not queue.
    expect(rows.some((row) => row.getAttribute('data-review-row') === 'episode:7')).toBe(false);
    expect(container.querySelector('[data-review-summary]')?.textContent).toBe(
      '5 waiting · 1 a written claim the record contradicts · 2 evidence a written claim rests on · 1 a refused claim · 1 nothing written depends on it',
    );
    expect(container.querySelectorAll('[data-feed]').length).toBeGreaterThan(3);
  });
});
