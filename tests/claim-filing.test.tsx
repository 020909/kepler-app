import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimFiling } from '../src/renderer/src/stations/brief/ClaimFiling.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { Claim, ClaimWrite } from '../src/shared/claim.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/lab/kepler-lab';

const CLAIM: Claim = {
  version: 1,
  id: 'blake3-9f2c41ab77de1a',
  writtenAt: '2026-11-25T20:41:00.000Z',
  pins: [
    { name: 'evidence', value: 'blake3-evidence', why: 'the evaluation file the number was read from' },
    { name: 'recompute', value: 'blake3-recompute', why: 'our own recomputation' },
  ],
  missing: ['policy', 'checkpoint', 'reference-set', 'design', 'rig'],
  status: 'incomplete',
  number: null,
  design: null,
  referenceSetRoot: null,
  assisted_by: null,
  proposals: [],
  incompleteReason: 'this claim is missing 5 pins: policy (the policy configuration this number is about)',
  exclusions: [],
  exclusionsSentence: null,
};

const INCOMPLETE: ClaimWrite = {
  claim: CLAIM,
  path: null,
  ledger: `${ROOT}/.kepler/claims.jsonl`,
  refused: true,
};

describe('filing a claim from the window', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    // No hash at all: the real path is the default one, and a hash is not the way in.
    window.location.hash = '';
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ fossils: { status: 'idle' } });
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('says no folder is open rather than offering a button with nothing behind it', () => {
    act(() => root.render(<ClaimFiling />));
    expect(container.querySelector('[data-claim-filing]')?.getAttribute('data-claim-filing')).toBe('no-folder');
    expect(container.querySelector('[data-claim-absence]')?.textContent).toContain('no folder is open');
    expect(container.querySelector('[data-claim-file]')).toBeNull();
  });

  it('files the claim about the open folder through the channel, with no hash and no typed pin', async () => {
    const fileClaim = vi.fn(async () => INCOMPLETE);
    (window as unknown as { kepler: unknown }).kepler = { fileClaim };
    useKeplerStore.setState({
      fossils: { status: 'ready', root: ROOT, index: { root: ROOT, attempts: [], evaluations: [], files: [], notes: [], totals: { attempts: 0, evaluations: 0, rollouts: 0 }, indexFile: '', ms: 1 } },
    });
    act(() => root.render(<ClaimFiling />));
    await settle();

    await act(async () => {
      (container.querySelector('[data-claim-file]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();

    expect(fileClaim).toHaveBeenCalledWith({ root: ROOT });
    expect(container.querySelector('[data-claim-result]')?.getAttribute('data-claim-result')).toBe('incomplete');
    expect(container.querySelector('[data-claim-result]')?.textContent).toBe(
      'no claim was written, and the ledger records why: this claim is missing 5 pins: policy (the policy configuration this number is about)',
    );
    expect(container.querySelector('[data-claim-missing]')?.textContent).toBe(
      'missing: policy, checkpoint, reference-set, design, rig',
    );
    expect(container.querySelector('[data-claim-into]')?.textContent).toBe(`${ROOT}/.kepler/claims.jsonl`);
  });

  it('says where a complete claim landed', async () => {
    const written: ClaimWrite = {
      claim: { ...CLAIM, status: 'complete', missing: [], pins: CLAIM.pins, number: null, incompleteReason: null },
      path: `${ROOT}/.kepler/9f2c41ab77de1a.json`,
      ledger: `${ROOT}/.kepler/claims.jsonl`,
      refused: false,
    };
    (window as unknown as { kepler: unknown }).kepler = { fileClaim: vi.fn(async () => written) };
    useKeplerStore.setState({
      fossils: { status: 'ready', root: ROOT, index: { root: ROOT, attempts: [], evaluations: [], files: [], notes: [], totals: { attempts: 0, evaluations: 0, rollouts: 0 }, indexFile: '', ms: 1 } },
    });
    act(() => root.render(<ClaimFiling />));
    await settle();
    await act(async () => {
      (container.querySelector('[data-claim-file]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-claim-result]')?.getAttribute('data-claim-result')).toBe('written');
    expect(container.querySelector('[data-claim-result]')?.textContent).toContain('written to');
    expect(container.querySelector('[data-claim-missing]')).toBeNull();
  });

  it('prints the channel\u2019s refusal when a folder holds no number to claim', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      fileClaim: vi.fn(async () => {
        throw new Error(
          'this folder holds no evaluation, so there is no number to claim: a claim is about a number somebody measured',
        );
      }),
    };
    useKeplerStore.setState({
      fossils: { status: 'ready', root: ROOT, index: { root: ROOT, attempts: [], evaluations: [], files: [], notes: [], totals: { attempts: 0, evaluations: 0, rollouts: 0 }, indexFile: '', ms: 1 } },
    });
    act(() => root.render(<ClaimFiling />));
    await settle();
    await act(async () => {
      (container.querySelector('[data-claim-file]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-claim-refusal]')?.textContent).toBe(
      'this folder holds no evaluation, so there is no number to claim: a claim is about a number somebody measured',
    );
  });
});
