/**
 * Turning a workspace preset into what the window paints, and remembering the choice.
 *
 * The catalogue and its validation live in `shared/workspace-presets.ts`; this file is the only place
 * that writes a preset into the document. It writes through the same settings store the Appearance
 * sheet uses for density, and it sets the accent tokens the emitted stylesheet reads, so a preset is
 * a named combination of controls a person could have moved one at a time.
 *
 * Restoring at boot applies appearance only. A page the preset lists first is where that kind of work
 * starts, but reopening a project must not move a person off the station they left, so the station is
 * changed when the preset is chosen and not when it is read back.
 */
import {
  applyPreset,
  presetById,
  validateWorkspacePresetState,
  type WorkspaceAccent,
  type WorkspacePreset,
  type WorkspacePresetState,
} from '../../../shared/workspace-presets.ts';
import { writeSettingValue } from '../state/appearance.ts';

/** Where the chosen workspace is remembered. One key, one versioned object. */
export const WORKSPACE_PRESET_KEY = 'kepler:workspace-preset';

interface AccentPack {
  readonly accent: string;
  readonly hover: string;
  readonly pressed: string;
  readonly soft: string;
  readonly onAccent: string;
}

/** The four accent packs. Neutral is the emitted default; the others are named colour families. */
export const ACCENT_PACKS: Readonly<Record<WorkspaceAccent, AccentPack>> = {
  /* Neutral follows the theme's own ink, so it cannot disappear on a dark canvas. */
  neutral: {
    accent: 'var(--ink)',
    hover: 'var(--ink)',
    pressed: 'var(--ink)',
    soft: 'color-mix(in srgb, var(--ink) 10%, transparent)',
    onAccent: 'var(--canvas)',
  },
  blue: { accent: '#2563EB', hover: '#1D4ED8', pressed: '#1E40AF', soft: 'rgba(37, 99, 235, 0.12)', onAccent: '#FFFFFF' },
  green: { accent: '#15803D', hover: '#166534', pressed: '#14532D', soft: 'rgba(21, 128, 61, 0.12)', onAccent: '#FFFFFF' },
  amber: { accent: '#B45309', hover: '#92400E', pressed: '#78350F', soft: 'rgba(180, 83, 9, 0.12)', onAccent: '#FFFFFF' },
};

/** The CSS variables an accent pack sets, as data so a test can hold all four. */
export function accentVariables(accent: WorkspaceAccent): Readonly<Record<string, string>> {
  const pack = ACCENT_PACKS[accent];
  return {
    '--accent': pack.accent,
    '--accent-hover': pack.hover,
    '--accent-pressed': pack.pressed,
    '--accent-soft': pack.soft,
    '--on-accent': pack.onAccent,
  };
}

/** Paint one accent onto the document. Inline variables win over both emitted themes. */
export function applyAccent(target: HTMLElement, accent: WorkspaceAccent): void {
  for (const [name, value] of Object.entries(accentVariables(accent))) target.style.setProperty(name, value);
}

/** The saved state, or null when there is none or it cannot be applied by this build. */
export function loadWorkspacePreset(storage: Storage | undefined = globalThis.localStorage): WorkspacePresetState | null {
  if (storage === undefined) return null;
  let text: string | null = null;
  try {
    text = storage.getItem(WORKSPACE_PRESET_KEY);
  } catch {
    return null;
  }
  if (text === null || text.trim() === '') return null;
  try {
    const parsed = validateWorkspacePresetState(JSON.parse(text) as unknown);
    return parsed.ok ? parsed.state : null;
  } catch {
    return null;
  }
}

/** Write one preset state; a refused store leaves the window painted for this session only. */
export function saveWorkspacePreset(state: WorkspacePresetState, storage: Storage | undefined = globalThis.localStorage): void {
  if (storage === undefined) return;
  try {
    storage.setItem(WORKSPACE_PRESET_KEY, JSON.stringify(state));
  } catch {
    // A refused store keeps the choice for this window only.
  }
}

/**
 * Apply a preset's appearance and remember it.
 *
 * The page order is the caller's move: this module has no store and cannot navigate. It returns the
 * persisted state so the caller knows exactly what was written, and `null` when the preset itself is
 * not one of the catalogue's own (which callers cannot construct through the palette).
 */
export function applyWorkspacePreset(preset: WorkspacePreset, target: HTMLElement = document.documentElement): WorkspacePresetState {
  const state = applyPreset(loadWorkspacePreset(), preset);
  saveWorkspacePreset(state);
  writeSettingValue('appearance.density', preset.density);
  applyAccent(target, preset.accent);
  return state;
}

/** Restore the saved appearance without moving the page a person left. */
export function restoreWorkspacePreset(target: HTMLElement = document.documentElement): WorkspacePresetState | null {
  const state = loadWorkspacePreset();
  if (state === null) return null;
  const preset = presetById(state.presetId);
  if (preset === null) return null;
  writeSettingValue('appearance.density', preset.density);
  applyAccent(target, preset.accent);
  return state;
}
