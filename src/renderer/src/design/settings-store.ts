/**
 * Settings as values, not as a sheet.
 *
 * The inventory in `shared/settings.ts` says which rows exist, their scope and their default. This
 * module holds what a person has actually chosen, at both scopes at once, and answers the only
 * question a surface has: what is the effective value of this row right now.
 *
 * Two scopes and one rule between them: a project value wins over a user value, and a row with
 * neither is at its declared default. That order is the whole mechanism, and it is here rather
 * than in the component so a test can hold it without rendering anything.
 *
 * Nothing secret is stored in this structure. A `secret` row's value is never read back into it —
 * the keychain holds it and the sheet only ever learns whether one exists.
 */

export type SettingValue = string | number | boolean | null;

export interface SettingsState {
  readonly user: Readonly<Record<string, SettingValue>>;
  readonly project: Readonly<Record<string, SettingValue>>;
}

export const EMPTY_SETTINGS: SettingsState = { user: {}, project: {} };

/** The declared default for a row key, or null when the key is not in the inventory. */
export function defaultValueOf(defaults: Readonly<Record<string, SettingValue>>, key: string): SettingValue {
  return defaults[key] ?? null;
}

export interface SettingDescriptor {
  readonly key: string;
  readonly scope: 'user' | 'project';
  readonly defaultValue: SettingValue;
  readonly kind?: string;
}

/** Rows, flattened from the inventory, so a lookup by key is one map instead of a search. */
export function descriptorMap(rows: readonly SettingDescriptor[]): Readonly<Record<string, SettingDescriptor>> {
  const map: Record<string, SettingDescriptor> = {};
  for (const row of rows) map[row.key] = row;
  return map;
}

/**
 * The effective value of a row: its project value, then its user value, then its default.
 *
 * A project value that is explicitly `null` is not "unset": it is the value, and the row is at it.
 * Only a key that is absent falls through, which is why the check is `in` and not a truthiness test
 * — `false` and `0` are values a person chose.
 */
export function effectiveValue(state: SettingsState, row: SettingDescriptor): SettingValue {
  if (row.scope === 'project' && row.key in state.project) return state.project[row.key] ?? null;
  if (row.scope === 'user' && row.key in state.user) return state.user[row.key] ?? null;
  // A project-scoped row with no project value reads the user value if one exists, because a
  // person who set a preference once should not have to set it again in every folder.
  if (row.key in state.project) return state.project[row.key] ?? null;
  if (row.key in state.user) return state.user[row.key] ?? null;
  return row.defaultValue;
}

/** Whether a row differs from its declared default, which is what makes a reset worth offering. */
export function isChanged(state: SettingsState, row: SettingDescriptor): boolean {
  return effectiveValue(state, row) !== row.defaultValue;
}

/**
 * Every row's effective value, in one map.
 *
 * A surface that draws from settings as a whole — the frame budget, the appearance variables —
 * needs all of them at once, and asking row by row at the call site is how a setting comes to be
 * honoured in one place and forgotten in another.
 */
export function effectiveValuesOf(
  state: SettingsState,
  rows: readonly SettingDescriptor[],
): Readonly<Record<string, SettingValue>> {
  const values: Record<string, SettingValue> = {};
  for (const row of rows) values[row.key] = effectiveValue(state, row);
  return values;
}

/** Sets one value at its own scope, returning a new state. */
export function setValue(state: SettingsState, row: SettingDescriptor, value: SettingValue): SettingsState {
  const scope = row.scope === 'project' ? 'project' : 'user';
  return scope === 'project' ? { ...state, project: { ...state.project, [row.key]: value } } : { ...state, user: { ...state.user, [row.key]: value } };
}

/** Resets one row to its default by removing it from both scopes: the default is not a value. */
export function resetValue(state: SettingsState, row: SettingDescriptor): SettingsState {
  const user = { ...state.user };
  const project = { ...state.project };
  delete user[row.key];
  delete project[row.key];
  return { user, project };
}

/** The path a row's value lives at, for the sheet's `Reveal in config` and for a support answer. */
export function configPathOf(row: SettingDescriptor, project: string | null): string {
  const scope = row.scope === 'project' ? (project === null ? 'project (no folder open)' : `project ${project}`) : 'user';
  return `${scope} · ${row.key}`;
}

export function settingsKey(project: string): string {
  return `kepler:settings:${project}`;
}

/**
 * The stored state for a project. The user scope is shared across folders and lives under one key;
 * the project scope lives under the project's.
 */
export function loadSettings(storage: Pick<Storage, 'getItem'>, project: string | null): SettingsState {
  const read = (key: string): Record<string, SettingValue> => {
    try {
      const raw = storage.getItem(key);
      if (raw === null) return {};
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Record<string, SettingValue> = {};
      for (const [key2, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) out[key2] = value;
      }
      return out;
    } catch {
      return {};
    }
  };
  return {
    user: read('kepler:settings:user'),
    project: project === null ? {} : read(settingsKey(project)),
  };
}

export function saveSettings(storage: Pick<Storage, 'setItem'>, project: string | null, state: SettingsState): void {
  try {
    storage.setItem('kepler:settings:user', JSON.stringify(state.user));
  } catch {
    // A refused write costs persistence, not the session: the sheet keeps the value in memory.
  }
  if (project === null) return;
  try {
    storage.setItem(settingsKey(project), JSON.stringify(state.project));
  } catch {
    // Same as above, per scope.
  }
}

/**
 * The values a settings file may contain, for the test that proves no secret reached one. A secret
 * row's key must never appear as a stored value key, whatever the sheet did.
 */
export function storedKeys(state: SettingsState): readonly string[] {
  return [...Object.keys(state.user), ...Object.keys(state.project)];
}
