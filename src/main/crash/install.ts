/**
 * Install the crash handlers: main, renderer and worker all leave a local, redacted report.
 *
 * Nothing is sent. Each handler writes one file under the profile's `crashes/`, named by the
 * report hash, so a repeated crash does not overwrite the first one. The options are injected so a
 * test can emit the events without Electron.
 *
 * A renderer death is the one of the three the application can recover from, so it is reported in
 * two places rather than one: the report in `crashes/`, and a marker beside it that says a renderer
 * was lost and where the report is. `onRendererGone` is what the boot does with that fact — reload
 * the window that lost its drawing process — and the marker is what the next launch reads when the
 * reload did not work or the person quit first.
 */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildCrashReport, crashFileName, type CrashKind, type CrashReport } from './report.ts';

export interface CrashEmitter {
  on(event: string, listener: (...args: never[]) => void): unknown;
}

export interface RendererGoneDetails {
  /** What Electron said took the renderer: `killed`, `crashed`, `oom`, `launch-failed`. */
  readonly reason: string;
  /** The report written for this death, as an absolute path. */
  readonly report: string;
  /** The web contents that lost its renderer, so the caller can reload that window and no other. */
  readonly contents: unknown;
}

export interface CrashHandlerOptions {
  readonly process: CrashEmitter;
  readonly app: CrashEmitter;
  readonly dir: string;
  readonly version: string;
  readonly commit: string;
  readonly logTail?: () => readonly string[];
  /** Called after a fatal main crash is written, so the handler cannot leave a broken process alive. */
  readonly exit?: () => void;
  /**
   * Where a fatal main crash leaves its marker, which the next launch reads to decide on safe mode.
   * Omitted by a caller that only wants the report; the surface that boots with safe mode passes it.
   */
  readonly fatalMarker?: string;
  /**
   * Where a renderer death leaves its marker, which the next launch reads to say what happened.
   * Omitted by a caller that only wants the report.
   */
  readonly rendererMarker?: string;
  /** What the boot does about a renderer death it can recover from, once the report is on disk. */
  readonly onRendererGone?: (details: RendererGoneDetails) => void;
}

interface Written {
  readonly report: CrashReport;
  readonly file: string;
}

export function installCrashHandlers(options: CrashHandlerOptions): void {
  const write = (kind: CrashKind, message: string, stack: string | null): Written | null => {
    try {
      mkdirSync(options.dir, { recursive: true });
      const report = buildCrashReport({ kind, message, stack, version: options.version, commit: options.commit, logTail: options.logTail?.() ?? [] });
      const file = path.join(options.dir, crashFileName(report.id));
      writeFileSync(file, report.text, { mode: 0o600 });
      chmodSync(file, 0o600);
      return { report, file };
    } catch {
      // A crash handler that throws replaces the crash with its own; the console is the fallback.
      return null;
    }
  };

  const mark = (where: string, written: Written, extra: Readonly<Record<string, string>> = {}): void => {
    try {
      writeFileSync(
        where,
        JSON.stringify({ id: written.report.id, at: new Date().toISOString(), file: path.basename(written.file), ...extra }),
        { mode: 0o600 },
      );
    } catch {
      // A marker that cannot be written costs the next boot its sentence, not this run its report.
    }
  };

  options.process.on('uncaughtException', ((error: unknown) => {
    const value = error instanceof Error ? error : new Error(String(error));
    const written = write('main', value.message, value.stack ?? null);
    if (written !== null && options.fatalMarker !== undefined) mark(options.fatalMarker, written, { kind: 'main' });
    options.exit?.();
  }) as (...args: never[]) => void);

  options.process.on('unhandledRejection', ((reason: unknown) => {
    write('main', `unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}`, reason instanceof Error ? (reason.stack ?? null) : null);
  }) as (...args: never[]) => void);

  options.app.on('render-process-gone', ((_event: unknown, contents: unknown, details: { reason?: string }) => {
    const reason = details.reason ?? 'unknown';
    const written = write('renderer', `renderer gone: ${reason}`, null);
    if (written === null) return;
    if (options.rendererMarker !== undefined) mark(options.rendererMarker, written, { reason });
    options.onRendererGone?.({ reason, report: written.file, contents });
  }) as (...args: never[]) => void);

  options.app.on('child-process-gone', ((_event: unknown, details: { type?: string; reason?: string }) => {
    write('worker', `${details.type ?? 'child'} gone: ${details.reason ?? 'unknown'}`, null);
  }) as (...args: never[]) => void);
}
