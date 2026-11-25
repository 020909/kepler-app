/**
 * The action surface: what can be done to the open folder, with the consequence shown
 * before anything is chosen.
 *
 * Three rules decide whether this reads as an editor or as a report with a menu:
 *
 * - Every entry carries its own preview, which is the action's real output with writes
 *   suppressed. An action nobody can preview is not in the list at all.
 * - A refusal appears in the entry, before a person chooses it, rather than after they
 *   have committed to it.
 * - Choosing and confirming are two separate acts. The destructive actions are coming,
 *   and a single keystroke that changes data is not a gesture this product should have.
 */

export interface ActionPreview {
  /** The action's own output with writes suppressed, as it would print. */
  readonly text: string;
}

export interface ActionRefusal {
  /** The closed code the registry refused with. */
  readonly code: string;
  /** The sentence a person reads, before they choose. */
  readonly sentence: string;
}

import type {
  ActionPreview as RegistryPreview,
  ActionReceipt,
  ActionRegistryEntry,
} from '../../../../shared/actions';
import type { FactId } from '../../../../shared/loop';

export interface ActionEntry {
  readonly id: string;
  /** What the action does, in the words its own registry gives it. */
  readonly label: string;
  /** Null when the action cannot be previewed, which keeps it out of the list. */
  readonly preview: ActionPreview | null;
  /** Non-null when the action would refuse: shown in the entry, not after choosing. */
  readonly refusal: ActionRefusal | null;
  /** True when the action changes data, which is what makes the second act matter. */
  readonly writes: boolean;
  /** The facts this action changes, from the registry's own entry. */
  readonly invalidates?: readonly FactId[];
}

/** The list: entries with a preview, and nothing else. */
export function listed(entries: readonly ActionEntry[]): ActionEntry[] {
  return entries.filter((entry) => entry.preview !== null);
}

export type ActionPhase = 'closed' | 'list' | 'confirm' | 'done';

export interface ActionState {
  readonly phase: ActionPhase;
  readonly cursor: number;
  /** The entry a person has chosen and not yet confirmed. */
  readonly chosen: string | null;
}

export const CLOSED: ActionState = { phase: 'closed', cursor: 0, chosen: null };

export type ActionKey = 'open' | 'close' | 'down' | 'up' | 'choose' | 'confirm';

/**
 * One keystroke, one transition.
 *
 * `open` and `close` are the surface's own; `down`/`up` move the cursor; `choose`
 * opens the confirm step on the entry under the cursor and does nothing else. `confirm`
 * only ever acts inside the confirm step, so an entry cannot be run by the keystroke
 * that selected it: the two acts are two keystrokes, and a stray Enter in the list is
 * never a write.
 */
export function step(state: ActionState, key: ActionKey, entries: readonly ActionEntry[]): ActionState {
  const rows = listed(entries);

  if (key === 'open') {
    return { phase: 'list', cursor: 0, chosen: null };
  }
  if (key === 'close') {
    // A finished action closes the surface; backing out of confirm returns to the list,
    // where the cursor is still where the person left it.
    if (state.phase === 'confirm') {
      return { ...state, phase: 'list', chosen: null };
    }
    return CLOSED;
  }
  if (state.phase === 'closed') {
    return state;
  }

  if (key === 'down' && state.phase === 'list') {
    return { ...state, cursor: Math.min(rows.length - 1, state.cursor + 1) };
  }
  if (key === 'up' && state.phase === 'list') {
    return { ...state, cursor: Math.max(0, state.cursor - 1) };
  }
  if (key === 'choose' && state.phase === 'list') {
    const row = rows[state.cursor];
    // A refused action can be chosen, so a person can read why it refuses. Only a
    // confirm can turn a choice into an act, and a refusal never reaches that step.
    return row === undefined ? state : { ...state, phase: 'confirm', chosen: row.id };
  }
  if (key === 'confirm' && state.phase === 'confirm') {
    const row = rows.find((candidate) => candidate.id === state.chosen);
    if (row === undefined || row.refusal !== null) {
      return state;
    }
    // The surface stays on screen with what the action did, because a person who has
    // just changed data needs to see the receipt and the numbers that moved under it.
    return { ...state, phase: 'done' };
  }
  return state;
}

/** The entry the surface is looking at, whether in the list or on the confirm step. */
export function entryInFocus(
  state: ActionState,
  entries: readonly ActionEntry[],
): ActionEntry | null {
  const rows = listed(entries);
  if (state.phase === 'list') {
    return rows[state.cursor] ?? null;
  }
  if (state.phase === 'confirm' || state.phase === 'done') {
    return rows.find((candidate) => candidate.id === state.chosen) ?? null;
  }
  return null;
}

/** What the confirm step says, so a second keystroke is never a surprise. */
export function confirmLine(entry: ActionEntry | null): string {
  if (entry === null) {
    return 'nothing is chosen';
  }
  return entry.writes
    ? `confirm: ${entry.label} writes to the folder`
    : `confirm: ${entry.label} reads and writes nothing`;
}

/**
 * One registry answer as the list shows it.
 *
 * The preview text is the action's own output — `result.summary` and the value it
 * computed with writes suppressed — printed rather than paraphrased. An entry with no
 * result and a refusal keeps its refusal, because that sentence is the reason to read
 * before choosing rather than after.
 */
export function entryFromPreview(
  preview: RegistryPreview,
  /**
   * The registry's own declaration for this id. The preview suppresses writes, so this
   * is the only thing that can say before anybody commits whether a confirm changes
   * data — and it is a field the registry keeps honest with a test against `perform`.
   */
  declared: ActionRegistryEntry | null = null,
): ActionEntry {
  const unmet = preview.preconditions.filter((precondition) => !precondition.met);
  const refusal =
    preview.refusal ??
    (unmet.length === 0
      ? null
      : { code: unmet[0]?.code ?? 'precondition', sentence: unmet[0]?.sentence ?? 'a precondition is unmet' });

  const valueLines = preview.result === null ? [] : renderValue(preview.result.value);
  const text =
    preview.result === null
      ? null
      : [preview.result.summary, ...valueLines].filter((line) => line.length > 0).join('\n');

  return {
    id: preview.id,
    label: preview.title,
    preview: refusal !== null && text === null ? { text: 'no preview: the registry refused this action before running it' } : text === null ? null : { text },
    refusal,
    writes: declared?.writes ?? true,
    invalidates: declared?.invalidates ?? [],
  };
}

/**
 * An exclusion's preview, as the sentence a person reads before confirming.
 *
 * The two numbers come from the view rather than from the list of exclusions, because an
 * episode excluded twice has two rows and one effect: `49 of 50` is `entries.length` of
 * `pinnedCount`, and counting rows would say 48.
 */
export interface ReferenceViewLike {
  readonly pinnedCount: number;
  readonly entries: readonly unknown[];
  readonly excluded: readonly { readonly episode: number; readonly reason: string }[];
}

export function isReferenceView(value: unknown): value is ReferenceViewLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ReferenceViewLike).pinnedCount === 'number' &&
    Array.isArray((value as ReferenceViewLike).entries) &&
    Array.isArray((value as ReferenceViewLike).excluded)
  );
}

export function referenceSentence(view: ReferenceViewLike): string {
  const out = view.excluded.length;
  return `${view.entries.length} of ${view.pinnedCount} episodes still in the reference set, ${out} ${
    out === 1 ? 'episode' : 'episodes'
  } out`;
}

/** A preview's value as the lines a person reads, never re-flowed into prose. */
function renderValue(value: unknown): string[] {
  if (isReferenceView(value)) {
    // The counts first, then the rows that took each episode out, so a person sees what
    // the claim becomes rather than that something changed.
    return [
      referenceSentence(value),
      ...value.excluded.map((row) => `out: episode ${row.episode} · ${row.reason}`),
    ];
  }
  if (typeof value === 'string') {
    return value.split('\n');
  }
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'string' ? item : JSON.stringify(item)));
  }
  if (value === null || value === undefined) {
    return [];
  }
  return [JSON.stringify(value, null, 2)];
}

/** What a perform actually did, printed as it arrived rather than as it was intended. */
export function receiptLine(receipt: ActionReceipt): string {
  if (!receipt.ok) {
    return receipt.refusal?.sentence ?? receipt.summary;
  }
  const wrote = receipt.wrote.length === 0 ? 'nothing was written' : `wrote ${receipt.wrote.join(', ')}`;
  return `${receipt.summary} · ${wrote}`;
}

export type { ActionRegistryEntry };
