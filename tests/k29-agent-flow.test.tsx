// @vitest-environment jsdom
/**
 * K29: the agent-window behaviours taken from Cursor, Devin and Antigravity, read from the store
 * and the DOM. Every task asked is a row in the sidebar with its own status; a run's rows land on its
 * own record while another task is read; a sentence typed while a run works is queued and starts when
 * the run ends; a failed run puts a card with Retry over the composer; back and forward walk the pages.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_LOOP, useLoopRun } from '../src/renderer/src/state/loop-run.ts';
import { askOrQueue, ensureQueueDrain } from '../src/renderer/src/state/loop-actions.ts';
import { ensureStationHistory, goBack, goForward, useStationHistory } from '../src/renderer/src/state/history.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { ago } from '../src/renderer/src/stations/loop/loop.ts';
import { LoopStation } from '../src/renderer/src/stations/loop/LoopStation.tsx';
import type { ExperimentStep, Trial } from '../src/shared/experiment.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const step = (name: ExperimentStep['step']): ExperimentStep => ({ step: name, status: 'ran', sentence: `${name} done`, ms: 5, data: {} });

const flush = async (): Promise<void> => {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
};

describe('tasks', () => {
  beforeEach(() => useLoopRun.setState({ ...IDLE_LOOP }));

  it('keeps every task asked, newest first, and lands a run on its own record while another is open', () => {
    const store = useLoopRun.getState();
    store.begin('first');
    store.checked('ok', [step('parse')], false);
    store.started();
    const first = useLoopRun.getState().runningId;
    expect(first).not.toBeNull();

    // The person goes back to an empty Home while the first run works.
    useLoopRun.getState().newTask();
    expect(useLoopRun.getState().phase).toBe('idle');
    useLoopRun.getState().row(step('reachability'), 1);
    // The row went to the first task's record and not into the empty view.
    expect(useLoopRun.getState().rows).toHaveLength(0);
    expect(useLoopRun.getState().tasks[0]?.rows.map((row) => row.step)).toEqual(['parse', 'reachability']);

    useLoopRun.getState().failed('the simulator stopped');
    expect(useLoopRun.getState().runningId).toBeNull();
    expect(useLoopRun.getState().tasks[0]?.phase).toBe('failed');

    useLoopRun.getState().open(first as string);
    expect(useLoopRun.getState().asked).toBe('first');
    expect(useLoopRun.getState().detail).toBe('the simulator stopped');

    useLoopRun.getState().remove(first as string);
    expect(useLoopRun.getState().tasks).toHaveLength(0);
    expect(useLoopRun.getState().phase).toBe('idle');
  });

  it('never removes the task whose run is in flight', () => {
    useLoopRun.getState().begin('working');
    const id = useLoopRun.getState().runningId as string;
    useLoopRun.getState().remove(id);
    expect(useLoopRun.getState().tasks).toHaveLength(1);
  });

  it('prints relative time the way the agent lists do', () => {
    expect(ago(1_000, 10_000)).toBe('now');
    expect(ago(0, 5 * 60_000)).toBe('5m ago');
    expect(ago(0, 3 * 3_600_000)).toBe('3h ago');
    expect(ago(0, 2 * 86_400_000)).toBe('2d ago');
  });
});

describe('queue', () => {
  let finish: (trial: Trial) => void = () => undefined;

  beforeEach(() => {
    useLoopRun.setState({ ...IDLE_LOOP });
    (globalThis as unknown as { kepler: unknown }).kepler = {
      checkExperiment: vi.fn(async () => ({ sentence: 'ok', steps: [step('parse')], refused: null })),
      runExperiment: vi.fn(
        () =>
          new Promise<Trial>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    ensureQueueDrain();
  });

  afterEach(() => {
    delete (globalThis as unknown as { kepler?: unknown }).kepler;
  });

  it('queues a sentence typed while a run works and starts it when the run ends', async () => {
    expect(askOrQueue('first')).toBe('started');
    await flush();
    expect(useLoopRun.getState().phase).toBe('running');

    expect(askOrQueue('second')).toBe('queued');
    expect(useLoopRun.getState().queued).toBe('second');
    expect(useLoopRun.getState().tasks).toHaveLength(1);

    finish({ steps: [step('parse')], sentence: 'done' } as unknown as Trial);
    await flush();
    await flush();
    expect(useLoopRun.getState().queued).toBeNull();
    expect(useLoopRun.getState().tasks.map((task) => task.asked)).toEqual(['second', 'first']);
    expect(useLoopRun.getState().tasks[1]?.phase).toBe('done');
  });

  it('asks nothing for an empty sentence', () => {
    expect(askOrQueue('   ')).toBe('empty');
    expect(useLoopRun.getState().tasks).toHaveLength(0);
  });
});

describe('the Home thread', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useLoopRun.setState({ ...IDLE_LOOP });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('puts a failed run on a card over the composer with Retry, and lists only work that happened', async () => {
    useLoopRun.getState().begin('pick up the cup');
    useLoopRun.getState().checked('ok', [step('parse'), step('reachability')], false);
    useLoopRun.getState().started();
    await act(async () => root.render(<LoopStation />));
    // While the run works, steps that have not started are not listed.
    const shown = [...container.querySelectorAll('[data-loop-step]')].map((element) => element.getAttribute('data-state'));
    expect(shown).toEqual(['ran', 'ran', 'running']);

    act(() => useLoopRun.getState().failed('the simulator stopped'));
    const card = container.querySelector('[data-loop-error]');
    expect(card?.textContent).toContain('Run failed');
    expect(card?.querySelector('[data-loop-detail]')?.textContent).toBe('the simulator stopped');
    expect(card?.querySelector('[data-loop-retry]')).not.toBeNull();

    act(() => (card?.querySelector('[aria-label="Dismiss"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-loop-error]')).toBeNull();
  });
});

describe('back and forward', () => {
  it('walks the stations visited', () => {
    ensureStationHistory();
    useStationHistory.setState({ back: [], forward: [] });
    act(() => useKeplerStore.getState().setStation('loop'));
    useStationHistory.setState({ back: [], forward: [] });
    act(() => useKeplerStore.getState().setStation('code'));
    act(() => useKeplerStore.getState().setStation('data'));
    goBack();
    expect(useKeplerStore.getState().station).toBe('code');
    goBack();
    expect(useKeplerStore.getState().station).toBe('loop');
    goForward();
    expect(useKeplerStore.getState().station).toBe('code');
    expect(useStationHistory.getState().forward).toEqual(['data']);
  });
});

describe('settings search', () => {
  it('hides rows and sections the query does not name, and says when nothing matches', async () => {
    const { CredentialsPanel } = await import('../src/renderer/src/components/CredentialsPanel.tsx');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<CredentialsPanel onClose={() => undefined} />));
    const search = container.querySelector('[data-settings-search]') as HTMLInputElement;
    const typeIn = (text: string): void =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, text);
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });

    typeIn('kaggle');
    const visible = [...container.querySelectorAll<HTMLElement>('.cred-body > section')].filter((section) => !section.hidden);
    expect(visible.map((section) => section.getAttribute('aria-label'))).toContain('Kaggle');
    expect(visible.some((section) => section.getAttribute('aria-label') === 'Model')).toBe(false);

    typeIn('zzzz-nothing');
    expect(container.querySelector('[data-settings-none]')?.textContent).toContain('zzzz-nothing');

    typeIn('');
    expect([...container.querySelectorAll<HTMLElement>('.cred-body > section')].every((section) => !section.hidden)).toBe(true);
    act(() => root.unmount());
    container.remove();
  });
});

describe('project rows', () => {
  it('opens the station that works on a capability from the row itself, and folds the import form', async () => {
    const { ProjectSurface } = await import('../src/renderer/src/stations/project/ProjectSurface.tsx');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<ProjectSurface />));
    expect(container.querySelector('[data-project-capability="Dataset"] [data-project-entry="data"]')).not.toBeNull();
    expect((container.querySelector('[data-project-import]') as HTMLDetailsElement).open).toBe(false);
    await act(async () => (container.querySelector('[data-project-entry="data"]') as HTMLButtonElement).click());
    expect(useKeplerStore.getState().station).toBe('data');
    act(() => root.unmount());
    container.remove();
  });
});

describe('tasks across a restart', () => {
  it('reads finished tasks back at launch and marks one that was running as failed', async () => {
    window.localStorage.setItem(
      'kepler.tasks.v1',
      JSON.stringify([
        { id: 'a', asked: 'was running', phase: 'running', answer: null, detail: null, rows: [], trial: null, signature: null, lastRowAt: 0, at: 1 },
        { id: 'b', asked: 'was done', phase: 'done', answer: 'ok', detail: null, rows: [], trial: null, signature: null, lastRowAt: 0, at: 2 },
      ]),
    );
    vi.resetModules();
    const fresh = await import('../src/renderer/src/state/loop-run.ts');
    const tasks = fresh.useLoopRun.getState().tasks;
    expect(tasks.map((task) => [task.asked, task.phase])).toEqual([
      ['was running', 'failed'],
      ['was done', 'done'],
    ]);
    expect(tasks[0]?.detail).toContain('closed while this task was running');
    window.localStorage.removeItem('kepler.tasks.v1');
  });
});

describe('shortcuts', () => {
  it('lists every key the window answers in Settings, and ? opens it', async () => {
    const { CredentialsPanel } = await import('../src/renderer/src/components/CredentialsPanel.tsx');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<CredentialsPanel section="settings-shortcuts" onClose={() => undefined} />));
    const section = container.querySelector('#settings-shortcuts');
    expect(section?.textContent).toContain('New task');
    expect(section?.textContent).toContain('Previous task');
    expect(section?.textContent).toContain('Search settings');
    act(() => root.unmount());
    container.remove();

    const { useAgentKeys } = await import('../src/renderer/src/state/agent-keys.ts');
    const opened = vi.fn();
    window.addEventListener('kepler:open-settings', opened);
    function Host(): null {
      useAgentKeys();
      return null;
    }
    const host = document.createElement('div');
    const hostRoot = createRoot(host);
    await act(async () => hostRoot.render(<Host />));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }));
    });
    expect(opened).toHaveBeenCalledTimes(1);
    act(() => hostRoot.unmount());
    window.removeEventListener('kepler:open-settings', opened);
  });
});

describe('one composer', () => {
  it('asks the agent from Home in Ask mode and shows the conversation in the same thread', async () => {
    useLoopRun.setState({ ...IDLE_LOOP });
    const operationRun = vi.fn(async () => ({ id: 'op-1' }));
    (globalThis as unknown as { kepler: unknown }).kepler = { operationRun, operationCatalogue: async () => ({ tools: [], provider: 'local', scripted: false, ceiling: 8, sentence: '' }) };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<LoopStation />));
    act(() => (container.querySelector('[data-loop-intent-option="ask"]') as HTMLButtonElement).click());
    expect(useLoopRun.getState().intent).toBe('ask');
    // The world pills belong to a run, so they step aside in Ask mode.
    expect((container.querySelector('[data-loop-mode]') as HTMLElement).hidden).toBe(true);
    const input = container.querySelector('[data-loop-sentence]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'why did episode 4 fail?');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      (container.querySelector('[data-loop-form]') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container.querySelector('[data-operation="thread"]')).not.toBeNull();
    /** K31 (M4): a first question carries an empty history and runs in agent mode. */
    // K31 (M5): the request also says whether acting calls wait for the person (default: ask).
    expect(operationRun).toHaveBeenCalledWith({ prompt: 'why did episode 4 fail?', root: null, history: [], mode: 'agent', compact: true, rules: true, approvals: 'ask' });
    expect(container.querySelector('[data-operation-user]')?.textContent).toBe('why did episode 4 fail?');
    // No task was started: Ask never runs the loop.
    expect(useLoopRun.getState().tasks).toHaveLength(0);
    act(() => root.unmount());
    container.remove();
    delete (globalThis as unknown as { kepler?: unknown }).kepler;
  });
});

describe('getting started', () => {
  it('sits below the scrolling list and can be put away for good', async () => {
    window.localStorage.removeItem('kepler.gettingStarted.dismissed');
    const { Rail } = await import('../src/renderer/src/components/Rail.tsx');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<Rail />));
    const start = container.querySelector('[data-rail-start]');
    expect(start).not.toBeNull();
    // At the foot, outside the list that scrolls and fades.
    expect(start?.closest('[data-rail-scroll]')).toBeNull();
    act(() => (container.querySelector('[data-rail-start-dismiss]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-rail-start]')).toBeNull();
    expect(window.localStorage.getItem('kepler.gettingStarted.dismissed')).toBe('yes');
    act(() => root.unmount());
    container.remove();
  });
});

describe('connectors', () => {
  it('offers Hugging Face, GitHub and a filesystem scoped to the open project, each with one line', async () => {
    const { MCP_PRESETS } = await import('../src/shared/mcp.ts');
    expect(MCP_PRESETS.map((preset) => preset.id)).toEqual(['hugging-face', 'github', 'filesystem', 'ros2', 'wandb', 'mlflow', 'kepler']);
    for (const preset of MCP_PRESETS) expect(preset.description.length).toBeGreaterThan(10);
    const files = MCP_PRESETS.find((preset) => preset.id === 'filesystem');
    // Scoped to the project placeholder, never the home folder or the disk.
    expect(files?.args).toContain('{root}');
    expect(files?.args?.some((arg) => arg === '/' || arg === '~')).toBe(false);
  });
});

describe('tool calls in the thread', () => {
  it('prints a call as a line of work: an icon, a verb, the target and the time', async () => {
    const { OperationPane } = await import('../src/renderer/src/components/OperationPane.tsx');
    const { OPERATION_KIND } = await import('../src/shared/operation.ts');
    const { AGENT_ASK } = await import('../src/renderer/src/state/loop-actions.ts');
    let push: (entry: unknown) => void = () => undefined;
    (globalThis as unknown as { kepler: unknown }).kepler = {
      operationRun: async () => ({ id: 'op-9' }),
      operationCatalogue: async () => ({ tools: [], provider: 'local', scripted: false, ceiling: 8, sentence: '' }),
      onOperationEntry: (listener: (entry: unknown) => void) => {
        push = listener;
        return () => undefined;
      },
    };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<OperationPane variant="thread" />));
    await act(async () => {
      window.dispatchEvent(new CustomEvent(AGENT_ASK, { detail: { prompt: 'what does train.py do?' } }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    act(() =>
      push({ runId: 'op-9', seq: 1, kind: OPERATION_KIND, say: '', data: { id: 'c1', tool: 'read_file', args: { path: 'src/train.py' }, ms: 12, outcome: 'ok', observation: 'def main(): ...' } }),
    );
    const row = container.querySelector('.thread-call');
    expect(row?.querySelector('.thread-call-verb')?.textContent).toBe('Read');
    expect(row?.querySelector('.thread-call-target')?.textContent).toBe('src/train.py');
    expect(row?.querySelector('.thread-call-ms')?.textContent).toBe('12 ms');
    act(() => root.unmount());
    container.remove();
    delete (globalThis as unknown as { kepler?: unknown }).kepler;
  });
});

describe('the name', () => {
  it('is asked once on the first launch and greets on Home', async () => {
    window.localStorage.clear();
    const { FirstLaunch } = await import('../src/renderer/src/stations/adopt/FirstLaunch.tsx');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<FirstLaunch report={null} progress={[]} />));
    const field = container.querySelector('[data-adopt-name]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, 'Aly');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new FocusEvent('blur'));
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    act(() => root.unmount());
    useLoopRun.setState({ ...IDLE_LOOP });
    const home = createRoot(container);
    await act(async () => home.render(<LoopStation />));
    expect(container.querySelector('#loop-title')?.textContent).toBe('Hi Aly, what should the robot learn?');
    act(() => home.unmount());
    container.remove();
    window.localStorage.clear();
  });
});
