import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attemptLine,
  canStart,
  commandLine,
  elapsedLine,
  nextStartStep,
  refusedSentence,
  unwiredSentence,
  type AttemptView,
  type Launcher,
} from '../src/renderer/src/stations/train/launch.ts';
import { LAUNCH_FIXTURES, LAUNCH_PLAN, launchFromHash } from '../src/renderer/src/stations/train/launch-fixtures.ts';
import { LaunchPanel } from '../src/renderer/src/stations/train/LaunchPanel.tsx';
import { TrainStation } from '../src/renderer/src/stations/train/TrainStation.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the command is the command', () => {
  it('prints the argv verbatim and quotes only where a shell would need it', () => {
    expect(commandLine(LAUNCH_PLAN)).toBe(
      'lerobot-train --policy.type=act --dataset.repo_id=kepler/pusht-20 --output_dir=outputs/train/414 --policy.device=cuda --env.type=aloha --wandb.enable=false',
    );
    expect(commandLine({ ...LAUNCH_PLAN, argv: ['lerobot-train', '--output_dir=outputs/train/414 run'] })).toBe(
      "lerobot-train '--output_dir=outputs/train/414 run'",
    );
  });

  it('says how long in words a person reads, and says nothing when nothing started', () => {
    const start = 1_700_000_000_000;
    expect(elapsedLine(null, start)).toBeNull();
    expect(elapsedLine(start, start + 14_000)).toBe('14s');
    expect(elapsedLine(start, start + 22 * 60_000 + 7_000)).toBe('22m 7s');
    expect(elapsedLine(start, start + 3 * 3_600_000 + 4 * 60_000)).toBe('3h 4m');
  });
});

describe('an attempt that nobody can see says so', () => {
  it('does not call an unknown attempt failed, and does not offer a start', () => {
    const sentence = attemptLine(LAUNCH_FIXTURES.unknown, Date.now());
    expect(sentence).toContain('is unknown');
    expect(sentence).toContain('cannot see its process');
    expect(sentence).toContain('may have exited');
    expect(sentence).toContain('closing it here would be a guess');
    expect(sentence.toLowerCase()).not.toContain('failed');
    expect(canStart(LAUNCH_FIXTURES.unknown)).toBe(false);
  });

  it('will not report an exit code it does not have, and does not start a running attempt', () => {
    expect(attemptLine({ ...LAUNCH_FIXTURES.exited, exitCode: null }, Date.now())).toContain(
      'no exit code was recorded',
    );
    expect(attemptLine(LAUNCH_FIXTURES.exited, Date.now())).toContain('exited with code 1');
    expect(canStart(LAUNCH_FIXTURES.running)).toBe(false);
    expect(canStart(LAUNCH_FIXTURES.ready)).toBe(true);
  });

  it('keeps "this build has no launcher" apart from "the launcher refused"', () => {
    expect(unwiredSentence(LAUNCH_PLAN)).toContain('this build has no launcher');
    expect(unwiredSentence(LAUNCH_PLAN)).not.toContain('refused');
    expect(refusedSentence(LAUNCH_PLAN, new Error('no GPU free'))).toBe('the launcher refused: no GPU free');
    // A refusal with nothing said still refuses, and does not invent a reason.
    expect(refusedSentence(LAUNCH_PLAN, new Error(''))).toContain('gave no reason');
    expect(refusedSentence(LAUNCH_PLAN, undefined)).toContain('gave no reason');
  });

  it('hashes to the four states the renders need, and to nothing for an unknown name', () => {
    expect(launchFromHash('#launch=unknown')?.state).toBe('unknown');
    expect(launchFromHash('#launch=running')?.state).toBe('running');
    expect(launchFromHash('#launch=nonsense')).toBeNull();
  });
});

describe('the launch surface', () => {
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

  const startButton = (): HTMLButtonElement => container.querySelector('.launch-start') as HTMLButtonElement;

  it('starts in two acts: the first press runs nothing, the second runs once', () => {
    const onStart = vi.fn();
    act(() => root.render(<LaunchPanel attempt={LAUNCH_FIXTURES.ready} onStart={onStart} />));

    act(() => startButton().click());
    expect(onStart).not.toHaveBeenCalled();
    expect(container.querySelector('[data-confirm="ready"]')?.textContent).toContain('creates attempt 414');

    act(() => (container.querySelector('.launch-run') as HTMLButtonElement).click());
    expect(onStart).toHaveBeenCalledTimes(1);
    // The confirm step closes behind itself: a second stray click cannot launch again.
    expect(container.querySelectorAll('.launch-run')).toHaveLength(0);
  });

  it('lets the first act be taken back without running anything', () => {
    const onStart = vi.fn();
    act(() => root.render(<LaunchPanel attempt={LAUNCH_FIXTURES.ready} onStart={onStart} />));

    act(() => startButton().click());
    act(() => (container.querySelector('.launch-cancel') as HTMLButtonElement).click());
    expect(onStart).not.toHaveBeenCalled();
    expect(container.querySelector('[data-confirm]')).toBeNull();
    expect(startButton().disabled).toBe(false);
  });

  it('prints the whole command in the panel and disables start while an attempt is unknown', () => {
    act(() => root.render(<LaunchPanel attempt={LAUNCH_FIXTURES.unknown} nowMs={Date.now()} />));
    expect(container.querySelector('.launch-argv')?.textContent).toBe(commandLine(LAUNCH_PLAN));
    expect(container.querySelector('.launch')?.getAttribute('data-launch')).toBe('unknown');
    expect(container.querySelector('.launch')?.getAttribute('data-can-start')).toBe('no');
    expect(startButton().disabled).toBe(true);
    expect(container.querySelector('.launch-state')?.textContent).toContain('cannot see its process');
  });

  it('shows a running attempt with the time it has been running', () => {
    const startedAt = 1_700_000_000_000;
    const attempt: AttemptView = { ...LAUNCH_FIXTURES.running, startedAt };
    act(() => root.render(<LaunchPanel attempt={attempt} nowMs={startedAt + 22 * 60_000} />));
    expect(container.querySelector('.launch-state')?.textContent).toContain('is running, 22m 0s since it started');
    expect(startButton().disabled).toBe(true);
  });

  it('turns the confirm step off when the attempt stops being startable', () => {
    expect(nextStartStep('idle')).toBe('confirm');
    expect(nextStartStep('confirm')).toBe('idle');
  });
});

describe('the launch lives on the train station', () => {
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
    window.location.hash = '';
    vi.restoreAllMocks();
  });

  it('shows the command with the bill and the expectation beside it', () => {
    act(() => root.render(<TrainStation />));
    expect(container.querySelector('[data-station-body="train"] .launch-argv')?.textContent).toBe(
      commandLine(LAUNCH_PLAN),
    );
    // Beside, not below: what the price of knowing would be, and the prediction, share the launch
    // row. The price is a sentence rather than a fixture's number — the bill is priced from a
    // change's shape over this folder's own attempts, so a figure here would be about nothing.
    expect(container.querySelector('[data-train-bill="unpriced"]')?.textContent).toContain(
      'the bill for knowing is priced from a change, not from a launch',
    );
    expect(container.querySelector('.train-beside [data-train-bill="unpriced"]')).not.toBeNull();
  });

  const confirmStart = (): void => {
    act(() => (container.querySelector('.launch-start') as HTMLButtonElement).click());
    act(() => (container.querySelector('.launch-run') as HTMLButtonElement).click());
  };

  it('says nothing started when the start is confirmed and no launcher exists', () => {
    act(() => root.render(<TrainStation />));
    confirmStart();
    expect(container.querySelector('[data-unstarted]')?.textContent).toContain('this build has no launcher');
    // And it does not paint a run that no process is behind.
    expect(container.querySelector('.launch')?.getAttribute('data-launch')).toBe('ready');
  });

  it('says the launcher refused, in its own words, when a wired launcher says no', async () => {
    const launcher: Launcher = () => Promise.reject(new Error('no cuda device visible on this machine'));
    (window as unknown as { kepler: unknown }).kepler = { launch: launcher };
    act(() => root.render(<TrainStation />));
    confirmStart();
    await act(async () => {
      await Promise.resolve();
    });
    const said = container.querySelector('[data-unstarted]')?.textContent ?? '';
    expect(said).toBe('the launcher refused: no cuda device visible on this machine');
    // The two facts stay apart: a wired launcher never borrows the no-launcher sentence.
    expect(said).not.toContain('this build has no launcher');
    expect(container.querySelector('.launch')?.getAttribute('data-launch')).toBe('ready');
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('shows the attempt the launcher returned once one is wired', async () => {
    const launcher: Launcher = () => Promise.resolve({ ...LAUNCH_FIXTURES.running });
    (window as unknown as { kepler: unknown }).kepler = { launch: launcher };
    act(() => root.render(<TrainStation />));
    confirmStart();
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('.launch')?.getAttribute('data-launch')).toBe('running');
    expect(container.querySelector('[data-unstarted]')).toBeNull();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });
});
