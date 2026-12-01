import { create } from 'zustand';
import type { WorkspaceDiagnostic } from '../../../shared/workspace.ts';

/**
 * The diagnostics one discovery scan produced, for the editor's markers.
 *
 * The panel owns the scan and writes the report's diagnostics here; the editor reads the ones for
 * its own tab. It is deliberately separate from the workbench buffer state: a diagnostic is a fact
 * about the file on disk, not an unsaved edit.
 */
interface WorkspaceDiagnosticsState {
  readonly diagnostics: readonly WorkspaceDiagnostic[];
  setDiagnostics(diagnostics: readonly WorkspaceDiagnostic[]): void;
}

export const useWorkspaceDiagnostics = create<WorkspaceDiagnosticsState>()((set) => ({
  diagnostics: [],
  setDiagnostics: (diagnostics) => set({ diagnostics }),
}));
