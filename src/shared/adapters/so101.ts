import { SO101_EMBODIMENT } from '../embodiment/so101.ts';
import type {
  AdapterResult,
  CapabilityManifest,
  HealthStatus,
  ProbeResult,
  RobotAdapter,
  SimulatorAdapter,
  SimulatorErrorCode,
  SimulatorSession,
} from './types.ts';
import type { PhysicsAudit } from '../physics-audit.ts';
import type { ScenePlan } from '../scene.ts';

const checkedAt = (): string => new Date().toISOString();

/** The SO-101's two adapters: the machine the build has, and the simulator it still needs. */

const ROBOT_CAPABILITIES: CapabilityManifest = {
  operations: SO101_EMBODIMENT.capabilities.map(({ operation, capability }) => ({ operation, capability })),
};

/**
 * The SO-101 as a robot adapter.
 *
 * There is no runtime to load: the published URDF table is the machine. The adapter's health is a
 * statement about that table — links, joints and the one tool frame — not about a robot on a bench.
 */
export const SO101_ROBOT: RobotAdapter = {
  kind: 'robot',
  id: 'so101',
  name: 'SO-101 follower arm',
  embodiment: SO101_EMBODIMENT,

  async probe(_root: string): Promise<AdapterResult<ProbeResult, never>> {
    return {
      ok: true,
      value: {
        found: true,
        confidence: 1,
        sentence: 'the published SO-101 URDF is built in as the shared embodiment',
        evidence: [
          'fixtures/so101/so101_new_calib.urdf',
          `${SO101_EMBODIMENT.joints.length} joints, ${SO101_EMBODIMENT.links.length} links`,
        ],
      },
    };
  },

  capabilities(): CapabilityManifest {
    return ROBOT_CAPABILITIES;
  },

  async health(): Promise<AdapterResult<HealthStatus, never>> {
    const state = SO101_EMBODIMENT.links.length > 0 && SO101_EMBODIMENT.joints.length > 0 ? 'ok' : 'degraded';
    return {
      ok: true,
      value: {
        state,
        sentence:
          state === 'ok'
            ? 'the kinematic tree, the jaw and the tool frame are present'
            : 'the embodiment has no links or no joints, so it is not a machine yet',
        checkedAt: checkedAt(),
      },
    };
  },
};

const SIMULATOR_CAPABILITIES: CapabilityManifest = {
  operations: [
    {
      operation: 'simulate',
      capability: {
        state: 'needs',
        requirement: 'a MuJoCo backend attached to the simulator adapter',
      },
    },
    {
      operation: 'audit',
      capability: {
        state: 'needs',
        requirement: 'a run folder whose physics log was written by a simulator',
      },
    },
  ],
};

/**
 * The SO-101 as a simulator adapter, with the missing backend named.
 *
 * The contract is implemented so a caller can ask the arm whether it can be stepped and get a
 * typed refusal rather than a process that quietly does not exist. A10 does not ship a simulator
 * process in `src/shared/`; the existing Python one lives in `sim/` and would be attached behind
 * this adapter by a later worker boundary.
 */
export const SO101_SIMULATOR: SimulatorAdapter = {
  kind: 'simulator',
  id: 'so101-simulator',
  name: 'SO-101 MuJoCo simulator',

  async probe(_root: string): Promise<AdapterResult<ProbeResult, SimulatorErrorCode>> {
    return {
      ok: true,
      value: {
        found: true,
        confidence: 0.6,
        sentence: 'the SO-101 scene can be compiled, and no simulator backend is attached yet',
        evidence: ['src/shared/embodiment/so101.ts', 'sim/physics.py'],
      },
    };
  },

  capabilities(): CapabilityManifest {
    return SIMULATOR_CAPABILITIES;
  },

  async health(): Promise<AdapterResult<HealthStatus, SimulatorErrorCode>> {
    return {
      ok: true,
      value: {
        state: 'unavailable',
        sentence: 'no MuJoCo backend is attached to this adapter, so it cannot step a scene',
        checkedAt: checkedAt(),
      },
    };
  },

  async load(_plan: ScenePlan): Promise<AdapterResult<SimulatorSession, SimulatorErrorCode>> {
    return {
      ok: false,
      error: {
        code: 'SIM_BINARY_MISSING',
        message: 'this adapter has no MuJoCo backend; attach one before loading a scene',
      },
    };
  },

  async audit(_folder: string): Promise<AdapterResult<PhysicsAudit, SimulatorErrorCode>> {
    return {
      ok: false,
      error: {
        code: 'SIM_BINARY_MISSING',
        message: 'this adapter has no MuJoCo backend, so it cannot read a run it did not step',
      },
    };
  },
};
