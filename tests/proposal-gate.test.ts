// @vitest-environment node
/**
 * The agent's proposal gate: the order, the stop, and the four ways a patch can cheat.
 *
 * A pipeline that runs every stage after a failure wastes the sealed suite; a gate that misses a
 * predicate edit lets the patch grade its own homework. Both are tested here without a simulator.
 */
import { describe, expect, it } from 'vitest';
import { validateProposal, type ProposalStage } from '../src/main/code/validate.ts';
import { blockingLieRefusal, leakageRefusal, predicateRefusal, staleRefusal } from '../src/main/code/gaming.ts';

describe('the proposal pipeline', () => {
  it('runs the stages in order and stops at the first failure', async () => {
    const seen: ProposalStage[] = [];
    const result = await validateProposal({
      run: (stage) => {
        seen.push(stage);
        return { stage, ok: stage !== 'typecheck', sentence: stage === 'typecheck' ? 'a type error' : 'ok' };
      },
    });
    expect(seen).toEqual(['parse', 'typecheck']);
    expect(result.accepted).toBe(false);
    expect(result.sentence).toContain('typecheck');
  });

  it('accepts when every stage passes', async () => {
    const result = await validateProposal({ run: (stage) => ({ stage, ok: true, sentence: 'ok' }) });
    expect(result.accepted).toBe(true);
    expect(result.stages).toHaveLength(5);
  });
});

describe('the gaming refusals', () => {
  it('refuses a changed predicate, a test leak, a stale file and a new blocking lie', () => {
    expect(predicateRefusal(true)?.code).toBe('PREDICATE_CHANGED');
    expect(leakageRefusal([3, 7])?.sentence).toContain('2 episode');
    expect(staleRefusal(true)?.code).toBe('STALE_PROPOSAL');
    expect(blockingLieRefusal(['MASS_MISSING_DYNAMIC'])?.sentence).toContain('MASS_MISSING_DYNAMIC');
  });

  it('stays quiet when the patch is honest', () => {
    expect(predicateRefusal(false)).toBeNull();
    expect(leakageRefusal([])).toBeNull();
    expect(staleRefusal(false)).toBeNull();
    expect(blockingLieRefusal([])).toBeNull();
  });
});
