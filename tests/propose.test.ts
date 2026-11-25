// @vitest-environment node
/**
 * The propose verb.
 *
 * Two properties are load bearing and both are tested as orderings rather than as outcomes:
 * the anchor rule runs **before** the model, and every refusal writes a row. A refusal that
 * leaves no row is indistinguishable from a proposal nobody made, and the acceptance counts
 * that retired the repair action came from those rows.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { proposeVerb } from '../src/main/ai/propose.ts';
import type { ProposeDeps } from '../src/main/ai/propose.ts';
import { FACT_VERBS, REFUSAL_CODES, REFUSAL_SENTENCES } from '../src/shared/propose.ts';
import type { ProposeRequest, RefusalCode } from '../src/shared/propose.ts';

let workspace: string;
let ledger: Ledger;
let asked: string[];

function deps(overrides: Partial<ProposeDeps> = {}): ProposeDeps {
  return {
    ledger,
    model: { name: 'qwen2.5-coder:1.5b' },
    ask: async (question: string) => {
      asked.push(question);
      return 'training.device';
    },
    anchor: () => ({ key: 'training.device', reason: null }),
    ...overrides,
  };
}

function request(overrides: Partial<ProposeRequest> = {}): ProposeRequest {
  return {
    kind: 'config-repair',
    target: 'diagnostic-1',
    context: { anchorKeys: ['training.device'], input: 'Expected all tensors to be on the same device' },
    ...overrides,
  };
}

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-propose-'));
  ledger = new Ledger(path.join(workspace, 'ledger.db'));
  asked = [];
});

afterEach(async () => {
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
});

describe('the three grammars', () => {
  it('refuses a proposal that would supply a number for a claim, without asking the model', async () => {
    const outcome = await proposeVerb(request({ context: { claims: { rate: 0.71 } } }), deps());
    expect(outcome).toMatchObject({ ok: false, code: 'supplies-number' });
    expect(asked).toEqual([]);
  });

  it('refuses a proposal that would decide a verdict, without asking the model', async () => {
    const outcome = await proposeVerb(request({ context: { verdict: 'pass' } }), deps());
    expect(outcome).toMatchObject({ ok: false, code: 'decides-verdict' });
    expect(asked).toEqual([]);
  });

  it('refuses every verb that is recorded as a fact about the world', async () => {
    for (const verb of FACT_VERBS) {
      const outcome = await proposeVerb(request({ context: { verb } }), deps());
      expect(outcome, verb).toMatchObject({ ok: false, code: 'performs-fact-verb' });
    }
    expect(asked).toEqual([]);
  });
});

describe('the order', () => {
  it('asks the anchor rule before the model, and does not ask the model when it refuses', async () => {
    const outcome = await proposeVerb(
      request(),
      deps({ anchor: () => ({ key: null, reason: 'no-anchorable-value' }) }),
    );
    expect(outcome).toMatchObject({ ok: false, code: 'no-anchorable-value' });
    expect(asked).toEqual([]);
    expect(ledger.refusals('config-repair')).toMatchObject({ 'no-anchorable-value': 1 });
  });

  it('does not ask a model that is not configured', async () => {
    const outcome = await proposeVerb(request(), deps({ model: null }));
    expect(outcome).toMatchObject({ ok: false, code: 'no-model' });
    expect(asked).toEqual([]);
  });

  it('refuses an answer its validator rejects', async () => {
    const outcome = await proposeVerb(
      request(),
      deps({ validate: () => 'illegal-key' as RefusalCode }),
    );
    expect(outcome).toMatchObject({ ok: false, code: 'illegal-key' });
    expect(asked).toHaveLength(1);
  });

  it('offers a proposal when nothing above refused it, and carries the anchor', async () => {
    const outcome = await proposeVerb(request(), deps());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.proposal.anchor).toBe('training.device');
      expect(outcome.proposal.output).toBe('training.device');
    }
    expect(ledger.refusalRows()).toEqual([]);
  });
});

describe('the ledger', () => {
  it('writes a row for every refusal, with its code and its sentence', async () => {
    await proposeVerb(request({ context: { verdict: 'fail' } }), deps());
    await proposeVerb(request(), deps({ anchor: () => ({ key: null, reason: 'ambiguous-anchor' }) }));
    const rows = ledger.refusalRows();
    expect(rows.map((row) => row.code)).toEqual(['decides-verdict', 'ambiguous-anchor']);
    expect(rows[0]?.sentence).toBe(REFUSAL_SENTENCES['decides-verdict']);
  });

  it('feeds the acceptance counts, so refusals are the denominator rather than a memory', async () => {
    for (let at = 0; at < 17; at += 1) {
      await proposeVerb(request(), deps({ anchor: () => ({ key: null, reason: 'no-anchorable-value' }) }));
    }
    const counts = ledger.repairCounts('config-repair');
    expect(counts.refusedByRule['no-anchorable-value']).toBe(17);
    expect(counts.offered).toBe(0);
  });

  it('stops offering once its acceptance rate retires the action', async () => {
    for (let at = 0; at < 20; at += 1) {
      const proposal = ledger.recordProposal({
        action: 'config-repair',
        provider: 'ollama',
        model: 'qwen2.5-coder:1.5b',
        selection: 'fixture',
        inputHash: `hash-${at}`,
        output: 'training.device',
        verdicts: [],
        payloadClass: 'numeric',
      });
      ledger.recordDisposition({ proposalId: proposal.id, kind: at === 0 ? 'accepted' : 'rejected' });
    }
    const outcome = await proposeVerb(request(), deps());
    expect(outcome).toMatchObject({ ok: false, code: 'demoted' });
    expect(asked).toEqual([]);
  });
});

describe('the closed list', () => {
  it('has a sentence for every code, and no two codes are the same', () => {
    expect(new Set(REFUSAL_CODES).size).toBe(REFUSAL_CODES.length);
    for (const code of REFUSAL_CODES) {
      expect(REFUSAL_SENTENCES[code].length).toBeGreaterThan(20);
    }
  });
});
