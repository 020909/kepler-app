/**
 * Whether a number came from a tool or from the model's own head.
 *
 * The honesty rule the brief states — *never state a number a tool did not return* — is a sentence in
 * a prompt, and a sentence in a prompt is a request. This is the part that is a fact: after the model
 * answers, every number in the answer is looked up in what the tools actually returned during the
 * run, and the ones that are not there are named.
 *
 * **What counts as backed.** Three things, and nothing else:
 *
 * 1. a number a tool returned, compared at the precision the answer printed it;
 * 2. the length of a list a tool returned — "500" is backed when a tool returned 500 rows;
 * 3. a tally of a boolean a tool returned — "173 failed" is backed when 173 of the returned rows say
 *    `success: false`.
 *
 * Counts and lengths are included because counting rows a tool returned is reading the record, not
 * inventing a number. A sum, a mean, a rate or an interval is **not** included: those are derived
 * statistics, and the product's derived statistics come from `wilson()` and the ledger, not from a
 * model's arithmetic. A figure that is not one of the three is the model's, and the surface says so.
 *
 * **What this cannot do.** It cannot tell whether the model understood the numbers it repeated, only
 * whether it made one up. A figure that happens to equal something a tool returned backs itself, so
 * this is a floor under the answer, not a proof of it.
 */

import type { ProvenanceVerdict } from '../../shared/operation.ts';

export type { ProvenanceVerdict };

export interface StatedNumber {
  /** The literal as the answer printed it, so the sentence can quote it back. */
  readonly text: string;
  readonly value: number;
  readonly decimals: number;
}


/**
 * Dates and clock times are removed before anything is matched.
 *
 * They have to go as a whole rather than be rejected piecemeal: `2025-11-24` matched by a number
 * pattern yields `-11` and `-24`, which then read as two measurements with negative signs. A claim
 * about the record never wears a date, so scrubbing first is the honest simplification.
 */
const DATE_OR_TIME = /\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?|\b\d{1,2}:\d{2}(?::\d{2})?\b/g;

/**
 * Every number an answer states that could be a claim about the record.
 *
 * Three things are deliberately skipped: an ISO date or a clock time, a digit inside an identifier
 * (`sim2real`, `x86`, `episode_ix` — the number of an episode is a claim, the digits of a name are
 * not), and a hex digest, which is an identifier wearing numbers.
 */
export function statedNumbers(answer: string): StatedNumber[] {
  const found: StatedNumber[] = [];
  const scrubbed = answer.replace(DATE_OR_TIME, ' ');
  const pattern = /-?\d+(?:[.,]\d+)?/g;
  for (const match of scrubbed.matchAll(pattern)) {
    const text = match[0];
    const at = match.index ?? 0;
    const before = scrubbed.slice(Math.max(0, at - 1), at);
    /** `x86`, `ep2`, `_88`: a digit that continues a word is part of the word. */
    if (/[A-Za-z_$]/.test(before)) continue;
    /** A digest such as `sha256:9f2c…` is an identifier, not a measurement. */
    if (/^[0-9a-f]{16,}$/i.test(text)) continue;
    /** A thousands separator is a typography choice, not a second number. */
    const value = Number(text.replace(/,/g, ''));
    if (!Number.isFinite(value)) continue;
    const decimals = text.includes('.') ? (text.split('.')[1] ?? '').length : 0;
    /** `+3` and `-3` are the same measurement to a record that stores magnitudes. */
    found.push({ text, value, decimals });
  }
  return found;
}

/** A value a tool returned, which a stated number may quote. */
function collect(value: unknown, path: string, into: Set<number>): void {
  if (typeof value === 'number' && Number.isFinite(value)) {
    into.add(value);
    return;
  }
  if (typeof value === 'boolean') {
    /** A tally of a boolean is the count of the rows that said it, added by the caller. */
    return;
  }
  if (Array.isArray(value)) {
    into.add(value.length);
    for (const item of value) collect(item, `${path}[]`, into);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      collect(inner, path === '' ? key : `${path}.${key}`, into);
    }
  }
}

/**
 * The tallies a record supports: how many rows said `true` and how many said `false`.
 *
 * Three shapes carry a verdict and all three are counted, because "173 failed" has to be backed the
 * same way whichever read produced the rows: bare booleans, the `[episode, success]` pairs
 * `read_outcomes` returns, and objects with a `success` flag as an evaluation file holds them.
 */
function tallyFlags(value: unknown, into: Set<number>): void {
  if (Array.isArray(value)) {
    let passed = 0;
    let failed = 0;
    for (const item of value) {
      if (typeof item === 'boolean') {
        if (item) passed += 1;
        else failed += 1;
      } else if (Array.isArray(item) && item.length === 2 && typeof item[1] === 'boolean') {
        if (item[1]) passed += 1;
        else failed += 1;
      } else if (item !== null && typeof item === 'object' && typeof (item as Record<string, unknown>)['success'] === 'boolean') {
        if ((item as Record<string, unknown>)['success'] === true) passed += 1;
        else failed += 1;
      }
    }
    if (passed > 0) into.add(passed);
    if (failed > 0) into.add(failed);
    for (const item of value) tallyFlags(item, into);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const inner of Object.values(value as Record<string, unknown>)) tallyFlags(inner, into);
  }
}

/**
 * Every value a tool returned that a stated number may legitimately equal.
 *
 * An observation is JSON when the tool's answer was JSON, which is the normal case; anything else is
 * read with the number pattern so a prose answer from a tool is still a source. The prose fallback is
 * deliberately narrow — it backs the numbers a tool wrote itself, not numbers carved out of sentences.
 */
export function recordNumbers(observations: readonly string[]): readonly number[] {
  const into = new Set<number>();
  for (const observation of observations) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(observation);
    } catch {
      for (const match of observation.matchAll(/-?\d+(?:\.\d+)?/g)) {
        const value = Number(match[0]);
        if (Number.isFinite(value)) into.add(value);
      }
      continue;
    }
    collect(parsed, '', into);
    tallyFlags(parsed, into);
  }
  return [...into];
}

/** Whether a record value, at the precision the answer printed, is the number the answer stated. */
function backs(record: number, stated: StatedNumber): boolean {
  if (stated.decimals === 0) return Math.round(record) === stated.value;
  return Number(record.toFixed(stated.decimals)) === stated.value;
}

/** The most unbacked literals a sentence names before it starts summarising. */
const NAMED_LIMIT = 6;

/**
 * Every number in the answer, looked up in what the tools returned.
 *
 * The sentence is written here rather than in the pane, because it is the record's statement about
 * its own answer and a reader of the transcript should get it without a browser.
 */
export function checkProvenance(answer: string, observations: readonly string[]): ProvenanceVerdict {
  const stated = statedNumbers(answer);
  const record = recordNumbers(observations);
  const unbacked: string[] = [];
  for (const number of stated) {
    if (record.some((value) => backs(value, number))) continue;
    unbacked.push(number.text);
  }

  if (stated.length === 0) {
    return {
      checked: 0,
      unbacked: [],
      unbackedTotal: 0,
      ok: true,
      sentence: 'this answer states no numbers, so there was nothing to check against the record',
    };
  }

  if (unbacked.length === 0) {
    return {
      checked: stated.length,
      unbacked: [],
      unbackedTotal: 0,
      ok: true,
      sentence: `every one of the ${stated.length} number${stated.length === 1 ? '' : 's'} in this answer came from a tool`,
    };
  }

  const named = unbacked.slice(0, NAMED_LIMIT).join(', ');
  const rest = unbacked.length > NAMED_LIMIT ? ` and ${unbacked.length - NAMED_LIMIT} more` : '';
  return {
    checked: stated.length,
    unbacked: unbacked.slice(0, NAMED_LIMIT),
    unbackedTotal: unbacked.length,
    ok: false,
    sentence: `this answer states ${unbacked.length} number${unbacked.length === 1 ? '' : 's'} no tool returned — ${named}${rest} — so read those as the model's, not the record's`,
  };
}

/**
 * The sentence the model is given when its answer failed the check, so it has one chance to fix it
 * from the tools rather than shipping the figure.
 */
export function correctionSentence(verdict: ProvenanceVerdict): string {
  return `${verdict.sentence}. Correct the answer using only numbers a tool returned in this run, or say which read would produce the number you need. Do not repeat a figure you did not read.`;
}
