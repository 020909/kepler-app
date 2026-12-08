/**
 * The settings inventory: twelve groups, one row per thing a person can change.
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
  { id: 'appearance', title: 'Appearance', rows: [row('appearance.name', 'Your name', 'user', 'text', '', 'Home greets you by it; empty greets nobody'), row('appearance.density', 'Density', 'user', 'enum', 'comfortable', 'row height and spacing'), row('appearance.fontSize', 'Font size', 'user', 'number', 14, 'interface text, 12 to 18 pixels'), row('appearance.motion', 'Reduced motion', 'user', 'boolean', false, 'drop spatial transitions'), row('appearance.thirtyFps', '30 fps resource mode', 'user', 'boolean', false, 'cap animation and painting at 30 frames a second, which is 33.3 ms a frame rather than 16.7'), row('appearance.theme', 'Theme', 'user', 'enum', 'system', 'dark, light, or the system preference')] },
  { id: 'editor', title: 'Editor', rows: [row('editor.tabSize', 'Tab size', 'user', 'number', 2, 'spaces per tab'), row('editor.wordWrap', 'Word wrap', 'user', 'boolean', false, 'wrap long lines at the editor width'), row('editor.minimap', 'Minimap', 'user', 'boolean', false, 'the file overview beside the scrollbar'), row('editor.diagnostics', 'Diagnostics', 'project', 'enum', 'error', 'which findings the editor marks')] },
  { id: 'layout', title: 'Layout and shortcuts', rows: [row('layout.preset', 'Layout', 'project', 'enum', 'code', 'the saved panel arrangement'), row('layout.reset', 'Reset layout', 'project', 'boolean', false, 'return to the default arrangement')] },
  { id: 'models', title: 'Models', rows: [row('models.provider', 'Provider', 'user', 'text', '', 'the provider shape the agent speaks, and cloud models are coming soon because this beta ships no cloud key'), row('models.endpoint', 'Endpoint', 'user', 'text', '', 'the OpenAI-compatible base URL, http or https, and cloud models are coming soon'), row('models.id', 'Model id', 'user', 'text', 'zai/glm-5.3-flash', 'the model the agent asks for, where a cloud model is coming soon'), row('models.timeoutMs', 'Timeout', 'user', 'number', 30, 'seconds before a request is abandoned'), row('models.budgetUsd', 'Budget', 'user', 'number', 0, 'dollars this month; 0 means no budget is set'), row('models.key', 'Model key', 'user', 'secret', null, 'stored in the login keychain, never in a settings file, and no key is needed while cloud models are coming soon')] },
  { id: 'agent', title: 'Agent', rows: [row('agent.queue', 'While it works', 'user', 'enum', 'queue', 'a new question waits for the answer in progress, or stops it and starts'), row('agent.compact', 'Compact long conversations', 'user', 'boolean', true, 'past about 6k tokens the oldest turns are shortened to their question and the start of their answer'), row('agent.rules', 'Read project rules', 'project', 'boolean', true, 'AGENTS.md and .kepler/rules in the open folder are given to the agent'), row('agent.approvals', 'Before a job or download', 'user', 'enum', 'ask', 'ask waits for you before the agent starts a Kaggle job, an experiment, a skill or a download; automatic runs them')] },
  { id: 'storage', title: 'Data and storage', rows: [row('storage.root', 'Cache root', 'user', 'path', '', 'where media and model caches live'), row('storage.capGb', 'Cache cap', 'user', 'number', 20, 'prune above this size'), row('storage.prune', 'Prune', 'user', 'enum', 'on-launch', 'when the cache is trimmed back under its cap')] },
  { id: 'simulation', title: 'Simulation', rows: [row('simulation.python', 'MuJoCo interpreter', 'user', 'path', '', 'the environment that can import mujoco'), row('simulation.pybullet', 'PyBullet interpreter', 'user', 'path', '', 'the environment that can import pybullet, and the second engine is coming soon because no macOS wheel installs here'), row('simulation.headless', 'Headless render', 'user', 'enum', 'cgl', 'the offscreen mode this machine supports'), row('simulation.stepRate', 'Step rate', 'user', 'number', 30, 'simulation steps per second of recorded time')] },
  { id: 'compute', title: 'Compute', rows: [row('compute.kaggle', 'Kaggle credential', 'user', 'secret', null, 'stored in the keychain under kepler-kaggle'), row('compute.quotaHours', 'Weekly GPU hours', 'user', 'number', 30, 'the declared quota, not a measurement')] },
  { id: 'robots', title: 'Robots and deployment', rows: [row('robots.envelope', 'Safety envelope', 'project', 'path', '', 'the envelope checked before arming'), row('robots.target', 'Target', 'project', 'enum', 'mock', 'the mock target is the only one this beta moves'), row('robots.watchdogMs', 'Watchdog', 'project', 'number', 50, 'heartbeat age that stops motion')] },
  { id: 'privacy', title: 'Privacy and permissions', rows: [row('privacy.redact', 'Redact before the model', 'project', 'boolean', true, 'strip keys and paths from model context'), row('privacy.cloud', 'Allow cloud calls', 'project', 'boolean', false, 'off by default; on lets the agent use a hosted model with your own key (OpenRouter, Gemini, Anthropic, OpenAI, NVIDIA NIM)'), row('privacy.telemetry', 'Telemetry', 'user', 'boolean', false, 'this build sends nothing anywhere')] },
  { id: 'updates', title: 'Updates and diagnostics', rows: [row('updates.channel', 'Channel', 'user', 'enum', 'manual', 'stable only for a signed build'), row('updates.export', 'Export diagnostics', 'user', 'boolean', false, 'write a redacted bundle')] },
  { id: 'about', title: 'About', rows: [row('about.version', 'Version', 'user', 'text', '0.9.0-beta.2', 'the running build'), row('about.commit', 'Commit', 'user', 'text', '', 'the source revision')] },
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
