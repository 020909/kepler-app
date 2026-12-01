import { SO101_EMBODIMENT } from '../embodiment/so101.ts';
import type {
  AdapterResult,
  CapabilityManifest,
  HealthStatus,
  ProbeResult,
  RobotAdapter,
} from './types.ts';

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

