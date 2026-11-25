import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VERDICT_REASONS, type Verdict } from '../src/shared/verdict.ts';
import { AuditStrip } from '../src/renderer/src/stations/audit/AuditStrip.tsx';
import { DEMO_AUDIT } from '../src/renderer/src/stations/audit/canned.ts';
import { judgedEpisodes, sentenceFor } from '../src/renderer/src/stations/audit/reasons.ts';
import { flaggedEpisodes } from '../src/renderer/src/stations/audit/audit.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/tmp/lab';

const FIRST = flaggedEpisodes(DEMO_AUDIT)[0]?.episode as number;

function stored(overrides: Partial<Verdict> = {}): Verdict {
  return {
    id: 'v1',
    target: { kind: 'episode', id: FIRST },
    value: 'fail',
    reason: 'camera-stall',
    actor: 'operator',
    at: '2026-11-25T12:00:00.000Z',
    supersedes: null,
    ...overrides,
  };
}

function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

describe('the reason list is a closed vocabulary a person reads', () => {
  it('says what every code means, in words rather than a code', () => {
    for (const code of VERDICT_REASONS) {
      const sentence = sentenceFor(code);
      expect(sentence.length).toBeGreaterThan(12);
      expect(sentence).not.toContain(code);
    }
  });

  it('keeps the current judgement of an episode when a later one supersedes it', () => {
    const first = stored();
    const second = stored({ id: 'v2', reason: 'grasp-slipped', supersedes: 'v1' });
    const judged = judgedEpisodes([first, second]);
    expect(judged.get(FIRST)?.id).toBe('v2');
    // Both rows are still in the ledger: an override is a second row, not an edit.
    expect([first, second]).toHaveLength(2);
  });
});

describe('the V gesture on a flagged row', () => {
  let container: HTMLDivElement;
  let root: Root;
  let verdict: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    verdict = vi.fn(async (request: unknown) => stored({ reason: 'camera-stall' }));
    (window as unknown as { kepler: unknown }).kepler = { verdict };
    useKeplerStore.setState({
      verdicts: [],
      fossils: { status: 'ready', root: ROOT, index: { root: ROOT } } as never,
      dataset: { status: 'idle' },
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<AuditStrip report={DEMO_AUDIT} />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('opens on V, records on Enter, and marks the row with the one human ring', async () => {
    expect(container.querySelectorAll('.audit-reasons')).toHaveLength(0);
    press('v');
    const list = container.querySelector('.audit-reasons');
    expect(list).not.toBeNull();
    // Read as sentences, one option per code, in the vocabulary's own order.
    const options = [...container.querySelectorAll('.audit-reason')];
    expect(options).toHaveLength(VERDICT_REASONS.length);
    expect(options.map((option) => option.textContent)).toEqual(
      VERDICT_REASONS.map((code) => sentenceFor(code)),
    );

    press('ArrowDown');
    expect(container.querySelector('.audit-reason.is-current')?.getAttribute('data-reason')).toBe(
      VERDICT_REASONS[1],
    );

    await act(async () => {
      press('Enter');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const request = verdict.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(request['root']).toBe(ROOT);
    expect(request['reason']).toBe(VERDICT_REASONS[1]);
    expect(request['value']).toBe('fail');
    expect(request['actor']).toBe('operator');
    expect(request['supersedes']).toBeNull();
    expect(container.querySelector('.audit-reasons')).toBeNull();

    const row = container.querySelector(`.audit-row[data-episode="${FIRST}"]`);
    expect(row?.getAttribute('data-judged')).toBe('fail');
    const ring = row?.querySelector('.audit-judgement');
    expect(ring).not.toBeNull();
    expect(ring?.getAttribute('aria-label')).toContain('a person judged this episode');
  });

  it('records when Down and Enter arrive in the same tick', async () => {
    // A harness presses keys back to back. While the handler was re-attached on every
    // cursor move, the Enter landed in the gap and was lost: the list closed looking
    // recorded and the ledger had no new row.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(verdict).toHaveBeenCalledTimes(1);
    const request = verdict.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(request['reason']).toBe(VERDICT_REASONS[1]);
    expect(container.querySelector('.audit-reasons')).toBeNull();
  });

  it('leaves nothing behind on Escape', async () => {
    press('v');
    press('Escape');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector('.audit-reasons')).toBeNull();
    expect(verdict).not.toHaveBeenCalled();
    expect(useKeplerStore.getState().verdicts).toEqual([]);
    // No ring, because nothing was recorded.
    expect(container.querySelector('.audit-judgement')).toBeNull();
  });

  it('adds the mark without moving anything else on the row', async () => {
    const row = container.querySelector(`.audit-row[data-episode="${FIRST}"]`) as HTMLLIElement;
    const before = [...row.querySelectorAll('.audit-open > span')].map((span) => span.textContent);
    const columns = getComputedStyle(row.querySelector('.audit-open') as Element).gridTemplateColumns;

    press('v');
    await act(async () => {
      press('Enter');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // The same three fields, the same grid: the ring is out of the flow.
    expect([...row.querySelectorAll('.audit-open > span')].map((span) => span.textContent)).toEqual(before);
    expect(getComputedStyle(row.querySelector('.audit-open') as Element).gridTemplateColumns).toBe(columns);
    expect(row.querySelector('.audit-judgement')?.previousElementSibling?.className).toContain('audit-open');
  });

  it('names the refusal instead of pretending the judgement was recorded', async () => {
    verdict.mockRejectedValueOnce(new Error('a scan is running; wait for it to finish before opening another folder'));
    press('v');
    await act(async () => {
      press('Enter');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const refusal = container.querySelector('.audit-verdict-refusal');
    expect(refusal?.textContent).toContain('a scan is running');
    expect(useKeplerStore.getState().verdicts).toEqual([]);
    // The row is unmarked, since no verdict exists to mark it with.
    expect(container.querySelector('.audit-judgement')).toBeNull();
  });

  it('records the row the cursor is on, not the first row in the report', async () => {
    const rows = flaggedEpisodes(DEMO_AUDIT);
    press('j');
    press('v');
    await act(async () => {
      press('Enter');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const request = verdict.mock.calls[0]?.[0] as { target: { id: number } };
    expect(request.target.id).toBe(rows[1]?.episode);
  });
});
