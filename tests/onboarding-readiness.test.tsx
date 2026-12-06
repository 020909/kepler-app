// @vitest-environment jsdom
/**
 * The wizard's readiness step and its choices.
 *
 * A readiness row is a claim about this machine, so the test checks the words: a setting that was
 * not found says "Not configured" and never "Ready", and only the row whose check succeeded carries
 * the ready state. Reopening goes back to step one without finishing the wizard, and the stack,
 * arm and theme choices reach their callbacks.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Onboarding, type ReadinessRow } from '../src/renderer/src/components/Onboarding.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const READINESS: readonly ReadinessRow[] = [
  { id: 'local', label: 'This machine', state: 'ready', sentence: 'Python 3.12 and LeRobot 0.7.0 answered.' },
  { id: 'kaggle', label: 'Kaggle', state: 'not-configured', sentence: 'Add a Kaggle username and API key in Settings → Compute to make this ready.' },
  { id: 'hugging-face', label: 'Hugging Face', state: 'not-configured', sentence: 'Add a Hugging Face token in Settings → Models to make this ready.' },
  { id: 'ssh', label: 'Your machine (SSH)', state: 'unreachable', sentence: 'The host `lab-gpu` did not answer; check ~/.ssh/config or the network.' },
];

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
});

async function mount(overrides: Partial<React.ComponentProps<typeof Onboarding>> = {}): Promise<void> {
  await act(async () =>
    root.render(
      <Onboarding
        capabilities={[{ label: 'Dataset', state: 'measured', sentence: 'Twelve episodes, all readable.', source: 'meta/info.json' }]}
        modelStatus="absent"
        readiness={READINESS}
        onOpenFolder={() => undefined}
        onOpenSample={() => undefined}
        onDone={() => undefined}
        {...overrides}
      />,
    ),
  );
}

async function press(selector: string): Promise<void> {
  await act(async () => (container.querySelector(selector) as HTMLButtonElement).click());
}

describe('onboarding readiness', () => {
  it('shows each place separately and never calls an unconfigured one ready', async () => {
    await mount();
    await press('[data-onboarding-open]');

    expect(container.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step')).toBe('2');
    const rows = [...container.querySelectorAll('[data-readiness]')];
    expect(rows.map((row) => row.getAttribute('data-readiness'))).toEqual(['local', 'kaggle', 'hugging-face', 'ssh']);

    const kaggle = container.querySelector('[data-readiness="kaggle"]');
    expect(kaggle?.getAttribute('data-readiness-state')).toBe('not-configured');
    expect(kaggle?.textContent).toContain('Not configured');
    expect(kaggle?.textContent).not.toContain('Ready');
    expect(kaggle?.textContent).toContain('Settings → Compute');

    const local = container.querySelector('[data-readiness="local"]');
    expect(local?.textContent).toContain('Ready');
    expect(local?.getAttribute('data-readiness-state')).toBe('ready');

    const ssh = container.querySelector('[data-readiness="ssh"]');
    expect(ssh?.getAttribute('data-readiness-state')).toBe('unreachable');
    expect(ssh?.textContent).toContain('did not answer');
  });

  it('is reopenable from the last step without finishing it', async () => {
    const onDone = vi.fn();
    const onReopen = vi.fn();
    await mount({ onDone, onReopen });
    await press('[data-onboarding-open]');
    await press('[data-onboarding-continue]');
    expect(container.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step')).toBe('3');

    await press('[data-onboarding-reopen]');
    expect(container.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step')).toBe('1');
    expect(onReopen).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('emits the stack, arm and theme answers', async () => {
    const onStack = vi.fn();
    const onArm = vi.fn();
    const onTheme = vi.fn();
    await mount({ onStack, onArm, onTheme });

    await press('[data-onboarding-stack-option="ros2"]');
    expect(onStack).toHaveBeenCalledWith('ros2');
    expect(container.querySelector('[data-onboarding-stack]')?.getAttribute('data-onboarding-stack')).toBe('ros2');

    await press('[data-onboarding-theme="light"]');
    expect(onTheme).toHaveBeenCalledWith('light');

    const input = container.querySelector('[data-onboarding-arm-input]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(input, 'UR5e');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onArm).toHaveBeenCalledWith('UR5e');
    expect(container.querySelector('[data-onboarding-arm]')?.getAttribute('data-onboarding-arm')).toBe('UR5e');
  });

  it('says what the dataset check will read before it runs', async () => {
    await mount();
    await press('[data-onboarding-sample]');
    expect(container.querySelector('[data-onboarding-dataset]')?.textContent).toContain('count its episodes and frames');
  });

  it('keeps the existing three steps and the skip path', async () => {
    const onDone = vi.fn();
    await mount({ onDone });
    expect(container.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step')).toBe('1');
    await press('[data-onboarding-sample]');
    expect(container.querySelectorAll('[data-capability]')).toHaveLength(1);
    await press('[data-onboarding-continue]');
    await press('[data-onboarding-skip]');
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
