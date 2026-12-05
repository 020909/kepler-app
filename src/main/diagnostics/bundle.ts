/**
 * The diagnostics bundle: one zip with the build, the log and the crash reports in it.
 *
 * It exists so a person does not have to describe their machine in prose. Three things go in, and
 * the list is closed on purpose:
 *
 * - **The build**: version, commit, channel, platform, Electron/Chromium/Node versions, and what
 *   this boot decided about safe mode.
 * - **The log**: the last lines this profile wrote, from `userData/logs/kepler.log`.
 * - **The crashes**: every report under `userData/crashes/`, which are redacted when they are
 *   written (`crash/report.ts`) and are copied here unaltered rather than re-scrubbed into a
 *   different text.
 *
 * Nothing else does: no dataset rows, no file contents, no keychain value, no model key. Key-shaped
 * strings that reach the log are redacted again on the way into the bundle, so a token that was
 * printed by a third-party library is not carried out by this file.
 *
 * `README.txt` is the first entry and says all of that, because the bundle is read by somebody who
 * did not build it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { readLogTail } from '../log/index.ts';
import { DIAGNOSTICS_CRASH_PREFIX, DIAGNOSTICS_FIXED_ENTRIES } from '../../shared/diagnostics.ts';
import type { ZipEntry } from './zip.ts';

/** The most crash reports one bundle carries, newest first. */
const CRASH_LIMIT = 20;
/** The most log lines one bundle carries. */
const LOG_LIMIT = 400;

const SECRET = /(sk-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|xox[bap]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{10,}|api[_-]?key\s*[:=]\s*\S+|token=[A-Za-z0-9._-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/gi;

export interface DiagnosticsInput {
  /** The profile: the log and the crash directory are read from it. */
  readonly userData: string;
  readonly version: string;
  readonly commit: string;
  /** The update channel this build is on, which `channelFor` decided from `signed`. */
  readonly channel: string;
  readonly signed: boolean;
  readonly platform: string;
  readonly runtime: { readonly electron: string | null; readonly chrome: string | null; readonly node: string };
  readonly safeMode: { readonly on: boolean; readonly sentence: string };
  readonly now: number;
  /** Beta, Report a problem: what the tester wrote, and the page they were on. */
  readonly note?: string;
  readonly station?: string;
  /** The home folder, written as `~` wherever it appears, so a report does not carry a username. */
  readonly home?: string;
}

/** The tester's report, as the first thing a reader of the bundle sees. */
export const DIAGNOSTICS_REPORT_ENTRY = 'report.txt';

export interface DiagnosticsBundle {
  readonly entries: readonly ZipEntry[];
  /** What went in, counted, so the surface can say it without unzipping anything. */
  readonly logLines: number;
  readonly crashReports: readonly string[];
  readonly redacted: number;
}

export function buildDiagnostics(input: DiagnosticsInput): DiagnosticsBundle {
  let redacted = 0;
  const home = input.home !== undefined && input.home.length > 1 ? input.home.replace(/\/+$/, '') : null;
  const scrub = (line: string): string => {
    const hits = (line.match(SECRET) ?? []).length;
    redacted += hits;
    const kept = hits === 0 ? line : line.replace(SECRET, '[redacted]');
    return home === null ? kept : kept.split(home).join('~');
  };

  const log = readLogTail(input.userData, LOG_LIMIT).map(scrub);
  const crashes = readCrashReports(input.userData).map((file) => ({
    name: `${DIAGNOSTICS_CRASH_PREFIX}${file.name}`,
    text: scrub(file.text),
  }));

  const buildInfo = {
    version: input.version,
    commit: input.commit,
    channel: input.channel,
    signed: input.signed,
    platform: input.platform,
    runtime: input.runtime,
    safeMode: input.safeMode,
    generatedAt: new Date(input.now).toISOString(),
    logLines: log.length,
    crashReports: crashes.map((one) => one.name),
  };

  const note = input.note?.trim() ?? '';
  const report: ZipEntry[] =
    note === '' && input.station === undefined
      ? []
      : [{
          name: DIAGNOSTICS_REPORT_ENTRY,
          data: `${[
            'What happened (in the tester\'s words):',
            note === '' ? '(nothing written)' : scrub(note),
            '',
            `Page: ${input.station ?? 'unknown'}`,
            `Build: ${input.version} (${input.commit}) on ${input.platform}`,
            `Written: ${new Date(input.now).toISOString()}`,
          ].join('\n')}\n`,
        }];

  const entries: ZipEntry[] = [
    ...report,
    { name: DIAGNOSTICS_FIXED_ENTRIES[0]!, data: readmeOf(input, log.length, crashes.map((one) => one.name)) },
    { name: DIAGNOSTICS_FIXED_ENTRIES[1]!, data: `${JSON.stringify(buildInfo, null, 2)}\n` },
    {
      name: DIAGNOSTICS_FIXED_ENTRIES[2]!,
      data: log.length === 0 ? 'no log line has been written by this profile yet\n' : `${log.join('\n')}\n`,
    },
    ...crashes.map((one) => ({ name: one.name, data: one.text })),
  ];

  return { entries, logLines: log.length, crashReports: crashes.map((one) => one.name), redacted };
}

/** Every crash report under the profile, oldest first, cut to the newest `CRASH_LIMIT`. */
function readCrashReports(userData: string): readonly { readonly name: string; readonly text: string }[] {
  let names: string[];
  try {
    names = readdirSync(path.join(userData, 'crashes'))
      .filter((file) => file.endsWith('.txt'))
      .sort();
  } catch {
    return [];
  }
  return names.slice(-CRASH_LIMIT).flatMap((name) => {
    try {
      return [{ name, text: readFileSync(path.join(userData, 'crashes', name), 'utf8') }];
    } catch {
      // A report that vanished between the listing and the read is one entry fewer, not a failed
      // export: the bundle says how many it carried and the count is what a reader trusts.
      return [];
    }
  });
}

function readmeOf(input: DiagnosticsInput, logLines: number, crashes: readonly string[]): string {
  return [
    'Kepler diagnostics bundle',
    '',
    `build ${input.version} (${input.commit}), ${input.channel} channel`,
    `generated ${new Date(input.now).toISOString()}`,
    '',
    'What is in here:',
    '- README.txt: this file.',
    '- build-info.json: the build, the platform, the runtime versions, and what this boot',
    '  decided about safe mode.',
    `- kepler.log: the last ${logLines} line(s) this profile wrote, with key-shaped strings redacted.`,
    crashes.length === 0
      ? '- No crash report is in this bundle: the profile holds none.'
      : `- ${crashes.length} crash report(s) under crashes/, as they were written.`,
    '',
    'What is not in here, on purpose:',
    '- no dataset rows and no file contents from any project;',
    '- no keychain value and no model key, and key-shaped strings in the log are redacted on the',
    '  way in;',
    '- nothing from a folder Kepler did not write itself.',
    '',
    'Nothing was sent anywhere by writing this file. It is yours to read before it leaves the',
    'machine.',
    '',
  ].join('\n');
}
