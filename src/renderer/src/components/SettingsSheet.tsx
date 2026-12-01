import { useMemo, useState, type JSX } from 'react';
import { SETTINGS_GROUPS, type SettingGroup, type SettingRow } from '../../../shared/settings.ts';
import './settings-sheet.css';

/**
 * The settings sheet, built from the inventory rather than a component's local state.
 *
 * Search filters the rows and keeps the group they belong to; the left list is the eleven groups;
 * each right-hand row says its scope and its current value. Saving is not wired here yet, so the
 * controls are the declared defaults and the sheet says so rather than pretending to persist.
 */
export function SettingsSheet(): JSX.Element {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(SETTINGS_GROUPS[0]?.id ?? 'appearance');
  const [scope, setScope] = useState<'all' | 'user' | 'project'>('all');
  const visible: readonly SettingGroup[] = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return SETTINGS_GROUPS;
    return SETTINGS_GROUPS.map((entry: SettingGroup) => ({ ...entry, rows: entry.rows.filter((row: SettingRow) => `${row.label} ${row.key} ${row.description}`.toLowerCase().includes(needle)) })).filter((entry: SettingGroup) => entry.rows.length > 0);
  }, [query]);
  const active = visible.find((entry) => entry.id === group) ?? visible[0];

  const control = (row: SettingRow): JSX.Element => {
    if (row.kind === 'boolean') return <input type="checkbox" defaultChecked={row.defaultValue === true} aria-label={row.label} />;
    if (row.kind === 'number') return <input type="number" defaultValue={typeof row.defaultValue === 'number' ? row.defaultValue : 0} aria-label={row.label} />;
    if (row.kind === 'secret') return <input type="password" placeholder="stored in the keychain" aria-label={row.label} />;
    if (row.kind === 'enum') return <input type="text" defaultValue={String(row.defaultValue ?? '')} aria-label={row.label} />;
    return <input type="text" defaultValue={String(row.defaultValue ?? '')} aria-label={row.label} />;
  };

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
              <div className="settings-row" key={row.key} data-settings-row={row.key}>
                <label className="settings-label">{row.label}<span className="settings-scope">{row.scope}</span></label>
                <p className="settings-description">{row.description}</p>
                {control(row)}
              </div>
            ))}
          </>
        )}
        <p className="settings-note" data-settings-note>Saving is not wired yet; these are the declared defaults.</p>
      </div>
    </section>
  );
}