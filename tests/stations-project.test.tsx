// @vitest-environment jsdom
/**
 * The Project surface: four rows with their sources, the unknowns in one place, one rescan, and an
 * import that says what it will establish before it runs.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectSurface } from '../src/renderer/src/stations/project/ProjectSurface.tsx';
import { IMPORT_FORMATS, importReady, importSummary, formatById } from '../src/renderer/src/stations/project/import-formats.ts';
import { capabilityRows, unknownsOf } from '../src/renderer/src/stations/project/capability.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FACTS = {
  root: '/lab/arm',
  robot: { id: 'so101', joints: 6, source: 'so101.urdf' },
  dataset: { episodes: 4, source: '/lab/arm/meta/info.json' },
  evaluations: 2,
  checks: { findings: 1, rules: 11, source: 'checks.json' },
};

describe('the capability report', () => {
  it('is four rows, each with a source, and counts what it could and could not establish', () => {
    const rows = capabilityRows(FACTS);
    expect(rows.map((row) => row.label)).toEqual(['Robot', 'Dataset', 'Runs', 'Physics checks']);
    for (const row of rows) {
      expect(row.source.length, row.label).toBeGreaterThan(0);
      expect(row.sentence.length, row.label).toBeGreaterThan(10);
    }
    expect(rows.every((row) => row.state === 'measured')).toBe(true);
    expect(unknownsOf(rows)).toHaveLength(0);
  });

  it('names the file that would settle what it could not read', () => {
    const rows = capabilityRows({ root: '/lab/empty' });
    expect(rows.filter((row) => row.state === 'unknown')).toHaveLength(3);
    expect(rows.find((row) => row.label === 'Robot')?.source).toContain('.urdf');
    expect(rows.find((row) => row.label === 'Dataset')?.source).toContain('meta/info.json');
    expect(rows.find((row) => row.label === 'Physics checks')?.state).toBe('refused');
  });

  it('says nothing is open rather than guessing at four absences', () => {
    expect(capabilityRows({ root: null }).every((row) => row.state === 'unknown')).toBe(true);
  });
});

describe('the import wizard', () => {
  it('offers four formats, each with fields, an expected result and a warning', () => {
    expect(IMPORT_FORMATS.map((format) => format.id)).toEqual(['urdf', 'mjcf', 'lerobot', 'rosbag2']);
    for (const format of IMPORT_FORMATS) {
      expect(format.fields.length, format.id).toBeGreaterThan(0);
      expect(format.expected.length, format.id).toBeGreaterThan(30);
      expect(format.warning.length, format.id).toBeGreaterThan(20);
      expect(formatById(format.id)).toBe(format);
    }
  });

  it('refuses a confirm with a required field empty, and names what is missing', () => {
    const format = formatById('urdf');
    expect(importReady(format, {}).ready).toBe(false);
    expect(importReady(format, {}).missing).toEqual(['URDF file']);
    expect(importReady(format, { path: '/lab/arm/robot.urdf' }).ready).toBe(true);
    expect(importSummary(format, { path: '/lab/arm/robot.urdf' })).toContain('URDF imported from /lab/arm/robot.urdf');
  });
});

describe('the project surface', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useWorkbench.setState({ root: '/lab/arm' });
    useKeplerStore.setState({ dataset: { status: 'idle' }, fossils: { status: 'idle' }, verdicts: [], station: 'project' } as never);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null });
  });

  it('draws the four rows with their sources and the unknowns together', async () => {
    await act(async () => root.render(<ProjectSurface facts={{ robot: null, dataset: null, evaluations: 0 }} />));
    expect(container.querySelectorAll('[data-project-capability]')).toHaveLength(4);
    expect(container.querySelectorAll('[data-project-source]')).toHaveLength(4);
    expect(container.querySelectorAll('[data-project-unknown]').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-project-counts]')?.textContent).toContain('measured');
  });

  it('rescans once and with nothing open does not pretend to', async () => {
    const onRescan = vi.fn();
    await act(async () => root.render(<ProjectSurface onRescan={onRescan} />));
    await act(async () => (container.querySelector('[data-project-rescan]') as HTMLButtonElement).click());
    expect(onRescan).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-project-rescan-note]')?.textContent).toContain('Re-reading');

    await act(async () => useWorkbench.setState({ root: null }));
    expect((container.querySelector('[data-project-rescan]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('walks to a station from an entry point', async () => {
    await act(async () => root.render(<ProjectSurface />));
    await act(async () => (container.querySelector('[data-project-entry="code"]') as HTMLButtonElement).click());
    expect(useKeplerStore.getState().station).toBe('code');
  });

  it('imports once the required field is filled, and says what it established', async () => {
    const onImport = vi.fn();
    await act(async () => root.render(<ProjectSurface onImport={onImport} />));
    const confirm = container.querySelector('[data-import-confirm]') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(container.querySelector('[data-import-missing]')?.textContent).toContain('URDF file');

    const field = container.querySelector('[data-import-field="path"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, '/lab/arm/robot.urdf');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(confirm.disabled).toBe(false);
    await act(async () => confirm.click());
    expect(container.querySelector('[data-import-done]')?.textContent).toContain('URDF imported from');
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it('switches format, which clears the fields and swaps the expected result', async () => {
    await act(async () => root.render(<ProjectSurface />));
    const before = container.querySelector('[data-import-expected]')?.textContent ?? '';
    await act(async () => (container.querySelector('[data-import-format="lerobot"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-import-expected]')?.textContent).not.toBe(before);
    expect(container.querySelector('[data-import-field="task"]')).not.toBeNull();
  });
});
