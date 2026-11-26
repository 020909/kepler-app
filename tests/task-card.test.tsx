import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Teleprompter } from '../src/renderer/src/stations/record/Teleprompter.tsx';
import { activeVariation, compileTaskCard, parseTaskCard, teleprompterLine, variationNumber } from '../src/shared/task-card.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).REACT_ACT_ENVIRONMENT = true;

const CARD = `task: push the T block to the target
goal: Push the T block from where it starts into the target zone before the episode ends.
objects:
  - the T block
  - the target zone
variations:
  - vary: block position
    next: change the block position
  - vary: block rotation
    next: rotate the block thirty degrees from the last take
  - vary: starting pose
    next: move the arm's start pose outward
takes: 8
success:
  key: coverage
  at_least: 0.95
`;

describe('the task card', () => {
  it('reads a card into the fields the record needs', () => {
    const answer = parseTaskCard(CARD);
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.card.task).toBe('push the T block to the target');
    expect(answer.card.takes).toBe(8);
    expect(answer.card.variations.map((variation) => variation.label)).toEqual(['block position', 'block rotation', 'starting pose']);
    expect(answer.card.success).toEqual({ key: 'coverage', atLeast: 0.95, equals: null });
    expect(answer.card.objects).toEqual(['the T block', 'the target zone']);
  });

  it('refuses a card with no variations by name, because eight identical takes is the failure', () => {
    const answer = parseTaskCard('task: fold\ngoal: fold it\nsuccess:\n  key: coverage\n  at_least: 0.9\n');
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.refusal).toContain('lists no `variations`');
    expect(answer.refusal).toContain('every take it produces would be the same take');
  });

  it('refuses a success condition that says where to look but not what counts', () => {
    const answer = parseTaskCard('task: fold\ngoal: fold it\nvariations:\n  - vary: cloth\nsuccess:\n  key: coverage\n');
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.refusal).toContain('no `at_least` or `equals`');
  });

  it('refuses text that is not YAML at all with the parser’s own first line', () => {
    const answer = parseTaskCard('task: [unclosed\n');
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.refusal).toContain('is not YAML');
  });

  it('compiles the card into the per-frame task strings a dataset carries', () => {
    const answer = parseTaskCard(CARD);
    if (!answer.ok) throw new Error(answer.refusal);
    const compiled = compileTaskCard(answer.card);
    expect(compiled.tasks).toEqual([
      'push the T block to the target · block position',
      'push the T block to the target · block rotation',
      'push the T block to the target · starting pose',
    ]);
    expect(compiled.subtask(0)).toContain('variation 1 of 8');
    expect(compiled.subtask(3)).toContain('variation 4 of 8');
  });

  it('counts takes from the rig’s own episode number, and says what to change next', () => {
    const answer = parseTaskCard(CARD);
    if (!answer.ok) throw new Error(answer.refusal);
    expect(variationNumber(answer.card, 0)).toBe(1);
    expect(variationNumber(answer.card, 3)).toBe(4);
    expect(variationNumber(answer.card, 8)).toBe(1);
    expect(teleprompterLine(answer.card, 3)).toBe('variation 4 of 8 · next: change the block position');
    expect(teleprompterLine(answer.card, 5)).toBe('variation 6 of 8 · next: move the arm’s start pose outward'.replace('’', "'"));
    expect(activeVariation(answer.card, 4)).toBe(1);
  });
});

describe('the teleprompter under the strip', () => {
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
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('draws the goal, the chips, the counter and the highlighted chip', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      rigCard: vi.fn().mockResolvedValue({ ok: true, value: { path: '/repo/tasks/index.yaml', text: CARD } }),
    };
    await act(async () => {
      root.render(<Teleprompter episode={3} />);
    });
    expect(container.querySelector('[data-teleprompter]')?.getAttribute('data-teleprompter')).toBe('card');
    expect(container.querySelector('[data-teleprompter-goal]')?.textContent).toContain('Push the T block');
    expect(container.querySelectorAll('[data-teleprompter-chip]')).toHaveLength(3);
    expect(container.querySelector('[data-teleprompter-active="yes"]')?.textContent).toBe('block position');
    expect(container.querySelector('[data-teleprompter-counter]')?.textContent).toBe('variation 4 of 8 · next: change the block position');
    expect(container.querySelector('[data-teleprompter-objects]')?.textContent).toContain('the target zone');
    expect(container.querySelector('[data-teleprompter-source]')?.textContent).toBe('tasks/index.yaml');
  });

  it('says which field the card is missing rather than showing an empty block', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      rigCard: vi.fn().mockResolvedValue({ ok: true, value: { path: '/repo/tasks/index.yaml', text: 'task: fold\n' } }),
    };
    await act(async () => {
      root.render(<Teleprompter episode={0} />);
    });
    expect(container.querySelector('[data-teleprompter]')?.getAttribute('data-teleprompter')).toBe('refused');
    expect(container.querySelector('[data-teleprompter-refusal]')?.textContent).toContain('has no `goal`');
    expect(container.querySelector('[data-teleprompter-retry]')).not.toBeNull();
  });

  it('prints the read’s own refusal when there is no card folder', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      rigCard: vi.fn().mockResolvedValue({ ok: false, refusal: 'no tasks/ folder beside the app, so there is no card to record against' }),
    };
    await act(async () => {
      root.render(<Teleprompter episode={0} />);
    });
    expect(container.querySelector('[data-teleprompter-refusal]')?.textContent).toContain('no tasks/ folder');
  });
});
