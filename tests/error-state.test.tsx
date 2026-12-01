// @vitest-environment jsdom
/** The error state renders its code, sentence and one action, for twelve real codes. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ErrorState } from '../src/renderer/src/components/ErrorState.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CODES = ['MODEL_INVALID', 'PHYSICS_NAN', 'WORKER_CRASHED', 'TIMEOUT', 'CANCELLED', 'UNSEALED', 'SUITE_DIFFERENT', 'SEEDS_DIFFERENT', 'PREDICATE_CHANGED', 'INSUFFICIENT_TRIALS', 'QUOTA', 'PANEL_RENDER_FAILED'];

describe('the error state', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  it('renders twelve codes with a sentence and one action', async () => {
    for (const code of CODES) {
      await act(async () => root.render(<ErrorState code={code} sentence={`${code} happened`} actionLabel="Retry" onAction={() => undefined} />));
      expect(container.querySelector(`[data-error-state="${code}"]`)).not.toBeNull();
      expect(container.querySelector('.error-sentence')?.textContent).toContain('happened');
      expect(container.querySelector('[data-error-action]')?.textContent).toBe('Retry');
    }
  });
});
