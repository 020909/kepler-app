/**
 * The task card: the protocol a take is recorded *against*, compiled into the metadata a dataset
 * carries rather than left as a string on a command line.
 *
 * A campaign that writes its protocol down keeps more of what it records. The card is one file: the
 * goal in one sentence, the object set, the two or three points where this iteration is allowed to
 * vary, and the success condition in a form a machine can read. `parseTaskCard` refuses a card by
 * name — which field, and what it wanted — because a card whose `variations` list is empty is a card
 * that produces eight identical takes, and that is the failure the card exists to prevent.
 */
import { parse } from 'yaml';

/** One point where an iteration is allowed to vary, and what to change when its turn comes. */
export interface TaskVariation {
  readonly id: string;
  /** What varies, in the short form a chip can hold: `block position`. */
  readonly label: string;
  /** What to change for this one, in the words the teleprompter prints. */
  readonly next: string;
}

export interface TaskCard {
  readonly version: 1;
  /** The dataset's task name, which is the string LeRobot stores per frame. */
  readonly task: string;
  /** The goal in one sentence, which is the line the person reads at the arm. */
  readonly goal: string;
  readonly objects: readonly string[];
  readonly variations: readonly TaskVariation[];
  /** How many takes this card asks for. */
  readonly takes: number;
  /**
   * The success condition in machine-readable form: the environment's own key and the value that
   * counts as done, so the gate reads it instead of guessing from a percentage.
   */
  readonly success: { readonly key: string; readonly atLeast: number | null; readonly equals: string | null };
}

export type TaskCardAnswer = { readonly ok: true; readonly card: TaskCard } | { readonly ok: false; readonly refusal: string };

const REFUSAL_PREFIX = 'the task card';

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function list(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.map((entry) => text(entry)).filter((entry): entry is string => entry !== null) : [];
}

/**
 * The card, or the sentence saying which field is wrong.
 *
 * Every refusal names the field and what the card wanted, because the person who wrote the card is
 * the person reading the refusal, and `invalid task card` tells them nothing they can act on.
 */
export function parseTaskCard(source: string): TaskCardAnswer {
  let document: unknown;
  try {
    document = parse(source);
  } catch (error) {
    const detail = error instanceof Error ? error.message.split('\n')[0] : 'it is not YAML';
    return { ok: false, refusal: `${REFUSAL_PREFIX} is not YAML: ${detail}` };
  }
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return { ok: false, refusal: `${REFUSAL_PREFIX} has no fields: a card is a mapping with a task, a goal and variations` };
  }
  const fields = document as Record<string, unknown>;
  const task = text(fields['task']);
  if (task === null) return { ok: false, refusal: `${REFUSAL_PREFIX} has no \`task\`, and that is the string a dataset stores per frame` };
  const goal = text(fields['goal']);
  if (goal === null) return { ok: false, refusal: `${REFUSAL_PREFIX} has no \`goal\`, and that is the sentence the person at the arm reads` };

  const rawVariations = fields['variations'];
  if (!Array.isArray(rawVariations) || rawVariations.length === 0) {
    return { ok: false, refusal: `${REFUSAL_PREFIX} for \`${task}\` lists no \`variations\`, so every take it produces would be the same take` };
  }
  const variations: TaskVariation[] = [];
  for (const [index, entry] of rawVariations.entries()) {
    if (typeof entry === 'string') {
      const label = text(entry);
      if (label === null) return { ok: false, refusal: `${REFUSAL_PREFIX} has an empty variation at position ${index + 1}` };
      variations.push({ id: label, label, next: label });
      continue;
    }
    if (typeof entry !== 'object' || entry === null) {
      return { ok: false, refusal: `${REFUSAL_PREFIX} has a variation at position ${index + 1} that is neither a name nor a mapping` };
    }
    const map = entry as Record<string, unknown>;
    const label = text(map['vary']) ?? text(map['label']) ?? text(map['id']);
    if (label === null) return { ok: false, refusal: `${REFUSAL_PREFIX} has a variation at position ${index + 1} with no \`vary\`` };
    variations.push({ id: text(map['id']) ?? label, label, next: text(map['next']) ?? label });
  }

  const rawSuccess = fields['success'];
  if (rawSuccess === undefined || rawSuccess === null) {
    return { ok: false, refusal: `${REFUSAL_PREFIX} for \`${task}\` has no \`success\`, and a card without one cannot say when a take is done` };
  }
  const successMap = typeof rawSuccess === 'object' && !Array.isArray(rawSuccess) ? (rawSuccess as Record<string, unknown>) : { key: rawSuccess };
  const key = text(successMap['key']);
  if (key === null) return { ok: false, refusal: `${REFUSAL_PREFIX} has a \`success\` with no \`key\`: name the environment's own field that says the task is done` };
  const atLeast = typeof successMap['at_least'] === 'number' ? successMap['at_least'] : null;
  const equals = text(successMap['equals']);
  if (atLeast === null && equals === null) {
    return { ok: false, refusal: `${REFUSAL_PREFIX} has a \`success.key\` of \`${key}\` and no \`at_least\` or \`equals\`, so it says where to look but not what counts` };
  }

  const takes = typeof fields['takes'] === 'number' && Number.isFinite(fields['takes']) ? Math.max(1, Math.round(fields['takes'])) : variations.length;
  return {
    ok: true,
    card: { version: 1, task, goal, objects: list(fields['objects']), variations, takes, success: { key, atLeast, equals } },
  };
}

/**
 * The card as the dataset carries it: the task strings LeRobot stores per frame, and the subtask a
 * take's frames are labelled with.
 *
 * LeRobot keeps per-frame language columns, so a take is not labelled by the campaign's whole
 * protocol but by the one variation it was recorded under. That is the difference between a dataset
 * whose rows say "fold the cloth" and one whose rows say which of the eight variations this row was.
 */
export function compileTaskCard(card: TaskCard): {
  readonly tasks: readonly string[];
  readonly subtask: (index: number) => string;
} {
  const tasks = card.variations.map((variation) => `${card.task} · ${variation.label}`);
  return {
    tasks,
    subtask: (index: number) => {
      const held = card.variations[((index % card.variations.length) + card.variations.length) % card.variations.length];
      return `${card.task} · variation ${variationNumber(card, index)} of ${card.takes} · ${held?.label ?? card.task}`;
    },
  };
}

/** Which of the card's takes this one is, counted from one the way a person counts. */
export function variationNumber(card: TaskCard, episode: number): number {
  const cycle = card.takes > 0 ? card.takes : card.variations.length;
  return (Math.abs(episode) % cycle) + 1;
}

/** The teleprompter's counter line: where this take sits, and what to change for the next one. */
export function teleprompterLine(card: TaskCard, episode: number): string {
  const number = variationNumber(card, episode);
  const held = card.variations[(number - 1) % card.variations.length] ?? null;
  if (held === null) return `variation ${number} of ${card.takes}`;
  return `variation ${number} of ${card.takes} · next: ${held.next}`;
}

/** The chip the person's eye should land on: the variation this take is recorded under. */
export function activeVariation(card: TaskCard, episode: number): number {
  return (variationNumber(card, episode) - 1) % card.variations.length;
}
