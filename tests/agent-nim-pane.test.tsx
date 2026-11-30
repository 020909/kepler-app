/**
 * NVIDIA NIM in the pane, and the field it deliberately does not have.
 *
 * The brief's first requirement is a provider a person picks from a list rather than a form they
 * fill in: its address and its model are the preset's, and its key is the machine's. What this file
 * proves is the part a screenshot cannot: that the pane offers the product name beside the others,
 * that with NIM chosen there is no input anywhere for a secret, and that the sentence a person reads
 * names the variable their machine has to carry rather than a field they were never given.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentPane } from '../src/renderer/src/components/AgentPane.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { AgentStatus } from '../src/shared/agent.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NIM_SENTENCE =
  'nim/z-ai/glm-5.3-flash is configured and NVIDIA_NIM_API_KEY is not set in this process’s environment. There is no field for it in this pane on purpose: the key is read where it is used and stored nowhere. Export NVIDIA_NIM_API_KEY and start Kepler from that shell; or switch the pane to a model on this machine, which needs no key.';

const NO_KEY: AgentStatus = {
  state: 'no-key',
  provider: { kind: 'nim', model: 'z-ai/glm-5.3-flash', baseUrl: 'https://integrate.api.nvidia.com' },
  key: { present: false, source: null },
  storage: 'this Mac’s login keychain',
  sentence: NIM_SENTENCE,
  ceiling: 'numeric',
  sessionTokenCap: null,
  meter: { calls: 0, inputTokens: 0, outputTokens: 0, knownMicros: 0, unknownCalls: 0, startedAt: '1970-01-01T00:00:00.000Z' },
} as unknown as AgentStatus;

const UNCONFIGURED: AgentStatus = { ...NO_KEY, state: 'unconfigured', provider: null, sentence: 'no model is configured: add one' } as unknown as AgentStatus;

let container: HTMLDivElement;
let root: Root;

const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};

beforeEach(() => {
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

async function renderWith(status: AgentStatus): Promise<void> {
  (globalThis as unknown as { kepler: unknown }).kepler = { agentStatus: vi.fn(async () => status) };
  await act(async () => root.render(<AgentPane />));
  await settle();
}

describe('the provider list', () => {
  it('offers NVIDIA NIM beside the other providers, by its product name', async () => {
    await renderWith(UNCONFIGURED);
    const options = [...container.querySelectorAll('select option')].map((option) => option.textContent);
    expect(options).toContain('NVIDIA NIM');
    expect(options).toContain('Anthropic');
    expect(options).toContain('OpenAI-compatible');
    expect(options).toContain('On this machine');
    expect(options).toHaveLength(4);
  });

  it('prefills NIM with its own address and the model the proving run named', async () => {
    await renderWith(UNCONFIGURED);
    const select = container.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      select.value = 'nim';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const values = [...container.querySelectorAll('input')].map((input) => input.value);
    expect(values).toContain('https://integrate.api.nvidia.com');
    expect(values).toContain('z-ai/glm-5.3-flash');
  });
});

describe('the key', () => {
  it('has no field at all, because there is nowhere to type a key the machine carries', async () => {
    await renderWith(NO_KEY);
    const passwords = [...container.querySelectorAll('input')].filter((input) => input.type === 'password');
    expect(passwords).toEqual([]);
    expect(container.querySelector('[data-agent-env-key]')?.textContent).toBe(NIM_SENTENCE);
  });

  it('names the variable a person has to set, and never asks them to paste it', async () => {
    await renderWith(NO_KEY);
    const summary = container.querySelector('[data-agent-setup] summary')?.textContent ?? '';
    expect(summary).toBe('NVIDIA NIM has no key on this machine');
    expect(container.textContent ?? '').not.toContain('paste it here');
    expect(container.textContent ?? '').toContain('NVIDIA_NIM_API_KEY');
  });
});
