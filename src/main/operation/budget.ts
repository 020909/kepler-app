/**
 * One budget, shared by every lane of a coordinated run.
 *
 * A coordinator that gave each child its own ceiling would multiply the bound by the number of
 * children, and a run that says "eight rounds" while spending thirty-two is the kind of number this
 * build does not ship. So the pool is one object, every child draws from it, and the sentence a lane
 * ends with says which pool it ran out of.
 *
 * Time is a deadline rather than a duration: children start at different moments, and a shared
 * "milliseconds left" is only meaningful against one instant. The clock is injectable so a test can
 * prove the deadline without sleeping for it.
 */
export interface RunBudgetOptions {
  /** Rounds of plan-act-observe, across every lane. */
  readonly iterations: number;
  /** Tool calls, across every lane. */
  readonly calls: number;
  /** Wall-clock milliseconds from the moment the pool is made. */
  readonly ms: number;
  readonly now?: () => number;
}

export class RunBudget {
  readonly #iterations: number;
  readonly #calls: number;
  readonly #ms: number;
  readonly #endsAt: number;
  readonly #now: () => number;
  #iterationsLeft: number;
  #callsLeft: number;

  constructor(options: RunBudgetOptions) {
    this.#now = options.now ?? ((): number => Date.now());
    this.#iterations = Math.max(0, Math.floor(options.iterations));
    this.#calls = Math.max(0, Math.floor(options.calls));
    this.#ms = Math.max(0, options.ms);
    this.#iterationsLeft = this.#iterations;
    this.#callsLeft = this.#calls;
    this.#endsAt = this.#now() + this.#ms;
  }

  /** One round, if the pool still has one. */
  takeIteration(): boolean {
    if (this.#iterationsLeft <= 0) return false;
    this.#iterationsLeft -= 1;
    return true;
  }

  /** One tool call, if the pool still has one. */
  takeCall(): boolean {
    if (this.#callsLeft <= 0) return false;
    this.#callsLeft -= 1;
    return true;
  }

  /** What is left of the shared clock; at most zero when it is spent. */
  remainingMs(): number {
    return Math.max(0, this.#endsAt - this.#now());
  }

  get iterationsSpent(): number {
    return this.#iterations - this.#iterationsLeft;
  }

  get callsSpent(): number {
    return this.#calls - this.#callsLeft;
  }

  /**
   * The sentence a lane ends with when the pool is what stopped it.
   *
   * It names the pool rather than the lane's own ceiling, because a person reading one lane's record
   * has to be able to tell "this lane asked for too much" from "the investigation ran out".
   */
  exhaustedSentence(): string {
    const reasons: string[] = [];
    if (this.#iterationsLeft <= 0) reasons.push(`${String(this.#iterations)} rounds`);
    if (this.#callsLeft <= 0) reasons.push(`${String(this.#calls)} tool calls`);
    if (this.remainingMs() <= 0) reasons.push(`${String(Math.round(this.#ms / 1000))} s of shared time`);
    return `the investigation's shared budget ran out (${reasons.length === 0 ? 'the pool is spent' : reasons.join(', ')}), so this lane stopped with the work unfinished`;
  }
}
