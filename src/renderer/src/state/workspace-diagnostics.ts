import { create } from 'zustand';
import type { WorkspaceDiagnostic } from '../../../shared/workspace.ts';
import type { Embodiment } from '../../../shared/embodiment/types.ts';
import type { RuntimeTrace } from '../../../shared/invariants/runtime.ts';
import type { InvariantFinding } from '../../../shared/invariants/types.ts';

/** One diagnostic run's trace and the findings its invariants returned. */
export interface WorkspaceRun {
  readonly trace: RuntimeTrace;
  readonly findings: readonly InvariantFinding[];
}

/**
 * The diagnostics one discovery scan produced, for the editor's markers.
 *
 * The panel owns the scan and writes the report's diagnostics here; the editor reads the ones for
 * its own tab. It is deliberately separate from the workbench buffer state: a diagnostic is a fact
 * about the file on disk, not an unsaved edit.
 *
 * `run` is the same idea for a simulation: whatever last stepped a model writes its trace and the
 * findings it produced, and the run panel reads them. It is one slot because "which run am I
 * reading" has one answer — the last one — and a surface that kept several would have to invent a
 * way to choose between them.
 */
interface WorkspaceDiagnosticsState {
  readonly diagnostics: readonly WorkspaceDiagnostic[];
  readonly embodiments: readonly Embodiment[];
  readonly run: WorkspaceRun | null;
  setDiagnostics(diagnostics: readonly WorkspaceDiagnostic[]): void;
  setEmbodiments(embodiments: readonly Embodiment[]): void;
  setRun(run: WorkspaceRun | null): void;
}

export const useWorkspaceDiagnostics = create<WorkspaceDiagnosticsState>()((set) => ({
  diagnostics: [],
  embodiments: [],
  run: null,
  setDiagnostics: (diagnostics) => set({ diagnostics }),
  setEmbodiments: (embodiments) => set({ embodiments }),
  setRun: (run) => set({ run }),
}));

/** The empty finding list, hoisted so a render cannot build a new array and restart a memo. */
export const NO_FINDINGS: readonly InvariantFinding[] = [];
