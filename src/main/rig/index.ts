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
 *
 * Every row is hashed as it is written and the record carries the hash of its rows, so two records
 * can be compared by identity rather than by re-reading prose, and a row that moved is a row whose
 * hash moved. The hashing lives here rather than in the shared module because the shared module is
 * also loaded by the renderer, and a panel does not need to hash what it is only drawing.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  RIG_VERSION,
  factLine,
  factRows,
  upgradeRig,
  type AnyRigRecord,
  type RigDevice,
  type RigFactRow,
  type RigKind,
  type RigRecord,
} from '../../shared/rig.ts';
import { hashBytes } from '../hashing/blake3.ts';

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

/** Every fact, hashed, and the record's own root over those hashes. */
export async function hashedRows(record: RigRecord): Promise<{ facts: RigFactRow[]; root: string }> {
  const facts: RigFactRow[] = [];
  for (const row of factRows(record)) {
    facts.push({ ...row, hash: await hashBytes(new TextEncoder().encode(factLine(row))) });
  }
  const root = await hashBytes(new TextEncoder().encode(facts.map((row) => row.hash).join('\n')));
  return { facts, root };
}

export interface RigCollectOptions {
  /** The attempt this record is being taken for, or null when it is taken at connect. */
  readonly attemptId: string | null;
  readonly python: string | null;
  /** What answered about the device. Absent means the arm is simulated and nothing did. */
  readonly device?: RigDevice;
  readonly kind?: RigKind;
  /** The device's own serial, when it has one; the simulator names itself after the host. */
  readonly rigId?: string | null;
  readonly now?: Date;
}

/**
 * This machine, as an attempt would have seen it.
 *
 * With no device given, the record says `simulated` and every device row is null with the sentence
 * that explains it. That is not a placeholder: it is the honest description of a build whose only
 * rig is the simulator, and the day a real driver plugs in it fills the same fields.
 */
export async function collectRig(options: RigCollectOptions): Promise<RigRecord> {
  const cpus = os.cpus();
  const kind = options.kind ?? (options.device === undefined ? 'simulated' : 'device');
  const hostname = os.hostname();
  const draft: RigRecord = {
    version: RIG_VERSION,
    rigId: options.rigId ?? `${kind === 'simulated' ? 'sim' : 'rig'}-${hostname}`,
    kind,
    attemptId: options.attemptId,
    hostname,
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
    device: options.device ?? {
      serials: { arm: null, leader: null, gripper: null },
      firmware: [],
      jointZeroOffsets: null,
      encoderResolution: null,
      gearRatios: null,
      declaredLimits: null,
      cameras: [],
      controlLoopPeriodMs: null,
      controlLoopTailMs: null,
      clockDomain: null,
      realtimePosture: null,
      kernel: null,
    },
    facts: [],
    root: '',
    recordedAt: (options.now ?? new Date()).toISOString(),
  };
  const { facts, root } = await hashedRows(draft);
  return { ...draft, facts, root };
}

export async function writeRig(userData: string, rig: RigRecord): Promise<string> {
  const directory = rigDirectory(userData);
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${rig.attemptId ?? 'connect'}.json`);
  await writeFile(file, `${JSON.stringify(rig, null, 2)}\n`);
  return file;
}

/**
 * A rig without an attempt is a rig seen at connect, and it is stored under the rig's own id so
 * the next connect on the same machine has something to compare itself to. One file per rig, last
 * one wins, because the question it answers is *what changed since last time*.
 */
export async function writeConnectRig(userData: string, rig: RigRecord): Promise<string> {
  const directory = path.join(userData, 'rigs');
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `rig-${rig.rigId.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
  await writeFile(file, `${JSON.stringify(rig, null, 2)}\n`);
  return file;
}

function isRecord(value: unknown): value is AnyRigRecord {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as { version?: unknown; attemptId?: unknown; hostname?: unknown };
  if (candidate.version !== 1 && candidate.version !== RIG_VERSION) return false;
  if (typeof candidate.hostname !== 'string') return false;
  return typeof candidate.attemptId === 'string' || candidate.attemptId === null;
}

/**
 * Every rig this application has written, by attempt id.
 *
 * A file that is not a rig is skipped rather than thrown over: one unreadable file must not make
 * the whole corpus unanswerable, and the attempt it belonged to then reads as an attempt whose rig
 * is missing, which is what it is. A version one record is upgraded on the way out so every caller
 * sees the device shape.
 */
export async function readRigs(userData: string): Promise<Map<string, RigRecord>> {
  const rigs = new Map<string, RigRecord>();
  for (const [name, record] of await readRigFiles(userData)) {
    if (typeof record.attemptId !== 'string') continue;
    rigs.set(record.attemptId, record);
    void name;
  }
  return rigs;
}

/**
 * Every rig file with the name it was stored under, upgraded.
 *
 * The name matters for the connect records, which no attempt owns: they are keyed by the rig and
 * not by a run, and the drift ledger reads them beside the per-attempt ones.
 */
export async function readRigFiles(userData: string): Promise<Array<readonly [string, RigRecord]>> {
  const directory = rigDirectory(userData);
  const found: Array<readonly [string, RigRecord]> = [];
  for (const name of await readdir(directory).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue;
    try {
      const parsed: unknown = JSON.parse(await readFile(path.join(directory, name), 'utf8'));
      if (!isRecord(parsed)) continue;
      const upgraded = upgradeRig(parsed);
      // A version one record has no rows, and a record written by a build that did not hash its
      // rows has none either: both are given rows here, so a reader never has to special-case.
      found.push([name, upgraded.facts.length === 0 ? { ...upgraded, ...(await hashedRows(upgraded)) } : upgraded]);
    } catch {
      continue;
    }
  }
  return found;
}

/** The newest record for one rig, which is what a connect compares itself against. */
export async function lastRigFor(userData: string, rigId: string): Promise<RigRecord | null> {
  const file = path.join(rigDirectory(userData), `rig-${rigId.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    return isRecord(parsed) ? upgradeRig(parsed) : null;
  } catch {
    return null;
  }
}
