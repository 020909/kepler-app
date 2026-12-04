/**
 * The loop's surface: one sentence in, one trial out.
 *
 * Three channels, and the split between them is the point. `check` answers with the first two rows
 * and nothing else, so a sentence the arm cannot do is refused in the first second having written
 * nothing; `run` takes the same sentence and answers with the nine rows; `sign` finishes a claim a
 * run already wrote, now that a person is at the machine. All three go through the same composer the
 * command line calls, so what a surface can do here is exactly what a person can do from a terminal
 * and nothing more.
 *
 * `progress` is an event rather than a channel a surface calls: each row the run pushes is forwarded
 * as it is pushed, because nine rows that appear when the run ends are a log rather than a run being
 * watched. The row forwarded is the row object the trial carries, so the window cannot drift from
 * the record.
 *
 * Presence is asked here rather than accepted from the caller: a channel that took `present: true`
 * from the renderer would be a channel an agent could sign with, and the whole value of the
 * signature is that it is not one.
 */
import type { IpcMain } from 'electron';
import path from 'node:path';
import { requestHuman } from '../attestation/presence.ts';
import { readSentence, runExperiment, signTrial } from '../experiment/index.ts';
import { findVerifier, VERIFIER_FILE } from '../verifier/index.ts';
import { measureMode } from '../experiment/mode.ts';
import { tool, stringArg, numberArg, type AgentTool } from '../operation/tools.ts';
import type {
  ExperimentMode,
  ExperimentModeCost,
  ExperimentModeRequest,
  ExperimentPreflight,
  ExperimentRequest,
  ExperimentStep,
  Trial,
} from '../../shared/experiment.ts';

export const EXPERIMENT_CHECK = 'kepler:experiment:check';
export const EXPERIMENT_RUN = 'kepler:experiment:run';
export const EXPERIMENT_SIGN = 'kepler:experiment:sign';
export const EXPERIMENT_PROGRESS = 'kepler:experiment:progress';
export const EXPERIMENT_CANCEL = 'kepler:experiment:cancel';

/** The run in flight per window, so Stop reaches the one that window started. */
const running = new Map<number, AbortController>();
export const EXPERIMENT_COST = 'kepler:experiment:cost';

/**
 * The one place a mode name becomes a mode.
 *
 * An unknown string is refused rather than coerced to the default: a surface that asked for a world
 * this build does not have must be told so, because the alternative is a number reported for a world
 * nobody chose.
 */
export function modeArg(value: unknown): ExperimentMode {
  if (value === undefined || value === null) return 'kinematic';
  if (value === 'kinematic' || value === 'physics') return value;
  throw new Error(`"${String(value)}" is not a mode this build runs: the loop measures in kinematic or physics, and nothing else`);
}

/** Where a run writes when the caller names no folder: the profile's own experiment folder. */
export function experimentFolder(profile: string): string {
  return path.join(profile, 'experiments');
}

/** The sentence, read as far as the refusal that costs nothing. Shared with the run itself. */
export function preflightOf(sentence: string): ExperimentPreflight {
  const read = readSentence(sentence);
  return { sentence: read.sentence, refused: read.ok ? null : read.refused, steps: read.rows };
}

/**
 * `simRoot` is the folder `sim/` sits in, which is the checkout in development and the bundle's own
 * resources once packaged.
 *
 * It is passed in rather than read from `process.cwd()` here: a packaged application's working
 * directory is wherever it was launched from, so a root taken from it is right on a developer's
 * machine and wrong on the day the dmg opens from Finder — the mode cost then refuses with a
 * missing `sim/physics.py` and the physics button is dead in the shipped build while every test
 * still passes. The cost, the run and the agent's tool all go through this one root.
 */
export function registerExperimentIpc(ipcMain: IpcMain, profile: string, simRoot: string): void {
  ipcMain.handle(EXPERIMENT_CHECK, (_event, request: Partial<ExperimentRequest>): ExperimentPreflight => {
    const sentence = typeof request?.sentence === 'string' ? request.sentence.trim() : '';
    if (sentence === '') {
      throw new Error('a run needs a sentence: say what the arm should do, and Kepler will decide whether it can');
    }
    return preflightOf(sentence);
  });

  /**
   * What a mode would cost here, measured by running one episode of it.
   *
   * The physics answer carries the refusal when the simulator cannot step, which is how a surface
   * refuses to start rather than falling back to the other world silently.
   */
  ipcMain.handle(EXPERIMENT_COST, async (_event, request: Partial<ExperimentModeRequest>): Promise<ExperimentModeCost> => {
    const mode = modeArg(request?.mode);
    const sentence = typeof request?.sentence === 'string' ? request.sentence.trim() : '';
    if (sentence === '') throw new Error('a cost needs the sentence it would run');
    const read = readSentence(sentence);
    if (!read.ok || read.plan === undefined) throw new Error(read.sentence);
    return measureMode({
      mode,
      plan: read.plan,
      ...(typeof request?.episodes === 'number' ? { episodes: request.episodes } : {}),
      ...(typeof request?.heldOut === 'number' ? { heldOut: request.heldOut } : {}),
      profile,
      simRoot,
    });
  });

  ipcMain.handle(EXPERIMENT_RUN, async (event, request: Partial<ExperimentRequest>): Promise<Trial> => {
    const sentence = typeof request.sentence === 'string' ? request.sentence.trim() : '';
    if (sentence === '') {
      throw new Error('a run needs a sentence: say what the arm should do, and Kepler will decide whether it can');
    }
    const mode = modeArg(request.mode);
    const presence = await requestHuman({ what: 'Kepler is about to sign the claim this run writes' });
    const controller = new AbortController();
    const window = event.sender.id;
    running.get(window)?.abort();
    running.set(window, controller);
    // Stop answers at once: the window hears "stopped" now, and the run unwinds at its next step.
    const stopped = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(new Error('stopped: you stopped this run, so no claim was written')), { once: true });
    });
    const work = runExperiment(
      {
        sentence,
        folder: typeof request.folder === 'string' && request.folder !== '' ? request.folder : experimentFolder(profile),
        ...(typeof request.episodes === 'number' ? { episodes: request.episodes } : {}),
        ...(typeof request.heldOut === 'number' ? { heldOut: request.heldOut } : {}),
        ...(typeof request.seed === 'number' ? { seed: request.seed } : {}),
        mode,
        presence: { present: presence.present, how: presence.how },
        profile,
      },
      {
        onStep: (row: ExperimentStep) => {
          if (!controller.signal.aborted && !event.sender.isDestroyed()) event.sender.send(EXPERIMENT_PROGRESS, row);
        },
        signal: controller.signal,
        simRoot,
      },
    );
    work.catch(() => undefined);
    try {
      return await Promise.race([work, stopped]);
    } finally {
      if (running.get(window) === controller) running.delete(window);
    }
  });

  ipcMain.handle(EXPERIMENT_CANCEL, (event): { readonly ok: boolean } => {
    const controller = running.get(event.sender.id);
    if (controller === undefined) return { ok: false };
    controller.abort();
    return { ok: true };
  });

  ipcMain.handle(EXPERIMENT_SIGN, async (_event, folder: string): Promise<{ readonly verified: boolean; readonly verify: string | null; readonly bundle: string | null; readonly sentence: string }> => {
    if (typeof folder !== 'string' || folder.trim() === '') {
      throw new Error('signing needs the folder a run wrote to');
    }
    /**
     * The verifier is found before a person is asked, so a build that cannot check a signature says
     * so instead of asking somebody to authorise one. It is found from where this code sits, never
     * from the working directory: an application opened from Finder has `/` for one.
     */
    const verifier = findVerifier();
    if (verifier === null) {
      return {
        verified: false,
        verify: null,
        bundle: null,
        sentence: `this build has no verifier to check a signature with: Kepler looked for bin/${VERIFIER_FILE} beside out/ and in the folder it was started from, and a packaged Kepler ships bin/ in its bundle`,
      };
    }
    const presence = await requestHuman({ what: 'Kepler is about to sign the claim this run wrote' });
    return signTrial({ folder, presence: { present: presence.present, how: presence.how }, verifier });
  });
}

/**
 * The agent's tool, which is the same call its button makes.
 *
 * It gives a model the one verb the product is built around — a sentence becomes a run — and no more
 * than that: no folder it can choose outside the profile, no presence it can assert, and no way to
 * skip a step. The answer is the trial itself, so a model that is asked "what happened" reads the
 * record rather than a summary of it.
 */
export function experimentTools(profile: string, simRoot: string): readonly AgentTool[] {
  return [
    tool({
      name: 'run_experiment',
      description:
        'Run one experiment from a sentence: parse it, refuse it if the arm cannot do it, build the scene, generate demonstrations, fix the evaluation, train, evaluate on held-out scenes, find the failures, and write a claim. Answers with the trial, whose steps say what happened at each of the nine steps.',
      channel: EXPERIMENT_RUN,
      surface: 'experiment',
      properties: {
        sentence: { type: 'string', description: 'What the arm should do, in the words a person would use, such as "pick up the red cup and put it in the drawer"' },
        episodes: { type: 'number', description: 'How many demonstrations to generate; 200 is the product default' },
        heldOut: { type: 'number', description: 'How many held-out scenes to evaluate over, one episode per scene' },
      },
      required: ['sentence'],
      call: async (args) => {
        const presence = await requestHuman({ what: 'Kepler is about to sign the claim this run writes' });
        const episodes = numberArg(args, 'episodes');
        const heldOut = numberArg(args, 'heldOut');
        return runExperiment({
          sentence: stringArg(args, 'sentence'),
          folder: experimentFolder(profile),
          ...(episodes === null ? {} : { episodes }),
          ...(heldOut === null ? {} : { heldOut }),
          presence: { present: presence.present, how: presence.how },
          profile,
        }, { simRoot });
      },
      unexpected: (detail) => `the experiment could not run: ${detail}`,
    }),
  ];
}
