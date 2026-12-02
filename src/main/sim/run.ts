/**
 * One model, ten seconds, through the worker and into a bounded step log.
 *
 * This is the operation the Simulate button calls. It is not the adapter: an adapter is for a
 * policy run with resets and controls, while this is a diagnostic run that answers "does this model
 * step, and what does the state hash say". It keeps the same worker, the same protocol and the same
 * refusal codes, so a surface does not learn a second vocabulary.
 */
import path from 'node:path';
import type { SimulateResult } from '../../shared/mujoco.ts';
import { BUILTIN_MJCF, loadMjcfFile } from '../embodiment/mjcf-builtins.ts';
import { checkInvariants } from '../../shared/invariants/index.ts';
import { checkRuntime, type RuntimeTrace } from '../../shared/invariants/runtime.ts';
import { MujocoError, MujocoWorker } from './mujoco.ts';
import { StepLog } from './step-log.ts';

export interface SimulateEnvironment {
  readonly python: string;
  readonly script: string;
  readonly modelsRoot: string;
  readonly logDir: string;
}

const MAX_STEPS = 200_000;

/**
 * The pre-run gate: a model with a blocking physical finding does not reach the worker.
 *
 * Static findings only here. Runtime checks need a run, and a run is what this gate is protecting;
 * a blocking error at parse time is cheaper to show than a simulation that steps a negative mass.
 * A model that cannot be parsed is left to the worker to refuse with its own code, because this
 * gate must not turn an import problem into a physics claim.
 */
export function preflightModel(modelsRoot: string, relative: string, kind: 'arm' | 'humanoid' | 'mobile-base' | 'drone' | 'vehicle' | 'other' = 'other'): string | null {
  const embodiment = loadMjcfFile(modelsRoot, relative, kind);
  if (embodiment === null) return null;
  const blocking = [...checkInvariants({ embodiment }).findings, ...checkRuntime({ embodiment })].filter((finding) => finding.severity === 'error');
  return blocking.length === 0 ? null : `blocking physical finding: ${blocking[0]?.sentence ?? 'unknown'}`;
}


export async function simulateModel(id: string, environment: SimulateEnvironment, seconds = 10): Promise<SimulateResult> {
  const builtin = BUILTIN_MJCF.find((candidate) => candidate.id === id);
  if (builtin === undefined) {
    return { ok: false, code: 'BAD_REQUEST', sentence: `no published model is named ${id}` };
  }
  const modelPath = path.join(environment.modelsRoot, builtin.directory, builtin.file);
  const blocking = preflightModel(environment.modelsRoot, path.join(builtin.directory, builtin.file), builtin.kind);
  if (blocking !== null) return { ok: false, code: 'MODEL_INVALID', sentence: blocking };
  const worker = new MujocoWorker({ python: environment.python, script: environment.script, cwd: path.dirname(environment.script) });
  try {
    const loaded = await worker.load(modelPath, 60_000);
    const steps = Math.min(Math.max(1, Math.round(seconds / loaded.timestep)), MAX_STEPS);
    const every = Math.max(1, Math.floor(steps / 300));
    const toolBody = loaded.bodies.length > 1 ? (loaded.bodies.at(-1) ?? undefined) : undefined;
    const started = Date.now();
    const ran = await worker.run(steps, every, { ...(toolBody === undefined ? {} : { toolBody }), timeoutMs: 60_000 });
    const ms = Date.now() - started;
    const log = new StepLog({ dir: environment.logDir }).write(`${builtin.id}-${ran.hash}`, ran.frames);
    const last = ran.frames.at(-1);
    /**
     * The run, in the shape the runtime checks read. The joints and channels are left empty because
     * this is a diagnostic step of a published model, not a policy run: a check that needs a joint
     * list skips rather than inventing one, and penetration, NaN, reset, clock and solver flags run.
     */
    const trace: RuntimeTrace = {
      frames: ran.frames.map((frame) => ({
        t: frame.t,
        qpos: frame.qpos,
        qvel: frame.qvel,
        ...(frame.contact_depth === undefined ? {} : { contactDepth: frame.contact_depth }),
        ...(frame.contact_count === undefined ? {} : { contactCount: frame.contact_count }),
      })),
      joints: [],
      channels: [],
    };
    const findings = checkRuntime({ trace });
    return {
      ok: true,
      id: builtin.id,
      frames: ran.frames.length,
      contacts: ran.contacts,
      hash: ran.hash,
      ms,
      steps,
      rate: ms === 0 ? 0 : Math.round((steps / ms) * 1000),
      logPath: log.path,
      logBytes: log.bytes,
      truncated: log.truncated,
      finalQpos: last?.qpos ?? [],
      tool: last?.tool ?? [],
      trace,
      findings,
      sentence: `${builtin.label} stepped ${steps} times in ${ms} ms`,
    };
  } catch (error) {
    const code = error instanceof MujocoError ? error.code : 'WORKER_CRASHED';
    return { ok: false, code, sentence: error instanceof Error ? error.message : String(error) };
  } finally {
    await worker.close();
  }
}