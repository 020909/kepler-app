import type * as MonacoApi from 'monaco-editor';
import type { LaunchReading } from '../../../../main/launch-file/index.ts';

/**
 * A launch file is the one thing the editor reads through the main process rather than the
 * workbench's own tabs: `<include>` resolves through `package.xml` files on disk, so the answer
 * comes from the reader that also walks the launch tree, not from the text on screen.
 */
const LAUNCH_SUFFIXES = ['.launch', '.launch.xml'];

export function isLaunchFile(file: string): boolean {
  return LAUNCH_SUFFIXES.some((suffix) => file.endsWith(suffix));
}

/** The reader's diagnostics, as markers on the lines they were written on. */
export function launchMarkers(
  reading: LaunchReading,
  severity: { Error: number; Warning: number },
): MonacoApi.editor.IMarkerData[] {
  return reading.diagnostics.map((diagnostic) => ({
    severity: diagnostic.severity === 'warning' ? severity.Warning : severity.Error,
    message: diagnostic.message,
    startLineNumber: diagnostic.line,
    startColumn: 1,
    endLineNumber: diagnostic.line,
    endColumn: 240,
  }));
}
