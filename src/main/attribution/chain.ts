/**
 * The loop: attribute, propose, smoke, sealed comparison, report — and stop at the first failure.
 *
 * This is the shape of a debugging session with an agent, made of steps that each refuse in their own
 * words. The order is the point: a fix is not compared under seal until a cheap run has shown it
 * starts and steps, and the sealed comparison is not even attempted when the smoke test fails. The
 * chain returns rows rather than a paragraph, so a surface can show what happened and a transcript can
 * carry the same facts the report does.
 *
 * Every collaborator is injected — the proposal, the smoke run and the sealed comparison — because
 * the behaviour under test here is the *sequence and its stops*, not a simulator. A chain that could
 * only be tested by opening one would have its ordering claims untested in CI forever.
 */
import { attributionReport, rankCauses, type AblationResult, type AttributionVerdict, type RankedCause } from './counterfactual.ts';
import type { DivergenceResult } from './align.ts';
import type { FixProposal, ProposedFix } from './fix.ts';
import type { SmokeOutcome } from './smoke.ts';

/** What the sealed comparison said, in its own numbers. */
export interface SealedAnswer {
  readonly eligible: boolean;
  readonly difference: number;
  readonly low: number;
  readonly high: number;
  readonly p: number;
  readonly sentence: string;
}

/** One row of the session, in the order the session did it. */
export type ChainRowKind = 'attribute' | 'propose' | 'smoke' | 'sealed' | 'report';

export interface ChainRow {
  readonly kind: ChainRowKind;
  readonly ok: boolean;
  readonly sentence: string;
}

export interface ChainInput {
  readonly divergence: DivergenceResult;
  readonly ablations: readonly AblationResult[];
  readonly minimumTrials?: number;
  readonly propose: (cause: RankedCause) => FixProposal;
  readonly smoke: (fix: ProposedFix) => Promise<SmokeOutcome>;
  readonly sealed: (fix: ProposedFix) => Promise<SealedAnswer>;
}

export interface ChainReport {
  readonly verdict: AttributionVerdict;
  readonly causes: readonly RankedCause[];
  readonly fix: ProposedFix | null;
  readonly smoke: SmokeOutcome | null;
  readonly sealed: SealedAnswer | null;
  readonly improved: boolean | null;
  readonly rows: readonly ChainRow[];
  readonly stopped: 'coupled' | 'insufficient' | 'no-fix' | 'smoke' | 'sealed' | null;
  readonly sentence: string;
}

export async function attributeAndFix(input: ChainInput): Promise<ChainReport> {
  const options = input.minimumTrials === undefined ? {} : { minimumTrials: input.minimumTrials };
  const attribution = attributionReport(input.divergence, input.ablations, options);
  const { causes, verdict } = rankCauses(input.ablations, options);
  const rows: ChainRow[] = [{ kind: 'attribute', ok: verdict === 'cause', sentence: attribution.sentence }];

  const lead = causes[0];
  if (verdict !== 'cause' || lead === undefined) {
    return {
      verdict,
      causes,
      fix: null,
      smoke: null,
      sealed: null,
      improved: null,
      rows,
      stopped: verdict === 'coupled' ? 'coupled' : 'insufficient',
      sentence: attribution.sentence,
    };
  }

  const proposal = input.propose(lead);
  if (!proposal.ok) {
    rows.push({ kind: 'propose', ok: false, sentence: proposal.sentence });
    return { verdict, causes, fix: null, smoke: null, sealed: null, improved: null, rows, stopped: 'no-fix', sentence: proposal.sentence };
  }
  rows.push({ kind: 'propose', ok: true, sentence: proposal.fix.sentence });

  const smoke = await input.smoke(proposal.fix);
  rows.push({ kind: 'smoke', ok: smoke.ok, sentence: smoke.sentence });
  if (!smoke.ok) {
    return { verdict, causes, fix: proposal.fix, smoke, sealed: null, improved: null, rows, stopped: 'smoke', sentence: `${proposal.fix.sentence}; ${smoke.sentence}, so no sealed comparison was run` };
  }

  const sealed = await input.sealed(proposal.fix);
  rows.push({ kind: 'sealed', ok: sealed.eligible, sentence: sealed.sentence });
  if (!sealed.eligible) {
    return { verdict, causes, fix: proposal.fix, smoke, sealed, improved: null, rows, stopped: 'sealed', sentence: `${proposal.fix.sentence}; ${sealed.sentence}` };
  }

  /**
   * "Improved" is the candidate's own diff being above zero, not above the failed run: the failed run
   * is not a paired arm, so comparing against it would be the unpaired comparison the fairness gate
   * exists to refuse.
   */
  const improved = sealed.difference > 0;
  const sentence = `${attribution.sentence}; ${proposal.fix.sentence}; smoke passed in ${smoke.steps} steps; the sealed comparison gives ${(sealed.difference * 100).toFixed(1)} pp [${(sealed.low * 100).toFixed(1)}, ${(sealed.high * 100).toFixed(1)}] at p=${sealed.p.toFixed(3)}${improved ? '' : ', which is not an improvement'}`;
  rows.push({ kind: 'report', ok: improved, sentence });
  return { verdict, causes, fix: proposal.fix, smoke, sealed, improved, rows, stopped: null, sentence };
}
