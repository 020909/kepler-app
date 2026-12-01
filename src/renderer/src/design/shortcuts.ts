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