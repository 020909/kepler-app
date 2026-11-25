/**
 * Reading and writing the rig beside an attempt.
 *
 * One file per attempt, named by its id, in a folder the application owns. Written when a run is
 * about to start, because that is the only moment the machine is the machine that ran it; read
 * when anything asks what an attempt ran on.
 *
 * A rig that cannot be read is not an attempt without one: `readRigs` returns what it found and
 * the corpus says the rest is missing, rather than filling the gap with this machine's answer at
 * read time, which would name the reader's rig as the run's.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { RigRecord } from '../../shared/rig.ts';

const run = promisify(execFile);

export function rigDirectory(userData: string): string {
  return path.join(userData, 'rigs');
}

function memoryGb(): number {
  return Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;
}

/**
 * The interpreter's version, asked of the interpreter itself.
 *
 * Null when nothing answered: an environment that has not been built yet has no version to report,
 * and naming the system python instead would describe a run that is not the run being recorded.
 */
async function pythonVersion(python: string | null): Promise<string | null> {
  if (python === null) return null;
  try {
    const { stdout } = await run(python, ['-c', 'import sys; print(sys.version.split()[0])'], { timeout: 4000 });
    const text = stdout.trim();
    return /^\d+\.\d+/.test(text) ? text : null;
  } catch {
    return null;
  }
}

/** This machine, as an attempt would have seen it. */
export async function collectRig(options: {
  readonly attemptId: string;
  readonly python: string | null;
  readonly now?: Date;
}): Promise<RigRecord> {
  const cpus = os.cpus();
  return {
    version: 1,
    attemptId: options.attemptId,
    hostname: os.hostname(),
    platform: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    cpu: cpus[0]?.model.trim() ?? 'the kernel named no cpu',
    cores: cpus.length,
    memoryGb: memoryGb(),
    python: await pythonVersion(options.python),
    pythonPath: options.python,
    // Neither is queried here, and both are true for this build rather than unknown: the
    // simulation environment holds no torch and runs on the CPU. A null with that reason is a
    // fact; a guessed version would be compared as if it were one.
    torch: null,
    gpu: null,
    recordedAt: (options.now ?? new Date()).toISOString(),
  };
}

export async function writeRig(userData: string, rig: RigRecord): Promise<string> {
  const directory = rigDirectory(userData);
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${rig.attemptId}.json`);
  await writeFile(file, `${JSON.stringify(rig, null, 2)}\n`);
  return file;
}

/**
 * Every rig this application has written, by attempt id.
 *
 * A file that is not a rig is skipped rather than thrown over: one unreadable file must not make
 * the whole corpus unanswerable, and the attempt it belonged to then reads as an attempt whose rig
 * is missing, which is what it is.
 */
export async function readRigs(userData: string): Promise<Map<string, RigRecord>> {
  const directory = rigDirectory(userData);
  const rigs = new Map<string, RigRecord>();
  for (const name of await readdir(directory).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(await readFile(path.join(directory, name), 'utf8')) as RigRecord;
      if (typeof parsed.attemptId === 'string' && parsed.version === 1) rigs.set(parsed.attemptId, parsed);
    } catch {
      continue;
    }
  }
  return rigs;
}
