import { create } from 'zustand';
import type { WorkspaceDiagnostic } from '../../../shared/workspace.ts';
import type { Embodiment } from '../../../shared/embodiment/types.ts';

/**
 * The diagnostics one discovery scan produced, for the editor's markers.
 *
 * The panel owns the scan and writes the report's diagnostics here; the editor reads the ones for
 * its own tab. It is deliberately separate from the workbench buffer state: a diagnostic is a fact
 * about the file on disk, not an unsaved edit.
 */
interface WorkspaceDiagnosticsState {
  readonly diagnostics: readonly WorkspaceDiagnostic[];
  readonly embodiments: readonly Embodiment[];
  setDiagnostics(diagnostics: readonly WorkspaceDiagnostic[]): void;
  setEmbodiments(embodiments: readonly Embodiment[]): void;
}

export const useWorkspaceDiagnostics = create<WorkspaceDiagnosticsState>()((set) => ({
  diagnostics: [],
  embodiments: [],
  setDiagnostics: (diagnostics) => set({ diagnostics }),
  setEmbodiments: (embodiments) => set({ embodiments }),
}));
