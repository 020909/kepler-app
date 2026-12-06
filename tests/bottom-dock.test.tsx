// @vitest-environment jsdom
/**
 * The bottom dock reads real state.
 *
 * Timeline is the open task's steps, Jobs is the attempt book, Diagnostics is the workspace's
 * findings. The Logs tab was a placeholder sentence and is gone rather than faked.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BottomDock } from '../src/renderer/src/components/BottomDock.tsx';
import { useLoopRun } from '../src/renderer/src/state/loop-run.ts';
import { useWorkspaceDiagnostics } from '../src/renderer/src/state/workspace-diagnostics.ts';
import type { AttemptRecord } from '../src/shared/attempt.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const JOB = {
  id: 'attempt-1',
  plan: { attemptId: 'attempt-1', argv: ['lerobot-train', '--steps', '2000'], cwd: '/lab', configFile: '/lab/config.yaml' },
  state: 'exited',
  startedAt: 1,
  exitCode: 0,
  refusal: null,
  gpu: true,
  lines: 12,
  take: null,
  attachments: {},
  note: null,
  uses: { dataset: null, checkpoint: null, policy: null, absence: [] },
  recordedAt: '2026-12-05T00:00:00.000Z',
  endedAt: '2026-12-05T00:01:00.000Z',
} as unknown as AttemptRecord;

describe('the bottom dock', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useWorkspaceDiagnostics.setState({ diagnostics: [] });
    useLoopRun.setState({ activeId: null, tasks: [] });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  const press = async (tab: string): Promise<void> => {
    await act(async () => {
      container.querySelector<HTMLButtonElement>(`[data-dock-tab="${tab}"]`)?.click();
    });
  };

  it('has no Logs tab to pretend with', async () => {
    await act(async () => root.render(<BottomDock />));
    expect(container.querySelector('[data-dock-tab="logs"]')).toBeNull();
  });

  it('lists the open task steps in Timeline', async () => {
    useLoopRun.setState({
      activeId: 't1',
      tasks: [
        {
          id: 't1',
          asked: 'pick up the cup',
          phase: 'running',
          answer: null,
          detail: null,
          rows: [{ step: 'parse', status: 'ran', sentence: 'parsed the scene in 3 ms', ms: 3, data: {} }],
          trial: null,
          signature: null,
          lastRowAt: 0,
          at: 0,
        },
      ] as never,
    });

    await act(async () => root.render(<BottomDock />));
    await press('timeline');

    expect(container.querySelector('[data-dock-body="timeline"]')?.textContent).toContain('parsed the scene in 3 ms');
  });

  it('lists attempts from the book in Jobs', async () => {
    const attempts = vi.fn().mockResolvedValue([JOB]);
    (window as unknown as { kepler: unknown }).kepler = { attempts };

    await act(async () => root.render(<BottomDock />));
    await press('jobs');

    expect(attempts).toHaveBeenCalledWith(20);
    expect(container.querySelector('[data-dock-body="jobs"]')?.textContent).toContain('lerobot-train');
  });

  it('names the finding in Diagnostics', async () => {
    useWorkspaceDiagnostics.setState({
      diagnostics: [{ id: 'd1', code: 'DEGREE_LIE', severity: 'error', message: 'a joint is written in degrees' }] as never,
    });

    await act(async () => root.render(<BottomDock />));
    await press('diagnostics');

    expect(container.querySelector('[data-dock-body="diagnostics"]')?.textContent).toContain('DEGREE_LIE');
  });
});
