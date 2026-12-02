/**
 * The attribution panel's content, decided where the numbers are rather than in the view.
 *
 * A surface that composed its own sentences could describe an attribution the report does not hold,
 * which is why the marker's sentence, the cause rows and the two absences are built here and the
 * panel only places them. Three things the panel has to get right and this file therefore owns:
 * every cause names its joint, its frame and the threshold that decided it; a run with no passing
 * baseline says so in those words; and a run whose step log is missing names the artifact.
 */
import type { DivergenceResult } from './align.ts';
import type { AttributionReport, RankedCause } from './counterfactual.ts';
import type { SealedAnswer } from './chain.ts';

/** Where a claim's evidence can be opened from a row: the instant, the joint, the line of source. */
export type EvidenceLink =
  | { readonly kind: 'frame'; readonly label: string; readonly t: number; readonly frame: number }
  | { readonly kind: 'joint'; readonly label: string; readonly joint: number; readonly signal: string }
  | { readonly kind: 'source'; readonly label: string; readonly file: string; readonly line: number };

export interface CauseRow {
  readonly rank: number;
  readonly factor: string;
  readonly flips: number;
  readonly trials: number;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly sentence: string;
  readonly evidence: readonly EvidenceLink[];
}

export interface AttributionPanel {
  readonly marker: { readonly t: number; readonly signal: string; readonly frame: number | null; readonly joint: number | null; readonly sentence: string } | null;
  readonly causes: readonly CauseRow[];
  readonly verdict: AttributionReport['verdict'];
  readonly comparison: SealedAnswer | null;
  readonly headline: string;
  /** The sentence an empty panel reads, or null when there is something to show. */
  readonly empty: string | null;
  /** The sentence naming the artifact that is missing, or null when nothing is. */
  readonly error: string | null;
}

/** The three ways an evidence row opens: the frame, the joint and the source line. */
export function evidenceLinks(
  divergence: DivergenceResult,
  source: { readonly file: string; readonly line: number } | null,
): readonly EvidenceLink[] {
  const links: EvidenceLink[] = [];
  if (divergence.t !== null && divergence.frame !== null) {
    links.push({
      kind: 'frame',
      label: `frame ${divergence.frame} at t=${divergence.t.toFixed(3)} s`,
      t: divergence.t,
      frame: divergence.frame,
    });
  }
  if (divergence.joint !== null) {
    links.push({
      kind: 'joint',
      label: `joint ${divergence.joint} · ${divergence.signal ?? 'signal'} left its band`,
      joint: divergence.joint,
      signal: divergence.signal ?? 'unknown',
    });
  }
  if (source !== null) {
    links.push({ kind: 'source', label: `${source.file}:${source.line}`, file: source.file, line: source.line });
  }
  return links;
}

function causeSentence(cause: RankedCause, lead: DivergenceResult): string {
  const where =
    lead.joint === null
      ? `at t=${lead.t === null ? 'unknown' : lead.t.toFixed(3)} s`
      : `at joint ${lead.joint} and t=${lead.t === null ? 'unknown' : lead.t.toFixed(3)} s`;
  return `${cause.factor} flipped ${cause.flips} of ${cause.trials} (${(cause.rate * 100).toFixed(0)}%, ${(cause.low * 100).toFixed(0)}-${(cause.high * 100).toFixed(0)}%) ${where}`;
}

export interface PanelInput {
  readonly report: AttributionReport | null;
  readonly comparison?: SealedAnswer | null;
  /** The source line a cause's row opens, when the caller has provenance for the joint. */
  readonly source?: { readonly file: string; readonly line: number } | null;
  /**
   * Why there is no passing baseline, when there is none. The panel reads it in the sentence the
   * empty state prints, so a folder with no baseline cannot look like a folder with no failures.
   */
  readonly baselineAbsence?: string | null;
  /** The artifacts an attribution needed and could not read, by path. */
  readonly missing?: readonly string[];
}

export function attributionPanel(input: PanelInput): AttributionPanel {
  const missing = input.missing ?? [];
  if (missing.length > 0) {
    const artifact = missing.length === 1 ? missing[0]! : missing.join(', ');
    return {
      marker: null,
      causes: [],
      verdict: 'insufficient',
      comparison: input.comparison ?? null,
      headline: 'this run cannot be attributed yet',
      empty: null,
      error: `the attribution needs ${artifact}, which is not in this folder: the step log is what a failure is measured against`,
    };
  }

  const baselineAbsence = input.baselineAbsence ?? null;
  if (input.report === null && baselineAbsence !== null) {
    return {
      marker: null,
      causes: [],
      verdict: 'insufficient',
      comparison: input.comparison ?? null,
      headline: 'No passing baseline to compare',
      empty: `No passing baseline to compare: ${baselineAbsence}. A passing baseline is what a divergence is measured from, so this run cannot say when it left one`,
      error: null,
    };
  }

  const report = input.report;
  if (report === null) {
    return {
      marker: null,
      causes: [],
      verdict: 'insufficient',
      comparison: input.comparison ?? null,
      headline: 'No passing baseline to compare',
      empty: 'No passing baseline to compare: no baseline run was named, and a failure on its own has nothing to diverge from',
      error: null,
    };
  }

  const { divergence } = report;
  const marker =
    divergence.t === null
      ? null
      : {
          t: divergence.t,
          signal: divergence.signal ?? 'unknown',
          frame: divergence.frame,
          joint: divergence.joint,
          sentence:
            divergence.joint === null
              ? divergence.sentence
              : `${divergence.sentence}; joint ${divergence.joint} passed ${divergence.threshold === null ? 'its threshold' : String(divergence.threshold)} by ${divergence.magnitude === null ? 'an unrecorded amount' : String(Number(divergence.magnitude.toFixed(4)))}`,
        };

  const source = input.source ?? null;
  const causes: CauseRow[] = report.causes.map((cause) => ({
    rank: cause.rank,
    factor: cause.factor,
    flips: cause.flips,
    trials: cause.trials,
    rate: cause.rate,
    low: cause.low,
    high: cause.high,
    sentence: causeSentence(cause, divergence),
    evidence: evidenceLinks(divergence, source),
  }));

  return {
    marker,
    causes,
    verdict: report.verdict,
    comparison: input.comparison ?? null,
    headline: report.sentence,
    empty: null,
    error: null,
  };
}
