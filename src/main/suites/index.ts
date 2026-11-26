/**
 * Task suites as files beside the profile, and the ladder read over them.
 *
 * A suite is a document rather than a database row because a suite is what two labs compare
 * against: it has to be readable, copyable and diffable by a person holding the folder. So it is
 * one JSON file per version, named by its id and its version, written by the application and read
 * back from disk every time — never remembered from the object that wrote it.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { newestPin } from '../pinning/index.ts';
import { readDatasetIndex } from '../lerobot/index.ts';
import type { SuiteView, TaskSuite } from '../../shared/suite.ts';

export function suitesDirectory(userData: string): string {
  return path.join(userData, 'suites');
}

/** `pusht@v3.json`: the id and the version, and nothing a filesystem would have to escape. */
export function suiteFileName(id: string, suiteVersion: string): string {
  const clean = (value: string): string => value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${clean(id)}@${clean(suiteVersion)}.json`;
}

export function suitePath(userData: string, id: string, suiteVersion: string): string {
  return path.join(suitesDirectory(userData), suiteFileName(id, suiteVersion));
}

/**
 * What a suite cannot do, in the sentence a person reads, or null when it can gate a release.
 *
 * The root is the whole thing: a suite that pins none names no initial states, so every claim
 * over it is a claim about nothing in particular.
 */
export function suiteAbsence(suite: TaskSuite): string | null {
  if (suite.referenceSetRoot !== null && suite.referenceSetRoot !== '') return null;
  return 'this suite pins no reference set root, so no claim can be measured against its initial states and no release can go out over it';
}

export function suiteView(suite: TaskSuite): SuiteView {
  const absence = suiteAbsence(suite);
  return { suite, usable: absence === null, absence };
}

/** A file as a suite, with the fields a suite must have checked rather than trusted. */
function asSuite(parsed: unknown): TaskSuite | null {
  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as Partial<TaskSuite>;
  if (candidate.version !== 1) return null;
  if (typeof candidate.id !== 'string' || typeof candidate.suiteVersion !== 'string') return null;
  if (!Array.isArray(candidate.tasks) || !Array.isArray(candidate.policies)) return null;
  if (candidate.referenceSetRoot !== null && typeof candidate.referenceSetRoot !== 'string') return null;
  return candidate as TaskSuite;
}

/**
 * Reads one suite back from its file.
 *
 * A file that does not read as a suite is a refusal naming the file, never a suite with no tasks:
 * a release gated over a suite this build could not parse would be a release over nothing.
 */
export async function readSuiteFile(file: string): Promise<SuiteView> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} does not read as a task suite: ${String((error as Error).message ?? error)}`);
  }
  const suite = asSuite(parsed);
  if (suite === null) throw new Error(`${file} does not read as a task suite: it is missing the id, the version, the tasks or the policies`);
  return suiteView(suite);
}

export async function readSuite(userData: string, id: string, suiteVersion: string): Promise<SuiteView | null> {
  return readSuiteFile(suitePath(userData, id, suiteVersion)).catch(() => null);
}

export interface SuiteListing {
  readonly suites: readonly SuiteView[];
  /** Files in the suite folder that did not read as suites, by name. */
  readonly unreadable: readonly string[];
}

export async function listSuites(userData: string): Promise<SuiteListing> {
  const directory = suitesDirectory(userData);
  const suites: SuiteView[] = [];
  const unreadable: string[] = [];
  for (const name of await readdir(directory).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue;
    const view = await readSuiteFile(path.join(directory, name)).catch(() => null);
    if (view === null) {
      unreadable.push(name);
      continue;
    }
    suites.push(view);
  }
  suites.sort((left, right) => (left.suite.createdAt < right.suite.createdAt ? 1 : -1));
  return { suites, unreadable };
}

/**
 * Writes a suite, then reads the file back and answers with what the disk says.
 *
 * The read back is the point: a save that answered with the object it was handed would report a
 * suite nobody could open, and the whole reason a suite is a file is that a stranger can.
 */
export async function writeSuite(userData: string, suite: TaskSuite): Promise<SuiteView> {
  const directory = suitesDirectory(userData);
  await mkdir(directory, { recursive: true });
  const file = suitePath(userData, suite.id, suite.suiteVersion);
  await writeFile(file, `${JSON.stringify(suite, null, 2)}\n`);
  return readSuiteFile(file);
}

/**
 * A suite from the dataset a person has open: its newest pin's episodes and their tasks.
 *
 * Every field comes from the record — the root from the pin, the episodes and their hashes from
 * the pin's entries, the task text from the dataset index, the version from the dataset's own
 * codebase version. A dataset with no pin writes a suite that pins no root, because the absence
 * is the truth and a suite invented from today's dataset would be a suite nobody pinned.
 *
 * The policies a person added to an existing version of this suite are carried over: writing the
 * suite again is how its initial states are refreshed, not how its release list is emptied.
 */
export async function suiteFromDataset(options: {
  readonly userData: string;
  readonly root: string;
  readonly now?: string;
}): Promise<SuiteView> {
  const index = await readDatasetIndex(options.root);
  const pin = await newestPin(options.root);
  const name = path.basename(path.resolve(options.root));
  const suiteVersion = `${index.info.codebaseVersion}${pin === null ? '' : `+${pin.root.replace(/^blake3-/, '').slice(0, 8)}`}`;
  const existing = await readSuite(options.userData, name, suiteVersion).catch(() => null);
  const tasks = pin === null
    ? []
    : pin.entries.map((entry) => ({
        episode: entry.episode,
        initial: entry.hash,
        task: index.episodes.find((row) => row.index === entry.episode)?.tasks[0] ?? null,
      }));
  return writeSuite(options.userData, {
    version: 1,
    id: name,
    suiteVersion,
    name: `${name} at ${suiteVersion}`,
    referenceSetRoot: pin === null ? null : pin.root,
    tasks,
    policies: existing?.suite.policies ?? [],
    createdAt: options.now ?? new Date().toISOString(),
  });
}
