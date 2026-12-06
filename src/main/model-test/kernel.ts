/**
 * The Kaggle job a model test becomes (K31 Task 1.3).
 *
 * The job is `sim/kepler_model_test_kernel.py` with four values filled in: the request as JSON,
 * the driver around LeRobot's evaluator, the sequential stop and PushT's simulator audit. Everything a person typed (the
 * model id, its commit, the camera renames) reaches Python only inside a JSON string literal, after
 * it has been checked against the shapes the Hub allows, so nothing typed can become code.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  isModelId,
  isRevision,
  LEROBOT_PIN,
  LEROBOT_PYTHON_MIN,
  type Benchmark, LOCAL_PIN, isServedModel, type PolicyConfig } from '../../shared/model-test.ts';

export interface KernelModel {
  /** `a` for the first model, `b` for the one compared against it. */
  readonly label: 'a' | 'b';
  readonly id: string;
  /** The Hub commit the compatibility check read; a test never runs a moving branch. */
  readonly revision: string;
  readonly renameMap: Readonly<Record<string, string>>;
  /** K31: a checkpoint shipped with the job (under KEPLER_MODELS/<label>) rather than read from the Hub. */
  readonly local?: boolean;
  /** K31: a model the team serves; the job asks it over its protocol instead of loading weights. */
  readonly served?: { readonly protocol: 'openpi' | 'gr00t'; readonly url: string } & PolicyConfig;
}

export interface KernelSpec {
  readonly runId: string;
  readonly models: readonly KernelModel[];
  readonly benchmark: Benchmark;
  readonly episodesPerTask: number;
  readonly seed: number;
  /** LeRobot extras, from the compatibility check. */
  readonly extras: readonly string[];
  /** Successful episodes kept on video per model; every failure is kept. */
  readonly keepSuccessVideos?: number;
  /** `cuda` on Kaggle; `auto` on this machine, where the job picks CUDA, Apple's MPS or the CPU. */
  readonly device?: 'cuda' | 'auto';
  /**
   * M3: fine-tune the one model first with LeRobot's own trainer on a Hub dataset, then test the base
   * and the fine-tuned checkpoint on the same seeds, as a comparison with the sequential stop.
   */
  readonly train?: FineTuneSpec;
}

export interface FineTuneSpec {
  /** A Hub dataset id, `owner/name`. */
  readonly dataset: string;
  /** The demonstrations to fine-tune on; null for all of them. */
  readonly episodes: readonly number[] | null;
  readonly steps: number;
  readonly batchSize: number;
  /**
   * Launch, moment 3: save a checkpoint every this many steps and test each one on the same starts
   * as the base, so loss and task success can be drawn per checkpoint. Absent or null: only the last.
   */
  readonly checkpointsEvery?: number | null;
}

export interface KernelSources {
  readonly template: string;
  readonly driver: string;
  readonly seq: string;
  readonly audit: string;
  /** K31: the served-policy driver for gymnasium simulators. */
  readonly policyEval: string;
}

/** Episodes per task in one round of a comparison; a stop can only happen between rounds. */
export const ROUND_SIZE = 10;

const OBSERVATION_KEY = /^observation\.[A-Za-z0-9_.]+$/;
const RUN_ID = /^[a-z0-9][a-z0-9-]{2,80}$/;
const EXTRA = /^[a-z0-9][a-z0-9-]*$/;

/** Read the three source files from the repository's `sim` folder (or the packaged copy). */
export async function readKernelSources(simRoot: string): Promise<KernelSources> {
  const [template, driver, seq, audit, policyEval] = await Promise.all([
    readFile(path.join(simRoot, 'kepler_model_test_kernel.py'), 'utf8'),
    readFile(path.join(simRoot, 'kepler_lerobot_eval.py'), 'utf8'),
    readFile(path.join(simRoot, 'kepler_seq.py'), 'utf8'),
    readFile(path.join(simRoot, 'kepler_audit_pusht.py'), 'utf8'),
    readFile(path.join(simRoot, 'kepler_policy_eval.py'), 'utf8'),
  ]);
  return { template, driver, seq, audit, policyEval };
}

/** Why a spec cannot become a job, or null. Checked again here, whatever the caller checked. */
export function kernelSpecRefusal(spec: KernelSpec): string | null {
  if (!RUN_ID.test(spec.runId)) return `"${spec.runId}" is not a run id`;
  if (spec.models.length < 1 || spec.models.length > 2) return 'a test runs one model, or two to compare';
  if (spec.models.length === 2 && spec.models[0]!.label === spec.models[1]!.label) return 'the two models need different labels';
  for (const model of spec.models) {
    if (model.served !== undefined) {
      if (!isServedModel(model.id)) return `"${model.id}" is not a served model address`;
      const map = model.served.obsMap ?? {};
      if (Object.entries(map).some(([to, from]) => !/^[\w./-]{1,96}$/.test(to) || !/^[\w./-]{1,96}(\|(resize:\d{1,4}|uint8|chw|float32))*$/.test(from))) return 'an observation mapping is not two observation names (with optional |resize:N, |uint8, |chw, |float32 steps)';
      if (model.served.replanEvery !== undefined && (!Number.isInteger(model.served.replanEvery) || model.served.replanEvery < 1 || model.served.replanEvery > 100)) return 're-planning must be every 1 to 100 steps';
      /**
       * A token becomes an HTTP header or a ZeroMQ frame, not a line of source: one printable
       * line is the whole shape it may take, so a pasted multi-line block is refused by name
       * here rather than failing inside a request that cannot say what was wrong with it.
       */
      if (model.served.apiToken !== undefined && !/^[\x21-\x7e]{1,4096}$/.test(model.served.apiToken)) {
        return 'a policy server token must be one line of printable characters, at most 4,096';
      }
    } else if (model.local === true) {
      if (!LOCAL_PIN.test(model.revision)) return `${model.id} has no content pin, and a test never runs a checkpoint it cannot name`;
    } else {
      if (!isModelId(model.id)) return `"${model.id}" is not a Hugging Face model id`;
      if (!isRevision(model.revision)) return `${model.id} has no pinned commit, and a test never runs a moving branch`;
    }
    for (const [from, to] of Object.entries(model.renameMap)) {
      if (!OBSERVATION_KEY.test(from) || !OBSERVATION_KEY.test(to)) return `the camera rename ${from} → ${to} is not two observation names`;
    }
  }
  if (!Number.isInteger(spec.episodesPerTask) || spec.episodesPerTask < 1 || spec.episodesPerTask > spec.benchmark.maxEpisodesPerTask) {
    return `${spec.benchmark.title} takes 1 to ${String(spec.benchmark.maxEpisodesPerTask)} episodes per task`;
  }
  if (!Number.isInteger(spec.seed) || spec.seed < 0) return 'the seed must be a whole number from 0';
  if (spec.extras.some((extra) => !EXTRA.test(extra))) return 'an extra is not a package extra name';
  if (spec.train !== undefined) {
    if (spec.models.length !== 1) return 'fine-tuning takes one base model; the fine-tuned one is the second';
    if (!isModelId(spec.train.dataset)) return `"${spec.train.dataset}" is not a Hugging Face dataset id`;
    if (!Number.isInteger(spec.train.steps) || spec.train.steps < 10 || spec.train.steps > 200_000) return 'fine-tuning steps must be 10 to 200,000';
    if (!Number.isInteger(spec.train.batchSize) || spec.train.batchSize < 1 || spec.train.batchSize > 64) return 'the batch size must be 1 to 64';
    if (spec.train.episodes !== null && spec.train.episodes.some((episode) => !Number.isInteger(episode) || episode < 0)) return 'an episode index is not a whole number';
    const every = spec.train.checkpointsEvery;
    if (every !== undefined && every !== null && (!Number.isInteger(every) || every < 10 || every >= spec.train.steps || spec.train.steps / every > 10)) {
      return 'checkpoints are tested every 10 or more steps, at most 10 of them, and fewer than the whole run';
    }
  }
  return null;
}

/** A Python string literal holding `text` (JSON's string syntax is valid Python). */
function pythonString(text: string): string {
  return JSON.stringify(text);
}

function fill(template: string, marker: string, value: string): string {
  const parts = template.split(marker);
  if (parts.length !== 2) throw new Error(`the kernel template has ${String(parts.length - 1)} ${marker} markers, not one`);
  return parts.join(value);
}

/** The request as the job reads it. Exported so a test can see exactly what the job is told. */
export function kernelConfig(spec: KernelSpec): Record<string, unknown> {
  return {
    runId: spec.runId,
    pin: LEROBOT_PIN,
    python: LEROBOT_PYTHON_MIN,
    extras: [...spec.extras],
    benchmark: {
      id: spec.benchmark.id,
      envType: spec.benchmark.envType,
      envTask: spec.benchmark.envTask,
      needsEgl: spec.benchmark.needsEgl,
      hubPath: spec.benchmark.hubPath ?? null,
      gym: spec.benchmark.gym ?? null,
    },
    models: spec.models.map((model) => ({ label: model.label, id: model.id, revision: model.revision, renameMap: { ...model.renameMap }, local: model.local === true, served: model.served ?? null })),
    episodesPerTask: spec.episodesPerTask,
    seed: spec.seed,
    /** One model runs its whole budget at once; a comparison runs in rounds so it can stop early. */
    roundSize: spec.models.length === 2 || spec.train !== undefined ? Math.min(ROUND_SIZE, spec.episodesPerTask) : spec.episodesPerTask,
    confidence: spec.models.length === 2 || spec.train !== undefined ? 0.95 : null,
    train: spec.train === undefined ? null : { ...spec.train, episodes: spec.train.episodes === null ? null : [...spec.train.episodes] },
    keepSuccessVideos: spec.keepSuccessVideos ?? 3,
    device: spec.device ?? 'cuda',
  };
}

export function buildEvalKernel(spec: KernelSpec, sources: KernelSources): string {
  const refused = kernelSpecRefusal(spec);
  if (refused !== null) throw new Error(`no job was built: ${refused}`);
  let text = fill(sources.template, '__KEPLER_CONFIG__', pythonString(JSON.stringify(kernelConfig(spec))));
  text = fill(text, '__KEPLER_DRIVER__', pythonString(sources.driver));
  text = fill(text, '__KEPLER_SEQ__', pythonString(sources.seq));
  text = fill(text, '__KEPLER_AUDIT__', pythonString(sources.audit));
  return fill(text, '__KEPLER_POLICY_EVAL__', pythonString(sources.policyEval));
}
