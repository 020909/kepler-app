import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProposalCard, anchorLine } from '../src/renderer/src/components/ProposalCard.tsx';
import { ProposalSlot } from '../src/renderer/src/stations/code/ProposalSlot.tsx';
import { ChangePanel } from '../src/renderer/src/stations/code/ChangePanel.tsx';
import { DEMO_ROUTE, REFUSED, cannedFor } from '../src/renderer/src/stations/code/canned.ts';
import { CHANGE_FIXTURES } from '../src/renderer/src/stations/code/change-fixtures.ts';
import { composeChange } from '../src/main/config/change.ts';
import path from 'node:path';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REPO = path.resolve(import.meta.dirname, '..');

describe('one verb, one card', () => {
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
    vi.restoreAllMocks();
  });

  it('prints the anchor on both surfaces, in the same place', async () => {
    const composed = await composeChange({
      ...CHANGE_FIXTURES['would-run'],
      file: path.join(REPO, 'fixtures/change/real_pusht_image.yaml'),
    });
    act(() =>
      root.render(
        <ChangePanel change={composed} reference={CHANGE_FIXTURES['would-run'].author.reference as string} />,
      ),
    );
    const changeAnchor = container.querySelector('.proposal-card .proposal-card-anchor');
    expect(changeAnchor?.getAttribute('data-anchor')).toBe('present');
    expect(changeAnchor?.textContent).toContain('anchored on');
    expect(container.querySelector('.proposal-card')?.getAttribute('data-proposal')).toBe('change');

    act(() => root.unmount());
    root = createRoot(container);
    // A repair proposal is anchored on the key its refusal names: the card prints it
    // in the same place every other card prints its reference.
    act(() => root.render(<ProposalSlot outcome={REFUSED} route={DEMO_ROUTE} disposition={null} />));
    const repairAnchor = container.querySelector('.proposal-card .proposal-card-anchor');
    expect(repairAnchor?.textContent).toBe('anchored on the key this proposal is anchored on: training.device');
    expect(container.querySelector('.proposal-card')?.getAttribute('data-proposal')).toBe('repair');
  });

  it('says when a proposal cites nothing instead of leaving the line out', () => {
    act(() => root.render(<ProposalCard kind="repair" subject="a change" anchor={null} />));
    const anchor = container.querySelector('.proposal-card-anchor');
    expect(anchor?.getAttribute('data-anchor')).toBe('absent');
    expect(anchor?.textContent).toBe('no anchor recorded for this proposal');
    expect(container.querySelector('.proposal-card')?.getAttribute('data-anchored')).toBe('no');
  });

  it('leads a refusal with the sentence and keeps the code available but quiet', () => {
    act(() =>
      root.render(
        <ProposalCard
          kind="change"
          subject="a config"
          anchor={{ what: 'a log line', reference: 'log:41' }}
          refusal={{ code: 'unreferenced-model-edit', sentence: 'this change came from a model with no reference behind it' }}
        />,
      ),
    );
    const refusal = container.querySelector('.proposal-card-refusal');
    expect(refusal?.getAttribute('data-refusal-code')).toBe('unreferenced-model-edit');
    // The sentence is the first thing in the block; the code follows it.
    expect(refusal?.firstElementChild?.textContent).toBe(
      'this change came from a model with no reference behind it',
    );
    expect(refusal?.lastElementChild?.textContent).toBe('code: unreferenced-model-edit');
  });

  it('prints the repair refusal with its class as the code', () => {
    act(() => root.render(<ProposalSlot outcome={REFUSED} route={DEMO_ROUTE} disposition={null} />));
    const printed = container.querySelector('.slot-refusal');
    // The class the rule refused with is the code: available, not leading.
    expect(printed?.getAttribute('data-refusal-code')).toBe('illegal-key');
    expect(printed?.textContent).toBe(REFUSED.refusal);
    // And a proposal with no key in its refusal says so rather than leaving the line out.
    act(() => root.render(<ProposalSlot outcome={cannedFor('accepted')} route={DEMO_ROUTE} disposition={null} />));
    expect(container.querySelector('.proposal-card-anchor')?.getAttribute('data-anchor')).toBe('absent');
  });

  it('formats an anchor the same way for every verb', () => {
    expect(anchorLine({ what: 'a paper', reference: 'arXiv:2406.01234 §4' })).toBe(
      'anchored on a paper: arXiv:2406.01234 §4',
    );
    expect(anchorLine({ what: 'a frame', reference: '  ' })).toBe('no anchor: a frame is not named');
  });
});
