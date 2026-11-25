import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BANDS, VERDICT_WORDS, unitRefusal } from '../src/renderer/src/stations/code/change.ts';
import { CHANGE_FIXTURES } from '../src/renderer/src/stations/code/change-fixtures.ts';
import { ChangePanel } from '../src/renderer/src/stations/code/ChangePanel.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('a change is a unit of four parts', () => {
  it('names the four bands in the order a person reads them, with the composition emphasised', () => {
    expect(BANDS.map((band) => band.id)).toEqual(['diff', 'composition', 'consequences', 'verdict']);
    expect(BANDS.filter((band) => band.emphasis === 'composed').map((band) => band.id)).toEqual([
      'composition',
    ]);
  });

  it('says the verdict in words rather than a colour', () => {
    expect(VERDICT_WORDS['would-run']).toBe('would run');
    expect(VERDICT_WORDS['would-fail']).toBe('would fail at load');
    for (const words of Object.values(VERDICT_WORDS)) {
      expect(words.trim().length).toBeGreaterThan(3);
    }
  });

  it('refuses a model edit that cites nothing, and every unit missing a band', () => {
    expect(unitRefusal(CHANGE_FIXTURES['no-reference'])).toContain('cited no reference');
    expect(unitRefusal(CHANGE_FIXTURES['would-run'])).toBeNull();

    const noConsequences = { ...CHANGE_FIXTURES['would-run'], consequences: [] };
    expect(unitRefusal(noConsequences)).toContain('vocabulary consequences are missing');
  });
});

describe('the panel on the Code station', () => {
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

  function render(props: Parameters<typeof ChangePanel>[0]): void {
    act(() => root.render(<ChangePanel {...props} />));
  }

  it('prints the four bands, and band two says where the value came from', () => {
    render({ unit: CHANGE_FIXTURES['would-run'] });
    const bands = [...container.querySelectorAll('.change-band')];
    expect(bands.map((band) => band.getAttribute('data-band'))).toEqual([
      'diff',
      'composition',
      'consequences',
      'verdict',
    ]);
    expect(bands[1]?.getAttribute('data-emphasis')).toBe('composed');

    const composed = [...container.querySelectorAll('.change-composed-line')].map(
      (line) => line.textContent,
    );
    expect(composed).toContain('batch_size: 8 → 32 (from --batch_size, not from the file)');
    // The reference is the only prose, and it is on the line above the bands.
    expect(container.querySelector('.change-reference')?.textContent).toContain('a model proposed this change, from');
  });

  it('prints the verdict as words beside its reason, never as a colour alone', () => {
    render({ unit: CHANGE_FIXTURES['would-fail'] });
    const verdict = container.querySelector('.change-verdict');
    expect(verdict?.textContent).toBe('would fail at load');
    expect(container.querySelector('[data-reason]')?.textContent).toContain('dataset declares 6');
  });

  it('cannot accept a model edit with no reference, and says why in place', () => {
    const onAccept = vi.fn();
    render({ unit: CHANGE_FIXTURES['no-reference'], onAccept });
    const accept = container.querySelector('.change-accept') as HTMLButtonElement;
    const refuse = container.querySelector('.change-refuse') as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    expect(refuse.disabled).toBe(false);
    expect(container.querySelector('.change-refused')?.textContent).toContain('cited no reference');

    act(() => accept.click());
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('accepts with an apply path, and a build without one says the file is untouched', () => {
    const onAccept = vi.fn();
    render({ unit: CHANGE_FIXTURES['would-run'], onAccept });
    act(() => (container.querySelector('.change-accept') as HTMLButtonElement).click());
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-disposition="accepted"]')?.textContent).toContain(
      'the text was applied',
    );

    act(() => root.unmount());
    root = createRoot(container);
    render({ unit: CHANGE_FIXTURES['would-run'] });
    act(() => (container.querySelector('.change-accept') as HTMLButtonElement).click());
    expect(container.querySelector('[data-disposition="accepted"]')?.textContent).toContain(
      'this build has no apply path',
    );
  });

  it('refuses without leaving a fragment behind', () => {
    const onRefuse = vi.fn();
    render({ unit: CHANGE_FIXTURES['would-fail'], onRefuse });
    act(() => (container.querySelector('.change-refuse') as HTMLButtonElement).click());
    expect(onRefuse).toHaveBeenCalledTimes(1);
    const line = container.querySelector('[data-disposition="refused"]')?.textContent ?? '';
    expect(line).toContain('the file is untouched');
    expect(line).toContain('nothing about this change was kept');
  });
});
