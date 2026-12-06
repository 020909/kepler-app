// @vitest-environment node
/**
 * The command keys have one meaning each, and the registry says so before the window does.
 *
 * The old map sent both K forms to the action surface and left the palette on ⌘⇧P; this test is the
 * record of the split, so a later handler cannot quietly put both back on one surface.
 */
import { describe, expect, it } from 'vitest';
import { SHORTCUTS, conflictsOf, paletteKeyFor } from '../src/renderer/src/design/shortcuts.ts';

describe('the command keys', () => {
  it('opens the palette on ⌘K, the action surface on ⌘⇧K, and keeps ⌘⇧P', () => {
    expect(paletteKeyFor({ key: 'k', metaKey: true })).toBe('palette');
    expect(paletteKeyFor({ key: 'k', ctrlKey: true })).toBe('palette');
    expect(paletteKeyFor({ key: 'k', metaKey: true, shiftKey: true })).toBe('actions');
    expect(paletteKeyFor({ key: 'P', metaKey: true, shiftKey: true })).toBe('palette');
    // A bare K, an alt chord, and an unrelated key belong to the surface or to nobody.
    expect(paletteKeyFor({ key: 'k' })).toBeNull();
    expect(paletteKeyFor({ key: 'k', metaKey: true, altKey: true })).toBeNull();
    expect(paletteKeyFor({ key: 'j', metaKey: true })).toBeNull();
  });

  it('registers all three without a conflict', () => {
    expect(conflictsOf()).toEqual([]);
    expect(SHORTCUTS.find((one) => one.keys === 'cmd+k')).toMatchObject({ action: 'palette' });
    expect(SHORTCUTS.find((one) => one.keys === 'cmd+shift+k')).toMatchObject({ action: 'actions' });
    expect(SHORTCUTS.find((one) => one.keys === 'cmd+shift+p')).toMatchObject({ action: 'palette' });
    // Three registrations, each on its own key, and each bound exactly once.
    expect(SHORTCUTS.filter((one) => one.action === 'palette')).toHaveLength(2);
    expect(SHORTCUTS.filter((one) => one.action === 'actions')).toHaveLength(1);
  });
});
