import type { Embodiment, Provenance } from './embodiment/types.ts';
import type { WorkspaceReport } from './workspace.ts';

/** What one discovery scan returns to the window. */
export interface WorkspaceScanView {
  /** The report: found items, unknowns, diagnostics and bounds. */
  readonly report: WorkspaceReport;
  /** Every URDF that parsed, so a surface can use the embodiment without re-reading it. */
  readonly embodiments: readonly Embodiment[];
}

/** The two files the executable-load worker can open. */
export type WorkspaceLoadFormat = 'mjcf' | 'xacro';

/** A request from the workspace panel: a person pressed Load with approval. */
export interface WorkspaceLoadRequestView {
  /** The project root the file must stay inside. */
  readonly root: string;
  /** The project-relative file. */
  readonly path: string;
  /** Which loader the approval covers. */
  readonly format: WorkspaceLoadFormat;
  /** Who pressed the button, in the panel's own words. */
  readonly approvedBy: string;
  /** When the button was pressed, ISO form. */
  readonly approvedAt: string;
  /** What the person was told they were approving. */
  readonly reason: string;
}

/** The panel's view of an executable load: a sentence, and provenance when it succeeded. */
export interface WorkspaceLoadView {
  /** Whether the worker loaded or expanded the file. */
  readonly ok: boolean;
  /** The sentence the panel prints. */
  readonly sentence: string;
  /** The worker's code, or null on success. */
  readonly code: string | null;
  /** The provenance a successful value carries, or null. */
  readonly provenance: Provenance | null;
}
