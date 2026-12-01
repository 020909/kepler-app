// @vitest-environment node
/** The keyboard map: no duplicate keys, Esc reserved for the halt, digits to stations. */
import { describe, expect, it } from 'vitest';
import { SHORTCUTS, conflictsOf, stationForShortcut } from '../src/renderer/src/design/shortcuts.ts';

describe('the shell shortcuts', () => {
  it('has no conflicting binding and reserves escape for the halt', () => {
    expect(conflictsOf()).toEqual([]);
    expect(SHORTCUTS.filter((shortcut) => shortcut.keys === 'escape')).toHaveLength(1);
    expect(SHORTCUTS.find((shortcut) => shortcut.keys === 'escape')?.action).toBe('halt');
  });

  it('maps a digit to its station and an unknown key to nothing', () => {
    expect(stationForShortcut('1')).toBe('project');
    expect(stationForShortcut('8')).toBe('loop');
    expect(stationForShortcut('9')).toBeNull();
  });

  it('catches a duplicate when one is introduced', () => {
    expect(conflictsOf([{ keys: 'a', label: 'one', action: 'palette' }, { keys: 'a', label: 'two', action: 'dock' }])).toHaveLength(1);
  });
});
