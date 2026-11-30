import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentPane } from '../src/renderer/src/stations/code/AgentPane.tsx';
import { commandWord, diffRows, parseRule, toneOf, undoLine, verbOf } from '../src/renderer/src/stations/code/agent.ts';
import type { CodeCommand, CodePaneState, CodeProposal, TranscriptEntry } from '../src/shared/code.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROPOSAL: CodeProposal = {
  id: 'c-1',
  runId: 'a-1',
  file: 'rewards/reach.py',
  kind: 'create',
  before: null,
  after: 'def reward(d: float) -> float:\n    return 1.0 if d <= 0.05 else 0.0\n',
  diff: [
    '--- /dev/null',
    '+++ b/rewards/reach.py',
    '@@ -0,0 +1,2 @@',
    '+def reward(d: float) -> float:',
    '+    return 1.0 if d <= 0.05 else 0.0',
  ].join('\n'),
  additions: 2,
  deletions: 0,
  state: 'pending',
  reason: null,
  at: '2026-11-30T07:00:00.000Z',
};

const COMMAND: CodeCommand = {
  id: 'x-1',
  runId: 'a-1',
  command: 'python -m pytest tests/test_reward.py',
  cwd: '/tmp/robot',
  state: 'awaiting-approval',
  approvedBy: null,
  refusal: null,
  exitCode: null,
  output: '',
  startedAt: null,
  endedAt: null,
  timeoutMs: 120_000,
  sandbox: { kind: 'sandbox-exec', network: false, note: null },
};

function entry(seq: number, kind: TranscriptEntry['kind'], say: string, data: Record<string, unknown> = {}): TranscriptEntry {
  return { seq, runId: 'a-1', at: '2026-11-30T07:00:00.000Z', kind, say, data };
}

function stateWith(entries: readonly TranscriptEntry[], overrides: Partial<CodePaneState> = {}): CodePaneState {
  return {
    runId: 'a-1',
    running: false,
    entries,
    proposals: [PROPOSAL],
    commands: [COMMAND],
    undo: [{ id: 'w-1', file: 'rewards/reach.py', kind: 'create', at: '2026-11-30T07:00:00.000Z', undoneAt: null }],
    rules: [{ id: 'print', shows: 'pwd', startsWith: ['pwd'], never: [] }],
    awaiting: { proposal: 'c-1', command: 'x-1' },
    ...overrides,
  };
}

describe('the three shapes are three different things', () => {
  it('tags a sentence, a diff and a command as themselves', () => {
    expect(toneOf('prose')).toBe('said');
    expect(toneOf('read')).toBe('did');
    expect(toneOf('refusal')).toBe('refused');
    expect(verbOf('prose')).toBe('said');
    expect(verbOf('write')).toBe('wrote');
    expect(verbOf('command-exit')).toBe('exited');
  });

  it('splits a diff into rows a person reads, with the file headers kept apart from the content', () => {
    expect(diffRows(PROPOSAL.diff).map((row) => row.kind)).toEqual(['file', 'file', 'hunk', 'add', 'add']);
    expect(diffRows('-old line\n+new line')).toEqual([
      { kind: 'del', text: 'old line' },
      { kind: 'add', text: 'new line' },
    ]);
  });

  it('words a command state rather than leaving it to a colour', () => {
    expect(commandWord('awaiting-approval', null)).toEqual({ label: 'waiting for you', tone: 'waiting' });
    expect(commandWord('exited', 0)).toEqual({ label: 'exited 0', tone: 'ok' });
    expect(commandWord('exited', 2)).toEqual({ label: 'exited 2', tone: 'bad' });
    expect(commandWord('timed-out', null).label).toBe('timed out');
  });

  it('counts what undo would restore, and says nothing when there is nothing', () => {
    expect(undoLine({ undo: [] })).toBe('no write in this run to undo');
    expect(undoLine({ undo: [{ id: 'a', file: 'x.py', kind: 'modify', at: '', undoneAt: null }] })).toBe(
      '1 write can be undone · last: x.py (modify)',
    );
    const undone = [{ id: 'a', file: 'x.py', kind: 'modify' as const, at: '', undoneAt: '2026-11-30T07:01:00.000Z' }];
    expect(undoLine({ undo: undone })).toBe('no write in this run to undo');
  });

  it('drops an empty rule line instead of saving a rule that matches everything', () => {
    expect(parseRule('r1', '   ')).toBeNull();
    expect(parseRule('r1', ' pnpm typecheck ')).toEqual({
      id: 'r1',
      shows: 'pnpm typecheck',
      startsWith: ['pnpm', 'typecheck'],
      never: [';', '|', '>', '<', '&', '$('],
    });
  });
});

describe('the pane', () => {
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

  function render(props: Partial<Parameters<typeof AgentPane>[0]> = {}): void {
    act(() =>
      root.render(
        <AgentPane
          state={stateWith([entry(1, 'prose', 'I will add a sparse reach reward and then run the test.'), entry(2, 'proposal', 'proposed a new file: rewards/reach.py (+2 −0)', { id: 'c-1', file: 'rewards/reach.py', additions: 2, deletions: 0, diff: PROPOSAL.diff }), entry(3, 'command-asked', 'asked to run', { id: 'x-1', command: COMMAND.command })])}
          onAccept={vi.fn()}
          onReject={vi.fn()}
          onEdit={vi.fn()}
          onUndo={vi.fn()}
          onAnswer={vi.fn()}
          onCancel={vi.fn()}
          onRules={vi.fn()}
          {...props}
        />,
      ),
    );
  }

  it('renders a sentence, a diff and a command as three distinct elements', () => {
    render();
    // Prose is the body face, marked as said.
    const said = container.querySelector('[data-agent-row="prose"]');
    expect(said?.textContent).toContain('I will add a sparse reach reward');
    expect(said?.querySelector('.agent-prose')?.tagName).toBe('P');

    // The proposal is a diff with counted rows, not a paragraph.
    const diff = container.querySelector('[data-agent-row="proposal"]');
    expect(diff).not.toBeNull();
    const rows = [...container.querySelectorAll('[data-diff-row]')].map((row) => row.getAttribute('data-diff-row'));
    expect(rows).toEqual(['file', 'file', 'hunk', 'add', 'add']);
    expect(container.querySelector('[data-diff-row="add"]')?.textContent).toContain('def reward(d: float)');

    // The command is a prompt line with a state word and its own buttons.
    const command = container.querySelector('[data-agent-command="x-1"]');
    expect(command?.querySelector('[data-agent-prompt]')?.textContent).toContain('python -m pytest');
    expect(command?.querySelector('[data-command-word]')?.textContent).toBe('waiting for you');
    expect(command?.querySelector('[data-agent-approve]')).not.toBeNull();
    expect(command?.querySelector('[data-agent-refuse]')).not.toBeNull();
  });

  it('accepts, rejects with a reason, and edits, through the calls it was given', () => {
    const onAccept = vi.fn();
    const onReject = vi.fn();
    const onEdit = vi.fn();
    render({ onAccept, onReject, onEdit });

    const accept = container.querySelector('[data-agent-accept]');
    act(() => (accept as HTMLButtonElement).click());
    expect(onAccept).toHaveBeenCalledWith('c-1');

    const reason = container.querySelector('[data-agent-reject-reason]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(reason, 'the radius should be a parameter');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => (container.querySelector('[data-agent-reject]') as HTMLButtonElement).click());
    expect(onReject).toHaveBeenCalledWith('c-1', 'the radius should be a parameter');

    // Edit opens the text the person would change, and saving hands back the edited text.
    act(() => (container.querySelector('[data-agent-edit]') as HTMLButtonElement).click());
    const area = container.querySelector('[data-agent-edit-text]') as HTMLTextAreaElement;
    expect(area.value).toBe(PROPOSAL.after ?? '');
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(area, 'def reward(d: float) -> float:\n    return 0.0\n');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => (container.querySelector('[data-agent-edit-save]') as HTMLButtonElement).click());
    expect(onEdit).toHaveBeenCalledWith('c-1', 'def reward(d: float) -> float:\n    return 0.0\n');
  });

  it('answers a command ask with yes or no, and cancels one that is running', () => {
    const onAnswer = vi.fn();
    const onCancel = vi.fn();
    render({ onAnswer, onCancel, state: stateWith([entry(1, 'command-asked', 'asked', { id: 'x-1', command: COMMAND.command })]) });
    act(() => (container.querySelector('[data-agent-approve]') as HTMLButtonElement).click());
    expect(onAnswer).toHaveBeenCalledWith('x-1', true, '');

    const why = container.querySelector('[data-agent-refuse-reason]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(why, 'the environment is not built');
      why.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => (container.querySelector('[data-agent-refuse]') as HTMLButtonElement).click());
    expect(onAnswer).toHaveBeenLastCalledWith('x-1', false, 'the environment is not built');

    // A running command offers "Stop it", which is the only way a person ends one early.
    render({
      onAnswer,
      onCancel,
      state: stateWith([entry(1, 'command-asked', 'asked', { id: 'x-1', command: COMMAND.command })], {
        commands: [{ ...COMMAND, state: 'running', approvedBy: 'person', startedAt: '2026-11-30T07:00:00.000Z', output: 'collected 3 items\n' }],
      }),
    });
    expect(container.querySelector('[data-agent-output]')?.textContent).toContain('collected 3 items');
    act(() => (container.querySelector('[data-agent-cancel-command]') as HTMLButtonElement).click());
    expect(onCancel).toHaveBeenCalledWith('x-1');
  });

  it('shows a refusal by its sentence and the rule that let a command run', () => {
    render({
      state: stateWith([
        entry(1, 'refusal', 'this command runs `sudo`, which would act as the administrator of this machine', {}),
        entry(2, 'command-exit', '`pwd` exited 0', {}),
      ]),
    });
    expect(container.querySelector('[data-agent-row="refusal"]')?.textContent).toContain('would act as the administrator');
  });

  it('disables undo when nothing can be undone, and says so rather than showing an empty button', () => {
    render({ state: stateWith([], { undo: [] }) });
    const button = container.querySelector('[data-agent-undo-button]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(container.querySelector('[data-agent-undo]')?.textContent).toBe('no write in this run to undo');
  });

  it('says the record is empty rather than showing a blank panel, and explains an unreadable record', () => {
    render({ state: stateWith([], { proposals: [], commands: [] }) });
    expect(container.textContent).toContain('this run has not done anything yet');

    act(() =>
      root.render(
        <AgentPane
          state={null}
          refusal="the record could not be read"
          onAccept={vi.fn()}
          onReject={vi.fn()}
          onEdit={vi.fn()}
          onUndo={vi.fn()}
          onAnswer={vi.fn()}
          onCancel={vi.fn()}
          onRules={vi.fn()}
        />,
      ),
    );
    expect(container.textContent).toContain('the record could not be read');
  });
});
