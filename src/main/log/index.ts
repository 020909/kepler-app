/**
 * The application's own log, on disk, so a diagnostics bundle has something to carry.
 *
 * Until this file existed the log was a console and nothing else: `feedback/register.ts` read
 * `userData/kepler.log` for its preview and the file was never written by anything, so every
 * feedback bundle reported "the last 200 log lines" over an empty list and the diagnostics export
 * would have had nothing to collect. A bundle that always reports absence is a bundle that cannot
 * tell absence from a broken path.
 *
 * Two rules it follows:
 *
 * - **The console stays the console.** The tee calls the original writer, so a script that reads
 *   stdout (`kepler-window: hidden true · visible false`, the beats, a demo's lines) reads exactly
 *   what it read before. The file is a copy, never the source.
 * - **A full disk is not a crash.** Every write is best effort; a log that cannot be appended to is
 *   a missing line, not a failure in whatever was being logged.
 *
 * The file is one, at `userData/logs/kepler.log`, rotated to `kepler.log.1` once it passes 2 MB, so
 * a long-running profile cannot fill a disk with one night's chatter.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';

const LOG_DIRECTORY = 'logs';
const LOG_NAME = 'kepler.log';
const ROTATE_AT_BYTES = 2_000_000;

export function logDirectory(userData: string): string {
  return path.join(userData, LOG_DIRECTORY);
}

export function logFile(userData: string): string {
  return path.join(logDirectory(userData), LOG_NAME);
}

/** The last `count` lines this profile wrote, or none when it has written none yet. */
export function readLogTail(userData: string, count = 400): string[] {
  try {
    return readFileSync(logFile(userData), 'utf8').split('\n').filter((line) => line !== '').slice(-count);
  } catch {
    return [];
  }
}

/** Append one line, rotating first when the file has grown past its ceiling. */
export function appendLogLine(userData: string, line: string): void {
  try {
    const directory = logDirectory(userData);
    mkdirSync(directory, { recursive: true });
    const file = logFile(userData);
    if (existsSync(file) && statSync(file).size > ROTATE_AT_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${line}\n`, { mode: 0o600 });
  } catch {
    // A line that could not be written is a missing line, never a failure in the caller.
  }
}

/**
 * Copy what the main process prints into the log file, once.
 *
 * Returns the undo so a caller that installed it can put the console back — which a test does, and
 * nothing in the application needs to. Installed after the app is ready, because before that the
 * profile path is not settled and the first lines are Electron's own.
 */
export function installLogFile(userData: string, now: () => number = Date.now): () => void {
  const original = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  const tee = (level: string, write: (...args: unknown[]) => void) => (...args: unknown[]): void => {
    write(...args);
    const text = args.map((one) => (typeof one === 'string' ? one : safeString(one))).join(' ');
    appendLogLine(userData, `${new Date(now()).toISOString()} ${level} ${text}`);
  };
  console.log = tee('log', original.log.bind(console));
  console.info = tee('info', original.info.bind(console));
  console.warn = tee('warn', original.warn.bind(console));
  console.error = tee('error', original.error.bind(console));
  return () => {
    console.log = original.log;
    console.info = original.info;
    console.warn = original.warn;
    console.error = original.error;
  };
}

function safeString(value: unknown): string {
  try {
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  } catch {
    return String(value);
  }
}
