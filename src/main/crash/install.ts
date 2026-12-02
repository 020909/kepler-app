/**
 * Install the crash handlers: main, renderer and worker all leave a local, redacted report.
 *
 * Nothing is sent. Each handler writes one file under the profile's `crashes/`, named by the
 * report hash, so a repeated crash does not overwrite the first one. The options are injected so a
 * test can emit the events without Electron.
 */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildCrashReport, crashFileName, type CrashKind } from './report.ts';

export interface CrashEmitter {
  on(event: string, listener: (...args: never[]) => void): unknown;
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
}

export function installCrashHandlers(options: CrashHandlerOptions): void {
  const write = (kind: CrashKind, message: string, stack: string | null, fatal = false): void => {
    try {
      mkdirSync(options.dir, { recursive: true });
      const report = buildCrashReport({ kind, message, stack, version: options.version, commit: options.commit, logTail: options.logTail?.() ?? [] });
      const file = path.join(options.dir, crashFileName(report.id));
      writeFileSync(file, report.text, { mode: 0o600 });
      chmodSync(file, 0o600);
      if (fatal && options.fatalMarker !== undefined) {
        writeFileSync(options.fatalMarker, JSON.stringify({ id: report.id, at: new Date().toISOString(), kind }), { mode: 0o600 });
      }
    } catch {
      // A crash handler that throws replaces the crash with its own; the console is the fallback.
    }
  };

  options.process.on('uncaughtException', ((error: unknown) => {
    const value = error instanceof Error ? error : new Error(String(error));
    write('main', value.message, value.stack ?? null, true);
    options.exit?.();
  }) as (...args: never[]) => void);

  options.process.on('unhandledRejection', ((reason: unknown) => {
    write('main', `unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}`, reason instanceof Error ? (reason.stack ?? null) : null);
  }) as (...args: never[]) => void);

  options.app.on('render-process-gone', ((_event: unknown, _contents: unknown, details: { reason?: string }) => {
    write('renderer', `renderer gone: ${details.reason ?? 'unknown'}`, null);
  }) as (...args: never[]) => void);

  options.app.on('child-process-gone', ((_event: unknown, details: { type?: string; reason?: string }) => {
    write('worker', `${details.type ?? 'child'} gone: ${details.reason ?? 'unknown'}`, null);
  }) as (...args: never[]) => void);
}