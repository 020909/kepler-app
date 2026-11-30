// @vitest-environment jsdom
/**
 * The first thirty seconds: the loop's field and its examples, the agent pane beside it, and the
 * three states a surface can be in when it has nothing to show.
 *
 * What these tests hold is the design's own contract, because none of it is a matter of taste that
 * a screenshot could settle:
 *
 *   1. a suggestion chip writes its sentence and runs nothing, so the answer a first-run person
 *      reads is what this machine said rather than a canned result;
 *   2. an absent number is a dash at the number's own size and never a zero;
 *   3. `needs you`, `working` and `nothing` are three different attributes, three different words
 *      and three different tokens, declared in one stylesheet that names no colour of its own;
 *   4. the agent pane leads with what it can do and what it needs, and its settings are closed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoopStation } from '../src/renderer/src/stations/loop/LoopStation.tsx';
import { AgentPane } from '../src/renderer/src/components/AgentPane.tsx';
import { IDLE_LOOP, useLoopRun } from '../src/renderer/src/state/loop-run.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { agentStateOf, loopStateOf, SURFACE_STATES, stateAttributes } from '../src/renderer/src/design/states.ts';
import { typeScale } from '../src/renderer/src/design/tokens.ts';
import type { AgentStatus } from '../src/shared/agent.ts';
import type { ExperimentPreflight, ExperimentResult, ExperimentStep, StepName, Trial } from '../src/shared/experiment.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(import.meta.dirname, '..');

const IMPOSSIBLE = 'impossible · the gripper opens 0.05 m and the wide cup is 0.08 m across';

function row(step: StepName, status: ExperimentStep['status'], sentence: string, ms = 12): ExperimentStep {
  return { step, status, sentence, ms, data: {} };
}

const PARSE = row('parse', 'ran', 'pick-and-place · table, wide cup, drawer · 3 assumed numbers · 1 readings', 1);

const PREFLIGHT_REFUSED: ExperimentPreflight = {
  sentence: IMPOSSIBLE,
  refused: 'reachability',
  steps: [PARSE, row('reachability', 'refused', IMPOSSIBLE, 1)],
};

const RESULT = {
  metric: 'held-out success rate of the scripted controller, which is the untrained baseline',
  rate: {
    successes: 142,
    trials: 200,
    rate: 0.71,
    low: 0.643,
    high: 0.771,
    confidence: 0.95,
    method: 'Wilson',
    clustered: null,
  },
  policy: { name: 'scene/1 pick-place/1 (untrained baseline)', kind: 'untrained-baseline', checkpoint: null },
  environment: { kind: 'kinematic-simulation', simulator: 'scene/1', models: 'a scripted spline' },
  heldOut: { episodes: 200, notRun: 0 },
  comparisons: [],
} as unknown as ExperimentResult;

function trial(): Trial {
  return {
    version: 1,
    runId: 'experiment-test',
    startedAt: '2026-11-30T12:00:00.000Z',
    spec: { sentence: 'pick up the red cup and put it in the drawer', task: 'pick-and-place', objects: ['table', 'cup', 'drawer'], missing: [], arm: 'SO-101', assumed: [], readings: [] },
    steps: [PARSE, row('reachability', 'ran', 'possible · the gripper opens 0.05 m and cup is 0.044 m across', 1)],
    result: RESULT,
    failures: [],
    claim: { verified: false, presence: { present: false }, path: '', pins: '', missing: [], verify: null, sentence: 'unsigned' },
    stoppedAt: null,
    sentence: '71.0% [64.3, 77.1] over 200 held-out episodes',
    wallClock: { ms: 30_800, load: [1, 1, 1], cores: 8, judged: true, note: '' },
    folder: '/tmp/kepler-loop',
  } as unknown as Trial;
}

const STATUS: AgentStatus = {
  state: 'unconfigured',
  provider: null,
  key: { present: false, source: null },
  storage: 'the login keychain',
  sentence: 'no model is configured: add one — an Anthropic key, any OpenAI-compatible endpoint, or a model on this machine that needs no account.',
  ceiling: 'numeric',
  sessionTokenCap: null,
  meter: { inputTokens: 0, outputTokens: 0, turns: 0, micros: null, costKnown: true },
} as unknown as AgentStatus;

describe('the three states, as one vocabulary', () => {
  it('gives each state its own word and its own registry token', () => {
    const words = Object.values(SURFACE_STATES).map((entry) => entry.word);
    const tokens = Object.values(SURFACE_STATES).map((entry) => entry.token);
    expect(new Set(words).size).toBe(3);
    expect(new Set(tokens).size).toBe(3);
    expect(words).toEqual(['needs you', 'working', 'no number yet']);
  });

  it('reads the loop: idle needs a person, a run in flight is working, an answered run has no number', () => {
    expect(loopStateOf('idle', false)).toBe('needs-you');
    expect(loopStateOf('checking', false)).toBe('working');
    expect(loopStateOf('running', false)).toBe('working');
    expect(loopStateOf('refused', false)).toBe('nothing');
    // A surface with a number to show carries no state: the number is the state.
    expect(loopStateOf('done', true)).toBeNull();
    expect(stateAttributes(null)).toEqual({});
    expect(stateAttributes('working')).toEqual({ 'data-surface-state': 'working' });
  });

  it('reads the agent: no model needs a person, a turn in flight is working, a quiet pane has no number yet', () => {
    expect(agentStateOf('unconfigured', false, 0)).toBe('needs-you');
    expect(agentStateOf('no-key', false, 0)).toBe('needs-you');
    expect(agentStateOf('unreachable', false, 0)).toBe('needs-you');
    expect(agentStateOf('ready', true, 0)).toBe('working');
    expect(agentStateOf('ready', false, 0)).toBe('nothing');
    expect(agentStateOf('ready', false, 2)).toBeNull();
  });

  it('declares the three states in one stylesheet, each on a token, and no literal colour', () => {
    const css = readFileSync(path.join(ROOT, 'src/renderer/src/design/state.css'), 'utf8');
    for (const state of ['needs-you', 'working', 'nothing']) {
      expect(css).toContain(`[data-surface-state='${state}']`);
    }
    expect(css).toMatch(/--state-rule: var\(--warn\)/);
    expect(css).toMatch(/--state-rule: var\(--info\)/);
    // A literal colour in this file would be a colour the registry does not know about.
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
  });

  it('draws every text size the two surfaces use from the registry scale', () => {
    const sizes = new Set(Object.values(typeScale).map((token) => token.size));
    for (const sheet of ['stations/loop/loop.css', 'components/agent.css']) {
      const css = readFileSync(path.join(ROOT, 'src/renderer/src', sheet), 'utf8');
      for (const match of css.matchAll(/font-size:\s*([^;]+);/g)) {
        const value = match[1]!.trim();
        if (!value.startsWith('var(--type-')) {
          throw new Error(`${sheet} sets a size that is not a registry step: ${value}`);
        }
        const name = value.replace('var(--type-', '').replace(')', '');
        expect(sizes.has((typeScale as Record<string, { size: number }>)[name]!.size)).toBe(true);
      }
    }
  });
});

describe('the loop, on a machine with nothing open', () => {
  let container: HTMLDivElement;
  let root: Root;
  let bridge: { checkExperiment: ReturnType<typeof vi.fn>; runExperiment: ReturnType<typeof vi.fn> };

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };

  const stub = (preflight: ExperimentPreflight, finish: () => Promise<Trial>) => {
    bridge = { checkExperiment: vi.fn(async () => preflight), runExperiment: vi.fn(finish) };
    (globalThis as unknown as { kepler: unknown }).kepler = {
      ...bridge,
      onExperimentProgress: () => () => undefined,
      signExperiment: async () => ({ verified: false, verify: null, bundle: null, sentence: '' }),
    };
  };

  const input = (): HTMLInputElement => container.querySelector('[data-loop-sentence]') as HTMLInputElement;

  const submit = (): void => {
    const form = container.querySelector('[data-loop-form]') as HTMLFormElement;
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  };

  beforeEach(async () => {
    useLoopRun.setState({ ...IDLE_LOOP });
    useKeplerStore.setState({ agentOpen: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (globalThis as unknown as { kepler?: unknown }).kepler;
  });

  it('offers the refusal as a sentence a person can press, and runs nothing when they do', async () => {
    stub(PREFLIGHT_REFUSED, async () => trial());
    await act(async () => root.render(<LoopStation />));
    await settle();

    const chips = [...container.querySelectorAll('[data-loop-chip]')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['pick up the wide cup', 'pick up the red cup and put it in the drawer']);
    const run = container.querySelector('[data-loop-run]') as HTMLButtonElement;
    expect(run.disabled).toBe(true);

    act(() => (chips[0] as HTMLButtonElement).click());
    expect(input().value).toBe('pick up the wide cup');
    // The chip filled the field; nothing left the window.
    expect(bridge.checkExperiment).not.toHaveBeenCalled();
    expect(bridge.runExperiment).not.toHaveBeenCalled();
    expect(run.disabled).toBe(false);
    expect(document.activeElement).toBe(input());

    submit();
    await settle();
    await settle();
    const answer = container.querySelector('[data-loop-answer]');
    expect(answer?.textContent).toBe(IMPOSSIBLE);
    expect(answer?.getAttribute('data-loop-refusal')).toBe('yes');
    // The refusal cost one preflight and no run.
    expect(bridge.checkExperiment).toHaveBeenCalledWith('pick up the wide cup');
    expect(bridge.runExperiment).not.toHaveBeenCalled();
  });

  it('says `needs you` before anything is asked and `no number yet` after a refusal', async () => {
    stub(PREFLIGHT_REFUSED, async () => trial());
    await act(async () => root.render(<LoopStation />));
    await settle();

    const body = container.querySelector('[data-station-body="loop"]');
    expect(body?.getAttribute('data-surface-state')).toBe('needs-you');
    expect(container.querySelector('[data-loop-state-word]')?.textContent).toBe('needs you');

    act(() => (container.querySelector('[data-loop-chip="wide"]') as HTMLButtonElement).click());
    submit();
    await settle();
    await settle();

    expect(body?.getAttribute('data-surface-state')).toBe('nothing');
    expect(container.querySelector('[data-loop-state-word]')?.textContent).toBe('no number yet');
  });

  it('draws an absent number as a dash rather than a zero, and drops the word when a number lands', async () => {
    stub(PREFLIGHT_REFUSED, async () => trial());
    await act(async () => root.render(<LoopStation />));
    await settle();

    const absent = container.querySelector('[data-loop-result="none"]');
    expect(absent?.querySelector('.loop-absent-mark')?.textContent).toBe('\u2014');
    expect(absent?.textContent).not.toMatch(/\b0(\.0)?\s*%/);
    expect(container.querySelector('[data-loop-rate]')).toBeNull();

    stub({ sentence: 'reachable', refused: null, steps: [PARSE] }, async () => trial());
    act(() => (container.querySelector('[data-loop-chip="place"]') as HTMLButtonElement).click());
    submit();
    await settle();
    await settle();

    expect(container.querySelector('[data-loop-result="present"]')).not.toBeNull();
    expect(container.querySelector('.loop-rate')?.textContent).toBe('71.0%');
    expect(container.querySelector('[data-loop-interval]')?.textContent).toBe('[64.3%, 77.1%]');
    expect(container.querySelector('[data-loop-result="none"]')).toBeNull();
    // A surface with a number carries no state word at all.
    expect(container.querySelector('[data-loop-state-word]')).toBeNull();
  });
});

describe('the agent pane, with no model on the machine', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    useKeplerStore.setState({ agentOpen: true });
    (globalThis as unknown as { kepler: unknown }).kepler = { agentStatus: vi.fn(async () => STATUS) };
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (globalThis as unknown as { kepler?: unknown }).kepler;
  });

  it('leads with what it can do and what it needs, and keeps its settings closed', async () => {
    await act(async () => root.render(<AgentPane />));
    await settle();

    const pane = container.querySelector('.agent');
    expect(pane?.getAttribute('data-surface-state')).toBe('needs-you');
    expect(container.querySelector('[data-agent-state-word]')?.textContent).toBe('needs you');

    const facts = [...container.querySelectorAll('[data-agent-facts] .agent-fact')].map((fact) => [
      fact.querySelector('dt')?.textContent,
      fact.querySelector('dd')?.textContent,
    ]);
    expect(facts).toEqual([
      ['can', 'answer a question in short sentences, and say which fact it would need'],
      ['needs', 'a model: a key for a provider, or one on this machine that needs no account'],
      ['meanwhile', 'the loop beside this pane runs without one, and its refusal costs no request'],
    ]);

    // The settings are one line until somebody opens them, and the fields are in the DOM either way.
    const setup = container.querySelector('[data-agent-setup]') as HTMLDetailsElement;
    expect(setup.open).toBe(false);
    expect(setup.querySelectorAll('input, select').length).toBeGreaterThan(0);
    expect(setup.querySelector('summary')?.textContent).toBe('add a model');
  });

  it('says what the machine said, in the pane, when nothing is configured', async () => {
    await act(async () => root.render(<AgentPane />));
    await settle();
    expect(container.querySelector('[data-agent-sentence]')?.textContent).toBe(STATUS.sentence);
  });
});
