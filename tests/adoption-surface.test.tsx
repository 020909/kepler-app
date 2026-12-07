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
    expect(container.querySelector('.adopt-local')?.textContent).toBe('Nothing leaves this machine.');
    expect(container.querySelector('[data-progress]')?.textContent).toBe('6 things found, and none of them used yet');
  });

  it('offers the one useful thing on a row it can open, and opens that folder', () => {
    const onOpenDataset = vi.fn();
    const report = {
      version: 1 as const,
      scannedAt: '2026-11-25T00:00:00Z',
      rows: [
        {
          id: 'datasets//lab/pusht',
          source: 'datasets' as const,
          label: '206 episodes · 1 task · pusht',
          detail: '/lab/pusht',
          inference: 'open it here and the episodes, the tasks and the config are read from your own disk',
          openRoot: '/lab/pusht',
        },
        {
          id: 'keybindings/keymap',
          source: 'keybindings' as const,
          label: 'your own keymap',
          detail: '/home/.config/kepler/keymap.json',
          inference: 'the keys you already use',
        },
      ],
      progress: [],
      skipped: [],
      historyLines: 0,
    };
    act(() => root.render(<FirstLaunch report={report} progress={[]} onOpenDataset={onOpenDataset} />));

    const open = container.querySelector('[data-open]') as HTMLButtonElement;
    expect(open.textContent).toBe('Open pusht');
    // A row with nowhere to go carries no action: the surface never offers what it cannot do.
    expect(container.querySelectorAll('[data-open]')).toHaveLength(1);

    act(() => open.click());
    expect(onOpenDataset).toHaveBeenCalledWith('/lab/pusht');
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
    expect(container.querySelector('[data-empty]')?.textContent).toContain('No datasets or runs were found here.');
    expect(container.querySelectorAll('.adopt-row').length).toBe(0);
    act(() => (container.querySelector('.adopt-open') as HTMLButtonElement).click());
    expect(onOpenFolder).toHaveBeenCalledTimes(1);
    // The way out of an empty scan is not labelled as keeping anything.
    expect(container.querySelector('.adopt-done')?.textContent).toBe('Continue');
  });

  it('marks the stacks the scan saw as found, whatever the person ticks', () => {
    const report = { ...ADOPTION_FIXTURES.found, rows: [...ADOPTION_FIXTURES.found.rows, { id: 'datasets/~/bags', source: 'datasets', label: '4 ROS 2 bags', detail: '~/bags', inference: 'recordings to rank' }] };
    act(() => root.render(<FirstLaunch report={report as never} progress={ADOPTION_FIXTURES.found.progress} />));
    expect(container.querySelector('[data-adopt-stack="ros2"]')?.getAttribute('data-seen')).toBe('yes');
    expect(container.querySelector('[data-adopt-stack="ros2"] .adopt-stack-seen')?.textContent).toBe('found');
    expect(container.querySelector('[data-adopt-stack="gr00t"]')?.getAttribute('data-seen')).toBeNull();
  });

  it('says one sentence before the list and names no source in a button', () => {
    act(() => root.render(<FirstLaunch report={ADOPTION_FIXTURES.found} progress={ADOPTION_FIXTURES.found.progress} />));
    expect(container.querySelector('.adopt-title')?.textContent).toBe('What do you work with?');
    expect(container.querySelector('[data-adopt-found]')?.textContent).toBe('Found on this Mac');
    const remove = container.querySelector('.adopt-row[data-source="outputs"] .adopt-row-remove');
    expect(remove?.textContent).toBe('Remove');
    expect(remove?.getAttribute('aria-label')).toBe('Remove outputs');
    expect(container.textContent).not.toContain('model-cache');
  });

  it('offers the bundled sample beside the folder, including when the scan found nothing (M6)', () => {
    const onOpenSample = vi.fn();
    act(() => root.render(<FirstLaunch report={ADOPTION_FIXTURES.empty} progress={ADOPTION_FIXTURES.empty.progress} onOpenFolder={() => undefined} onOpenSample={onOpenSample} />));
    const sample = container.querySelector('[data-adopt-sample]') as HTMLButtonElement;
    expect(sample.textContent).toBe('Open the sample');
    expect(sample.getAttribute('title')).toContain('206 episodes');
    act(() => sample.click());
    expect(onOpenSample).toHaveBeenCalledTimes(1);
    act(() => root.render(<FirstLaunch report={ADOPTION_FIXTURES.empty} progress={ADOPTION_FIXTURES.empty.progress} onOpenFolder={() => undefined} />));
    expect(container.querySelector('[data-adopt-sample]')).toBeNull();
  });

  it('carries the findings on rather than dismissing them silently', () => {
    const onDone = vi.fn();
    act(() => root.render(<FirstLaunch report={ADOPTION_FIXTURES.found} progress={ADOPTION_FIXTURES.found.progress} onDone={onDone} />));
    act(() => (container.querySelector('.adopt-done') as HTMLButtonElement).click());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.adopt-done')?.textContent).toContain('Keep 6 and continue');
  });
});
