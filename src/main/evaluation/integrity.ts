import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PairedResult } from '../../shared/paired.ts';
import type { PhysicsAudit } from '../../shared/physics-audit.ts';
import type { PreflightReport } from '../../shared/preflight.ts';
import { readSeal } from '../experiment/evaluate.ts';

/**
 * Evaluation integrity, as one gate rather than a second evaluator.
 *
 * The gate reuses the design seal, the paired result, the physics audit and the preflight report the
 * build already produces. It adds the two things those modules do not own: a digest of the exact
 * suite files and a check that a reset with the same seed produced the same state. A suite that
 * changed after it was sealed is a refusal, not a warning, because the number was measured on a
 * different sample.
 */

export type IntegrityCode =
  | 'SUITE_CHANGED'
  | 'DESIGN_REFUSED'
  | 'RESET_NOT_DETERMINISTIC'
  | 'PAIRED_RESULT_INVALID'
  | 'PHYSICS_FLAGS'
  | 'PREFLIGHT_NOT_CLEAN';

export interface IntegrityRefusal {
  /** The closed code a caller can branch on. */
  readonly code: IntegrityCode;
  /** The sentence a person reads. */
  readonly sentence: string;
}

export interface SuiteFile {
  /** Project-relative path. */
  readonly path: string;
  /** BLAKE3 would do; this build uses sha256 here because the suite is not an artefact identity. */
  readonly sha256: string;
  /** Bytes read. */
  readonly bytes: number;
}

export interface SuiteSeal {
  /** The seal format. */
  readonly version: 1;
  /** When the suite was sealed. */
  readonly sealedAt: string;
  /** Every suite file, sorted by path. */
  readonly files: readonly SuiteFile[];
}

async function digestOf(file: string): Promise<{ readonly sha256: string; readonly bytes: number }> {
  const bytes = await readFile(file);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

/** Seal the exact suite files a result was measured against. */
export async function sealSuite(input: { readonly root: string; readonly files: readonly string[] }): Promise<SuiteSeal> {
  const files: SuiteFile[] = [];
  for (const relative of [...input.files].sort()) {
    const digest = await digestOf(path.resolve(input.root, relative));
    files.push({ path: relative, ...digest });
  }
  return { version: 1, sealedAt: new Date().toISOString(), files };
}

/** Read the suite again; a changed, missing or added file is a refusal. */
export async function verifySuite(seal: SuiteSeal, root: string): Promise<readonly IntegrityRefusal[]> {
  const refusals: IntegrityRefusal[] = [];
  for (const file of seal.files) {
    const absolute = path.resolve(root, file.path);
    try {
      const current = await digestOf(absolute);
      if (current.sha256 !== file.sha256 || current.bytes !== file.bytes) {
        refusals.push({ code: 'SUITE_CHANGED', sentence: `${file.path} changed after the suite was sealed, so the result was measured on a different sample` });
      }
    } catch {
      refusals.push({ code: 'SUITE_CHANGED', sentence: `${file.path} was in the sealed suite and is no longer readable` });
    }
  }
  return refusals;
}

/** The design seal read back through the evaluator's own verifier. */
export async function verifyDesign(input: {
  readonly file: string;
  readonly expectedDigest: string | null;
  readonly planHash: string;
}): Promise<readonly IntegrityRefusal[]> {
  const reading = await readSeal(input.file, input.expectedDigest, input.planHash);
  return reading.ok ? [] : [{ code: 'DESIGN_REFUSED', sentence: reading.sentence }];
}

/** Two runs with the same seed must start from the same state. */
export function checkReset(runs: readonly (readonly number[])[] | undefined): readonly IntegrityRefusal[] {
  if (runs === undefined || runs.length < 2) return [];
  const first = JSON.stringify(runs[0]);
  for (let index = 1; index < runs.length; index += 1) {
    if (JSON.stringify(runs[index]) !== first) {
      return [{ code: 'RESET_NOT_DETERMINISTIC', sentence: `reset ${index + 1} produced a different state from reset 1, so the same seed did not start the same world` }];
    }
  }
  return [];
}

/** A paired result must carry a p in [0,1] and an interval that contains its difference. */
export function verifyPaired(result: PairedResult | null | undefined): readonly IntegrityRefusal[] {
  if (result === null || result === undefined) return [];
  if (!Number.isFinite(result.p) || result.p < 0 || result.p > 1) {
    return [{ code: 'PAIRED_RESULT_INVALID', sentence: `the paired p value ${String(result.p)} is not a probability` }];
  }
  if (!(result.low <= result.difference && result.difference <= result.high)) {
    return [{ code: 'PAIRED_RESULT_INVALID', sentence: `the paired difference ${result.difference} is outside its own interval [${result.low}, ${result.high}]` }];
  }
  if (result.pairs.length !== result.scenes) {
    return [{ code: 'PAIRED_RESULT_INVALID', sentence: `the result keeps ${result.pairs.length} pairs for ${result.scenes} scenes` }];
  }
  return [];
}

/** A physics flag is a fact the claim must carry; a clean result is not the only allowed state. */
export function verifyPhysics(audit: PhysicsAudit | null | undefined): readonly IntegrityRefusal[] {
  if (audit === null || audit === undefined || audit.flags.length === 0) return [];
  return [{ code: 'PHYSICS_FLAGS', sentence: `the physics audit names ${audit.flags.length} ${audit.flags.length === 1 ? 'flag' : 'flags'} the result did not explain` }];
}

/** A preflight row that failed or could not look is not clean. */
export function verifyPreflight(report: PreflightReport | null | undefined): readonly IntegrityRefusal[] {
  if (report === null || report === undefined) return [];
  const dirty = report.rows.filter((row) => row.state === 'fail' || row.state === 'unknown');
  if (dirty.length === 0) return [];
  return [{ code: 'PREFLIGHT_NOT_CLEAN', sentence: `preflight named ${dirty.map((row) => `${row.id} ${row.state}`).join(', ')}` }];
}

export interface IntegrityRequest {
  readonly suite: SuiteSeal;
  readonly suiteRoot: string;
  readonly design?: { readonly file: string; readonly expectedDigest: string | null; readonly planHash: string };
  readonly resets?: readonly (readonly number[])[];
  readonly paired?: PairedResult | null;
  readonly physics?: PhysicsAudit | null;
  readonly preflight?: PreflightReport | null;
}

export interface IntegrityReport {
  readonly ok: boolean;
  readonly refusals: readonly IntegrityRefusal[];
}

/** Run every available check; the first refusal does not stop the rest from being named. */
export async function checkIntegrity(request: IntegrityRequest): Promise<IntegrityReport> {
  const refusals: IntegrityRefusal[] = [];
  refusals.push(...(await verifySuite(request.suite, request.suiteRoot)));
  if (request.design !== undefined) refusals.push(...(await verifyDesign(request.design)));
  refusals.push(...checkReset(request.resets));
  refusals.push(...verifyPaired(request.paired));
  refusals.push(...verifyPhysics(request.physics));
  refusals.push(...verifyPreflight(request.preflight));
  return { ok: refusals.length === 0, refusals };
}
