/**
 * K31 (M4): a plan is an artifact the person comments on before anything runs.
 */
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { PlanArtifact, planFollowUp, planSteps } from '../src/renderer/src/components/PlanArtifact.tsx';

const ANSWER = `Here is the plan.

1. Check lerobot/diffusion_pusht against PushT.
   Uses kepler_check_model; no GPU.
2. Test it on Kaggle with 50 episodes.
   About 20 free GPU minutes.
3) Compare with lerobot/vqbet_pusht on the same seeds.

That is all.`;

describe('plan artifact (K31, M4)', () => {
  it('reads numbered steps and their detail lines', () => {
    const steps = planSteps(ANSWER);
    expect(steps.map((step) => step.n)).toEqual([1, 2, 3]);
    expect(steps[0]!.detail).toBe('Uses kepler_check_model; no GPU.');
    expect(steps[2]!.text).toBe('Compare with lerobot/vqbet_pusht on the same seeds.');
  });

  it('sends the comments under the steps they are about', () => {
    const steps = planSteps(ANSWER);
    expect(planFollowUp('proceed', steps, {})).toBe('Proceed with the plan.');
    expect(planFollowUp('revise', steps, { 2: 'use 100 episodes' })).toBe(
      '/plan Revise the plan. Take these comments into account:\n- On step 2 (Test it on Kaggle with 50 episodes.): use 100 episodes',
    );
  });

  it('renders nothing for an answer that is not a plan', () => {
    const host = document.createElement('div');
    act(() => createRoot(host).render(<PlanArtifact answer="Just a sentence." onSend={() => undefined} />));
    expect(host.querySelector('[data-plan-steps]')).toBeNull();
  });

  it('collects a comment and sends it with Proceed', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.append(host);
    const onSend = vi.fn();
    act(() => createRoot(host).render(<PlanArtifact answer={ANSWER} onSend={onSend} />));
    expect(host.querySelector('[data-plan-steps]')?.getAttribute('data-plan-steps')).toBe('3');
    act(() => (host.querySelector('[data-plan-comment-add="3"]') as HTMLButtonElement).click());
    const box = host.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(box, 'skip this one');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => (host.querySelector('[data-plan-action="proceed"]') as HTMLButtonElement).click());
    expect(onSend).toHaveBeenCalledWith(expect.stringMatching(/^Proceed with the plan\. Take these comments into account:\n- On step 3 .*: skip this one$/));
  });
});
