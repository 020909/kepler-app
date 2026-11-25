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
}

/** The list: entries with a preview, and nothing else. */
export function listed(entries: readonly ActionEntry[]): ActionEntry[] {
  return entries.filter((entry) => entry.preview !== null);
}

export type ActionPhase = 'closed' | 'list' | 'confirm';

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
    // Backing out of confirm returns to the list rather than closing the surface: the
    // cursor is still where the person left it.
    return state.phase === 'confirm' ? { ...state, phase: 'list', chosen: null } : CLOSED;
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
    return { ...state, phase: 'closed', chosen: null };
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
  if (state.phase === 'confirm') {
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
