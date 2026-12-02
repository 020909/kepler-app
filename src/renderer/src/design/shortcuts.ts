/**
 * The shell keyboard map, as data so a duplicate is a test failure rather than a surprise.
 *
 * Station digits, the palette, the dock and the halt are the four groups a person learns first. Esc
 * is reserved for the halt and nothing else claims it; a binding that shadows another is refused
 * here before it reaches the window.
 */
import type { StationId } from './shell.ts';

export interface Shortcut {
  readonly keys: string;
  readonly label: string;
  readonly action: 'station' | 'palette' | 'dock' | 'halt' | 'findings';
  readonly station?: StationId;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { keys: '1', label: 'Project', action: 'station', station: 'project' },
  { keys: '2', label: 'Code', action: 'station', station: 'code' },
  { keys: '3', label: 'Record', action: 'station', station: 'record' },
  { keys: '4', label: 'Train', action: 'station', station: 'train' },
  { keys: '5', label: 'Visualise', action: 'station', station: 'visualise' },
  { keys: '6', label: 'Replay', action: 'station', station: 'replay' },
  { keys: '7', label: 'Evaluate', action: 'station', station: 'evaluate' },
  { keys: '8', label: 'Loop', action: 'station', station: 'loop' },
  { keys: 'cmd+k', label: 'Command palette', action: 'palette' },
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

/** The station a digit selects, or null. */
export function stationForShortcut(key: string): StationId | null {
  return SHORTCUTS.find((shortcut) => shortcut.action === 'station' && shortcut.keys === key)?.station ?? null;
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
