/**
 * The workbench's contract with the main process.
 *
 * A tab is a path and a buffer; a save is a path and text; a rename is a symbol and a new
 * name. Nothing here carries a decision about what the project is, because the main process
 * reads the folder and the renderer only names what a person asked for.
 */

export interface ProjectFile {
  /** Absolute path. */
  readonly path: string;
  readonly name: string;
  readonly kind: 'dir' | 'file';
  /** 0 for an entry directly under the root. */
  readonly depth: number;
}

export interface ProjectTree {
  readonly root: string;
  /** Pre-order, directories before files, each level alphabetical. */
  readonly files: readonly ProjectFile[];
  /** True when the walk stopped at its own limit rather than at the end of the folder. */
  readonly truncated: boolean;
  /** Folder names the walk did not enter, so the tree can say what it left out. */
  readonly skipped: readonly string[];
}

export interface ProjectText {
  readonly path: string;
  readonly text: string;
  readonly bytes: number;
}

export interface ProjectReadRequest {
  readonly root: string;
  readonly file: string;
}

export interface ProjectWriteRequest extends ProjectReadRequest {
  readonly text: string;
}

export interface SymbolReference {
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly kind: 'config' | 'definition';
}

export interface SymbolReferenceReport {
  readonly symbol: string;
  readonly definition: { readonly file: string; readonly line: number } | null;
  readonly references: readonly SymbolReference[];
}

export interface SymbolReferenceRequest {
  readonly root: string;
  readonly symbol: string;
  /** The file the resolving target named, so the definition is the one the config meant. */
  readonly definition?: string | null;
}

export interface SymbolRenameRequest extends SymbolReferenceRequest {
  readonly to: string;
}

export interface SymbolRenameReport {
  readonly from: string;
  readonly to: string;
  readonly files: readonly { readonly file: string; readonly lines: readonly number[] }[];
  /** Files that name the symbol and were left alone, with the reason. */
  readonly skipped: readonly { readonly file: string; readonly reason: string }[];
}
