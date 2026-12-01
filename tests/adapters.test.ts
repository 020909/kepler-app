// @vitest-environment node
/**
 * The adapter contracts and the one machine that implements two of them.
 *
 * A10's proof is not that nine interfaces compile: it is that the SO-101 answers the shared three
 * calls, that the simulator refuses with its own code rather than pretending, and that a policy's
 * metadata can describe a scripted controller, a chunked VLA and a reasoning policy without a
 * second shape.
 */
import { describe, expect, it } from 'vitest';
import { SO101_ROBOT, SO101_SIMULATOR } from '../src/shared/adapters/so101.ts';
import type { AdapterResult, PolicyMetadata, RobotErrorCode } from '../src/shared/adapters/types.ts';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';
import { planFromSentence } from '../src/shared/scene.ts';

describe('the SO-101 adapters', () => {
  it('probes the robot, carries its embodiment and answers its capabilities', async () => {
    const probe = await SO101_ROBOT.probe('/anything');
    expect(probe.ok).toBe(true);
    if (!probe.ok) throw new Error(probe.error.message);
    expect(probe.value.found).toBe(true);
    expect(probe.value.confidence).toBe(1);
    expect(SO101_ROBOT.embodiment).toBe(SO101_EMBODIMENT);
    expect(SO101_ROBOT.capabilities().operations.find((entry) => entry.operation === 'view')?.capability.state).toBe(
      'supported',
    );
    const health = await SO101_ROBOT.health();
    expect(health.ok).toBe(true);
    if (!health.ok) throw new Error(health.error.message);
    expect(health.value.state).toBe('ok');
  });

  it('refuses to simulate without a backend, with the code and the sentence', async () => {
    const plan = planFromSentence('a table and a red cup').plan;
    expect(plan).not.toBeNull();
    const loaded = await SO101_SIMULATOR.load(plan!);
    expect(loaded.ok).toBe(false);
    if (loaded.ok) throw new Error('the simulator loaded without a backend');
    expect(loaded.error.code).toBe('SIM_BINARY_MISSING');
    expect(loaded.error.message).toContain('MuJoCo');

    const health = await SO101_SIMULATOR.health();
    expect(health.ok).toBe(true);
    if (!health.ok) throw new Error(health.error.message);
    expect(health.value.state).toBe('unavailable');
    expect(SO101_SIMULATOR.capabilities().operations.find((entry) => entry.operation === 'simulate')?.capability.state).toBe(
      'needs',
    );
  });

  it('has a result type that carries a robot error code, not a bare throw', () => {
    const refused: AdapterResult<number, RobotErrorCode> = {
      ok: false,
      error: { code: 'PARSE_SYNTAX_ERROR', message: 'the URDF closes a joint twice' },
    };
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe('PARSE_SYNTAX_ERROR');
  });
});

describe('policy metadata for three families', () => {
  const scripted: PolicyMetadata = {
    name: 'pick-place/1',
    family: 'scripted',
    action: { representation: 'joint-position', dimension: 6, chunkSteps: 1, unit: 'rad' },
    observation: { cadenceHz: 30, keys: ['observation.joints'], shape: [6] },
    control: { boundary: 'onboard', trust: 'human-supervised', latencyBudgetMs: 33 },
  };

  const chunked: PolicyMetadata = {
    name: 'act-pusht/9f3c',
    family: 'vla',
    action: { representation: 'joint-delta', dimension: 6, chunkSteps: 16, unit: 'rad' },
    observation: { cadenceHz: 30, keys: ['observation.images.overhead', 'observation.joints'], shape: null },
    control: { boundary: 'remote', trust: 'agent-approved', latencyBudgetMs: 250 },
  };

  const reasoning: PolicyMetadata = {
    name: 'pear-27b',
    family: 'reasoning',
    action: { representation: 'token', dimension: null, chunkSteps: 1, unit: 'pose' },
    observation: { cadenceHz: 0.25, keys: ['observation.images.wrist', 'task'], shape: null },
    control: { boundary: 'remote', trust: 'human-supervised', latencyBudgetMs: 4300 },
  };

  it('describes action, cadence and control boundary without a shared action shape', () => {
    expect(scripted.action.representation).toBe('joint-position');
    expect(chunked.action.chunkSteps).toBe(16);
    expect(reasoning.action.representation).toBe('token');
    expect(scripted.observation.cadenceHz).toBe(30);
    expect(reasoning.control.latencyBudgetMs).toBe(4300);
    expect([scripted, chunked, reasoning].map((policy) => policy.control.boundary)).toEqual([
      'onboard',
      'remote',
      'remote',
    ]);
  });
});
