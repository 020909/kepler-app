// @vitest-environment jsdom
/**
 * Workspace presets are data with a version, and the reader refuses what it cannot paint.
 *
 * The interesting assertions are the refusals: an unknown page must not become a station id, and a
 * newer version must not be half-read into the current window.
 */
import { describe, expect, it } from 'vitest';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import {
  WORKSPACE_KPIS,
  WORKSPACE_PRESETS,
  WORKSPACE_STATIONS,
  applyPreset,
  presetById,
  validateWorkspacePresetState,
} from '../src/shared/workspace-presets.ts';
import {
  ACCENT_PACKS,
  WORKSPACE_PRESET_KEY,
  accentVariables,
  applyAccent,
  applyWorkspacePreset,
  loadWorkspacePreset,
  restoreWorkspacePreset,
  saveWorkspacePreset,
} from '../src/renderer/src/design/workspace-presets.ts';

describe('the workspace catalogue', () => {
  it('has the four promised presets, one of each id', () => {
    expect(WORKSPACE_PRESETS.map((preset) => preset.id)).toEqual(['data-lab', 'eval-studio', 'training-cockpit', 'minimal-focus']);
    for (const preset of WORKSPACE_PRESETS) {
      expect(preset.title.length).toBeGreaterThan(0);
      expect(preset.sentence.length).toBeGreaterThan(0);
      expect(preset.stations.length).toBeGreaterThan(0);
      expect(presetById(preset.id)).toBe(preset);
      expect(['comfortable', 'compact']).toContain(preset.density);
      expect(['neutral', 'blue', 'green', 'amber']).toContain(preset.accent);
    }
    expect(presetById('no-such-preset')).toBeNull();
  });

  it('names only pages and numbers the product actually has', () => {
    expect([...WORKSPACE_STATIONS]).toEqual([...STATION_IDS]);
    for (const preset of WORKSPACE_PRESETS) {
      for (const station of preset.stations) expect(STATION_IDS).toContain(station);
      for (const kpi of preset.kpis) expect(WORKSPACE_KPIS).toContain(kpi);
      expect(new Set(preset.stations).size).toBe(preset.stations.length);
      expect(new Set(preset.kpis).size).toBe(preset.kpis.length);
    }
  });

  it('turns a preset into version-1 state and survives a JSON round trip', () => {
    for (const preset of WORKSPACE_PRESETS) {
      const state = applyPreset(null, preset);
      expect(state).toMatchObject({ version: 1, presetId: preset.id, density: preset.density, accent: preset.accent });
      expect(state.stations).toEqual(preset.stations);
      expect(state.kpis).toEqual(preset.kpis);
      const read = validateWorkspacePresetState(JSON.parse(JSON.stringify(state)) as unknown);
      expect(read).toEqual({ ok: true, state });
      expect(JSON.stringify(state)).toBe(JSON.stringify({ ...state, stations: [...state.stations], kpis: [...state.kpis] }));
    }
  });

  it('refuses an unknown preset, page, number, density, accent or version', () => {
    const good = applyPreset(null, WORKSPACE_PRESETS[0]!);
    const cases: [string, unknown, string][] = [
      ['not an object', 4, 'not an object'],
      ['newer version', { ...good, version: 2 }, 'version 2'],
      ['unknown preset', { ...good, presetId: 'astrology' }, 'names no preset'],
      ['unknown page', { ...good, stations: ['data', 'nowhere'] }, 'page this build does not have'],
      ['duplicate page', { ...good, stations: ['data', 'data'] }, 'same page twice'],
      ['no pages', { ...good, stations: [] }, 'names no pages'],
      ['unknown number', { ...good, kpis: ['vibes'] }, 'does not measure'],
      ['duplicate number', { ...good, kpis: ['loss', 'loss'] }, 'pins one twice'],
      ['bad density', { ...good, density: 'cozy' }, 'no density'],
      ['bad accent', { ...good, accent: 'magenta' }, 'no accent pack'],
    ];
    for (const [name, value, sentence] of cases) {
      const read = validateWorkspacePresetState(value);
      expect(read.ok, name).toBe(false);
      if (!read.ok) expect(read.refusal, name).toContain(sentence);
    }
  });

  it('paints the accent variables and remembers the chosen state', () => {
    globalThis.localStorage.clear();
    const preset = WORKSPACE_PRESETS[1]!;
    const state = applyWorkspacePreset(preset);
    expect(loadWorkspacePreset()).toEqual(state);
    expect(JSON.parse(globalThis.localStorage.getItem(WORKSPACE_PRESET_KEY) ?? '{}')).toMatchObject({ version: 1, presetId: 'eval-studio' });
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe(ACCENT_PACKS.blue.accent);
    const vars = accentVariables('amber');
    applyAccent(document.documentElement, 'amber');
    for (const [name, value] of Object.entries(vars)) expect(document.documentElement.style.getPropertyValue(name)).toBe(value);

    // A hand-written saved state round-trips through storage; a corrupt one is refused rather than applied.
    saveWorkspacePreset(state);
    expect(loadWorkspacePreset()).toEqual(state);
    globalThis.localStorage.setItem(WORKSPACE_PRESET_KEY, JSON.stringify({ ...state, stations: ['nowhere'] }));
    expect(loadWorkspacePreset()).toBeNull();
    globalThis.localStorage.setItem(WORKSPACE_PRESET_KEY, '{ not json');
    expect(loadWorkspacePreset()).toBeNull();

    // Restoring at boot paints the saved accent again without needing the palette.
    globalThis.localStorage.clear();
    saveWorkspacePreset(state);
    expect(restoreWorkspacePreset()).toEqual(state);
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe(ACCENT_PACKS.blue.accent);
  });

  it('keeps the version when replacing an existing state', () => {
    const first = applyPreset(null, WORKSPACE_PRESETS[0]!);
    const second = applyPreset(first, WORKSPACE_PRESETS[2]!);
    expect(second.version).toBe(1);
    expect(second.presetId).toBe('training-cockpit');
    expect(first.presetId).toBe('data-lab');
  });
});
