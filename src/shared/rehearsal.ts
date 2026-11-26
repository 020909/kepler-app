/**
 * The refusal rehearsal's arithmetic: which claims the product should have refused, and
 * whether it did.
 *
 * A rehearsal is only worth running if it can fail. The lines a person reads are the
 * product's sentences, but the verdict is one comparison per claim against what was
 * expected of it — a claim that should have been refused and was accepted is the failure
 * this script exists to catch, and it has to be a failure even when every line on screen
 * looks right. So the rule lives here, as a function, where a test can hold it against a
 * build that says yes to all six.
 */

/** What was expected of one claim before it ran. */
export type Expectation = 'accepted' | 'refused';

export interface RehearsalCase {
  readonly number: number;
  readonly name: string;
  readonly expect: Expectation;
}

export interface RehearsalResult extends RehearsalCase {
  readonly verdict: Expectation;
  /** The verification that passed, or the refusal with its reason, in the product's words. */
  readonly sentence: string;
}

/** `claim 3     refused   an unpinned reference set: …` — the shape a person watches. */
export function rehearsalLine(result: RehearsalResult): string {
  return `${`claim ${result.number}`.padEnd(12)}${result.verdict.padEnd(10)}${result.name}: ${result.sentence}`;
}

export interface RehearsalVerdict {
  readonly refused: number;
  readonly accepted: number;
  /** The claims the product got wrong, in order. Empty means the rehearsal held. */
  readonly broken: readonly RehearsalResult[];
  /** One line, either what held or the first thing that did not. */
  readonly sentence: string;
}

export function rehearsalVerdict(results: readonly RehearsalResult[]): RehearsalVerdict {
  const accepted = results.filter((result) => result.verdict === 'accepted').length;
  const refused = results.length - accepted;
  const broken = results.filter((result) => result.verdict !== result.expect);
  if (broken.length === 0) {
    return {
      refused,
      accepted,
      broken,
      sentence: `${refused} refused, ${accepted} accepted, and the product said what it should on all ${results.length}`,
    };
  }
  const wrong = broken[0]!;
  return {
    refused,
    accepted,
    broken,
    sentence: `claim ${wrong.number} was ${wrong.verdict} and the product should have ${wrong.expect === 'refused' ? 'refused it' : 'accepted it'}`,
  };
}

/** What the window collects from one rehearsal: the six lines, the verdict, and where they ran. */
export interface RehearsalReport {
  readonly lines: readonly string[];
  readonly sentence: string;
  /** Whether every claim did what was expected of it. */
  readonly held: boolean;
  readonly broken: readonly { readonly number: number; readonly sentence: string }[];
  readonly folder: string;
}
