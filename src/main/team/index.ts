import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ModelTestRecord } from '../model-test/kaggle-eval.ts';

/**
 * K31: a team's shared results, in a folder the team already shares: a synced drive, a network
 * mount, or a git repository. Sharing copies a finished test's evidence there (receipt, every
 * episode's row, LeRobot's counts, a signed bundle when there is one), and every teammate's Evaluate
 * lists it beside their own, so a comparison can pair my checkpoint with yours on the same starts.
 *
 * Videos stay on the machine that ran the test: they are the heaviest files and the rows carry
 * the outcome. Nothing is sent anywhere by Kepler; the folder's own sync does that.
 *
 *   <team>/results/<test id>/kepler-shared.json   the record, who shared it and when
 *   <team>/results/<test id>/...                  the result folder, without videos
 */

export interface SharedMark {
  readonly by: string;
  readonly at: string;
}

export type TeamRecord = ModelTestRecord & { readonly shared: SharedMark };

const SETTINGS = 'team.json';
const VIDEO = /\.(?:mp4|webm|mov|mkv|avi)$/i;
const ID = /^[\w.-]{1,128}$/;

export async function readTeamFolder(userData: string): Promise<string | null> {
  try {
    const parsed = JSON.parse(await readFile(path.join(userData, SETTINGS), 'utf8')) as { folder?: unknown };
    return typeof parsed.folder === 'string' && path.isAbsolute(parsed.folder) ? parsed.folder : null;
  } catch {
    return null;
  }
}

export async function setTeamFolder(userData: string, folder: string | null): Promise<void> {
  if (folder !== null) {
    if (!path.isAbsolute(folder)) throw new Error('The team folder must be an absolute path');
    const info = await stat(folder).catch(() => null);
    if (info === null || !info.isDirectory()) throw new Error(`${folder} is not a folder on this machine`);
  }
  await mkdir(userData, { recursive: true });
  await writeFile(path.join(userData, SETTINGS), `${JSON.stringify({ folder }, null, 2)}\n`);
}

/** Copy a finished test into the team folder; sharing it again replaces the earlier copy whole. */
export async function shareResult(run: ModelTestRecord, teamFolder: string, by: string, now: Date = new Date()): Promise<TeamRecord> {
  if (run.state !== 'done' || run.folder === null) throw new Error('Only a finished test can be shared');
  if (!ID.test(run.id)) throw new Error(`"${run.id}" is not a test id Kepler will write as a folder name`);
  if (!/^[\w .@-]{1,64}$/.test(by)) throw new Error('Name who is sharing in letters, digits, spaces, dots, @ or dashes');
  const results = path.join(teamFolder, 'results');
  await mkdir(results, { recursive: true });
  const target = path.join(results, run.id);
  /** Written beside, then moved into place, so a teammate's Kepler never lists a half-copied result. */
  const staging = path.join(results, `.${run.id}.${String(process.pid)}.part`);
  await cp(run.folder, staging, { recursive: true, filter: (source) => !VIDEO.test(source) });
  const shared: TeamRecord = { ...run, folder: target, shared: { by, at: now.toISOString() } };
  await writeFile(path.join(staging, 'kepler-shared.json'), `${JSON.stringify({ version: 1, record: { ...run, folder: null }, shared: shared.shared }, null, 2)}\n`);
  await rm(target, { recursive: true, force: true });
  await rename(staging, target);
  return shared;
}

/** Every result in the team folder, newest first; a folder that does not parse is skipped, not fatal. */
export async function teamResults(teamFolder: string): Promise<TeamRecord[]> {
  const results = path.join(teamFolder, 'results');
  const names = await readdir(results).catch(() => [] as string[]);
  const found: TeamRecord[] = [];
  for (const name of names) {
    if (name.startsWith('.') || !ID.test(name)) continue;
    const folder = path.join(results, name);
    try {
      const parsed = JSON.parse(await readFile(path.join(folder, 'kepler-shared.json'), 'utf8')) as { version?: number; record?: ModelTestRecord; shared?: SharedMark };
      if (parsed.version !== 1 || parsed.record === undefined || parsed.shared === undefined || parsed.record.id !== name) continue;
      const record = parsed.record;
      found.push({ ...record, folder, line: `${record.line} · shared by ${parsed.shared.by}`, kaggle: null, shared: parsed.shared });
    } catch {
      continue;
    }
  }
  return found.sort((a, b) => b.shared.at.localeCompare(a.shared.at));
}

/** One list: this machine's own tests first, then teammates' that this machine does not have. */
export function mergeWithTeam(own: readonly ModelTestRecord[], team: readonly TeamRecord[]): ModelTestRecord[] {
  const mine = new Set(own.map((run) => run.id));
  return [...own, ...team.filter((run) => !mine.has(run.id))];
}
