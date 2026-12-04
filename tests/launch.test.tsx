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
  type AttemptState,
  type AttemptView,
  type LaunchPlan,
} from '../src/renderer/src/stations/train/launch.ts';
import { LaunchAbsent, LaunchPanel } from '../src/renderer/src/stations/train/LaunchPanel.tsx';
import { TrainStation } from '../src/renderer/src/stations/train/TrainStation.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A plan a person could have composed in the Run bar, so no test rests on a product fixture. */
const PLAN: LaunchPlan = {
  attemptId: 'attempt 7',
  argv: [
    'lerobot-train',
    '--policy.type=act',
    '--dataset.repo_id=kepler/pusht-20',
    '--output_dir=outputs/train/7',
    '--policy.device=cuda',
    '--env.type=aloha',
    '--wandb.enable=false',
  ],
  cwd: '~/Desktop/kepler-app',
  configFile: 'outputs/train/7/config.json',
};

const STARTED = 1_700_000_000_000;

function attempt(state: AttemptState, overrides: Partial<AttemptView> = {}): AttemptView {
  const started = state === 'running' || state === 'exited' || state === 'unknown' ? STARTED : null;
  return {
    plan: PLAN,
    state,
    startedAt: started,
    exitCode: state === 'exited' ? 1 : null,
    refusal: null,
    ...overrides,
  };
}

describe('the command is the command', () => {
  it('prints the argv verbatim and quotes only where a shell would need it', () => {
    expect(commandLine(PLAN)).toBe(
      'lerobot-train --policy.type=act --dataset.repo_id=kepler/pusht-20 --output_dir=outputs/train/7 --policy.device=cuda --env.type=aloha --wandb.enable=false',
    );
    expect(commandLine({ ...PLAN, argv: ['lerobot-train', '--output_dir=outputs/train/7 run'] })).toBe(
      "lerobot-train '--output_dir=outputs/train/7 run'",
    );
  });

  it('says how long in words a person reads, and says nothing when nothing started', () => {
    expect(elapsedLine(null, STARTED)).toBeNull();
    expect(elapsedLine(STARTED, STARTED + 14_000)).toBe('14s');
    expect(elapsedLine(STARTED, STARTED + 22 * 60_000 + 7_000)).toBe('22m 7s');
    expect(elapsedLine(STARTED, STARTED + 3 * 3_600_000 + 4 * 60_000)).toBe('3h 4m');
  });
});

describe('an attempt that nobody can see says so', () => {
  it('does not call an unknown attempt failed, and does not offer a start', () => {
    const sentence = attemptLine(attempt('unknown'), Date.now());
    expect(sentence).toContain('is unknown');
    expect(sentence).toContain('cannot see its process');
    expect(sentence).toContain('may have exited');
    expect(sentence).toContain('closing it here would be a guess');
    expect(sentence.toLowerCase()).not.toContain('failed');
    expect(canStart(attempt('unknown'))).toBe(false);
  });

  it('will not report an exit code it does not have, and does not start a running attempt', () => {
    expect(attemptLine({ ...attempt('exited'), exitCode: null }, Date.now())).toContain(
      'no exit code was recorded',
    );
    expect(attemptLine(attempt('exited'), Date.now())).toContain('exited with code 1');
    expect(canStart(attempt('running'))).toBe(false);
    expect(canStart(attempt('ready'))).toBe(true);
  });

  it('keeps "this build has no launcher" apart from "the launcher refused"', () => {
    expect(unwiredSentence(PLAN)).toContain('this build has no launcher');
    expect(unwiredSentence(PLAN)).not.toContain('refused');
    expect(refusedSentence(PLAN, new Error('no GPU free'))).toBe('the launcher refused: no GPU free');
    // A refusal with nothing said still refuses, and does not invent a reason.
    expect(refusedSentence(PLAN, new Error(''))).toContain('gave no reason');
    expect(refusedSentence(PLAN, undefined)).toContain('gave no reason');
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
    act(() => root.render(<LaunchPanel attempt={attempt('ready')} onStart={onStart} />));

    act(() => startButton().click());
    expect(onStart).not.toHaveBeenCalled();
    expect(container.querySelector('[data-confirm="ready"]')?.textContent).toContain('creates attempt 7');

    act(() => (container.querySelector('.launch-run') as HTMLButtonElement).click());
    expect(onStart).toHaveBeenCalledTimes(1);
    // The confirm step closes behind itself: a second stray click cannot launch again.
    expect(container.querySelectorAll('.launch-run')).toHaveLength(0);
  });

  it('lets the first act be taken back without running anything', () => {
    const onStart = vi.fn();
    act(() => root.render(<LaunchPanel attempt={attempt('ready')} onStart={onStart} />));

    act(() => startButton().click());
    act(() => (container.querySelector('.launch-cancel') as HTMLButtonElement).click());
    expect(onStart).not.toHaveBeenCalled();
    expect(container.querySelector('[data-confirm]')).toBeNull();
    expect(startButton().disabled).toBe(false);
  });

  it('prints the whole command in the panel and disables start while an attempt is unknown', () => {
    act(() => root.render(<LaunchPanel attempt={attempt('unknown')} nowMs={Date.now()} />));
    expect(container.querySelector('.launch-argv')?.textContent).toBe(commandLine(PLAN));
    expect(container.querySelector('.launch')?.getAttribute('data-launch')).toBe('unknown');
    expect(container.querySelector('.launch')?.getAttribute('data-can-start')).toBe('no');
    expect(startButton().disabled).toBe(true);
    expect(container.querySelector('.launch-state')?.textContent).toContain('cannot see its process');
  });

  it('shows a running attempt with the time it has been running', () => {
    act(() => root.render(<LaunchPanel attempt={attempt('running')} nowMs={STARTED + 22 * 60_000} />));
    expect(container.querySelector('.launch-state')?.textContent).toContain('is running, 22m 0s since it started');
    expect(startButton().disabled).toBe(true);
  });

  it('turns the confirm step off when the attempt stops being startable', () => {
    expect(nextStartStep('idle')).toBe('confirm');
    expect(nextStartStep('confirm')).toBe('idle');
  });
});

describe('no attempt yet', () => {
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

  it('says there is no attempt instead of printing a fixture command', () => {
    const onCompose = vi.fn();
    act(() => root.render(<LaunchAbsent onCompose={onCompose} />));
    expect(container.querySelector('.launch')?.getAttribute('data-launch')).toBe('none');
    expect(container.querySelector('.launch-attempt')?.textContent).toBe('No attempt yet');
    expect(container.querySelector('.launch-argv')).toBeNull();
    expect(container.textContent).not.toContain('414');
    act(() => (container.querySelector('.launch-start') as HTMLButtonElement).click());
    expect(onCompose).toHaveBeenCalledTimes(1);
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
    vi.restoreAllMocks();
  });

  it('opens with no launch card at all before an attempt, and the real Run bar is the way in (K29)', () => {
    act(() => root.render(<TrainStation />));
    // No attempt is said by the empty Run field; nothing paints a launch before one exists.
    expect(container.querySelector('[data-station-body="train"] .launch')).toBeNull();
    expect(container.querySelector('.launch-argv')).toBeNull();
    expect(container.textContent).not.toContain('attempt 414');
    // The command that runs is composed in Run, not painted ahead of one.
    expect(container.querySelector('[data-runbar]')).not.toBeNull();
    expect(container.querySelector('[data-runbar-command]')).not.toBeNull();
  });

  it('still offers the composed command as the only way in, empty and unpainted', () => {
    act(() => root.render(<TrainStation />));
    const field = container.querySelector('[data-runbar-command]') as HTMLInputElement;
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('Command to run');
  });

  it('keeps the price sentence beside the launch rather than a number about nothing', () => {
    act(() => root.render(<TrainStation />));
    expect(container.querySelector('[data-train-bill="unpriced"]')?.textContent).toContain(
      'the bill for knowing is priced from a change, not from a launch',
    );
    expect(container.querySelector('.train-beside [data-train-bill="unpriced"]')).not.toBeNull();
  });
});
