/**
 * The rehearsal a queue commits a run on: seven rows, forty seconds, no verdict (spec 2.8).
 *
 * Every row is answered by looking, not by describing: the dataset through the same reader the
 * episode table uses, the config through the same composer the Code station uses, the checkpoint
 * by a header read, the interpreter by asking it, torch by importing it in that interpreter, the
 * policy's shape by comparing what the config declares against what the dataset's own `info.json`
 * declares, and the target by the slug rule the launcher applies.
 *
 * Two rules keep the rows honest. A check that runs out of budget is `unknown` and says so — the
 * forty seconds is a ceiling on the whole rehearsal, and a row nobody reached must never read as a
 * pass. And a row whose subject was never named is `absent`, because a fit with no checkpoint to
 * resume has not failed a checkpoint check.
 */
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  PREFLIGHT_BUDGET_MS,
  type PreflightReport,
  type PreflightRequest,
  type PreflightRow,
} from '../../shared/preflight.ts';
import { readInfo } from '../lerobot/index.ts';
import { composeConfig } from '../config/index.ts';

const run = promisify(execFile);

/** A command with its own timeout, so one slow check cannot eat the whole budget. */
async function ask(file: string, args: readonly string[], timeout: number): Promise<{ ok: boolean; text: string }> {
  try {
    const { stdout, stderr } = await run(file, [...args], { timeout });
    return { ok: true, text: `${stdout}${stderr}`.trim() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, text: message.split('\n')[0] ?? message };
  }
}

/**
 * The files a checkpoint folder holds, which is what makes it resumable.
 *
 * The distinguishing fact in this field is one sentence long: LeRobot uploads `model.safetensors`
 * and nothing else, so a tracker cannot know whether a checkpoint can be resumed. So this row
 * names the three files that decide it rather than only whether something is on disk.
 */
async function checkpointRow(checkpoint: string): Promise<PreflightRow> {
  const info = await stat(checkpoint).catch(() => null);
  if (info === null) {
    return {
      id: 'checkpoint',
      state: 'fail',
      sentence: `checkpoint: there is nothing at ${checkpoint}`,
    };
  }
  if (info.isFile() && path.extname(checkpoint) === '.json') {
    return {
      id: 'checkpoint',
      state: 'unknown',
      sentence: `checkpoint: ${path.basename(checkpoint)} is a record, not weights, so whether it can be resumed cannot be read here`,
      evidence: { bytes: info.size },
    };
  }
  const weights = await stat(path.join(checkpoint, 'model.safetensors')).catch(() => null);
  const optimizer = await stat(path.join(checkpoint, 'optimizer.pt')).catch(() => null);
  const trainer = await stat(path.join(checkpoint, 'training_state.pt')).catch(() => null);
  const size = weights?.size ?? info.size;
  const megabytes = Math.round(size / (1024 * 1024));
  if (weights === null && info.isDirectory()) {
    return {
      id: 'checkpoint',
      state: 'fail',
      sentence: `checkpoint: ${path.basename(checkpoint)} holds no model.safetensors, so there are no weights to load`,
    };
  }
  if (optimizer === null || trainer === null) {
    return {
      id: 'checkpoint',
      state: 'pass',
      sentence: `${megabytes} MB, weights only: export it, but a resume would lose the optimizer and the random number generator`,
      evidence: { megabytes, optimizer: optimizer === null ? null : 'present', trainer: trainer === null ? null : 'present' },
    };
  }
  return {
    id: 'checkpoint',
    state: 'pass',
    sentence: `${megabytes} MB with optimizer and training state: resume this attempt`,
    evidence: { megabytes, optimizer: 'present', trainer: 'present' },
  };
}

/**
 * Whether the policy the config declares can take the observation the dataset declares.
 *
 * Both sides must be named for this row to answer: the config's own policy entry and the dataset's
 * `features` in `info.json`. A config that names no policy and a dataset that declares no state
 * give `absent` and `unknown` rather than a green row over two absences.
 */
async function shapeRow(
  root: string,
  entries: readonly { path: string; resolvedValue: string | null }[],
  readable: boolean,
): Promise<PreflightRow> {
  const declared = entries.find((entry) => /^policy\.(type|name|_target_)$/.test(entry.path) || entry.path === 'policy.name');
  const stateShape = entries.find((entry) => /^dataset\.(features|state_shape|state_dim)$/.test(entry.path));
  let features: number | null = null;
  try {
    const info = await readInfo(root);
    const state = info.features['observation.state'];
    if (state !== undefined) features = state.shape.reduce<number>((total, size) => total * (size ?? 1), 1);
  } catch {
    features = null;
  }
  if (!readable) {
    return {
      id: 'shape',
      state: 'unknown',
      sentence: 'the dataset could not be read, so there is no observation space to match the policy against',
    };
  }
  if (declared === undefined && features === null) {
    return { id: 'shape', state: 'absent', sentence: 'neither the config nor the dataset names a policy or a state shape' };
  }
  if (features === null) {
    return {
      id: 'shape',
      state: 'unknown',
      sentence: 'the dataset declares no observation.state, so there is nothing to compare the policy against',
    };
  }
  if (declared === undefined) {
    return {
      id: 'shape',
      state: 'unknown',
      sentence: `the dataset declares ${features} observation values and the launcher config names no policy to take them`,
      evidence: { observation: features },
    };
  }
  const wanted = stateShape === undefined ? null : Number(stateShape.resolvedValue);
  if (wanted === null || !Number.isFinite(wanted)) {
    return {
      id: 'shape',
      state: 'pass',
      sentence: `${declared.resolvedValue ?? 'a policy'} against ${features} observation values, which the policy reads at load time`,
      evidence: { observation: features },
    };
  }
  return {
    id: 'shape',
    state: wanted === features ? 'pass' : 'fail',
    sentence:
      wanted === features
        ? `${declared.resolvedValue ?? 'the policy'} takes ${features} and the dataset declares ${features}`
        : `the policy is declared for ${wanted} observation values and the dataset declares ${features}`,
    evidence: { observation: features, declared: wanted },
  };
}

/**
 * Runs the rehearsal.
 *
 * The budget is spent in order, so a dataset that will not resolve costs one row's time and the
 * rest still answer: a rehearsal that stops at the first failure hides the three other reasons the
 * run would not have worked.
 */
export async function rehearse(request: PreflightRequest, options: { budgetMs?: number } = {}): Promise<PreflightReport> {
  const started = Date.now();
  const budget = options.budgetMs ?? PREFLIGHT_BUDGET_MS;
  const remaining = (): number => Math.max(250, budget - (Date.now() - started));
  const rows: PreflightRow[] = [];
  let complete = true;

  /** Runs one row under the remaining budget, and records the cut-off if it hits it. */
  const row = async (id: PreflightRow['id'], check: () => Promise<PreflightRow>): Promise<void> => {
    if (Date.now() - started >= budget) {
      complete = false;
      rows.push({ id, state: 'unknown', sentence: 'the forty seconds ran out before this row was reached' });
      return;
    }
    const rowStarted = Date.now();
    const answered = await check().catch(
      (error: unknown): PreflightRow => ({
        id,
        state: 'unknown',
        sentence: error instanceof Error ? error.message : String(error),
      }),
    );
    if (Date.now() - rowStarted >= remaining()) complete = false;
    rows.push(answered);
  };

  const root = request.root.trim();

  let datasetReadable = false;
  await row('dataset', async () => {
    const info = await readInfo(root);
    datasetReadable = true;
    return {
      id: 'dataset',
      state: 'pass',
      sentence: `${info.totalEpisodes} episodes, ${info.totalTasks} tasks, ${info.fps} fps`,
      evidence: { episodes: info.totalEpisodes, tasks: info.totalTasks, fps: info.fps },
    };
  });

  let composed: readonly { path: string; resolvedValue: string | null }[] = [];
  await row('config', async () => {
    if (request.configFile === undefined || request.configFile.trim() === '') {
      return { id: 'config', state: 'absent', sentence: 'this draft names no launcher config, so there is none to compose' };
    }
    const config = await composeConfig({ file: request.configFile });
    composed = config.entries;
    const unresolved = config.unresolved;
    return {
      id: 'config',
      state: unresolved.length === 0 ? 'pass' : 'fail',
      sentence:
        unresolved.length === 0
          ? `${config.entries.length} values composed, ${config.targets.length} targets resolved`
          : `${unresolved.length} values do not resolve: ${unresolved.slice(0, 3).join(', ')}`,
      evidence: { entries: config.entries.length, targets: config.targets.length, unresolved: unresolved.length },
    };
  });

  await row('checkpoint', async () => {
    if (request.checkpoint === undefined || request.checkpoint.trim() === '') {
      return { id: 'checkpoint', state: 'absent', sentence: 'this draft names no checkpoint, so nothing is resumed' };
    }
    return checkpointRow(request.checkpoint);
  });

  let interpreterOk = false;
  await row('interpreter', async () => {
    const python = request.python?.trim() ?? '';
    if (python === '') {
      return {
        id: 'interpreter',
        state: 'unknown',
        sentence: 'no environment is built yet, so there is no interpreter to ask: `pnpm env:build` in the window makes one',
      };
    }
    const answer = await ask(python, ['-c', 'import sys; print(sys.version.split()[0])'], Math.min(6000, remaining()));
    if (!answer.ok || !/^\d+\.\d+/.test(answer.text)) {
      return { id: 'interpreter', state: 'fail', sentence: `${python} did not answer with a version: ${answer.text}` };
    }
    const [major, minor] = answer.text.split('.').map(Number);
    const inWindow = major === 3 && (minor ?? 0) >= 10 && (minor ?? 0) <= 13;
    interpreterOk = inWindow;
    return {
      id: 'interpreter',
      state: inWindow ? 'pass' : 'fail',
      sentence: inWindow
        ? `${python} answers ${answer.text}`
        : `${python} answers ${answer.text}, which is outside the 3.10 to 3.13 window this environment builds in`,
      evidence: { version: answer.text },
    };
  });

  await row('framework', async () => {
    const python = request.python?.trim() ?? '';
    if (python === '' || !interpreterOk) {
      return { id: 'framework', state: 'unknown', sentence: 'no working interpreter to import torch in' };
    }
    const answer = await ask(python, ['-c', 'import torch; print(torch.__version__)'], Math.min(10_000, remaining()));
    if (!answer.ok) {
      return { id: 'framework', state: 'fail', sentence: `torch does not import in ${python}: ${answer.text}` };
    }
    return { id: 'framework', state: 'pass', sentence: `torch ${answer.text}`, evidence: { torch: answer.text } };
  });

  await row('shape', () => shapeRow(root, composed, datasetReadable));

  await row('target', async () => {
    const slug = request.slug?.trim() ?? '';
    if (slug === '') return { id: 'target', state: 'absent', sentence: 'this draft names no kernel to push to' };
    const ok = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug);
    return {
      id: 'target',
      state: ok ? 'pass' : 'fail',
      sentence: ok ? `${slug} is a kernel slug this launcher can push to` : `${slug} is not owner/name, so nothing can be pushed to it`,
    };
  });

  return { root, rows, elapsedMs: Date.now() - started, budgetMs: budget, complete };
}
