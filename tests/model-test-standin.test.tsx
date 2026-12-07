// @vitest-environment jsdom
/**
 * ModelTest's two unproven runners wear the same badge (M5).
 *
 * The SSH/Slurm target was exercised with a stand-in machine, and the GR00T protocol with a stand-in
 * ZeroMQ server. A person choosing either must see that in the same fixed words every other
 * stand-in surface uses, before they press Run.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ModelTestSheet } from '../src/renderer/src/stations/compare/ModelTest.tsx';
import { STANDIN_TEXT } from '../src/renderer/src/components/StandInBadge.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  (window as unknown as { kepler: unknown }).kepler = {
    modelTestSearch: async () => ({ results: [{ id: 'lerobot/diffusion_pusht', licence: 'mit', downloads: 12_000 }], refusal: null }),
    modelTestCheck: async () => ({ compat: [{ ok: true, line: 'fits', sentence: 'This model fits the benchmark.' }], local: { ok: true, line: 'local', sentence: 'Runs on this Mac.' }, budgetLine: '50 episodes on a T4' }),
    modelTestExamples: async () => [],
    modelTestList: async () => [],
  };
  localStorage.removeItem('kepler:ssh-host');
  localStorage.removeItem('kepler:slurm');
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

describe('the model-test stand-ins', () => {
  it('badges the SSH and Slurm runner once it is chosen', async () => {
    await act(async () => root.render(<ModelTestSheet project={null} onStarted={() => undefined} />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    await act(async () => (container.querySelector('[data-model-test-model="lerobot/diffusion_pusht"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-standin-surface="ssh-slurm"]')).toBeNull();
    await act(async () => (container.querySelector('[data-model-test-runner="ssh"]') as HTMLButtonElement).click());
    const badge = container.querySelector('[data-standin-surface="ssh-slurm"] [data-standin="unverified"]');
    expect(badge?.textContent).toBe(STANDIN_TEXT);
    expect(badge?.getAttribute('title')).toContain('stand-in machine');
    const fields = container.querySelector('[data-model-test-ssh-fields]');
    expect(fields?.querySelector('[aria-label="SSH host"]')).not.toBeNull();
    expect(fields?.querySelector('[data-model-test-slurm]')).not.toBeNull();
    // The bug was layout: inside the switch row these inputs were squeezed out of view.
    expect(fields?.closest('.model-test-switches')).toBeNull();
    expect(fields?.previousElementSibling?.classList.contains('model-test-switches')).toBe(true);
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/stations/compare/modeltest.css'), 'utf8');
    const ownRows = /\.model-test-ssh-fields \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
    expect(ownRows).toContain('display: grid');
    expect(ownRows).toContain('gap: var(--space-8)');
  });

  it('badges the GR00T protocol before the choice, not only after it', async () => {
    await act(async () => root.render(<ModelTestSheet project={null} onStarted={() => undefined} />));
    expect(container.querySelector('[data-standin-surface="gr00t"] [data-standin="unverified"]')?.textContent).toBe(STANDIN_TEXT);
    await act(async () => (container.querySelector('[data-model-test-protocol="gr00t"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-standin-surface="gr00t"] [data-standin="unverified"]')?.textContent).toBe(STANDIN_TEXT);
    await act(async () => (container.querySelector('[data-model-test-protocol="openpi"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-standin-surface="gr00t"] [data-standin="unverified"]')?.textContent).toBe(STANDIN_TEXT);
    // The 1440 sheet squeezed the full sentence down to "host:po"; the field now shows the format.
    const server = container.querySelector('[aria-label="Model server address"]');
    expect(server?.getAttribute('placeholder')).toBe('host:port');
    expect(server?.getAttribute('title')).toBe('Your model server: host:port');
  });
});
