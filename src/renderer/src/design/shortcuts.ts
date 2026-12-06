/**
 * The shell keyboard map, as data so a duplicate is a test failure rather than a surprise.
 *
 * Station digits, the palette, the dock and the halt are the four groups a person learns first. Esc
 * is reserved for the halt and nothing else claims it; a binding that shadows another is refused
 * here before it reaches the window.
 */
import { STATION_IDS, stationById, type StationId } from './shell.ts';

export interface Shortcut {
  readonly keys: string;
  readonly label: string;
  readonly action: 'station' | 'palette' | 'actions' | 'dock' | 'halt' | 'findings';
  readonly station?: StationId;
}

/**
 * One digit per station, in the rail's order, derived rather than written out.
 *
 * This list used to be typed by hand and fell a station behind the moment Data joined the rail: the
 * keymap went on claiming `7` opened Evaluate while `stationForDigit` was already sending `7` to
 * Replay. A shortcut drawn from `STATION_IDS` cannot disagree with the rail, and the test that
 * refuses a doubled key still catches a second source of truth if one appears.
 */
const STATION_SHORTCUTS: readonly Shortcut[] = STATION_IDS.map((station, index) => ({
  keys: String(index + 1),
  label: stationById(station).title,
  action: 'station' as const,
  station,
}));

export const SHORTCUTS: readonly Shortcut[] = [
  ...STATION_SHORTCUTS,
  { keys: 'cmd+k', label: 'Command palette', action: 'palette' },
  { keys: 'cmd+shift+k', label: 'Actions over the open folder', action: 'actions' },
  { keys: 'cmd+shift+p', label: 'Command palette', action: 'palette' },
  { keys: 'cmd+j', label: 'Toggle dock', action: 'dock' },
  { keys: 'f8', label: 'Next finding', action: 'findings' },
  { keys: 'escape', label: 'Halt the mock target', action: 'halt' },
];

/** The bindings in conflict, if any: one key cannot mean two things. */
export function conflictsOf(shortcuts: readonly Shortcut[] = SHORTCUTS): readonly string[] {
  const seen = new Map<string, string>();
  const conflicts: string[] = [];
  for (const shortcut of shortcuts) {
    const previous = seen.get(shortcut.keys);
    if (previous !== undefined) conflicts.push(`${shortcut.keys} is both ${previous} and ${shortcut.label}`);
    else seen.set(shortcut.keys, shortcut.label);
  }
  return conflicts;
}

/**
 * What a command keystroke means, decided once for the registry and the window.
 *
 * ⌘K is the palette, ⌘⇧K is the action surface over the folder, and ⌘⇧P stays the palette for
 * people who learned it there. The old map sent both K forms to the action surface, so the palette
 * had no key of its own; this function is the one place that split is decided, and the App handler
 * reads it rather than repeating the conditions.
 */
export function paletteKeyFor(event: {
  readonly key: string;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
}): 'palette' | 'actions' | null {
  if (event.metaKey !== true && event.ctrlKey !== true) return null;
  if (event.altKey === true) return null;
  const key = event.key.toLowerCase();
  if (key === 'k') return event.shiftKey === true ? 'actions' : 'palette';
  if (key === 'p' && event.shiftKey === true) return 'palette';
  return null;
}

/** The station a digit selects, or null. */
export function stationForShortcut(key: string): StationId | null {
  return SHORTCUTS.find((shortcut) => shortcut.action === 'station' && shortcut.keys === key)?.station ?? null;
}

/**
 * The key that opens a station, so the rail can say it out loud.
 *
 * A shortcut a person can only learn by being told is a shortcut half the people never find, so the
 * rail button carries `aria-keyshortcuts` and a harness can read the digit the product actually
 * binds instead of counting positions in a list of its own.
 */
export function shortcutForStation(station: StationId): string | undefined {
  return SHORTCUTS.find((shortcut) => shortcut.action === 'station' && shortcut.station === station)?.keys;
}
/**
 * Keys the product will not give away, whatever a person asks for.
 *
 * `Esc` halts the mock target from any screen, and it is the one binding that must not be
 * rebindable: a person who has moved it is a person who cannot stop the thing in front of them.
 * The rest of the map is theirs.
 */
export const RESERVED_KEYS: readonly string[] = ['escape'];

export type RebindResult =
  | { readonly ok: true; readonly shortcuts: readonly Shortcut[] }
  | { readonly ok: false; readonly refusal: string };

/**
 * Rebindings, refused with the reason rather than silently applied.
 *
 * The three refusals are the three ways a keyboard map becomes a lie: a reserved key, a key already
 * meaning something, and a key that is not a key. A person who is told which one happened can pick
 * another; a rebind that quietly shadows the halt is a bug nobody reports until it matters.
 */
export function rebind(shortcuts: readonly Shortcut[], keys: string, action: Shortcut['action'], label?: string): RebindResult {
  const key = keys.trim().toLowerCase();
  if (key === '') return { ok: false, refusal: 'A binding needs a key.' };
  if (RESERVED_KEYS.includes(key)) return { ok: false, refusal: `${keys} is reserved: it halts the mock target from every screen.` };
  if (shortcuts.some((shortcut) => shortcut.keys === key)) return { ok: false, refusal: `${keys} already means ${shortcuts.find((shortcut) => shortcut.keys === key)?.label}.` };
  return { ok: true, shortcuts: [...shortcuts, { keys: key, label: label ?? action, action }] };
}

/** Whether a key may be offered in a rebinding control at all. */
export function keyIsAvailable(shortcuts: readonly Shortcut[], keys: string = ''): boolean {
  const key = keys.trim().toLowerCase();
  return key !== '' && !RESERVED_KEYS.includes(key) && !shortcuts.some((shortcut) => shortcut.keys === key);
}
