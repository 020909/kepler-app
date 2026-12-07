/**
 * Home with no model (7 Dec 2026): one setup card instead of the build's script, and one press on an
 * Ollama model connects it and asks the question again.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { OperationPane } from '../src/renderer/src/components/OperationPane.tsx';
import { AGENT_ASK } from '../src/renderer/src/state/loop-actions.ts';
import { useAgentActivity } from '../src/renderer/src/state/agent-activity.ts';

const settle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('asking with no model', () => {
  it('shows one card, never runs the script, and re-asks once a local model is picked', async () => {
    let scripted = true;
    const operationRun = vi.fn(async () => ({ id: 'op-1' }));
    const configureAgent = vi.fn(async () => {
      scripted = false;
      return {};
    });
    (globalThis as unknown as { kepler: unknown }).kepler = {
      operationRun,
      configureAgent,
      operationCatalogue: async () => ({ tools: [], provider: scripted ? null : 'local', scripted, ceiling: 'numeric', sentence: '' }),
      agentOllama: async () => ({ state: 'detected', baseUrl: 'http://127.0.0.1:11434', sentence: '', models: [{ name: 'llama3.2:latest', sizeBytes: null, modifiedAt: null }] }),
    };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<OperationPane variant="thread" />));
    await act(async () => {
      window.dispatchEvent(new CustomEvent(AGENT_ASK, { detail: { prompt: 'hey man whats up' } }));
      await settle();
    });
    expect(container.querySelector('[data-model-setup]')).not.toBeNull();
    expect(operationRun).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Reading the take table');
    const use = container.querySelector('[data-model-setup-use="llama3.2:latest"]') as HTMLButtonElement;
    expect(use).not.toBeNull();
    await act(async () => {
      use.click();
      await settle(50);
    });
    expect(configureAgent).toHaveBeenCalledWith({ kind: 'local', model: 'llama3.2:latest', baseUrl: 'http://127.0.0.1:11434', localShape: 'ollama' });
    expect(operationRun).toHaveBeenCalledTimes(1);
    expect(useAgentActivity.getState().prompt).toBe('hey man whats up');
    expect(container.querySelector('[data-model-setup]')).toBeNull();
    act(() => root.unmount());
    container.remove();
  });
});
