// @vitest-environment jsdom
/** The Project station is a real surface with its own heading, even before a folder is open. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectStation } from '../src/renderer/src/stations/project/ProjectStation.tsx';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the project station', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => { useWorkbench.setState({ root: null }); container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); delete (window as unknown as { kepler?: unknown }).kepler; });

  it('renders its heading and its own station frame without a project', async () => {
    await act(async () => root.render(<ProjectStation />));
    expect(container.querySelector('[data-station="project"]')).not.toBeNull();
    expect(container.querySelector('#project-title')?.textContent).toBe('Project');
    expect(container.querySelector('[data-empty-state]')?.textContent).toContain('No project');
  });
});