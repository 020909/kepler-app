import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AI_OFF,
  OVER_CEILING,
  REFUSALS,
  VALUE_UNCHECKED,
  attributionLine,
  changeLine,
  outcomeLine,
  provenanceLine,
  stateOf,
  suggestedKey,
  verdictMark,
  type RepairOutcome,
} from '../src/renderer/src/stations/code/proposal.ts';
import { ProposalSlot } from '../src/renderer/src/stations/code/ProposalSlot.tsx';
import { DEMO_ROUTE, REFUSED, RETARGETED, CLOSED } from '../src/renderer/src/stations/code/canned.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('what the card says', () => {
  it('renders a missing key as unset rather than an empty string', () => {
    expect(changeLine({ key: 'training.device', from: null, to: 'cuda' })).toBe(
      'training.device: unset \u2192 cuda',
    );
    expect(changeLine({ key: 'batch_size', from: '64', to: '32' })).toBe('batch_size: 64 \u2192 32');
  });

  it('never lets a number travel without the route that produced it', () => {
    expect(provenanceLine(DEMO_ROUTE)).toBe('local/qwen2.5-coder:1.5b \u00b7 numeric \u00b7 31 bytes out');
  });

  it('parses the key a refusal names, and only when it names one', () => {
    expect(suggestedKey(REFUSED.refusal)).toBe('training.device');
    expect(suggestedKey(REFUSALS['no-anchorable-value'])).toBeNull();
    expect(suggestedKey(null)).toBeNull();
  });

  it('marks a verdict as passed or as not verified, and never as a tick for silence', () => {
    expect(verdictMark({ name: 'a', passed: true, detail: '' })).toBe('passed');
    expect(verdictMark({ name: 'a', passed: false, detail: '' })).toBe('not verified');
  });

  it('separates closing the diagnostic from failing to close it', () => {
    expect(outcomeLine({ ...CLOSED, closes: true })).toBe('closed the diagnostic');
    expect(outcomeLine({ ...CLOSED, closes: false })).toBe('the diagnostic is still failing');
  });

  it('attributes an accepted model change with the time it was accepted', () => {
    expect(attributionLine(1, new Date(2026, 10, 24, 16, 41))).toBe(
      '1 config change proposed by a model, accepted by you 16:41',
    );
    expect(attributionLine(2, new Date(2026, 10, 24, 9, 5))).toBe(
      '2 config changes proposed by a model, accepted by you 09:05',
    );
  });
});

describe('which state the slot is in', () => {
  it('is refused when no card exists at all', () => {
    expect(stateOf(REFUSED, null)).toBe('refused-by-rule');
  });

  it('is re-targeted when the refusal named a key to anchor on', () => {
    const anchored: RepairOutcome = { ...RETARGETED, refusal: REFUSED.refusal };
    expect(stateOf(anchored, null)).toBe('re-targeted');
  });

  it('is value-not-verified when a verdict did not pass, before and after acceptance', () => {
    expect(stateOf(RETARGETED, null)).toBe('value-not-verified');
    expect(stateOf(RETARGETED, 'accepted')).toBe('value-not-verified');
  });

  it('is accepted only when every verdict passed', () => {
    expect(stateOf(CLOSED, 'accepted')).toBe('accepted');
    expect(stateOf(CLOSED, null)).toBe('proposal');
  });
});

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

describe('the slot on screen', () => {
  it('keeps the card up and marks it when a value was not checked', () => {
    act(() =>
      root.render(<ProposalSlot outcome={RETARGETED} route={DEMO_ROUTE} disposition={null} />),
    );
    expect(container.querySelector('.slot-change')?.textContent).toBe('training.device: unset \u2192 cuda');
    const unchecked = container.querySelector('[data-unchecked="true"]');
    expect(unchecked?.textContent).toBe(VALUE_UNCHECKED);
    // The card is still there to act on, which is the whole point of the state.
    expect(container.querySelector('.slot-accept')).not.toBeNull();
    expect(container.querySelector('.slot-provenance')?.textContent).toBe(
      'local/qwen2.5-coder:1.5b \u00b7 numeric \u00b7 31 bytes out',
    );
  });

  it('renders a refusal as the sentence and the one keystroke it earns', () => {
    const anchored: string[] = [];
    act(() =>
      root.render(
        <ProposalSlot
          outcome={REFUSED}
          route={DEMO_ROUTE}
          disposition={null}
          onAnchor={(key) => anchored.push(key)}
        />,
      ),
    );
    expect(container.querySelector('.slot-refusal')?.textContent).toBe(REFUSED.refusal);
    expect(container.querySelector('.slot-change')).toBeNull();
    const button = container.querySelector<HTMLButtonElement>('.slot-anchor');
    expect(button?.textContent).toBe('anchor on training.device');
    act(() => button?.click());
    expect(anchored).toEqual(['training.device']);
  });

  it('says a diagnostic closed only when a validator closed it', () => {
    act(() => root.render(<ProposalSlot outcome={CLOSED} route={DEMO_ROUTE} disposition="accepted" />));
    const outcome = container.querySelector('.slot-outcome');
    expect(outcome?.textContent).toBe('closed the diagnostic');
    expect(outcome?.className).toContain('is-closed');

    act(() =>
      root.render(
        <ProposalSlot outcome={{ ...CLOSED, closes: false }} route={DEMO_ROUTE} disposition="accepted" />,
      ),
    );
    expect(container.querySelector('.slot-outcome')?.textContent).toBe('the diagnostic is still failing');
    expect(container.querySelector('.slot-outcome')?.className).not.toContain('is-closed');
  });

  it('says the layer is off rather than showing an empty card', () => {
    act(() => root.render(<ProposalSlot outcome={null} route={null} disposition={null} aiOff />));
    expect(container.querySelector('[data-slot="ai-off"]')?.textContent).toContain(AI_OFF);
  });

  it('says a payload was refused rather than downgraded', () => {
    act(() => root.render(<ProposalSlot outcome={null} route={null} disposition={null} overCeiling />));
    expect(container.querySelector('[data-slot="over-ceiling"]')?.textContent).toContain(OVER_CEILING);
  });

  it('never renders a card for an action that has retired itself, in any state', () => {
    const acceptance =
      'config-repair: 2 of 20 offered accepted (10%), under the 15% floor, so it demotes itself';
    for (const outcome of [CLOSED, RETARGETED, REFUSED, null]) {
      for (const disposition of [null, 'accepted', 'rejected'] as const) {
        act(() =>
          root.render(
            <ProposalSlot
              outcome={outcome}
              route={DEMO_ROUTE}
              disposition={disposition}
              actionState="demoted"
              acceptanceLine={acceptance}
            />,
          ),
        );
        expect(container.querySelector('[data-slot="action-demoted"]')).not.toBeNull();
        expect(container.querySelector('.slot-change')).toBeNull();
        expect(container.querySelector('.slot-accept')).toBeNull();
        expect(container.querySelector('.slot-verdicts')).toBeNull();
        expect(container.textContent).toContain(acceptance);
      }
    }
  });

  it('says the provenance is missing rather than dropping the line', () => {
    act(() => root.render(<ProposalSlot outcome={RETARGETED} route={null} disposition={null} />));
    expect(container.querySelector('[data-provenance="missing"]')?.textContent).toBe(
      'no route was recorded for this answer',
    );
  });
});
