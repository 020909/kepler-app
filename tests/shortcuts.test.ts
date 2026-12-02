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
    // Digits follow the rail, so the assertion follows the rail too: nine stations means the last
    // one is `9`, and a digit a station does not have answers nothing rather than the wrong station.
    expect(stationForShortcut('9')).toBe('loop');
    expect(stationForShortcut('0')).toBeNull();
  });

  it('catches a duplicate when one is introduced', () => {
    expect(conflictsOf([{ keys: 'a', label: 'one', action: 'palette' }, { keys: 'a', label: 'two', action: 'dock' }])).toHaveLength(1);
  });
});
