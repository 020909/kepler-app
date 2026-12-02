import type { IpcMain } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { SimulateResult } from '../../shared/mujoco.ts';
import { usableEnvironment } from '../env/index.ts';
import { simulateModel } from '../sim/run.ts';

export const SIM_SIMULATE = 'kepler:sim:simulate';

export async function simulatorPython(simRoot: string, userData: string): Promise<string | null> {
  const configured = process.env.KEPLER_PYTHON;
  if (configured !== undefined && existsSync(configured)) return configured;
  const built = await usableEnvironment(userData);
  if (built !== null) return built;
  // A development checkout has the pin in .venv; a packaged app has the built environment above.
  const local = path.join(simRoot, '.venv', 'bin', 'python');
  return existsSync(local) ? local : null;
}

/** One diagnostic run of a published model, from the Workbench. */
export function registerSimIpc(ipcMain: IpcMain, deps: { readonly simRoot: string; readonly userData: string }): void {
  ipcMain.handle(SIM_SIMULATE, async (_event, request: { readonly id?: unknown } | undefined): Promise<SimulateResult> => {
    const id = request?.id;
    if (typeof id !== 'string' || id.trim() === '') {
      return { ok: false, code: 'BAD_REQUEST', sentence: 'no model was named' };
    }
    const python = await simulatorPython(deps.simRoot, deps.userData);
    if (python === null) {
      return { ok: false, code: 'SIM_BINARY_MISSING', sentence: 'no interpreter with MuJoCo: build the environment or set KEPLER_PYTHON' };
    }
    const modelsRoot = process.env.KEPLER_MENAGERIE ?? path.join(deps.simRoot, '.cache', 'conformance', 'mujoco-menagerie');
    return simulateModel(id, {
      python,
      script: path.join(deps.simRoot, 'sim', 'mujoco_worker.py'),
      modelsRoot,
      logDir: path.join(deps.userData, 'sim-logs'),
    });
  });
}
