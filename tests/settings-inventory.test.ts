// @vitest-environment node
/** The settings inventory: twelve groups (K31 adds Agent), unique keys, every row scoped and labelled. */
import { describe, expect, it } from 'vitest';
import { SETTINGS_GROUPS, settingsProblems } from '../src/shared/settings.ts';

describe('the settings inventory', () => {
  it('has the twelve groups (K31 adds Agent) and no duplicate or unscoped row', () => {
    expect(SETTINGS_GROUPS.map((group) => group.id)).toEqual(['appearance', 'editor', 'layout', 'models', 'agent', 'storage', 'simulation', 'compute', 'robots', 'privacy', 'updates', 'about']);
    expect(settingsProblems()).toEqual([]);
    expect(SETTINGS_GROUPS.flatMap((group) => group.rows).every((row) => row.scope === 'user' || row.scope === 'project')).toBe(true);
  });

  it('catches a duplicate key', () => {
    const groups = [{ id: 'x', title: 'X', rows: [{ key: 'a', label: 'A', scope: 'user' as const, kind: 'text' as const, defaultValue: null, description: '' }, { key: 'a', label: 'B', scope: 'user' as const, kind: 'text' as const, defaultValue: null, description: '' }] }];
    expect(settingsProblems(groups)).toContain('a appears twice');
  });
});
