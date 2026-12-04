/**
 * The appearance settings, applied to the document and kept applied.
 *
 * A settings row that changes nothing is worse than no row at all, and until this hook existed the
 * appearance variables were computed in `design/settings-rules.ts` and read by nothing: the sheet
 * could store a choice and the window would keep drawing the defaults. This is the one place that
 * turns stored values into what the window paints, and it re-runs on the event the sheet dispatches
 * after every write rather than on a poll.
 *
 * It lives in the shell, not in a station, because the frame budget is one value for the whole
 * window: the status bar prints it and the 30 fps gate reads it from the same store.
 */
import { useEffect, useState } from 'react';
import { SETTINGS_GROUPS } from '../../../shared/settings.ts';
import { descriptorMap, effectiveValuesOf, loadSettings, saveSettings, setValue } from '../design/settings-store.ts';
import { applyAppearance } from '../design/settings-rules.ts';
import { frameBudgetOf, setFrameBudget } from '../design/frame-budget.ts';
import { useWorkbench } from './workbench.ts';

/** The event the settings sheet dispatches on every write, so a listener need not poll storage. */
export const SETTINGS_CHANGED = 'kepler:settings-changed';

const ROWS = SETTINGS_GROUPS.flatMap((group) => group.rows);

export function useAppearance(): void {
  const project = useWorkbench((state) => state.root);
  useEffect(() => {
    const apply = (): void => {
      const values = effectiveValuesOf(loadSettings(globalThis.localStorage, project), ROWS);
      applyAppearance(document.documentElement, values);
      setFrameBudget(frameBudgetOf(values));
    };
    apply();
    // `storage` is the other window's write — a second Kepler, or the same profile reopened.
    window.addEventListener(SETTINGS_CHANGED, apply);
    window.addEventListener('storage', apply);
    return () => {
      window.removeEventListener(SETTINGS_CHANGED, apply);
      window.removeEventListener('storage', apply);
    };
  }, [project]);
}

/** One setting's value, kept current as the settings sheet writes (Home's greeting reads the name). */
export function useSettingValue(key: string): string {
  const project = useWorkbench((state) => state.root);
  const read = (): string => {
    const values = effectiveValuesOf(loadSettings(globalThis.localStorage, project), ROWS);
    const value = values[key];
    return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  };
  const [value, setValue] = useState(read);
  useEffect(() => {
    const update = (): void => setValue(read());
    update();
    window.addEventListener(SETTINGS_CHANGED, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(SETTINGS_CHANGED, update);
      window.removeEventListener('storage', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, key]);
  return value;
}

/** Write one user setting from outside the settings sheet (the first launch asks for the name). */
export function writeSettingValue(key: string, value: string, project: string | null = null): void {
  const row = ROWS.find((one) => one.key === key);
  if (row === undefined) return;
  const descriptor = descriptorMap(ROWS)[key] ?? { key: row.key, scope: row.scope, defaultValue: row.defaultValue };
  const state = loadSettings(globalThis.localStorage, project);
  saveSettings(globalThis.localStorage, project, setValue(state, descriptor, value));
  globalThis.dispatchEvent(new Event(SETTINGS_CHANGED));
}
