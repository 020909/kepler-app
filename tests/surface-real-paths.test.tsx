import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangeComposer } from '../src/renderer/src/stations/code/ChangeComposer.tsx';
import { DesignForm } from '../src/renderer/src/stations/compare/DesignForm.tsx';
import type { ComposedChange } from '../src/shared/change.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COMPOSED: ComposedChange = {
  file: 'config/real_pusht_image.yaml',
  text: [],
  composed: [],
  vocabulary: [],
  verdict: { kind: 'would-run', sentence: 'the change would run', reason: 'no dimension moved' },
};

describe('the surfaces that were only reachable from a hash', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  const field = (name: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
    container.querySelector(`[data-compose-field="${name}"], [data-design-field="${name}"]`) as
      | HTMLInputElement
      | HTMLTextAreaElement
      | HTMLSelectElement;

  const type = async (name: string, value: string): Promise<void> => {
    const element = field(name);
    await act(async () => {
      const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    // The real path is the default one: no hash, no fixture.
    window.location.hash = '';
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('loads the config a person has open, through the channel, and composes the change the resolver answers', async () => {
    const changeDraft = vi.fn(async () => ({
      file: '/lab/kepler-lab/config/real_pusht_image.yaml',
      bytes: 31,
      lines: 2,
      text: 'name: real_image\nbatch_size: 16\n',
    }));
    const changePrice = vi.fn(async () => ({ change: COMPOSED, bill: null }));
    (window as unknown as { kepler: unknown }).kepler = { changeDraft, changePrice };
    const onCompose = vi.fn();

    act(() => root.render(<ChangeComposer root="/lab/kepler-lab" onCompose={onCompose} />));
    await settle();

    await type('file', 'config/real_pusht_image.yaml');
    await type('effect', '6');
    await act(async () => {
      (container.querySelector('[data-compose-load]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(changeDraft).toHaveBeenCalledWith({ file: '/lab/kepler-lab/config/real_pusht_image.yaml' });
    expect(field('after').value).toBe('name: real_image\nbatch_size: 16\n');

    await type('after', 'name: real_image\nbatch_size: 32\n');
    await act(async () => {
      (container.querySelector('[data-compose-go]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();

    expect(changePrice).toHaveBeenCalledWith({
      change: {
        file: 'config/real_pusht_image.yaml',
        after: 'name: real_image\nbatch_size: 32\n',
        author: { kind: 'human' },
      },
      root: '/lab/kepler-lab',
      effectPoints: 6,
      datasetEpisodes: null,
    });
    expect(onCompose).toHaveBeenCalledWith(expect.objectContaining({ change: COMPOSED }));
  });

  it('refuses a change with no effect, naming the field, and calls nothing', async () => {
    const changePrice = vi.fn(async () => ({ change: COMPOSED, bill: null }));
    (window as unknown as { kepler: unknown }).kepler = { changePrice };
    act(() => root.render(<ChangeComposer root="/lab/kepler-lab" onCompose={() => undefined} />));
    await settle();

    await type('file', 'config/real_pusht_image.yaml');
    await type('after', 'name: real_image\n');
    await act(async () => {
      (container.querySelector('[data-compose-go]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(changePrice).not.toHaveBeenCalled();
    expect(container.querySelector('[data-compose-refusal]')?.textContent).toBe(
      'a change needs the effect it is meant to find, in success-rate points, because that is what the bill prices',
    );
  });

  it('writes the design through the book, with the eight fields the record freezes', async () => {
    const recordDesign = vi.fn(async (design: unknown) => ({ id: 'blake3-design', design, recordedAt: '2026-11-25T20:41:00.000Z' }));
    (window as unknown as { kepler: unknown }).kepler = { recordDesign };
    const onWritten = vi.fn();
    act(() => root.render(<DesignForm root="/lab/kepler-lab" sampleCount={40} onWritten={onWritten} />));
    await settle();

    await type('perArm', '20');
    await type('resolves', '5');
    await type('unit', 'episode');
    await type('nesting', 'training-seed');
    await act(async () => {
      (container.querySelector('[data-design-write]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();

    expect(recordDesign).toHaveBeenCalledWith({
      design: {
        sample: { id: '/lab/kepler-lab', version: 'v1' },
        pairing: 'paired',
        perArm: 20,
        statistic: 'Wilson 95',
        strata: [{ name: 'episode', levels: 1 }],
        resolvesPoints: 5,
        unit: 'episode',
        nesting: 'training-seed',
      },
      sampleCount: 40,
    });
    expect(onWritten).toHaveBeenCalled();
  });

  it('refuses a design that resolves nothing, and says what a number without a design is', async () => {
    const recordDesign = vi.fn();
    (window as unknown as { kepler: unknown }).kepler = { recordDesign };
    act(() => root.render(<DesignForm root={null} onWritten={() => undefined} />));
    await settle();

    await type('perArm', '20');
    await act(async () => {
      (container.querySelector('[data-design-write]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    await settle();
    expect(recordDesign).not.toHaveBeenCalled();
    expect(container.querySelector('[data-design-refusal]')?.textContent).toBe(
      'the smallest difference says "", and a design has to state what it could resolve in points: a run that could not have seen the effect is not evidence either way',
    );
  });
});
