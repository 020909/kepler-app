/**
 * The repair loop's discipline, as a thing the harness enforces rather than asks for.
 *
 * A model left alone with a failing call will retry it. Retrying is sometimes right and sometimes
 * the opposite of progress, and the two cases are distinguished by *what the sentence said*:
 *
 * - **A refusal is the product speaking.** It names the fact that would make the call work, so the
 *   same call cannot succeed and the next attempt has to be a different call. This is why a refusal
 *   is worth one sentence of instruction rather than appearing as a bare error.
 * - **A failure is the call not working** — a ceiling, a moved folder, a timeout. A retry is
 *   reasonable, once, with one change behind it.
 *
 * Two bounds come out of that, and both are statements the model is told before it starts:
 *
 * 1. **A budget.** `REPAIR_ATTEMPTS` failing attempts, then the run stops and says what was tried.
 * 2. **A repetition detector.** The same failure, from the same call, twice, is not a repair. The
 *    run stops and says so, because the alternative is a model burning rounds on one refused verb.
 *
 * The detector compares calls after normalisation, since a model that retries with a fresh temporary
 * path or a new id believes it is making a different attempt. It is not.
 */

/** Failing attempts a run may take before it stops and summarises, stated in the brief as a number. */
export const REPAIR_ATTEMPTS = 3;

/** Which of the two facts a message from a tool is. */
export type FailureKind = 'refusal' | 'failure';

export interface Failure {
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly kind: FailureKind;
  /** The sentence the model was given, which is what the person reads in the record. */
  readonly sentence: string;
}

export type RepairAnswer =
  | { readonly stop: false; readonly note: string; readonly attemptsLeft: number }
  | { readonly stop: true; readonly sentence: string };

/**
 * A sentence with the parts that change between two identical attempts taken out.
 *
 * A path, an id and a duration differ on every attempt; the failure does not. Without this the
 * detector would never fire, which is the same as not having one.
 */
export function normalise(sentence: string): string {
  return sentence
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/"(?:\/|~\/|[A-Za-z]:\\)[^"]*"/g, '"<path>"')
    .replace(/(?:\/|~\/|[A-Za-z]:\\)[^\s,;:)]+/g, '<path>')
    .replace(/[\d,]+(?:\.\d+)?\s?(?:ms|s|seconds?|minutes?)\b/g, '<duration>')
    .replace(/\b\d{4}-\d{2}-\d{2}T[\d:.]+Z?\b/g, '<time>')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The same call twice: the tool's name and its arguments, with keys in one order. */
export function callSignature(tool: string, args: Readonly<Record<string, unknown>>): string {
  const keys = Object.keys(args).sort();
  const pairs = keys.map((key) => {
    const value = args[key];
    const shown = typeof value === 'string' ? normalise(value) : String(value);
    return `${key}=${shown}`;
  });
  return `${tool}(${pairs.join(', ')})`;
}

/** What makes two attempts the same attempt: the same call, and the same sentence back. */
export function failureSignature(failure: Failure): string {
  return `${callSignature(failure.tool, failure.args)} → ${normalise(failure.sentence)}`;
}

/**
 * The sentence a model is given beside a refusal or a failure, so the two never read alike.
 *
 * It is a prefix rather than a replacement: the tool's own words are the fact, and this says what
 * to do about them. A model that has been told a refusal cannot be retried has no excuse for the
 * second identical attempt the detector is about to catch.
 */
export function failureNote(kind: FailureKind, attemptsLeft: number): string {
  const left = `${attemptsLeft} failing attempt${attemptsLeft === 1 ? '' : 's'} left`;
  return kind === 'refusal'
    ? `This is the product refusing, not the call failing: the sentence above names the fact that would make it work. Repeating this call unchanged will refuse again. Change the call, or say what is missing. (${left}.)`
    : `This is the call failing, not a refusal: one hypothesis, one change, then this call again. (${left}.)`;
}

/**
 * The loop's memory of what has failed, and its verdict on the next attempt.
 *
 * It holds the attempts rather than a count, because the sentence a stopped run ends with has to
 * name what was tried. A summary that said "three attempts" and nothing else would be a number a
 * person cannot act on, which is the failure mode this build exists to avoid.
 */
export class RepairWatch {
  readonly #failures: Failure[] = [];

  get attempts(): number {
    return this.#failures.length;
  }

  get failures(): readonly Failure[] {
    return this.#failures;
  }

  /** What was tried, one line each, with the tool and what came back. */
  summary(): string {
    if (this.#failures.length === 0) return 'nothing failed';
    const lines = this.#failures.map(
      (one, index) => `${index + 1}. ${callSignature(one.tool, one.args)} — ${one.kind === 'refusal' ? 'refused' : 'failed'}: ${one.sentence}`,
    );
    return `${this.#failures.length} failing attempt${this.#failures.length === 1 ? '' : 's'}: ${lines.join(' ')}`;
  }

  /**
   * Record one failure and answer whether the run may continue.
   *
   * The repetition check runs before the budget, because a repeat is the more specific fact: it says
   * the run is thrashing rather than merely unlucky, and a summary about thrashing is what a person
   * reading the record needs.
   */
  note(failure: Failure): RepairAnswer {
    const signature = failureSignature(failure);
    const repeated = this.#failures.some((one) => failureSignature(one) === signature);
    this.#failures.push(failure);

    if (repeated) {
      return {
        stop: true,
        sentence: `the same failure came back twice, so the run was stopped rather than retried unchanged: ${failure.sentence} What was tried before it — ${this.summary()}`,
      };
    }

    if (this.#failures.length > REPAIR_ATTEMPTS) {
      return {
        stop: true,
        sentence: `the repair loop stopped after ${REPAIR_ATTEMPTS} failing attempts, with the work unfinished: ${this.summary()}`,
      };
    }

    return {
      stop: false,
      note: failureNote(failure.kind, REPAIR_ATTEMPTS - this.#failures.length),
      attemptsLeft: REPAIR_ATTEMPTS - this.#failures.length,
    };
  }
}
