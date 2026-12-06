/**
 * The rail order a workspace preset asks for.
 *
 * A preset already records the pages its work moves through. This store turns that list into the
 * order the rail draws, with every station the preset did not name kept after it: a preset reorders
 * the product, it does not hide a page. The saved choice is read once at boot and again whenever a
 * preset is chosen, so reopening a project does not move the page a person left.
 */
import { create } from 'zustand';
import { STATION_IDS, type StationId } from '@renderer/design/shell';
import { presetById, type WorkspacePreset } from '../../../shared/workspace-presets.ts';
import { loadWorkspacePreset } from '../design/workspace-presets.ts';

/** The product's own order when no preset has been chosen: the four workbench pages first. */
const DEFAULT_ORDER: readonly StationId[] = ['data', 'train', 'evaluate', 'code', ...STATION_IDS];

function savedOrder(): readonly StationId[] {
  const state = loadWorkspacePreset();
  const preset = state === null ? null : presetById(state.presetId);
  const wanted = (preset?.stations ?? []).filter((id): id is StationId => (STATION_IDS as readonly string[]).includes(id));
  return [...new Set([...wanted, ...DEFAULT_ORDER])];
}

interface StationOrderState {
  readonly order: readonly StationId[];
  /** The chosen preset, for the parts it governs beyond page order. */
  readonly preset: WorkspacePreset | null;
  sync(): void;
}

function savedPreset(): WorkspacePreset | null {
  const state = loadWorkspacePreset();
  return state === null ? null : presetById(state.presetId);
}

export const useStationOrder = create<StationOrderState>()((set) => ({
  order: savedOrder(),
  preset: savedPreset(),
  sync: () => set({ order: savedOrder(), preset: savedPreset() }),
}));

/** Called after a preset is applied, so the rail moves with the settings rather than on reload. */
export function syncStationOrder(): void {
  useStationOrder.getState().sync();
}
