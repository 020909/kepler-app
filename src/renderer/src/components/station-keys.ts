/**
 * The keys each station answers, and the order Tab walks through it.
 *
 * The shell owns the keys that move between stations (`1` to `8`, `⌘K`, `⌘J`, `F8`, `Esc`) and
 * refuses to let a station bind one of them. What is left is the station's own vocabulary: the views
 * it holds, the range it marks, the episode it steps through. That map lives here as data, so a
 * duplicate is a test failure rather than a surprise, and a station that answers a key it did not
 * declare is visible in the diff that added it.
 *
 * Two rules the hook enforces, both learned the expensive way on this build:
 *
 *  - **One listener, for the life of the surface.** A listener registered inside an effect that
 *    re-runs captures the render that registered it, and two keys inside one render reach the stale
 *    one. The handler is kept in a ref and read at the instant the key lands.
 *  - **A letter typed into a field is a letter.** The hook does nothing while focus is in an input,
 *    a textarea, a select or anything editable, because a station that swallows `a` is a station
 *    nobody can name a file in.
 */
import { useEffect, useRef } from 'react';
import type { StationId } from '@renderer/design/shell';
import { SHORTCUTS } from '@renderer/design/shortcuts';

export interface StationBinding {
  /** The letter, lower case, as `KeyboardEvent.key` reports it unmodified. */
  readonly key: string;
  readonly label: string;
  /** What the key does, in one word, so the map can be compared with the surface. */
  readonly action: string;
}

/**
 * What each station answers. A station with no entry of its own answers nothing beyond the shell's
 * own keys — which is a fact worth stating rather than a gap to fill with a plausible shortcut.
 */
export const STATION_KEYS: Readonly<Record<StationId, readonly StationBinding[]>> = {
  project: [
    { key: 'r', label: 'Report view', action: 'report' },
    { key: 's', label: 'Scene view', action: 'scene' },
  ],
  code: [
    { key: 'w', label: 'Workbench', action: 'workbench' },
    { key: 'c', label: 'Change', action: 'change' },
    { key: 'a', label: 'Agent', action: 'agent' },
  ],
  record: [],
  train: [
    { key: 'f', label: 'Fit', action: 'fit' },
    { key: 'd', label: 'Deploy', action: 'deploy' },
  ],
  data: [],
  visualise: [
    { key: 'i', label: 'Mark the range in', action: 'mark-in' },
    { key: 'o', label: 'Mark the range out', action: 'mark-out' },
  ],
  replay: [],
  evaluate: [],
  loop: [],
};

/** A station key that means two things, and the shell key a station tried to take. */
export function stationKeyProblems(map: Readonly<Record<StationId, readonly StationBinding[]>> = STATION_KEYS): readonly string[] {
  const problems: string[] = [];
  const shell = new Set(SHORTCUTS.map((shortcut) => shortcut.keys));
  for (const [station, bindings] of Object.entries(map)) {
    const seen = new Set<string>();
    for (const binding of bindings) {
      if (seen.has(binding.key)) problems.push(`${station}: ${binding.key} is bound twice`);
      seen.add(binding.key);
      if (shell.has(binding.key)) problems.push(`${station}: ${binding.key} is the shell's own key and cannot be taken`);
      if (binding.key !== binding.key.toLowerCase() || binding.key.length !== 1) {
        problems.push(`${station}: ${binding.key} is not a single unmodified letter`);
      }
      if (binding.label.trim() === '' || !binding.label.trim().endsWith(binding.label.trim())) {
        problems.push(`${station}: ${binding.key} has no label`);
      }
    }
  }
  return problems;
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest('input, textarea, select, [contenteditable="true"]') !== null;
}

/**
 * Bind one station's keys for as long as the surface is mounted.
 *
 * `handlers` is read from a ref, so the listener is installed once and never holds a stale render;
 * the count of installations is what the test asserts, because a test that dispatches two keys in
 * order passes against the broken version too.
 */
export function useStationKeys(station: StationId, handlers: Readonly<Record<string, () => void>>): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    const declared = new Set(STATION_KEYS[station].map((binding) => binding.key));
    const listener = (event: Event): void => {
      const key = event as KeyboardEvent;
      if (key.metaKey || key.ctrlKey || key.altKey || key.defaultPrevented) return;
      if (isEditable(key.target)) return;
      const letter = key.key.toLowerCase();
      if (!declared.has(letter)) return;
      const handler = latest.current[letter];
      if (handler === undefined) return;
      key.preventDefault();
      handler();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [station]);
}
