import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import type { ComposedChange } from '../src/shared/change.ts';
import { composeChange } from '../src/main/config/change.ts';
import { BANDS, diffLines, dispositionLine } from '../src/renderer/src/stations/code/change.ts';
import { refusalSentence } from '../src/shared/refusal.ts';
import { BASE, CHANGE_FIXTURES, FIXTURE_FILE } from '../src/renderer/src/stations/code/change-fixtures.ts';
import { ChangePanel } from '../src/renderer/src/stations/code/ChangePanel.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REPO = path.resolve(import.meta.dirname, '..');

async function compose(name: keyof typeof CHANGE_FIXTURES): Promise<ComposedChange> {
  const fixture = CHANGE_FIXTURES[name];
  return composeChange({ ...fixture, file: path.join(REPO, FIXTURE_FILE) });
}

describe('the fixture describes the file the resolver reads', () => {
  it('is the file byte for byte, so the diff computed is the edit that was made', async () => {
    const onDisk = await readFile(path.join(REPO, FIXTURE_FILE), 'utf8');
    expect(onDisk).toBe(BASE.replaceAll('\\${', '${'));
  });
});

describe('a line that moved is a line an editor shows', () => {
  it('turns before and after into a removal and an addition, and equal lines into context', () => {
    expect(
      diffLines([
        { line: 36, before: '  batch_size: 16', after: '  batch_size: 8' },
        { line: 37, before: '  num_workers: 4', after: '  num_workers: 4' },
        { line: 38, before: null, after: '  new: line' },
        { line: 39, before: '  gone: line', after: null },
      ]),
    ).toEqual([
      { kind: 'remove', line: 36, text: '  batch_size: 16' },
      { kind: 'add', line: 36, text: '  batch_size: 8' },
      { kind: 'context', line: 37, text: '  num_workers: 4' },
      { kind: 'add', line: 38, text: '  new: line' },
      { kind: 'remove', line: 39, text: '  gone: line' },
    ]);
  });

  it('unwraps a refusal from the transport, so the sentence is what a person reads', () => {
    expect(
      refusalSentence(
        new Error(
          "Error invoking remote method 'kepler:change:compose': ChangeRefusal: this change came from a model with no reference behind it, so Kepler will not compute a consequence for it",
        ),
      ),
    ).toBe(
      'this change came from a model with no reference behind it, so Kepler will not compute a consequence for it',
    );
    expect(refusalSentence(new Error('a plain failure'))).toBe('a plain failure');
  });

  it('names the four bands in reading order with the composition emphasised', () => {
    expect(BANDS.map((band) => band.id)).toEqual(['text', 'composition', 'vocabulary', 'verdict']);
    expect(BANDS.filter((band) => band.emphasis === 'composed').map((band) => band.id)).toEqual([
      'composition',
    ]);
  });
});

describe('the panel reads the resolver, band for band', () => {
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

  it('prints the composition sentence the resolver wrote, naming the flag', async () => {
    // The row where a flag decided the value, which is the sentence band two exists for.
    const change = await compose('would-run-unchanged');
    render({ change });

    const composed = [...container.querySelectorAll('.change-composed-line')].map(
      (line) => line.textContent,
    );
    expect(composed.some((line) => line?.includes('batch_size') && line?.includes('--batch_size'))).toBe(
      true,
    );
    // Band two is the emphasised band, and the diff is band one.
    const bands = [...container.querySelectorAll('.change-band')];
    expect(bands.map((band) => band.getAttribute('data-band'))).toEqual([
      'text',
      'composition',
      'vocabulary',
      'verdict',
    ]);
    expect(bands[1]?.getAttribute('data-emphasis')).toBe('composed');
    expect(container.querySelectorAll('.change-line').length).toBeGreaterThan(0);
  });

  it('prints the verdict in words with its reason, from the resolver rather than from a count', async () => {
    const change = await compose('would-fail');
    render({ change });
    expect(container.querySelector('.change-verdict')?.textContent).toContain('would fail at load');
    expect(container.querySelector('[data-reason]')?.textContent?.length).toBeGreaterThan(10);
  });

  it('keeps a moved file with an unchanged composition visible, and says the run does not move', async () => {
    const change = await compose('would-run-unchanged');
    render({ change });
    expect(container.querySelector('.change-verdict')?.textContent).toContain(
      'would run and change nothing',
    );
    // Band two still shows the row: the file moved, the run did not.
    expect(container.querySelector('.change-composed-row')).not.toBeNull();
  });

  it('refuses a model edit with no reference by printing the resolver\'s own sentence', async () => {
    const fixture = CHANGE_FIXTURES['no-reference'];
    await expect(
      composeChange({ ...fixture, file: path.join(REPO, FIXTURE_FILE) }),
    ).rejects.toMatchObject({ code: 'unreferenced-model-edit' });

    const refusal =
      'this change came from a model with no reference behind it, so Kepler will not compute a consequence for it: a model edit must name the proposal, paper or line it came from';
    const onAccept = vi.fn();
    render({ change: null, refusal, onAccept });

    const printed = container.querySelector('.proposal-card-refusal');
    expect(printed?.textContent).toContain(refusal);
    expect(printed?.getAttribute('data-refusal-code')).toBe('unreferenced-model-edit');
    const accept = container.querySelector('.change-accept') as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    act(() => accept.click());
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('accepts with an apply path, and a build without one says the file is untouched', async () => {
    const change = await compose('would-run');
    const onAccept = vi.fn();
    render({ change, onAccept });
    act(() => (container.querySelector('.change-accept') as HTMLButtonElement).click());
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-disposition="accepted"]')?.textContent).toBe(
      dispositionLine('accepted', true),
    );

    act(() => root.unmount());
    root = createRoot(container);
    render({ change });
    act(() => (container.querySelector('.change-accept') as HTMLButtonElement).click());
    expect(container.querySelector('[data-disposition="accepted"]')?.textContent).toContain(
      'this build has no apply path',
    );
  });

  it('refuses without leaving a fragment behind', async () => {
    const change = await compose('would-fail');
    const onRefuse = vi.fn();
    render({ change, onRefuse });
    act(() => (container.querySelector('.change-refuse') as HTMLButtonElement).click());
    expect(onRefuse).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-disposition="refused"]')?.textContent).toContain(
      'nothing about this change was kept',
    );
  });
});
