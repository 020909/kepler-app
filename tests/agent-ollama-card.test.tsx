// @vitest-environment jsdom
/**
 * The Ollama card (B4): detection is a fact about the machine, so the card must show what the probe
 * answered and nothing more. These tests drive it with fake bridge answers: a short model list gets a
 * Use button per tag, an absent server gets the two commands and no Use, and a malformed answer is
 * shown as unreadable rather than turned into a model row.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OllamaCard } from '../src/renderer/src/components/OllamaCard.tsx';
import type { OllamaProbe } from '../src/main/agent/ollama.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function renderWith(probe: OllamaProbe): Promise<void> {
  (window as unknown as { kepler: unknown }).kepler = { agentOllama: () => Promise.resolve(probe) };
  act(() => root.render(<OllamaCard />));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const DETECTED: OllamaProbe = {
  state: 'detected',
  baseUrl: 'http://127.0.0.1:11434',
  models: [
    { name: 'llama3.2:latest', sizeBytes: 2_000_000_000, modifiedAt: '2026-07-01T00:00:00Z' },
    { name: 'qwen2.5-coder:1.5b', sizeBytes: 1_000_000_000, modifiedAt: null },
  ],
  sentence: 'Ollama answered with 2 models.',
};

describe('the Ollama card', () => {
  it('lists the detected models with one Use button each and no key field', async () => {
    await renderWith(DETECTED);
    expect(container.querySelector('[data-ollama-state]')!.getAttribute('data-ollama-state')).toBe('detected');
    const uses = [...container.querySelectorAll('[data-ollama-use]')].map((button) => button.getAttribute('data-ollama-use'));
    expect(uses).toEqual(['llama3.2:latest', 'qwen2.5-coder:1.5b']);
    expect(container.querySelectorAll('input').length).toBe(0);
  });

  it('sets the local Ollama provider on Use, with the detected base URL and no key', async () => {
    const writes: unknown[] = [];
    (window as unknown as { kepler: unknown }).kepler = {
      agentOllama: () => Promise.resolve(DETECTED),
      configureAgent: (write: unknown) => {
        writes.push(write);
        return Promise.resolve({});
      },
    };
    act(() => root.render(<OllamaCard />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const use = container.querySelector('[data-ollama-use="llama3.2:latest"]') as HTMLButtonElement;
    await act(async () => {
      use.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(writes).toEqual([{ kind: 'local', model: 'llama3.2:latest', baseUrl: 'http://127.0.0.1:11434', localShape: 'ollama' }]);
    expect(container.querySelector('[data-ollama-note]')!.textContent).toContain('no key is involved');
  });

  it('tells its host which model was chosen, so onboarding copy can follow the press', async () => {
    const chosen: string[] = [];
    (window as unknown as { kepler: unknown }).kepler = { agentOllama: () => Promise.resolve(DETECTED), configureAgent: () => Promise.resolve({}) };
    act(() => root.render(<OllamaCard onUse={(model) => chosen.push(model)} />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const use = container.querySelector('[data-ollama-use="qwen2.5-coder:1.5b"]') as HTMLButtonElement;
    await act(async () => {
      use.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(chosen).toEqual(['qwen2.5-coder:1.5b']);
  });

  it('shows the start commands and no Use button when nothing answers', async () => {
    await renderWith({ state: 'absent', baseUrl: 'http://127.0.0.1:11434', sentence: 'Nothing answered at 127.0.0.1:11434; run ollama serve to start it.' });
    expect(container.querySelectorAll('[data-ollama-use]').length).toBe(0);
    expect(container.querySelector('[data-ollama-commands]')!.textContent).toContain('ollama serve');
    expect(container.textContent).not.toContain('detected');
  });

  it('shows an unreadable answer as unreadable rather than inventing models', async () => {
    await renderWith({ state: 'unreadable', baseUrl: 'http://127.0.0.1:11434', sentence: 'The response was not Ollama’s tag list.' });
    expect(container.querySelector('[data-ollama-state]')!.getAttribute('data-ollama-state')).toBe('unreadable');
    expect(container.querySelectorAll('[data-ollama-use]').length).toBe(0);
  });
});
