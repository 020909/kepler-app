/**
 * The verdict's five words, which are the product's and not a surface's.
 *
 * The specification fixes the vocabulary — `better`, `worse`, `inside the noise`, `underpowered`,
 * `sample broken` — and says each carries the discordant pair count, the interval on the difference,
 * and the smallest difference this run could have detected. A panel that invents its own words
 * ("the candidate is ahead", "cannot decide") is a panel a stranger has to learn twice, and the two
 * words it lacked are the two that matter most: a run that could not have seen the effect anybody
 * cares about, and a run whose sample is broken.
 *
 * Two rules decide what wins when more than one could apply.
 *
 * **A refusal is a verdict, not an error.** A broken sample is the statement `sample broken` with the
 * reason beside it, because the alternative — an exception, or an empty panel — tells a person nothing
 * about why their comparison produced no answer.
 *
 * **A decided difference stays decided.** `underpowered` is a claim about what *this many pairs* could
 * have detected, so it is only reached when the test did not separate the arms: claiming it over a
 * result that already reached p < 0.05 would be denying evidence the run actually has. With no effect
 * named there is nothing to be underpowered for, so an unresolved run is `inside the noise` and the
 * interval says how much it could still hide.
 */
import type { PairingReport } from './pairing.ts';
import { pairedSampleSize } from './stats.ts';
import { clusterSentence } from './cluster.ts';
import { correctionSentence, NO_FAMILY_DECLARED, pText } from './family.ts';

export type VerdictWord = 'better' | 'worse' | 'inside the noise' | 'underpowered' | 'sample broken';

export const VERDICT_WORDS: readonly VerdictWord[] = ['better', 'worse', 'inside the noise', 'underpowered', 'sample broken'];

export interface SpecVerdict {
  readonly word: VerdictWord;
  /** The line a panel prints: the word, the difference with its interval, and the counts behind it. */
  readonly line: string;
  /** One sentence under it: what this run could and could not resolve. */
  readonly detail: string;
  /** True only for `better` and `worse`, so a surface cannot colour an unresolved run as a winner. */
  readonly decided: boolean;
}

/**
 * The p beside the verdict, and which search it was corrected within.
 *
 * Every p in this product is one of three things and the line says which: corrected within a
 * family the caller named, unreachable because the family held one comparison, or uncorrected
 * because nobody declared the family it belongs to. A bare `p` was the fourth thing and it is
 * what this replaces — twelve of those under one heading is the finding this phase answers.
 */
function pPartOf(report: PairingReport): string {
  const p = report.mcnemar?.p ?? null;
  if (p === null) return 'no paired test';
  const correction = report.correction ?? null;
  if (correction === null) return `${pText(p)} \u00b7 ${NO_FAMILY_DECLARED}`;
  if (!correction.applicable) return `${pText(p)} \u00b7 ${correctionSentence(correction)}`;
  return correctionSentence(correction);
}

/** The one sentence under the verdict, with the clustering it was computed over when one was declared. */
function detailOf(report: PairingReport, sentence: string): string {
  const clustered = report.clustered ?? null;
  if (clustered === null) return sentence;
  return `${sentence} \u00b7 ${clusterSentence(clustered)}`;
}

/** `−17.5 pp [−31.2, −3.8]`, with the sign kept and the unit named. */
function differenceLine(report: PairingReport): string {
  const sign = (value: number): string => (value < 0 ? `\u2212${Math.abs(value).toFixed(1)}` : value.toFixed(1));
  return `${sign(report.rates.difference)} pp [${sign(report.rates.low)}, ${sign(report.rates.high)}]`;
}

/**
 * What the pair of runs should be called, in the specification's five words.
 *
 * `effectPoints` is the effect a person said they cared about finding. Without it there is no
 * `underpowered`: the sample-size arithmetic needs an effect to be small against, and inventing one
 * would be this module deciding what a person was looking for.
 */
export function specVerdict(report: PairingReport, options: { readonly effectPoints?: number | null } = {}): SpecVerdict {
  const shared = report.counts.shared;
  const discordant = report.counts.candidateOnly + report.counts.baselineOnly;
  const counts = `${String(discordant)} discordant of ${String(shared)}`;
  const p = report.mcnemar?.p ?? null;
  const pPart = pPartOf(report);

  const refusal = report.refusals[0];
  if (refusal !== undefined) {
    return { word: 'sample broken', line: `sample broken · ${counts}`, detail: refusal.message, decided: false };
  }
  if (shared === 0) {
    return {
      word: 'sample broken',
      line: `sample broken · ${counts}`,
      detail: 'these two runs share no scored seeds, so there is no pair to compare and nothing a verdict could be about',
      decided: false,
    };
  }

  const decided = report.outcome === 'candidate-better' ? 'better' : report.outcome === 'baseline-better' ? 'worse' : null;
  if (decided !== null && p !== null) {
    return {
      word: decided,
      line: `${decided} ${differenceLine(report)} · ${counts} · ${pPart}`,
      detail: detailOf(
        report,
        decided === 'better'
          ? 'the candidate separates from the baseline on the shared seeds'
          : 'the candidate ends behind the baseline on the shared seeds',
      ),
      decided: true,
    };
  }

  /** Undecided. Now the only question is whether this run could have decided the effect somebody named. */
  const wanted = options.effectPoints ?? null;
  if (wanted !== null && wanted > 0) {
    const needed = pairedSampleSize(wanted);
    if (Number.isFinite(needed) && needed > shared) {
      return {
        word: 'underpowered',
        line: `underpowered ${differenceLine(report)} · ${counts} · ${pPart} · need ${String(Math.ceil(needed))} pairs, have ${String(shared)}`,
        detail: detailOf(
          report,
          `this run could not have separated a ${wanted.toFixed(1)} point effect from noise: it needs ${String(Math.ceil(needed))} shared seeds and has ${String(shared)}`,
        ),
        decided: false,
      };
    }
  }

  const caveat = report.caveats[0];
  return {
    word: 'inside the noise',
    line: `inside the noise ${differenceLine(report)} · ${counts} · ${pPart}`,
    detail: detailOf(
      report,
      caveat?.message ??
        `these runs cannot be separated by this many pairs, and the interval still admits a difference as large as ${Math.abs(report.rates.difference).toFixed(1)} points`,
    ),
    decided: false,
  };
}
