import { useEffect, useMemo, useState, type JSX } from 'react';
import { SETTINGS_GROUPS, type SettingGroup, type SettingRow } from '../../../shared/settings.ts';
import { useWorkbench } from '@renderer/state/workbench';
import {
  configPathOf,
  descriptorMap,
  effectiveValue,
  isChanged,
  loadSettings,
  resetValue,
  saveSettings,
  setValue,
  type SettingValue,
  type SettingsState,
} from '@renderer/design/settings-store';
import { validateSetting } from '@renderer/design/settings-rules';
import { SETTINGS_CHANGED } from '@renderer/state/appearance.ts';
import { FeedbackPanel, type FeedbackProbe } from './FeedbackPanel.tsx';
import { UpdatePanel, type UpdateProbe } from './UpdatePanel.tsx';
import './settings-sheet.css';

/**
 * The settings sheet: eleven groups on the left, one group's rows on the right, and every row
 * live.
 *
 * A settings row that changes nothing is worse than no row at all, so this sheet is a view of
 * `design/settings-store.ts` rather than a form of defaults: a control writes the value into its
 * own scope, the row says which scope that was, and a value that fails its rule is shown with the
 * sentence that says why instead of being written. Reset clears exactly one row, and `Reveal in
 * config` names the file and the key so a support answer can point at a path.
 *
 * Secrets are the exception the product makes everywhere: the field takes a key, never reads one
 * back, and never writes the value into the settings structure. `hasSecret` is what the sheet knows.
 */
export interface SettingsProbe {
  /** Whether the cache root this machine has can be written. */
  readonly storageReadOnly?: boolean;
  /** Whether a model key exists in the keychain. Never the key itself. */
  readonly hasModelKey?: boolean;
  /** A model check the sheet can run, so a 401 is a sentence in the sheet and not a dialog. */
  readonly checkModel?: () => Promise<{ readonly ok: boolean; readonly code?: string; readonly sentence: string }>;
  /** `Check for updates`, and the reveal step when this machine holds a verified dmg. */
  readonly update?: UpdateProbe;
  /** The feedback preview, which is the mail. */
  readonly feedback?: FeedbackProbe;
}

export function SettingsSheet(props: { readonly probes?: SettingsProbe }): JSX.Element {
  const project = useWorkbench((state) => state.root);
  const [state, setState] = useState<SettingsState>(() => loadSettings(globalThis.localStorage, project));
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(SETTINGS_GROUPS[0]?.id ?? 'appearance');
  const [scope, setScope] = useState<'all' | 'user' | 'project'>('all');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<Readonly<Record<string, string>>>({});
  const [check, setCheck] = useState<{ readonly code?: string | undefined; readonly sentence: string } | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setState(loadSettings(globalThis.localStorage, project));
  }, [project]);

  /**
   * The two menu items open this sheet on their own group. A menu item that did nothing visible, or
   * that opened a second copy of a surface the sheet already has, would be two doors into one room.
   */
  const openOnRequest = (subscribe: ((listener: () => void) => () => void) | undefined): (() => void) | undefined =>
    subscribe?.(() => {
      setGroup('updates');
      setQuery('');
      setScope('all');
    });
  const updateOpen = props.probes?.update?.onOpen;
  const feedbackOpen = props.probes?.feedback?.onOpen;
  useEffect(() => {
    const stops = [openOnRequest(updateOpen), openOnRequest(feedbackOpen)].filter((stop): stop is () => void => stop !== undefined);
    return () => {
      for (const stop of stops) stop();
    };
    // The two subscriptions are stable functions from the bridge; re-subscribing on every render is
    // the listener leak this build has already paid for once.
  }, [updateOpen, feedbackOpen]);

  const rows = useMemo(() => SETTINGS_GROUPS.flatMap((entry) => entry.rows), []);
  const descriptors = useMemo(() => descriptorMap(rows.map((row) => ({ key: row.key, scope: row.scope, defaultValue: row.defaultValue, kind: row.kind }))), [rows]);

  const visible: readonly SettingGroup[] = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return SETTINGS_GROUPS;
    return SETTINGS_GROUPS.map((entry: SettingGroup) => ({
      ...entry,
      rows: entry.rows.filter((row: SettingRow) => `${row.label} ${row.key} ${row.description}`.toLowerCase().includes(needle)),
    })).filter((entry: SettingGroup) => entry.rows.length > 0);
  }, [query]);
  const active = visible.find((entry) => entry.id === group) ?? visible[0];

  const valueOf = (row: SettingRow): SettingValue => {
    const descriptor = descriptors[row.key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue };
    return effectiveValue(state, descriptor);
  };

  const write = (row: SettingRow, value: SettingValue): void => {
    const descriptor = descriptors[row.key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue };
    // A secret never reaches the settings structure: the keychain holds it, and the sheet only
    // learns whether one exists.
    if (row.kind === 'secret') return;
    const verdict = validateSetting(row.key, value, { readOnly: props.probes?.storageReadOnly === true });
    setInvalid((current) => {
      const next = { ...current };
      if (verdict.ok) delete next[row.key];
      else next[row.key] = verdict.message;
      return next;
    });
    if (!verdict.ok) return;
    const next = setValue(state, descriptor, value);
    setState(next);
    saveSettings(globalThis.localStorage, project, next);
    // The window applies what was just stored. A row that only reached localStorage would be a
    // choice a person made that nothing drew.
    globalThis.dispatchEvent(new Event(SETTINGS_CHANGED));
  };

  const reset = (row: SettingRow): void => {
    const descriptor = descriptors[row.key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue };
    const next = resetValue(state, descriptor);
    setState(next);
    saveSettings(globalThis.localStorage, project, next);
    globalThis.dispatchEvent(new Event(SETTINGS_CHANGED));
    setInvalid((current) => {
      const copy = { ...current };
      delete copy[row.key];
      return copy;
    });
  };

  const control = (row: SettingRow): JSX.Element => {
    const value = valueOf(row);
    const label = { 'aria-label': row.label } as const;
    if (row.kind === 'secret') {
      return (
        <input
          type="password"
          className="settings-control"
          data-settings-control="secret"
          placeholder={props.probes?.hasModelKey === true ? 'stored in the keychain' : 'add a key in the keychain'}
          aria-label={row.label}
          onChange={() => undefined}
        />
      );
    }
    if (row.kind === 'boolean') {
      return (
        <input
          type="checkbox"
          className="settings-control"
          data-settings-control="boolean"
          checked={value === true}
          {...label}
          onChange={(event) => write(row, event.target.checked)}
        />
      );
    }
    if (row.kind === 'enum') {
      return (
        <select className="settings-control" data-settings-control="enum" value={String(value ?? '')} {...label} onChange={(event) => write(row, event.target.value)}>
          {optionsFor(row.key).map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      );
    }
    if (row.kind === 'number') {
      return (
        <input
          type="number"
          className="settings-control"
          data-settings-control="number"
          value={value === null ? '' : String(value)}
          {...label}
          onChange={(event) => write(row, event.target.value === '' ? null : Number(event.target.value))}
        />
      );
    }
    return (
      <input
        type="text"
        className="settings-control"
        data-settings-control="text"
        value={value === null ? '' : String(value)}
        {...label}
        onChange={(event) => write(row, event.target.value)}
      />
    );
  };

  const groupsWithProblems = Object.keys(invalid).length;

  return (
    <section className="settings-sheet" data-settings-sheet aria-label="Settings">
      <input className="settings-search" data-settings-search placeholder="Search settings" value={query} onChange={(event) => setQuery(event.target.value)} />
      <nav className="settings-groups">
        {visible.map((entry: SettingGroup) => (
          <button key={entry.id} type="button" className="settings-group" data-settings-group={entry.id} aria-pressed={entry.id === active?.id} onClick={() => setGroup(entry.id)}>
            {entry.title}
          </button>
        ))}
      </nav>
      <div className="settings-pane">
        <div className="settings-scopes" role="group" aria-label="Scope">
          {(['all', 'user', 'project'] as const).map((value) => (
            <button key={value} type="button" className="settings-scope-button" data-settings-scope={value} aria-pressed={scope === value} onClick={() => setScope(value)}>{value}</button>
          ))}
        </div>
        {active === undefined ? <p className="settings-empty">No setting matches</p> : (
          <>
            <h2 className="settings-title">{active.title}</h2>
            {active.rows.filter((row: SettingRow) => scope === 'all' || row.scope === scope).map((row: SettingRow) => (
              <div className={`settings-row${invalid[row.key] === undefined ? '' : ' is-invalid'}`} key={row.key} data-settings-row={row.key}>
                <label className="settings-label">{row.label}<span className="settings-scope">{row.scope}</span></label>
                <p className="settings-description">{row.description}</p>
                {control(row)}
                <div className="settings-row-actions">
                  <button
                    type="button"
                    className="settings-row-action"
                    data-settings-reset={row.key}
                    disabled={!isChanged(state, descriptors[row.key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue })}
                    onClick={() => reset(row)}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    className="settings-row-action"
                    data-settings-reveal={row.key}
                    onClick={() => setRevealed(revealed === row.key ? null : row.key)}
                  >
                    Reveal in config
                  </button>
                </div>
                {invalid[row.key] === undefined ? null : <p className="settings-row-error" data-settings-error={row.key} role="alert">{invalid[row.key]}</p>}
                {revealed === row.key ? <p className="settings-row-path" data-settings-path={row.key}>{configPathOf(descriptors[row.key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue }, project)}</p> : null}
              </div>
            ))}
          </>
        )}

        {active?.id === 'updates' ? (
          <>
            <h3 className="settings-subtitle" data-settings-update-heading>Check for updates</h3>
            <UpdatePanel probe={props.probes?.update} />
            <h3 className="settings-subtitle" data-settings-feedback-heading>Send feedback</h3>
            <FeedbackPanel probe={props.probes?.feedback} />
          </>
        ) : null}

        {active?.id === 'models' && props.probes?.checkModel !== undefined ? (
          <div className="settings-check" data-settings-model-check>
            <button
              type="button"
              className="settings-row-action"
              data-settings-check-model
              disabled={checking}
              onClick={() => {
                const run = props.probes?.checkModel;
                if (run === undefined) return;
                setChecking(true);
                void run()
                  .then((result) => setCheck({ code: result.code, sentence: result.sentence }))
                  .catch(() => setCheck({ code: 'MODEL_UNREACHABLE', sentence: 'The endpoint did not answer. Everything else in the window still works.' }))
                  .finally(() => setChecking(false));
              }}
            >
              {checking ? 'Checking…' : 'Check connection'}
            </button>
            {check === null ? null : (
              <p className="settings-check-line" data-settings-model-status={check.code ?? 'ok'} role="status">{check.sentence}</p>
            )}
          </div>
        ) : null}

        {active?.id === 'compute' ? (
          <p className="settings-check-line" data-settings-quota-state={Number(valueOf({ key: 'compute.quotaHours', scope: 'user', kind: 'number', label: 'Weekly GPU hours', description: '', defaultValue: 30 })) === 0 ? 'zero' : 'some'}>
            {Number(valueOf({ key: 'compute.quotaHours', scope: 'user', kind: 'number', label: 'Weekly GPU hours', description: '', defaultValue: 30 })) === 0
              ? 'No GPU hours remain this week, so a remote fit will refuse before it starts.'
              : `${Number(valueOf({ key: 'compute.quotaHours', scope: 'user', kind: 'number', label: 'Weekly GPU hours', description: '', defaultValue: 30 }))} GPU hours remain this week, as declared.`}
          </p>
        ) : null}

        {active?.id === 'storage' && props.probes?.storageReadOnly === true ? (
          <p className="settings-check-line" data-settings-storage-readonly role="status">The cache root is read-only. Caches will not be written until it changes.</p>
        ) : null}

        <p className="settings-note" data-settings-note>
          {groupsWithProblems === 0 ? 'Every changed value was saved to its own scope.' : `${groupsWithProblems} row${groupsWithProblems === 1 ? '' : 's'} need attention before ${groupsWithProblems === 1 ? 'it is' : 'they are'} saved.`}
        </p>
      </div>
    </section>
  );
}

/** The enumerated options a key allows. A key with no list is a free text field elsewhere. */
export function optionsFor(key: string): readonly string[] {
  switch (key) {
    case 'appearance.density':
      return ['comfortable', 'compact'];
    case 'appearance.theme':
      return ['system', 'dark', 'light'];
    case 'editor.diagnostics':
      return ['error', 'warning', 'off'];
    case 'storage.prune':
      return ['on-launch', 'never'];
    case 'simulation.headless':
      return ['cgl', 'egl', 'osmesa'];
    case 'robots.target':
      return ['mock', 'none'];
    case 'updates.channel':
      return ['manual', 'stable'];
    case 'agent.queue':
      return ['queue', 'interrupt'];
    case 'agent.approvals':
      return ['ask', 'automatic'];
    default:
      return [];
  }
}
