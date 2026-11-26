import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntakeDrawer } from '../src/renderer/src/components/IntakeDrawer.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { IntakeProgress, IntakeReport } from '../src/shared/intake.ts';
import { INTAKE_STEPS } from '../src/shared/intake.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/lab/session-2026-11-20';

function report(): IntakeReport {
  return {
    version: 1,
    root: ROOT,
    format: 'rosbag2',
    detection: {
      root: ROOT,
      format: 'rosbag2',
      evidence: 'metadata.yaml and 1 sqlite3 container (bag_0.db3)',
      also: [],
      native: false,
      refusal: null,
    },
    converted: true,
    destination: `${ROOT}/.kepler/intake`,
    filesRead: ['metadata.yaml', 'bag_0.db3'],
    episodes: [{ episode: 0, source: 'bag_0.db3', frames: 40, task: null }],
    frames: 40,
    fields: [{ field: 'observation.state', source: 'sensor_msgs/msg/JointState positions on the state topic' }],
    holes: [
      { name: 'action', sentence: 'the bag carries no command topic, so the corpus has states and no action column' },
      { name: 'camera frames', sentence: '1 image topic (/camera/color) holds messages this reader does not decode' },
    ],
    ignored: [{ name: '/camera/color', reason: 'sensor_msgs/msg/Image, 8 messages: no channel this reader maps' }],
    refusal: null,
    checks: {
      episodes: 1,
      frames: 40,
      complete: true,
      total: 1,
      byKind: { cadence: 1, skew: 0, 'joint-range': 0, 'duplicate-initial-state': 0, resolution: 0, stall: 0 },
      first: [{ kind: 'cadence', episode: 0, frame: 6, detail: 'frame 6 arrives 0.4000 s after the one before it', evidence: {} }],
    },
  };
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('the intake drawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ intakeOpen: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ intakeOpen: false });
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('opens on Cmd Shift I, and the same key closes it', () => {
    expect(commandFor({ key: 'i', metaKey: true, shiftKey: true }, { station: 'code', tempo: 'take', typing: false })).toEqual({
      kind: 'intake',
    });
    useKeplerStore.getState().setIntakeOpen(!useKeplerStore.getState().intakeOpen);
    expect(useKeplerStore.getState().intakeOpen).toBe(false);
  });

  it('calls the ladder over the folder a person named, and draws every hole the answer names', async () => {
    const answer = report();
    const intakeConvert = vi.fn(async () => answer);
    const intakeDetect = vi.fn(async () => answer.detection);
    (window as unknown as { kepler: unknown }).kepler = { intakeConvert, intakeDetect };

    await act(async () => {
      root.render(<IntakeDrawer />);
      await Promise.resolve();
    });
    const input = container.querySelector<HTMLInputElement>('[data-intake-folder]');
    expect(input).not.toBeNull();
    typeInto(input!, ROOT);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-intake-convert]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(intakeConvert).toHaveBeenCalledWith({ root: ROOT });
    expect(container.querySelector('[data-intake-card]')).not.toBeNull();
    expect(container.querySelector('[data-intake-summary]')?.textContent).toBe('rosbag2 (sqlite3) · 1 episode · 40 frames · 2 holes');
    const holes = [...container.querySelectorAll('[data-intake-hole]')].map((node) => node.getAttribute('data-intake-hole'));
    expect(holes).toEqual(['action', 'camera frames']);
    // The holes are on the card itself: a disclosure in front of them is the failure this drawer exists to avoid.
    expect(container.querySelectorAll('details').length).toBe(0);
    expect(container.querySelector('[data-intake-flag]')?.textContent).toContain('cadence');
    expect(container.querySelector('[data-intake-destination]')?.textContent).toBe(`written to ${ROOT}/.kepler/intake`);
  });

  it('subscribes to the ladder’s steps once, however often the surface re-renders', async () => {
    const onIntakeProgress = vi.fn((_listener: (progress: readonly IntakeProgress[]) => void) => () => undefined);
    (window as unknown as { kepler: unknown }).kepler = {
      intakeConvert: vi.fn(async () => report()),
      intakeDetect: vi.fn(async () => report().detection),
      onIntakeProgress,
    };

    await act(async () => {
      root.render(<IntakeDrawer />);
      await Promise.resolve();
    });
    expect(onIntakeProgress).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('[data-step]')).toHaveLength(INTAKE_STEPS.length);

    const input = container.querySelector<HTMLInputElement>('[data-intake-folder]');
    typeInto(input!, ROOT);
    await act(async () => {
      useKeplerStore.setState({ intakeOpen: true });
      await Promise.resolve();
    });
    expect(onIntakeProgress).toHaveBeenCalledTimes(1);
  });

  it('offers the environment build when the refusal is that the environment is missing', async () => {
    const answer: IntakeReport = {
      ...report(),
      converted: false,
      destination: null,
      episodes: [],
      frames: 0,
      fields: [],
      holes: [],
      ignored: [],
      checks: null,
      refusal: 'this is a legacy ALOHA HDF5 folder and Kepler has not built the environment its reader runs in: sim-venv under the application’s data directory is where it would go',
    };
    const envBuild = vi.fn(async () => ({ python: null, folder: '/profile/sim-venv' }));
    (window as unknown as { kepler: unknown }).kepler = {
      intakeConvert: vi.fn(async () => answer),
      intakeDetect: vi.fn(async () => answer.detection),
      envBuild,
    };

    await act(async () => {
      root.render(<IntakeDrawer />);
      await Promise.resolve();
    });
    typeInto(container.querySelector<HTMLInputElement>('[data-intake-folder]')!, ROOT);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-intake-convert]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-intake-refusal]')?.textContent).toContain('has not built the environment');

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-intake-build-env]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(envBuild).toHaveBeenCalledTimes(1);
  });

  it('says the build exposes no ladder rather than drawing an empty one', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => {
      root.render(<IntakeDrawer />);
      await Promise.resolve();
    });
    typeInto(container.querySelector<HTMLInputElement>('[data-intake-folder]')!, ROOT);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-intake-detect]')?.click();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-intake-summary]')?.textContent).toBe(
      'this build exposes no intake ladder, so no foreign folder can be read',
    );
  });
});
