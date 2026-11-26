/**
 * Filing a claim from the window: the pins come from the folder, not from a surface.
 *
 * `writeClaim` is strict by design — seven pins, or no document and an incomplete row naming what
 * was missing — and until now nothing in the application called it: only a script and a test. This
 * is the way in. A surface names a folder and nothing else, because every pin is a fact about the
 * folder: the policy is the config the attempt ran, the evidence is the evaluation file the number
 * was read from, the reference set is the newest pin, the number is that evaluation's own
 * successes over trials with a Wilson interval, and the design, checkpoint and rig are read where
 * the folder records them.
 *
 * A folder that cannot prove a pin gets an **incomplete claim** rather than a refusal to try: the
 * ledger records the attempt, the surface reads the missing pins by name, and the day the folder
 * holds the rig the same button writes a document. Nothing here invents a pin to make a claim look
 * complete, which is the one failure this feature exists to catch.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { hashBytes } from '../hashing/blake3.ts';
import { ingestFossils } from '../fossil/index.ts';
import { newestPin } from '../pinning/index.ts';
import { wilson } from '../../shared/stats.ts';
import { writeClaim } from './index.ts';
import type { ClaimDesign, ClaimNumber, ClaimWrite } from '../../shared/claim.ts';
import type { ExcludedEpisode } from '../../shared/exclusion.ts';

export interface FileClaimRequest {
  /** The folder the claim is about: the dataset or lab folder the evaluations live in. */
  readonly root: string;
  /** Where the claim and its ledger row go. Defaults to the folder's own `.kepler` directory. */
  readonly into?: string;
  /**
   * The design the number was produced under, when a caller holds one that states all four fields.
   *
   * The design book freezes six fields and says nothing about stopping or preregistration, so the
   * book cannot be turned into this pin without inventing two of them. A claim over a number whose
   * design cannot be stated says `design` is missing, which is the truth.
   */
  readonly design?: ClaimDesign | null;
  /** The exclusions the reference set is carrying, so a shrunk n cannot look like a bigger result. */
  readonly exclusions?: readonly ExcludedEpisode[];
}

export interface FileClaimOptions {
  readonly request: FileClaimRequest;
  readonly now?: () => Date;
}

/** A file's digest, or null when there is no file there to hash. */
async function digestOfFile(file: string): Promise<string | null> {
  try {
    return await hashBytes(await readFile(file));
  } catch {
    return null;
  }
}

/**
 * The number an evaluation states, as a claim's number.
 *
 * `rate` is a proportion here and a percent in the fossil index, and the two are not the same
 * number: a claim that carried 68 as a rate would read as a 6,800% success. The reported value is
 * what the lab's file claims when it claims anything, and the recomputed value is what this build
 * computed over the same successes and trials — a divergence is recorded rather than refused.
 */
export function claimNumberFor(evaluation: {
  readonly successes: number;
  readonly trials: number;
  readonly statedRate: number | null;
}): ClaimNumber | null {
  if (evaluation.trials <= 0) return null;
  const estimate = wilson(evaluation.successes, evaluation.trials);
  if (estimate === null) return null;
  const recomputed = evaluation.successes / evaluation.trials;
  const reported = evaluation.statedRate === null ? recomputed : evaluation.statedRate / 100;
  return {
    metric: 'success rate',
    successes: evaluation.successes,
    trials: evaluation.trials,
    rate: recomputed,
    low: estimate.low,
    high: estimate.high,
    confidence: 0.95,
    method: 'wilson-score',
    reported,
    recomputed,
    agrees: Math.abs(reported - recomputed) <= 1e-9,
  };
}

/**
 * File the claim this folder can prove.
 *
 * The newest evaluation is the one a person means: it is the number the labs' newest run wrote. A
 * folder with no evaluation has nothing to claim, and that is a refusal with a sentence rather than
 * an empty claim.
 */
export async function fileClaim(options: FileClaimOptions): Promise<ClaimWrite> {
  const { request } = options;
  const ingest = await ingestFossils({ root: request.root });
  const evaluation = ingest.evaluations[ingest.evaluations.length - 1];
  if (evaluation === undefined) {
    throw new Error(
      `this folder holds no evaluation, so there is no number to claim: a claim is about a number somebody measured`,
    );
  }

  const attempt = ingest.attempts.find((one) => one.id === evaluation.attemptId) ?? null;
  /**
   * The policy pin is the config the run trained under, and an evaluation is not a training run:
   * the nearest train attempt at or before it is the one whose config this number is about.
   */
  const trained =
    attempt === null
      ? null
      : ([...ingest.attempts].reverse().find((one) => one.kind === 'train' && one.order <= attempt.order) ?? null);
  const number = claimNumberFor({
    successes: evaluation.successes,
    trials: evaluation.rollouts,
    statedRate: evaluation.statedRate,
  });

  const pin = await newestPin(request.root).catch(() => null);
  const evaluationFile = path.isAbsolute(evaluation.file)
    ? evaluation.file
    : path.join(request.root, evaluation.file);

  const design = request.design ?? null;

  const input = {
    policyHash: trained === null ? null : await digestOfFile(path.resolve(request.root, trained.file)),
    // The index records a checkpoint id only when an evaluation named its weights; null is the
    // truth here, and a missing pin is a sentence rather than a blank.
    checkpointHash: evaluation.checkpointId,
    referenceSetRoot: pin === null ? null : pin.root,
    evidenceHash: await digestOfFile(evaluationFile),
    number,
    design,
    // The rig is written by this build beside an attempt it launched, and a lab folder's
    // evaluations predate it. Null, and named as missing, until a surface holds one.
    rigDigest: null,
    assistedBy: null,
    proposals: [],
    ...(request.exclusions === undefined ? {} : { exclusions: request.exclusions }),
    referenceSetSize: pin === null ? null : pin.entries.length,
    into: request.into ?? path.join(request.root, '.kepler'),
    ...(options.now === undefined ? {} : { writtenAt: options.now().toISOString() }),
  };

  return writeClaim(input);
}

