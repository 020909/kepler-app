import { useEffect, useMemo, useState, type JSX } from 'react';
import { SETTINGS_GROUPS, type SettingRow } from '../../../shared/settings.ts';
import { useWorkbench } from '@renderer/state/workbench';
import {
  descriptorMap,
  effectiveValue,
  loadSettings,
  saveSettings,
  setValue,
  type SettingValue,
  type SettingsState,
} from '@renderer/design/settings-store';
import { validateSetting } from '@renderer/design/settings-rules';
import { SETTINGS_CHANGED } from '@renderer/state/appearance.ts';
import { optionsFor } from './SettingsSheet.tsx';
import { Input } from './ui/input';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from './ui/select';
import { SettingsRow, SettingsSection } from './ui/settings-layout';
import { Switch } from './ui/switch';

/**
 * One group of the settings registry, drawn the way T3 Code draws a settings section: a title over
 * grouped rows, each row its label and one line on the left and its control on the right — a switch
 * for a yes or no, a select for a list, a field for a number or text. It writes through the same
 * store, validation and change event as the full settings sheet, so a choice here is applied at once.
 */
export function RegistrySection({ groupId, id, exclude = [], title }: { readonly groupId: string; readonly id: string; readonly exclude?: readonly string[]; readonly title?: string }): JSX.Element | null {
  const project = useWorkbench((state) => state.root);
  const [state, setState] = useState<SettingsState>(() => loadSettings(globalThis.localStorage, project));
  const [invalid, setInvalid] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => setState(loadSettings(globalThis.localStorage, project)), [project]);

  const group = SETTINGS_GROUPS.find((entry) => entry.id === groupId);
  const descriptors = useMemo(
    () => descriptorMap((group?.rows ?? []).map((row) => ({ key: row.key, scope: row.scope, defaultValue: row.defaultValue, kind: row.kind }))),
    [group],
  );
  if (group === undefined) return null;

  const valueOf = (row: SettingRow): SettingValue =>
    effectiveValue(state, descriptors[row.key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue });

  const write = (row: SettingRow, value: SettingValue): void => {
    const verdict = validateSetting(row.key, value, { readOnly: false });
    setInvalid((current) => {
      const next = { ...current };
      if (verdict.ok) delete next[row.key];
      else next[row.key] = verdict.message;
      return next;
    });
    if (!verdict.ok) return;
    const descriptor = descriptors[row.key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue };
    const next = setValue(state, descriptor, value);
    setState(next);
    saveSettings(globalThis.localStorage, project, next);
    globalThis.dispatchEvent(new Event(SETTINGS_CHANGED));
  };

  const control = (row: SettingRow): JSX.Element | null => {
    const value = valueOf(row);
    if (row.kind === 'boolean') {
      return <Switch aria-label={row.label} checked={value === true} onCheckedChange={(next: boolean) => write(row, next)} />;
    }
    if (row.kind === 'enum') {
      const options = optionsFor(row.key);
      return (
        <Select value={String(value ?? '')} onValueChange={(next) => { if (typeof next === 'string') write(row, next); }}>
          <SelectTrigger size="sm" aria-label={row.label} className="min-w-36">
            <SelectValue>{capitalise(String(value ?? ''))}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            {options.map((option) => (
              <SelectItem key={option} value={option}>
                {capitalise(option)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      );
    }
    if (row.kind === 'number' || row.kind === 'text' || row.kind === 'path') {
      return (
        <Input
          aria-label={row.label}
          className="w-36"
          type={row.kind === 'number' ? 'number' : 'text'}
          defaultValue={value === null ? '' : String(value)}
          onBlur={(event) => write(row, row.kind === 'number' ? Number(event.currentTarget.value) : event.currentTarget.value)}
        />
      );
    }
    return null;
  };

  return (
    <SettingsSection id={id} title={title ?? group.title}>
      {group.rows
        .filter((row) => row.kind !== 'secret' && !exclude.includes(row.key))
        .map((row) => (
          <SettingsRow
            key={row.key}
            data-setting={row.key}
            title={row.label}
            description={invalid[row.key] ?? capitalise(row.description)}
            control={control(row)}
          />
        ))}
    </SettingsSection>
  );
}

function capitalise(text: string): string {
  return text.length === 0 ? text : `${text[0]!.toUpperCase()}${text.slice(1)}`;
}
