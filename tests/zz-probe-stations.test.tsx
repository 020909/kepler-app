// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect } from 'vitest';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('probe', () => {
  it('lists controls per station', async () => {
    useWorkbench.setState({ root: null });
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const report: string[] = [];
    for (const station of STATION_IDS) {
      useKeplerStore.setState({ station, dataset: { status: 'idle' }, fossils: { status: 'idle' }, selection: null } as never);
      await act(async () => root.render(<StationSurface />));
      await act(async () => { await Promise.resolve(); });
      const controls = container.querySelectorAll('button, a[href], input, select, textarea');
      const empty = container.querySelector('[data-empty-state]');
      report.push(`${station}: controls=${controls.length} emptyState=${empty === null ? 'no' : 'yes'} text="${(container.textContent ?? '').slice(0, 90).replace(/\s+/g, ' ')}"`);
    }
    console.log(report.join('\n'));
    await act(async () => root.unmount());
    container.remove();
    expect(report.length).toBe(9);
  });
});
