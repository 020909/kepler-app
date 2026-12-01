import type * as MonacoApi from 'monaco-editor';
import type { WorkspaceDiagnostic } from '../../../../shared/workspace.ts';

/** The discovery diagnostics for one file, as markers on the lines their evidence names. */
export function workspaceMarkers(
  diagnostics: readonly WorkspaceDiagnostic[],
  file: string,
  severity: { readonly Error: number; readonly Warning: number; readonly Info: number },
): MonacoApi.editor.IMarkerData[] {
  const markers: MonacoApi.editor.IMarkerData[] = [];
  for (const diagnostic of diagnostics) {
    const evidence = diagnostic.evidence[0];
    if (evidence === undefined || evidence.file !== file) continue;
    markers.push({
      severity:
        diagnostic.severity === 'error'
          ? severity.Error
          : diagnostic.severity === 'warning'
            ? severity.Warning
            : severity.Info,
      message: `${diagnostic.code}: ${diagnostic.message}`,
      startLineNumber: evidence.line,
      startColumn: 1,
      endLineNumber: evidence.line,
      endColumn: 240,
    });
  }
  return markers;
}
