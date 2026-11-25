import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstLaunch } from '../src/renderer/src/stations/adopt/FirstLaunch.tsx';
import { ADOPTION_FIXTURES, PROGRESS_READING } from '../src/renderer/src/stations/adopt/adopt-fixtures.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the first launch', () => {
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

  it('names the source it is reading, and offers nothing to keep yet', () => {
    act(() => root.render(<FirstLaunch report={null} progress={PROGRESS_READING} />));
    expect(container.querySelector('.adopt')?.getAttribute('data-adopt')).toBe('reading');
    expect(container.querySelector('[data-progress]')?.textContent).toBe('reading shell history \u00b7 4,102 lines');
    expect(container.querySelector('.adopt-done')).toBeNull();
    expect(container.querySelectorAll('.adopt-row').length).toBe(0);
  });

  it('shows what was found, and where the data went', () => {
    act(() => root.render(<FirstLaunch report={ADOPTION_FIXTURES.found} progress={ADOPTION_FIXTURES.found.progress} />));
    expect(container.querySelector('.adopt')?.getAttribute('data-adopt')).toBe('found');
    expect(container.querySelectorAll('.adopt-row').length).toBe(ADOPTION_FIXTURES.found.rows.length);
    expect(container.querySelector('.adopt-row-label')?.textContent).toBe('137 invocations of lerobot-train');
    expect(container.querySelector('.adopt-local')?.textContent).toContain('nothing here leaves this machine');
    expect(container.querySelector('[data-progress]')?.textContent).toBe('5 things found, and none of them used yet');
  });

  it('removes a row and the inference with it, and says what is left', () => {
    const onRemove = vi.fn();
    act(() =>
      root.render(
        <FirstLaunch report={ADOPTION_FIXTURES.found} progress={ADOPTION_FIXTURES.found.progress} onRemove={onRemove} />,
      ),
    );
    const before = container.querySelectorAll('.adopt-row').length;
    const target = container.querySelector('.adopt-row[data-source="outputs"] .adopt-row-remove') as HTMLButtonElement;
    act(() => target.click());

    expect(onRemove).toHaveBeenCalledWith('outputs/attempts');
    expect(container.querySelectorAll('.adopt-row').length).toBe(before - 1);
    expect(container.textContent).not.toContain('11 attempts reconstructed');
    expect(container.querySelector('[data-progress]')?.textContent).toContain(`${before - 1} things found`);
  });

  it('reports what a bounded read left out, rather than implying it read everything', () => {
    act(() => root.render(<FirstLaunch report={ADOPTION_FIXTURES.found} progress={ADOPTION_FIXTURES.found.progress} />));
    expect(container.querySelector('[data-skipped]')?.textContent).toContain('stopped after 2,000 folders');
  });

  it('says a machine has nothing to adopt, and offers the picker instead of an empty list', () => {
    const onOpenFolder = vi.fn();
    act(() =>
      root.render(<FirstLaunch report={ADOPTION_FIXTURES.empty} progress={ADOPTION_FIXTURES.empty.progress} onOpenFolder={onOpenFolder} />),
    );
    expect(container.querySelector('.adopt')?.getAttribute('data-adopt')).toBe('empty');
    expect(container.querySelector('[data-empty]')?.textContent).toContain('nothing to adopt on this machine');
    expect(container.querySelectorAll('.adopt-row').length).toBe(0);
    act(() => (container.querySelector('.adopt-open') as HTMLButtonElement).click());
    expect(onOpenFolder).toHaveBeenCalledTimes(1);
    // The way out of an empty scan is not labelled as keeping anything.
    expect(container.querySelector('.adopt-done')?.textContent).toBe('continue without it');
  });

  it('carries the findings on rather than dismissing them silently', () => {
    const onDone = vi.fn();
    act(() => root.render(<FirstLaunch report={ADOPTION_FIXTURES.found} progress={ADOPTION_FIXTURES.found.progress} onDone={onDone} />));
    act(() => (container.querySelector('.adopt-done') as HTMLButtonElement).click());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.adopt-done')?.textContent).toContain('keep 5 and carry on');
  });
});
