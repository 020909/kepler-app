/**
 * The SO-101 scene, stepped by the real worker.
 *
 * `src/shared/adapters/so101.ts` used to answer `SIM_BINARY_MISSING` because shared code cannot own
 * a process. The process lives here: `physicsScene` compiles the desk plan to a self-contained MJCF,
 * the worker loads it from a temp file, and the session drops the file on close. A refusal names why
 * the plan could not compile; it never returns a session that cannot step.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type {
  AdapterResult,
  CapabilityManifest,
  HealthStatus,
  ProbeResult,
  SimulatorAdapter,
  SimulatorErrorCode,
  SimulatorSession,
} from '../../shared/adapters/types.ts';
import type { PhysicsAudit } from '../../shared/physics-audit.ts';
import type { ScenePlan } from '../../shared/scene.ts';
import { physicsScene } from '../generate/physics.ts';
import { MuJoCoSession } from './adapter.ts';
import { MujocoError, MujocoWorker } from './mujoco.ts';

export interface DeskSimulatorOptions {
  readonly python: string;
  readonly script: string;
}

export class DeskSimulator implements SimulatorAdapter {
  readonly kind = 'simulator' as const;
  readonly id = 'so101';
  readonly name = 'SO-101 MuJoCo simulator';
  private readonly options: DeskSimulatorOptions;

  constructor(options: DeskSimulatorOptions) {
    this.options = options;
  }

  async probe(_root: string): Promise<AdapterResult<ProbeResult, SimulatorErrorCode>> {
    const found = existsSync(this.options.python) && existsSync(this.options.script);
    return {
      ok: true,
      value: {
        found,
        confidence: found ? 1 : 0,
        sentence: found ? 'the SO-101 scene compiler and the MuJoCo worker are present' : 'the MuJoCo worker or interpreter is missing',
        evidence: [this.options.python, this.options.script],
      },
    };
  }

  capabilities(): CapabilityManifest {
    return {
      operations: [
        { operation: 'simulate', capability: { state: 'supported', note: 'a compiled desk scene stepped by MuJoCo 3.4.0 on CPU' } },
        { operation: 'audit', capability: { state: 'needs', requirement: 'the step-log reader and the physics audit land in K4' } },
        { operation: 'render', capability: { state: 'needs', requirement: 'a window-server session for CGL' } },
      ],
    };
  }

  async health(): Promise<AdapterResult<HealthStatus, SimulatorErrorCode>> {
    const checkedAt = new Date().toISOString();
    const present = existsSync(this.options.python) && existsSync(this.options.script);
    return {
      ok: true,
      value: present
        ? { state: 'ok', sentence: 'the desk compiler and the MuJoCo worker are present; a scene is compiled on load', checkedAt }
        : { state: 'unavailable', sentence: `no MuJoCo worker at ${this.options.script}, so this adapter cannot step`, checkedAt },
    };
  }

  async load(plan: ScenePlan): Promise<AdapterResult<SimulatorSession, SimulatorErrorCode>> {
    let xml: string;
    try {
      xml = physicsScene(plan).xml;
    } catch (error) {
      return { ok: false, error: { code: 'CONVERSION_LOSS_BLOCKER', message: error instanceof Error ? error.message : String(error) } };
    }
    const directory = mkdtempSync(path.join(tmpdir(), 'kepler-desk-'));
    const file = path.join(directory, 'scene.xml');
    writeFileSync(file, xml);
    const worker = new MujocoWorker({ python: this.options.python, script: this.options.script, cwd: path.dirname(this.options.script) });
    try {
      const loaded = await worker.load(file, 60_000);
      const toolBody = loaded.bodies.length > 1 ? (loaded.bodies.at(-1) ?? null) : null;
      return {
        ok: true,
        value: new MuJoCoSession(worker, toolBody, () => rmSync(directory, { recursive: true, force: true })),
      };
    } catch (error) {
      await worker.close();
      rmSync(directory, { recursive: true, force: true });
      if (error instanceof MujocoError) {
        return { ok: false, error: { code: error.code === 'PHYSICS_NAN' ? 'PHYSICS_NAN_DIVERGENCE' : 'CONVERSION_LOSS_BLOCKER', message: error.message } };
      }
      return { ok: false, error: { code: 'CONVERSION_LOSS_BLOCKER', message: error instanceof Error ? error.message : String(error) } };
    }
  }

  async audit(_folder: string): Promise<AdapterResult<PhysicsAudit, SimulatorErrorCode>> {
    return { ok: false, error: { code: 'CONVERSION_LOSS_BLOCKER', message: 'the audit reader lands in K4' } };
  }
}