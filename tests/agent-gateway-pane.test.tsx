/**
 * The two claims the whole phase rests on, asserted rather than promised.
 *
 * **A missing key is a message, not a mode.** With no provider configured the application starts, every
 * station renders its own body, and the agent pane prints the sentence that says exactly what to add
 * and where. Nothing is disabled, nothing is blank, nothing throws.
 *
 * **Adding a key changes exactly the agent pane.** The same application rendered with a ready provider
 * must produce byte-identical text everywhere outside the pane. If a second surface changes when a key
 * arrives, the key has leaked into the product's shape — which is the failure the previous build paid
 * for with a rule it earned the hard way.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/renderer/src/App.tsx';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { EMPTY_METER, type AgentStatus } from '../src/shared/agent.ts';
import type { KeplerBridge } from '../src/shared/bridge.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UNCONFIGURED: AgentStatus = {
  state: 'unconfigured',
  provider: null,
  key: { present: false, source: null },
  storage: 'Keys live in this Mac’s login keychain: never in a file this application writes, never in an argv, a record or a log.',
  sentence:
    'no model is configured: open the agent pane and add one — an Anthropic key, any OpenAI-compatible endpoint, or a model on this machine that needs no account. Every other surface works without one.',
  ceiling: 'raw',
  sessionTokenCap: null,
  meter: EMPTY_METER,
};

const READY: AgentStatus = {
  state: 'ready',
  provider: { kind: 'anthropic', model: 'claude-stub', baseUrl: 'https://api.anthropic.com', price: { inputPerMTok: 3, outputPerMTok: 15 } },
  key: { present: true, source: 'keychain' },
  storage: UNCONFIGURED.storage,
  sentence: 'anthropic/claude-stub · a key in this Mac’s login keychain · every turn is classified and recorded in the ledger as it leaves',
  ceiling: 'raw',
  sessionTokenCap: null,
  meter: { ...EMPTY_METER, calls: 2, inputTokens: 1_200, outputTokens: 40, knownMicros: 4_200 },
};

let container: HTMLDivElement;
let root: Root;
const previous = (globalThis as unknown as { window: Window }).window.kepler;

function bridgeServing(status: AgentStatus): KeplerBridge {
  return {
    agentStatus: async () => status,
    configureAgent: async () => status,
    saveAgentKey: async () => status,
    forgetAgentKey: async () => status,
    clearAgentProvider: async () => status,
    agentTurn: async () => ({ ok: false, refusal: { code: 'no-key', sentence: 'there is no key, so nothing was sent' } }),
    onAgentDelta: () => () => undefined,
  } as unknown as KeplerBridge;
}

async function render(status: AgentStatus): Promise<void> {
  (window as unknown as { kepler: KeplerBridge }).kepler = bridgeServing(status);
  await act(async () => {
    root.render(<App />);
  });
  await act(async () => {
    await Promise.resolve();
  });
}

/** Every text node outside the agent pane, in document order: the product as it was before this phase. */
function outsidePane(): string[] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent === null) continue;
    if (parent.closest('.agent') !== null) continue;
    found.push(node.nodeValue ?? '');
  }
  return found;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  localStorage.clear();
  useKeplerStore.getState().setStation('code');
  useKeplerStore.getState().setAgentOpen(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  (window as unknown as { kepler: KeplerBridge | undefined }).kepler = previous;
});

describe('a machine with no key', () => {
  it('starts, says what to add, and leaves every station usable', async () => {
    await render(UNCONFIGURED);

    const pane = container.querySelector('.agent');
    expect(pane, 'the agent pane renders with no key at all').not.toBeNull();
    expect(pane?.getAttribute('data-agent-state')).toBe('unconfigured');

    const sentence = container.querySelector('[data-agent-sentence]')?.textContent ?? '';
    expect(sentence).toContain('no model is configured');
    expect(sentence).toContain('open the agent pane');
    expect(sentence).toContain('Every other surface works without one');

    /** Every station still draws its own body: the product minus the sentence, not the product minus a station. */
    for (const station of STATION_IDS) {
      await act(async () => {
        useKeplerStore.getState().setStation(station);
      });
      const body = container.querySelector('[data-station-body], .station, .record-window');
      expect(body, `${station} renders nothing`).not.toBeNull();
    }
  });

  it('offers the two ways out: a key for a hosted model, or one on this machine', async () => {
    await render(UNCONFIGURED);
    const options = [...container.querySelectorAll('.agent-field select option')].map((option) => option.textContent);
    expect(options).toContain('Anthropic');
    expect(options).toContain('OpenAI-compatible');
    expect(options).toContain('On this machine');
    expect(container.querySelector('.agent-store')?.textContent).toContain('never in a file this application writes');
  });

  it('never shows a key, or any part of one', async () => {
    await render(READY);
    expect(container.textContent ?? '').not.toContain('sk-');
  });
});

describe('adding a key', () => {
  it('changes the agent pane and nothing else', async () => {
    await render(UNCONFIGURED);
    const before = outsidePane();
    expect(before.length).toBeGreaterThan(10);

    act(() => root.unmount());
    root = createRoot(container);
    await render(READY);

    const after = outsidePane();
    expect(after).toEqual(before);
    expect(container.querySelector('.agent')?.getAttribute('data-agent-state')).toBe('ready');
    expect(container.querySelector('[data-agent-meter]')?.textContent).toContain('2 calls');
  });

  it('puts the meter in the pane, per session and unpriced where the price is unknown', async () => {
    await render({ ...READY, provider: { kind: 'openai', model: 'gpt-stub', baseUrl: 'https://api.openai.com' } });
    const meter = container.querySelector('[data-agent-meter]')?.textContent ?? '';
    expect(meter).toContain('2 calls');
    expect(meter).toContain('1,200 in · 40 out');
    expect(meter).toContain('$0.0042');
  });

  it('prices a turn before it is sent, and says so when no rate is recorded', async () => {
    await render({ ...READY, provider: { kind: 'openai', model: 'gpt-stub', baseUrl: 'https://api.openai.com' } });
    const estimate = container.querySelector('.agent-estimate')?.textContent ?? '';
    expect(estimate).toContain('tokens in');
    expect(estimate).toContain('cost unknown: no rate is recorded for this model');
  });
});
