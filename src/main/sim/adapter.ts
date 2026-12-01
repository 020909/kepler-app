/**
 * MuJoCo behind the simulator adapter contract.
 *
 * The worker speaks protocol 2; this class is the typed boundary the rest of the app sees. It is
 * honest about the two things the contract asks for and this lane does not do yet: `load(plan)`
 * compiles a desk scene elsewhere, so a caller with a plan gets a refusal naming the compiler, and
 * `audit` needs the step log K2.17 will write. The file path a builtin model uses is `loadModel`.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import type {
  AdapterResult,
  CapabilityManifest,
  HealthStatus,
  ProbeResult,
  SimulatorAdapter,
  SimulatorErrorCode,
  SimulatorSession,
  SimulatorState,
} from '../../shared/adapters/types.ts';
import type { PhysicsAudit } from '../../shared/physics-audit.ts';
import type { ScenePlan, Triple } from '../../shared/scene.ts';
import { MujocoError, MujocoWorker } from './mujoco.ts';

function mapError(error: unknown): { code: SimulatorErrorCode; message: string } {
  if (error instanceof MujocoError) {
    if (error.code === 'PHYSICS_NAN') return { code: 'PHYSICS_NAN_DIVERGENCE', message: error.message };
    if (error.code === 'WORKER_CRASHED' || error.code === 'TIMEOUT') return { code: 'SIM_BINARY_MISSING', message: error.message };
    return { code: 'CONVERSION_LOSS_BLOCKER', message: error.message };
  }
  return { code: 'CONVERSION_LOSS_BLOCKER', message: error instanceof Error ? error.message : String(error) };
}

export class MuJoCoSession implements SimulatorSession {
  private readonly worker: MujocoWorker;
  private toolBody: string | null;
  private readonly onClose: (() => void) | undefined;

  constructor(worker: MujocoWorker, toolBody: string | null, onClose?: () => void) {
    this.worker = worker;
    this.toolBody = toolBody;
    this.onClose = onClose;
  }

  private toolOf(frame: { tool?: readonly number[] } | undefined): Triple {
    const tool = frame?.tool;
    return tool !== undefined && tool.length >= 3 ? [tool[0] as number, tool[1] as number, tool[2] as number] : [0, 0, 0];
  }

  async reset(input: { readonly joints: readonly number[]; readonly object: Triple }): Promise<AdapterResult<SimulatorState, SimulatorErrorCode>> {
    try {
      await this.worker.reset();
      if (input.joints.length > 0) {
        const snapshot = await this.worker.snapshot();
        const qpos = [...snapshot.qpos];
        input.joints.forEach((value, index) => {
          if (index < qpos.length) qpos[index] = value;
        });
        await this.worker.restore({ ...snapshot, qpos });
      }
      const ran = await this.worker.run(0, 1, this.toolBody === null ? {} : { toolBody: this.toolBody });
      return { ok: true, value: { time: ran.time, qpos: ran.frames.at(-1)?.qpos ?? [], tool: this.toolOf(ran.frames.at(-1)) } };
    } catch (error) {
      const mapped = mapError(error);
      return { ok: false, error: mapped };
    }
  }

  async step(control: readonly number[], frames = 1): Promise<AdapterResult<SimulatorState, SimulatorErrorCode>> {
    try {
      const ran = await this.worker.run(frames, 1, {
        ...(control.length === 0 ? { ctrlMode: 'zero' as const } : { ctrl: control }),
        ...(this.toolBody === null ? {} : { toolBody: this.toolBody }),
      });
      const last = ran.frames.at(-1);
      return { ok: true, value: { time: ran.time, qpos: last?.qpos ?? [], tool: this.toolOf(last) } };
    } catch (error) {
      const mapped = mapError(error);
      return { ok: false, error: mapped };
    }
  }

  async close(): Promise<void> {
    await this.worker.close();
    this.onClose?.();
  }
}

export interface MuJoCoAdapterOptions {
  readonly id: string;
  readonly name: string;
  /** The model file this adapter loads, absolute. */
  readonly modelPath: string;
  readonly python: string;
  readonly script: string;
  readonly cwd?: string;
}

export class MuJoCoAdapter implements SimulatorAdapter {
  readonly kind = 'simulator' as const;
  readonly id: string;
  readonly name: string;
  private readonly options: MuJoCoAdapterOptions;

  constructor(options: MuJoCoAdapterOptions) {
    this.options = options;
    this.id = options.id;
    this.name = options.name;
  }

  async probe(root: string): Promise<AdapterResult<ProbeResult, SimulatorErrorCode>> {
    const resolved = path.resolve(root);
    const relative = path.relative(resolved, path.resolve(this.options.modelPath));
    const inside = relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative);
    const found = inside && existsSync(this.options.modelPath);
    return {
      ok: true,
      value: {
        found,
        confidence: found ? 1 : 0,
        sentence: found ? `${this.name} resolves at ${this.options.modelPath}` : `no model at ${this.options.modelPath}`,
        evidence: found ? [this.options.modelPath] : [],
      },
    };
  }

  capabilities(): CapabilityManifest {
    return {
      operations: [
        { operation: 'simulate', capability: { state: 'supported', note: 'MuJoCo on CPU, one step at a time' } },
        { operation: 'determinism', capability: { state: 'supported', note: 'a reset and a run repeat the same state hash' } },
        { operation: 'render', capability: { state: 'needs', requirement: 'a window-server session for CGL; headless daemons are not demonstrated' } },
        { operation: 'gpu', capability: { state: 'unsupported', reason: 'this machine has no NVIDIA GPU and the pin is CPU MuJoCo' } },
      ],
    };
  }

  async health(): Promise<AdapterResult<HealthStatus, SimulatorErrorCode>> {
    const checkedAt = new Date().toISOString();
    const worker = this.worker();
    try {
      await worker.load(this.options.modelPath, 60_000);
      return { ok: true, value: { state: 'ok', sentence: `${this.name} loads and steps`, checkedAt } };
    } catch (error) {
      const mapped = mapError(error);
      return { ok: true, value: { state: 'unavailable', sentence: mapped.message, checkedAt } };
    } finally {
      await worker.close();
    }
  }

  private worker(): MujocoWorker {
    return new MujocoWorker({
      python: this.options.python,
      script: this.options.script,
      ...(this.options.cwd === undefined ? {} : { cwd: this.options.cwd }),
    });
  }

  /** Load the model file this adapter was built for. The plan path is not this lane. */
  async loadModel(): Promise<AdapterResult<SimulatorSession, SimulatorErrorCode>> {
    const worker = this.worker();
    try {
      const loaded = await worker.load(this.options.modelPath, 60_000);
      const toolBody = loaded.bodies.length > 1 ? (loaded.bodies.at(-1) ?? null) : null;
      return { ok: true, value: new MuJoCoSession(worker, toolBody) };
    } catch (error) {
      await worker.close();
      return { ok: false, error: mapError(error) };
    }
  }

  async load(_plan: ScenePlan): Promise<AdapterResult<SimulatorSession, SimulatorErrorCode>> {
    return {
      ok: false,
      error: {
        code: 'CONVERSION_LOSS_BLOCKER',
        message: 'this adapter runs a model file; a scene plan is compiled by the desk path and is not wired here yet',
      },
    };
  }

  async audit(_folder: string): Promise<AdapterResult<PhysicsAudit, SimulatorErrorCode>> {
    return {
      ok: false,
      error: { code: 'CONVERSION_LOSS_BLOCKER', message: 'the step log is written, but no audit reader is attached yet; the physics audit lands in K4' },
    };
  }
}