// @vitest-environment jsdom
/**
 * Settings that change something.
 *
 * Every assertion here is about a value moving: a row resets only itself, a scope keeps its own
 * copy, an invalid value is refused with the sentence a person can act on, and nothing secret
 * reaches the settings structure. A row that renders and does nothing fails all of it.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsSheet } from '../src/renderer/src/components/SettingsSheet.tsx';
import { SETTINGS_GROUPS } from '../src/shared/settings.ts';
import { rebind, RESERVED_KEYS, SHORTCUTS } from '../src/renderer/src/design/shortcuts.ts';
import { applyAppearance, appearanceVariables, editorOptionsOf, egressOf, themeOf, validateSetting } from '../src/renderer/src/design/settings-rules.ts';
import { effectiveValue, loadSettings, resetValue, setValue, storedKeys, type SettingDescriptor } from '../src/renderer/src/design/settings-store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROWS = SETTINGS_GROUPS.flatMap((group) => group.rows);
const descriptor = (key: string): SettingDescriptor => {
  const row = ROWS.find((candidate) => candidate.key === key);
  if (row === undefined) throw new Error(`no row ${key}`);
  return { key: row.key, scope: row.scope, defaultValue: row.defaultValue, kind: row.kind };
};

describe('the settings model', () => {
  it('resolves a project value over a user value over the default', () => {
    const row = descriptor('editor.tabSize');
    const state = { user: { 'editor.tabSize': 4 }, project: {} };
    expect(effectiveValue(state, row)).toBe(4);
    // A user-scoped row ignores a project value entirely; a project row takes the project's.
    expect(effectiveValue({ user: { 'editor.tabSize': 4 }, project: { 'editor.tabSize': 8 } }, row)).toBe(4);
    expect(effectiveValue({ user: { 'editor.diagnostics': 'warning' }, project: { 'editor.diagnostics': 'off' } }, descriptor('editor.diagnostics'))).toBe('off');
    expect(effectiveValue({ user: {}, project: {} }, row)).toBe(2);
  });

  it('treats false and zero as values a person chose, not as absence', () => {
    const row = descriptor('appearance.motion');
    expect(effectiveValue({ user: { 'appearance.motion': false }, project: {} }, row)).toBe(false);
    expect(effectiveValue({ user: {}, project: {} }, { ...row, defaultValue: true })).toBe(true);
    const zero = descriptor('models.budgetUsd');
    expect(effectiveValue({ user: { 'models.budgetUsd': 0 }, project: {} }, zero)).toBe(0);
  });

  it('resets one row without touching its neighbours', () => {
    let state = setValue({ user: {}, project: {} }, descriptor('editor.tabSize'), 6);
    state = setValue(state, descriptor('editor.wordWrap'), true);
    const after = resetValue(state, descriptor('editor.tabSize'));
    expect(effectiveValue(after, descriptor('editor.tabSize'))).toBe(2);
    expect(effectiveValue(after, descriptor('editor.wordWrap'))).toBe(true);
  });

  it('refuses every shape it cannot accept, with the sentence that says why', () => {
    const cases: [string, string | number | boolean, string][] = [
      ['models.endpoint', 'glm.example', 'The endpoint must start with http:// or https://'],
      ['models.timeoutMs', 0, 'A timeout is between 1 and 600 seconds.'],
      ['models.budgetUsd', -1, 'A budget cannot be negative.'],
      ['storage.root', 'relative/path', 'A cache root is an absolute path'],
      ['storage.capGb', 0, 'A cache cap is at least 1 GB.'],
      ['simulation.python', 'python3', 'Point this at the interpreter itself'],
      ['simulation.stepRate', 5000, 'A step rate is between 30 and 2000'],
      ['compute.quotaHours', -2, 'Weekly hours are a number, 0 or more.'],
      ['robots.envelope', 'envelope.yaml', 'A safety envelope is a JSON file.'],
      ['robots.watchdogMs', 900, 'A watchdog is between 10 and 500 milliseconds.'],
      ['robots.target', 'hardware', 'This beta can only point at the mock target.'],
      ['updates.channel', 'nightly', 'A beta updates manually or from the signed stable channel.'],
    ];
    for (const [key, value, message] of cases) {
      const verdict = validateSetting(key, value);
      expect(verdict.ok, key).toBe(false);
      expect(verdict.message, key).toContain(message);
    }
  });

  it('refuses a read-only cache root with its own sentence', () => {
    const verdict = validateSetting('storage.root', '/Volumes/readonly', { readOnly: true });
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toContain('read-only');
  });

  it('reads the editor options the sheet stores', () => {
    const options = editorOptionsOf({ 'editor.tabSize': 4, 'editor.wordWrap': true, 'editor.minimap': false });
    expect(options).toEqual({ tabSize: 4, wordWrap: 'on', minimap: { enabled: false }, fontLigatures: false });
    expect(editorOptionsOf({ 'editor.tabSize': 99 }).tabSize).toBe(2);
  });

  it('turns appearance into the two variables the stylesheet reads', () => {
    expect(appearanceVariables({ 'appearance.density': 'compact', 'appearance.fontSize': 16, 'appearance.motion': true })).toEqual({
      '--row-height': '30px',
      '--type-body': '16px',
      '--appearance-motion': 'reduced',
    });
    expect(appearanceVariables({})['--row-height']).toBe('32px');
  });

  it('pins the theme the sheet stores, and hands the choice back to the system for "system"', () => {
    // The row exists so a person can pick; this is the half that proves picking moves the document.
    // A theme row that stores a value and paints nothing is the failure this whole module exists for.
    const target = document.createElement('html');
    applyAppearance(target, { 'appearance.theme': 'light' });
    expect(target.getAttribute('data-theme')).toBe('light');
    applyAppearance(target, { 'appearance.theme': 'dark' });
    expect(target.getAttribute('data-theme')).toBe('dark');
    applyAppearance(target, { 'appearance.theme': 'system' });
    expect(target.hasAttribute('data-theme')).toBe(false);
    // A value the row does not allow falls back to following the system rather than to a theme.
    applyAppearance(target, { 'appearance.theme': 'sepia' });
    expect(target.hasAttribute('data-theme')).toBe(false);
    expect(themeOf({})).toBe('system');
  });

  it('lets two toggles decide whether a request may leave the machine', () => {
    const base = { allowCloud: true, projectAllows: true, redact: true, payloadHasSecret: true };
    expect(egressOf(base).allowed).toBe(true);
    expect(egressOf({ ...base, allowCloud: false }).sentence).toContain('Cloud calls are off');
    expect(egressOf({ ...base, projectAllows: false }).sentence).toContain('This project does not allow cloud calls');
    expect(egressOf({ ...base, redact: false }).sentence).toContain('redaction is off');
  });

  it('reserves Escape for the halt and refuses a rebind onto it', () => {
    expect(RESERVED_KEYS).toEqual(['escape']);
    const reserved = rebind(SHORTCUTS, 'Escape', 'palette');
    expect(reserved.ok).toBe(false);
    if (!reserved.ok) expect(reserved.refusal).toContain('reserved');
    // The palette moved to ⌘⇧P with the A3 redesign, as Cursor binds it.
    const taken = rebind(SHORTCUTS, 'cmd+shift+p', 'dock');
    expect(taken.ok).toBe(false);
    if (!taken.ok) expect(taken.refusal).toContain('already means');
    const fine = rebind(SHORTCUTS, 'cmd+alt+p', 'palette', 'Palette (second)');
    expect(fine.ok).toBe(true);
  });
});

describe('the settings sheet', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.localStorage.clear();
    useWorkbench.setState({ root: '/lab/kepler-arm' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.localStorage.clear();
    useWorkbench.setState({ root: null });
  });

  const type = async (selector: string, value: string): Promise<void> => {
    const field = container.querySelector(selector) as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  const press = async (selector: string): Promise<void> => {
    await act(async () => (container.querySelector(selector) as HTMLButtonElement).click());
  };

  const openGroup = async (id: string): Promise<void> => press(`[data-settings-group="${id}"]`);

  it('resets one row and reveals the path it is stored at', async () => {
    await act(async () => root.render(<SettingsSheet />));
    await openGroup('editor');
    await type('[data-settings-row="editor.tabSize"] input', '6');
    expect((container.querySelector('[data-settings-row="editor.tabSize"] input') as HTMLInputElement).value).toBe('6');

    await press('[data-settings-reset="editor.tabSize"]');
    expect((container.querySelector('[data-settings-row="editor.tabSize"] input') as HTMLInputElement).value).toBe('2');

    await press('[data-settings-reveal="editor.tabSize"]');
    expect(container.querySelector('[data-settings-path="editor.tabSize"]')?.textContent).toContain('user · editor.tabSize');
    // Revealing one row does not reveal another.
    expect(container.querySelector('[data-settings-path="editor.wordWrap"]')).toBeNull();
  });

  it('saves appearance across a remount and applies it to the CSS variables', async () => {
    await act(async () => root.render(<SettingsSheet />));
    await openGroup('appearance');
    await press('[data-settings-row="appearance.motion"] input');
    await act(async () => root.render(<div />));
    await act(async () => root.render(<SettingsSheet />));
    await openGroup('appearance');
    expect((container.querySelector('[data-settings-row="appearance.motion"] input') as HTMLInputElement).checked).toBe(true);
    const stored = loadSettings(globalThis.localStorage, '/lab/kepler-arm');
    expect(appearanceVariables({ ...stored.user })['--appearance-motion']).toBe('reduced');
  });

  it('refuses an invalid endpoint and says so under the row', async () => {
    await act(async () => root.render(<SettingsSheet />));
    await openGroup('models');
    await type('[data-settings-row="models.endpoint"] input', 'not a url');
    expect(container.querySelector('[data-settings-error="models.endpoint"]')?.textContent).toContain('The endpoint must start with http');
    expect(container.querySelector('[data-settings-note]')?.textContent).toContain('need attention');
    await type('[data-settings-row="models.endpoint"] input', 'https://glm.example/v1');
    expect(container.querySelector('[data-settings-error="models.endpoint"]')).toBeNull();
    expect(loadSettings(globalThis.localStorage, '/lab/kepler-arm').user['models.endpoint']).toBe('https://glm.example/v1');
  });

  it('renders a 401 as a sentence and leaves the rest of the sheet usable', async () => {
    const probes = { checkModel: async () => ({ ok: false, code: 'MODELS_UNAUTHORIZED', sentence: 'The endpoint refused the key (401). Add a key in the keychain and check again.' }) };
    await act(async () => root.render(<SettingsSheet probes={probes} />));
    await openGroup('models');
    await press('[data-settings-check-model]');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.querySelector('[data-settings-model-status="MODELS_UNAUTHORIZED"]')?.textContent).toContain('401');
    // The sheet is still a sheet: another group opens.
    await openGroup('editor');
    expect(container.querySelector('[data-settings-row="editor.tabSize"]')).not.toBeNull();
  });

  it('shows a zero quota before a run and a read-only root beside the cache', async () => {
    await act(async () => root.render(<SettingsSheet probes={{ storageReadOnly: true }} />));
    await openGroup('compute');
    await type('[data-settings-row="compute.quotaHours"] input', '0');
    expect(container.querySelector('[data-settings-quota-state="zero"]')?.textContent).toContain('No GPU hours remain');
    await openGroup('storage');
    expect(container.querySelector('[data-settings-storage-readonly]')?.textContent).toContain('read-only');
  });

  it('never writes a typed secret into the settings structure', async () => {
    await act(async () => root.render(<SettingsSheet />));
    await openGroup('models');
    await type('[data-settings-row="models.key"] input', 'sk-live-this-is-not-a-real-key-000000');
    const stored = loadSettings(globalThis.localStorage, '/lab/kepler-arm');
    expect(storedKeys(stored)).not.toContain('models.key');
    expect(JSON.stringify(stored)).not.toContain('sk-live');
  });
});
