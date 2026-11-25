import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Verdict, VerdictState } from '../src/shared/verdict.ts';
import { AuditStrip } from '../src/renderer/src/stations/audit/AuditStrip.tsx';
import { DEMO_AUDIT } from '../src/renderer/src/stations/audit/canned.ts';
import { flaggedEpisodes } from '../src/renderer/src/stations/audit/audit.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/tmp/lab';
const FIRST = flaggedEpisodes(DEMO_AUDIT)[0]?.episode as number;

function row(overrides: Partial<Verdict>): Verdict {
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

function ready(root: string): void {
  useKeplerStore.setState({
    verdicts: [],
    fossils: { status: 'ready', root, index: { root } } as never,
    dataset: { status: 'idle' },
  });
}

async function mount(container: HTMLDivElement): Promise<Root> {
  const root = createRoot(container);
  await act(async () => {
    root.render(<AuditStrip report={DEMO_AUDIT} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return root;
}

describe('the ring reads the record, not the session', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
  });

  afterEach(() => {
    if (root !== null) {
      act(() => root?.unmount());
    }
    container.remove();
    vi.restoreAllMocks();
  });

  it('marks a row judged in a folder before this window opened', async () => {
    const verdicts = vi.fn(async (): Promise<VerdictState[]> => [
      { target: { kind: 'episode', id: FIRST }, current: row({}), history: [row({})] },
    ]);
    (window as unknown as { kepler: unknown }).kepler = { verdicts };
    ready(ROOT);

    root = await mount(container);

    expect(verdicts).toHaveBeenCalledWith({ root: ROOT });
    const marked = container.querySelector(`.audit-row[data-episode="${FIRST}"]`);
    expect(marked?.getAttribute('data-judged')).toBe('fail');
    expect(marked?.querySelector('.audit-judgement')).not.toBeNull();
  });

  it('marks it from the judgement in force, not the first row ever written', async () => {
    const first = row({ id: 'v1', value: 'fail', reason: 'camera-stall' });
    const second = row({ id: 'v2', value: 'warn', reason: 'cut-short', supersedes: 'v1' });
    (window as unknown as { kepler: unknown }).kepler = {
      verdicts: vi.fn(async (): Promise<VerdictState[]> => [
        { target: { kind: 'episode', id: FIRST }, current: second, history: [first, second] },
      ]),
    };
    ready(ROOT);

    root = await mount(container);

    expect(
      container.querySelector(`.audit-row[data-episode="${FIRST}"]`)?.getAttribute('data-judged'),
    ).toBe('warn');
  });

  it('leaves a mark this session recorded alone when the read fails', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      verdicts: vi.fn(async () => {
        throw new Error('the ledger could not be read');
      }),
    };
    ready(ROOT);
    useKeplerStore.setState({ verdicts: [row({})] });

    root = await mount(container);

    // A broken read is not an unjudged folder: the mark stays.
    expect(container.querySelector('.audit-judgement')).not.toBeNull();
    expect(container.querySelector('.audit-verdict-refusal')).toBeNull();
  });

  it('drops a read that lands after the operator opened another folder', async () => {
    let deliver: (states: VerdictState[]) => void = () => undefined;
    const pending = new Promise<VerdictState[]>((resolve) => {
      deliver = resolve;
    });
    (window as unknown as { kepler: unknown }).kepler = {
      // The first folder's read is slow; the second folder's answers at once and
      // knows nobody judged it.
      verdicts: vi.fn((request: { root: string }) =>
        request.root === ROOT ? pending : Promise.resolve([]),
      ),
    };
    ready(ROOT);

    root = await mount(container);

    // The operator opens a second folder while the first read is still out.
    ready('/tmp/other');
    await act(async () => {
      deliver([{ target: { kind: 'episode', id: FIRST }, current: row({}), history: [row({})] }]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(useKeplerStore.getState().verdicts).toEqual([]);
    expect(container.querySelector('.audit-judgement')).toBeNull();
  });
});
