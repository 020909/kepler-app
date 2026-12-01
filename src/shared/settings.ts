/**
 * The settings inventory: eleven groups, one row per thing a person can change.
 *
 * The sheet is built from this list, not the other way around. A row declares its scope, its kind
 * and its default, so a setting cannot exist only in a component's local state; a duplicate key is
 * a test failure, and a row with no scope is refused.
 */
export type SettingScope = 'user' | 'project';
export type SettingKind = 'boolean' | 'number' | 'text' | 'path' | 'secret' | 'enum';

export interface SettingRow {
  readonly key: string;
  readonly label: string;
  readonly scope: SettingScope;
  readonly kind: SettingKind;
  readonly defaultValue: string | number | boolean | null;
  readonly description: string;
}

export interface SettingGroup {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly SettingRow[];
}

const row = (key: string, label: string, scope: SettingScope, kind: SettingKind, defaultValue: string | number | boolean | null, description: string): SettingRow => ({ key, label, scope, kind, defaultValue, description });

export const SETTINGS_GROUPS: readonly SettingGroup[] = [
  { id: 'appearance', title: 'Appearance', rows: [row('appearance.density', 'Density', 'user', 'enum', 'comfortable', 'row height and spacing'), row('appearance.motion', 'Reduced motion', 'user', 'boolean', false, 'drop spatial transitions')] },
  { id: 'editor', title: 'Editor', rows: [row('editor.tabSize', 'Tab size', 'user', 'number', 2, 'spaces per tab'), row('editor.diagnostics', 'Diagnostics', 'project', 'enum', 'error', 'which findings the editor marks')] },
  { id: 'layout', title: 'Layout and shortcuts', rows: [row('layout.preset', 'Layout', 'project', 'enum', 'code', 'the saved panel arrangement'), row('layout.reset', 'Reset layout', 'project', 'boolean', false, 'return to the default arrangement')] },
  { id: 'models', title: 'Models', rows: [row('models.provider', 'Provider', 'user', 'text', '', 'the provider shape the agent speaks'), row('models.key', 'Model key', 'user', 'secret', null, 'stored in the login keychain, never in a settings file')] },
  { id: 'storage', title: 'Data and storage', rows: [row('storage.root', 'Cache root', 'user', 'path', '', 'where media and model caches live'), row('storage.capGb', 'Cache cap', 'user', 'number', 20, 'prune above this size')] },
  { id: 'simulation', title: 'Simulation', rows: [row('simulation.python', 'MuJoCo interpreter', 'user', 'path', '', 'the environment that can import mujoco'), row('simulation.headless', 'Headless render', 'user', 'enum', 'cgl', 'the offscreen mode this machine supports')] },
  { id: 'compute', title: 'Compute', rows: [row('compute.kaggle', 'Kaggle credential', 'user', 'secret', null, 'stored in the keychain under kepler-kaggle'), row('compute.quotaHours', 'Weekly GPU hours', 'user', 'number', 30, 'the declared quota, not a measurement')] },
  { id: 'robots', title: 'Robots and deployment', rows: [row('robots.envelope', 'Safety envelope', 'project', 'path', '', 'the envelope checked before arming'), row('robots.watchdogMs', 'Watchdog', 'project', 'number', 50, 'heartbeat age that stops motion')] },
  { id: 'privacy', title: 'Privacy and permissions', rows: [row('privacy.redact', 'Redact before the model', 'project', 'boolean', true, 'strip keys and paths from model context'), row('privacy.cloud', 'Allow cloud calls', 'project', 'boolean', false, 'off by default')] },
  { id: 'updates', title: 'Updates and diagnostics', rows: [row('updates.channel', 'Channel', 'user', 'enum', 'manual', 'stable only for a signed build'), row('updates.export', 'Export diagnostics', 'user', 'boolean', false, 'write a redacted bundle')] },
  { id: 'about', title: 'About', rows: [row('about.version', 'Version', 'user', 'text', '0.9.0-beta.1', 'the running build'), row('about.commit', 'Commit', 'user', 'text', '', 'the source revision')] },
];

/** The problems that make the sheet unusable: a duplicate key or a row with no scope. */
export function settingsProblems(groups: readonly SettingGroup[] = SETTINGS_GROUPS): readonly string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    if (group.rows.length === 0) problems.push(`${group.id} has no rows`);
    for (const entry of group.rows) {
      if (seen.has(entry.key)) problems.push(`${entry.key} appears twice`);
      seen.add(entry.key);
      if (entry.scope !== 'user' && entry.scope !== 'project') problems.push(`${entry.key} has no scope`);
      if (entry.label.trim() === '') problems.push(`${entry.key} has no label`);
    }
  }
  return problems;
}
