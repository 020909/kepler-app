// @vitest-environment jsdom
/**
 * The agent dock's three panes, and the rule that nothing lives behind a keystroke.
 *
 * A run's record is one list of rows, and a person reads it three ways: as the conversation it was,
 * as the changes it asked to make, and as the calls with the gate's verdict on each. The three are
 * tabs rather than a hidden mode, so the assertion that matters is that exactly one pane is drawn at
 * a time, that all three are named on screen, and that every control the pane offers is visible from
 * the pane it belongs to.
 *
 * The rows below are the real `TranscriptEntry` shape, built the way the main process writes them:
 * a `propose_edit` call with a patch, one with a whole file, and a read.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OperationPane } from '../src/renderer/src/components/OperationPane.tsx';
import { callsOf, proposedOf } from '../src/renderer/src/components/agent-panes.ts';
import { OPERATION_KIND } from '../src/shared/operation.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { TranscriptEntry } from '../src/shared/code.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function call(seq: number, tool: string, args: Record<string, unknown>, observation: string): TranscriptEntry {
  return {
    seq,
    runId: 'run-1',
    at: '2026-12-02T05:00:00.000Z',
    kind: OPERATION_KIND,
    say: `${tool} returned`,
    data: {
      id: `${tool}-${seq}`,
      tool,
      args,
      surface: 'the code pane',
      channel: 'kepler:agent:proposal',
      gate: { allowed: true, classification: 'read', ceiling: null },
      outcome: 'ok',
      observation,
      refusal: null,
      ms: 12,
    },
  };
}

const ROWS: readonly TranscriptEntry[] = [
  call(1, 'read_file', { file: 'envs/wrap.py' }, 'def make(seed: int) -> int:'),
  call(2, 'propose_edit', { file: 'envs/wrap.py', patch: '@@ -1 +1 @@\n-def make(seed: int) -> int:\n+def make(seed: int, gain: float = 1.0) -> int:' }, 'proposed a change to envs/wrap.py'),
  call(3, 'propose_edit', { file: 'scripts/train.py', content: 'lr = 1e-4\n' }, 'proposed replacing scripts/train.py'),
];

describe('the agent dock', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ operationOpen: true } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('names three panes and draws one of them', async () => {
    await act(async () => root.render(<OperationPane />));
    const tabs = [...container.querySelectorAll('[data-operation-tab]')].map((tab) => tab.textContent);
    expect(tabs.map((label) => (label ?? '').replace(/\s+\d+$/, ''))).toEqual(['Chat', 'Proposed diffs', 'Trace']);

    const drawn = (): string[] =>
      [...container.querySelectorAll('[data-operation-panel]')].map((pane) => pane.getAttribute('data-operation-panel') ?? '');
    expect(drawn()).toEqual(['chat']);

    for (const pane of ['diffs', 'trace', 'chat'] as const) {
      await act(async () => (container.querySelector(`[data-operation-tab="${pane}"]`) as HTMLButtonElement).click());
      expect(drawn(), pane).toEqual([pane]);
      const selected = [...container.querySelectorAll('[data-operation-tab][aria-selected="true"]')];
      expect(selected, pane).toHaveLength(1);
    }
  });

  it('keeps every action visible rather than behind a keystroke', async () => {
    await act(async () => root.render(<OperationPane />));
    const hidden = [...container.querySelectorAll('button')].filter((button) => button.hasAttribute('hidden'));
    expect(hidden).toHaveLength(0);
    // The two actions that matter are on screen in the pane they belong to.
    expect(container.querySelector('[data-operation-action="run"]')?.textContent).toBe('Run');
    expect(container.querySelector('[data-operation-action="stop"]')).not.toBeNull();
    expect(container.querySelector('[data-operation-tab="diffs"]')).not.toBeNull();
  });

  it('reads the record as calls in the trace, and as changes in the diffs', async () => {
    await act(async () => root.render(<OperationPane />));

    // With nothing recorded, the trace says so instead of showing an empty box.
    await act(async () => (container.querySelector('[data-operation-tab="trace"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-operation-panel="trace"]')?.textContent).toContain('No call has been made in this run');

    await act(async () => (container.querySelector('[data-operation-tab="diffs"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-operation-panel="diffs"]')?.textContent).toContain('No change has been proposed');
  });

  it('reads one record as calls and as the changes those calls asked for', () => {
    expect(callsOf(ROWS)).toHaveLength(3);
    const changes = proposedOf(ROWS);
    expect(changes.map((change) => change.file)).toEqual(['envs/wrap.py', 'scripts/train.py']);
    // A patch is shown as the diff it carries; a whole-file proposal says so rather than pretending
    // to have computed a diff nobody wrote.
    expect(changes[0]?.patch).toContain('+def make(seed: int, gain: float = 1.0)');
    expect(changes[1]?.wholeFile).toBe(true);
    expect(changes[1]?.patch).toBeNull();
    // A read is not a change, however much it names a file.
    expect(changes.some((change) => change.file === 'envs/wrap.py' && change.patch === null)).toBe(false);
  });
});
