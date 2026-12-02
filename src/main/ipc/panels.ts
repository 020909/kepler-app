/**
 * The three panels that had content and no channel: attribution, the physical diff and the
 * cross-simulator comparison.
 *
 * Each of these had a module that computes what a person reads and no way for a window to ask for
 * it, which is the difference between a surface a test can render and a surface a person can reach.
 * The channels here are the asking, and they compute nothing of their own: `attributionPanel`,
 * `physicalDiff` and `compareSolvers` decide every number and every sentence, and a panel places
 * them. A panel that composed its own copy could describe a report the report does not hold.
 *
 * The two reads that take files name the file that would not read, in the module's own words. An
 * absence is a claim: "no baseline was named" and "the baseline is there and would not parse" are
 * different answers, and neither of them may be a silence.
 */
import type { IpcMain } from 'electron';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { firstDivergence } from '../attribution/align.ts';
import { attributionReport, type AblationResult, type AttributionReport } from '../attribution/counterfactual.ts';
import { attributionPanel } from '../attribution/panel.ts';
import { readStepLogFrame } from '../attribution/restore.ts';
import { physicalDiff, type PhysicalDiffResult } from '../code/physical-diff.ts';
import { compareSolvers } from '../sim/cross-sim.ts';
import { simulatorPython } from './sim.ts';
import type { SolverConfig } from '../../shared/simulator-cross-sim.ts';
import type { RuntimeFrame } from '../../shared/invariants/runtime.ts';
import type {
  AttributionAnswer,
  AttributionRequest,
  CrossSimAnswer,
  PhysicalRequest,
} from '../../shared/panels.ts';

/** The three channel names, declared beside the handlers that answer them. */
export const PANELS_ATTRIBUTION = 'kepler:panels:attribution';
export const PANELS_PHYSICAL = 'kepler:panels:physical';
export const PANELS_CROSS_SIM = 'kepler:panels:cross-sim';

function resolve(root: string | null, file: string): string {
  return root === null || path.isAbsolute(file) ? file : path.resolve(root, file);
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** The frames a divergence check reads: the step log carries the state, not the contacts. */
function runtimeFrames(frames: readonly { readonly t: number; readonly qpos: readonly number[]; readonly qvel: readonly number[] }[]): RuntimeFrame[] {
  return frames.map((frame) => ({ t: frame.t, qpos: frame.qpos, qvel: frame.qvel }));
}

/**
 * The ablation rows a ranking is computed over, or a refusal naming the row that is not one.
 *
 * It reads the same document `readAblations` in `attribution/tool.ts` reads, and it is deliberately
 * the second reader of that shape: the tool's version throws the tool's refusal type, and a panel
 * that cannot tell a refusal from an emptiness would print a ranking over no ablations.
 */
async function readAblations(file: string): Promise<readonly AblationResult[] | string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return `${file} would not read as JSON, so this panel has no ablations to rank and does not guess at any`;
  }
  const rows = Array.isArray(parsed) ? parsed : (parsed as { ablations?: unknown }).ablations;
  if (!Array.isArray(rows)) {
    return `${file} holds no list of ablations: it needs an array of { "factor", "trials", "flips" } rows`;
  }
  const ablations: AblationResult[] = [];
  for (const [index, row] of rows.entries()) {
    const entry = row as Partial<AblationResult>;
    if (typeof entry.factor !== 'string' || typeof entry.trials !== 'number' || typeof entry.flips !== 'number') {
      return `${file} row ${index + 1} is not an ablation: it needs a factor and whole numbers of trials and flips`;
    }
    ablations.push({ factor: entry.factor, trials: entry.trials, flips: entry.flips });
  }
  return ablations;
}

/**
 * One attribution, as the panel that draws it.
 *
 * The order of the answers is the order a person meets them: nothing named is an empty panel that
 * says what to name; a log that is missing is the panel's own sentence naming the artifact; two logs
 * that read are the divergence, the snapshot time and the ranked causes.
 */
export async function readAttribution(request: AttributionRequest): Promise<AttributionAnswer> {
  const root = typeof request.root === 'string' && request.root !== '' ? request.root : null;
  const failed = typeof request.failed === 'string' && request.failed !== '' ? resolve(root, request.failed) : null;
  const baseline = typeof request.baseline === 'string' && request.baseline !== '' ? resolve(root, request.baseline) : null;

  if (failed === null || baseline === null) {
    return { ok: true, panel: attributionPanel({ report: null }) };
  }

  const missing: string[] = [];
  for (const file of [failed, baseline]) {
    if (!(await isFile(file))) missing.push(file);
  }
  if (missing.length > 0) {
    return { ok: true, panel: attributionPanel({ report: null, missing }) };
  }

  let failedFrames: readonly RuntimeFrame[];
  let baselineFrames: readonly RuntimeFrame[];
  try {
    failedFrames = runtimeFrames(await readStepLogFrame(failed));
    baselineFrames = runtimeFrames(await readStepLogFrame(baseline));
  } catch (error) {
    return { ok: false, sentence: error instanceof Error ? error.message : String(error) };
  }

  const ablationsPath = typeof request.ablations === 'string' && request.ablations !== '' ? resolve(root, request.ablations) : null;
  let ablations: readonly AblationResult[] = [];
  if (ablationsPath !== null) {
    if (!(await isFile(ablationsPath))) {
      return { ok: true, panel: attributionPanel({ report: null, missing: [ablationsPath] }) };
    }
    const read = await readAblations(ablationsPath);
    if (typeof read === 'string') return { ok: false, sentence: read };
    ablations = read;
  }

  const divergence = firstDivergence({ failed: failedFrames, baseline: baselineFrames });
  const report: AttributionReport = attributionReport(divergence, ablations);
  return { ok: true, panel: attributionPanel({ report }) };
}

/** The physical side of one change, computed from the two texts through the importer's parser. */
export async function readPhysicalDiff(request: PhysicalRequest): Promise<PhysicalDiffResult> {
  const root = typeof request.root === 'string' && request.root !== '' ? request.root : null;
  const file = typeof request.file === 'string' && request.file !== '' ? request.file : 'the model';

  let before: string;
  let after: string;
  try {
    before = await readFile(resolve(root, request.before), 'utf8');
  } catch {
    return { ok: false, sentence: `${request.before} is not readable, so there is no "before" side to compare against` };
  }
  try {
    after = await readFile(resolve(root, request.after), 'utf8');
  } catch {
    return { ok: false, sentence: `${request.after} is not readable, so there is nothing to review the change against` };
  }
  return physicalDiff({ file, before, after });
}

/** The two solver regimes the comparison runs, the same pair `docs/cross-sim.md` was measured with. */
const NEWTON_EULER: SolverConfig = { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 };
const CG_RK4: SolverConfig = { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 };

/**
 * The comparison, or the sentence naming what stops it.
 *
 * The panel's Compare control is the only way in, and what comes back is either a report the physics
 * actually produced or an answer about why this machine cannot produce one — never a frame of a
 * comparison nobody ran.
 */
export async function readCrossSim(deps: { readonly simRoot: string; readonly userData: string }): Promise<CrossSimAnswer> {
  const python = await simulatorPython(deps.simRoot, deps.userData);
  if (python === null) {
    return {
      ok: false,
      sentence:
        'no interpreter with MuJoCo answers on this machine, so there is no second run to compare: build the simulator environment, or set KEPLER_PYTHON to one that imports mujoco',
    };
  }
  const modelsRoot = process.env['KEPLER_MENAGERIE'] ?? path.join(deps.simRoot, '.cache', 'conformance', 'mujoco-menagerie');
  const panda = path.join(modelsRoot, 'franka_emika_panda', 'scene.xml');
  if (!(await isFile(panda))) {
    return {
      ok: false,
      sentence: `${panda} is not on this machine, so the model the comparison replays is missing and nothing was stepped`,
    };
  }
  try {
    const report = await compareSolvers({
      python,
      script: path.join(deps.simRoot, 'sim', 'mujoco_worker.py'),
      modelPath: panda,
      left: NEWTON_EULER,
      right: CG_RK4,
      seconds: 2,
      ctrlMode: 'hold',
    });
    return { ok: true, report };
  } catch (error) {
    return { ok: false, sentence: error instanceof Error ? error.message : String(error) };
  }
}

/** The three channels, each one call into the module that owns the answer. */
export function registerPanelsIpc(ipcMain: IpcMain, deps: { readonly simRoot: string; readonly userData: string }): void {
  ipcMain.handle(PANELS_ATTRIBUTION, async (_event, request: AttributionRequest | undefined): Promise<AttributionAnswer> => {
    return readAttribution(request ?? {});
  });

  ipcMain.handle(PANELS_PHYSICAL, async (_event, request: PhysicalRequest | undefined): Promise<PhysicalDiffResult> => {
    if (request === undefined || typeof request.before !== 'string' || typeof request.after !== 'string') {
      return { ok: false, sentence: 'no model pair was named, so there is no physical side to draw' };
    }
    return readPhysicalDiff(request);
  });

  ipcMain.handle(PANELS_CROSS_SIM, async (): Promise<CrossSimAnswer> => readCrossSim(deps));
}
