/**
 * The fine-tune, actually submitted: dataset up, kernel onto a free-tier GPU, checkpoint home.
 *
 * This is the step the loop could not finish. It refused twice over — no credential it could read,
 * and no way to put the generated dataset on the service — and both refusals are now paths rather
 * than sentences:
 *
 * 1. **The dataset is uploaded** as a Kaggle Dataset (`uploadDataset`), which the kernel mounts under
 *    `/kaggle/input/`. The slug is derived from the scene and the seed, so the second run of one
 *    scene is a new **version** of the same dataset rather than a failure to create it again.
 * 2. **The quota is read before anything is spent.** `readQuota` counts the GPU sessions this book
 *    already holds, and a run that does not fit the week is refused with the hours it would need and
 *    the hours that are left — the same sentence the sweep's button uses, from one implementation.
 * 3. **The job is submitted through the launcher**, so the attempt is in the book with its `gpu` flag
 *    and its start and end: that is what makes this run's hours count towards the next refusal
 *    rather than being invisible to it.
 * 4. **The checkpoint comes home through the driver's own collector** and is hashed here, so the pin
 *    in the claim is the bytes that were verified on arrival.
 *
 * What travels out is the token, in an `Authorization` header. Nothing else does.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { KaggleCredential } from '../credentials/index.ts';
import { readKaggleCredential } from '../remote/kaggle.ts';
import { uploadDataset, type DatasetUpload } from '../remote/dataset.ts';
import { KaggleDriver } from '../remote/kaggle.ts';
import { RemoteLauncher } from '../remote/index.ts';
import { readQuota } from '../quota/index.ts';
import { quotaRefusal, formatHours, type QuotaWindow } from '../../shared/quota.ts';
import { AttemptBook } from '../attempts/index.ts';
import { simScripts } from '../sim/index.ts';
import type { ScenePlan } from '../../shared/scene.ts';

/** How long a submitted fit may run before this gives up asking. */
export const FIT_DEADLINE_MS = Number(process.env['KEPLER_FIT_DEADLINE_MS'] ?? 45 * 60 * 1000);

/** How often the service is asked. Fifteen seconds is a poll, not a spin. */
export const FIT_POLL_MS = Number(process.env['KEPLER_FIT_POLL_MS'] ?? 15_000);

/** What a training attempt answers: whether a checkpoint came home, or exactly why none could. */
export interface TrainingAnswer {
  readonly status: 'ran' | 'refused';
  readonly sentence: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly policyName: string;
  readonly checkpointHash: string | null;
  /** The checkpoint as text, when one came home. The evaluation reads it from here. */
  readonly checkpointText: string | null;
  /** What the job said about itself: the card, the torch build, the input and the wall clock. */
  readonly run: Readonly<Record<string, unknown>> | null;
  /** The GPU hours this attempt held a session for, which is what the quota counts. */
  readonly hours: number | null;
}

export interface TrainingPort {
  (request: TrainingRequest): Promise<TrainingAnswer>;
}

export interface TrainingRequest {
  readonly plan: ScenePlan;
  /** The run's own folder. The dataset is `folder/dataset`, the checkpoint lands under `folder/fit`. */
  readonly folder: string;
  /** The kernel's slug, `owner/name`. Its title is derived from it by the driver. */
  readonly kernelSlug: string;
  readonly datasetSlug: string;
  readonly epochs: number;
  readonly episodes: number;
  readonly seed: number;
  /** Where `attempts.db` lives, which is where the quota is counted from. */
  readonly profile: string;
  /** A checkout or bundle root that holds `sim/`. */
  readonly simRoot: string;
  /** The plan hash, which names the dataset deterministically. */
  readonly planHash: string;
}

const sha256 = (bytes: Buffer): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

/** The card, in the words the record will carry: a name, or the fact that none was used. */
function cardOf(run: Record<string, unknown> | null): string {
  const card = run?.['card'];
  if (typeof card === 'string' && card !== '') return card;
  const backend = run?.['backend'];
  const device = run?.['device'];
  return typeof backend === 'string' ? `${String(device)} (${backend})` : 'a card the job did not name';
}

/**
 * Upload the generated dataset and fit a policy on it, on Kaggle's free tier.
 *
 * Every branch that cannot proceed says what is missing and where, and nothing is submitted on a
 * guess. The `status: 'refused'` answer is the caller's signal to evaluate the untrained baseline
 * instead — and to say, in the number's own label, that that is what it is.
 */
export async function trainOnKaggle(request: TrainingRequest, options: { readonly fetch?: typeof fetch } = {}): Promise<TrainingAnswer> {
  const started = Date.now();
  const book = new AttemptBook({ file: path.join(request.profile, 'attempts.db') });
  const datasetRoot = path.join(request.folder, 'dataset');
  const dataset = await stat(datasetRoot).catch(() => null);
  if (dataset === null || !dataset.isDirectory()) {
    return refused('no-dataset', `training did not run: ${datasetRoot} does not exist, so the fit would have nothing of this run's to train on`);
  }

  let credential: KaggleCredential;
  try {
    credential = await readKaggleCredential();
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    return refused('no-credential', `training did not run: ${said}`);
  }

  const quota: QuotaWindow = readQuota(book);
  const hours = quota.hoursPerRun;
  const quotaSentence = quotaRefusal(quota, hours, `this fine-tune (${request.epochs} epochs)`);
  if (quotaSentence !== null) {
    return refused('quota', `training did not run: ${quotaSentence}`, { quota, hoursNeeded: hours });
  }

  let uploaded: DatasetUpload;
  try {
    uploaded = await uploadDataset({
      root: datasetRoot,
      credential,
      slug: request.datasetSlug,
      title: `Kepler ${request.planHash.slice(0, 12)} generated set`,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    return refused('dataset-upload', `training did not run: the dataset could not be uploaded: ${said}`, { datasetSlug: request.datasetSlug });
  }

  const scripts = simScripts({ packaged: false, root: request.simRoot });
  const driver = new KaggleDriver({
    slug: request.kernelSlug,
    runner: await readFile(scripts.rollout, 'utf8'),
    trainer: await readFile(scripts.train, 'utf8'),
    dataset: uploaded.ref,
    gpu: true,
    credential: async () => credential,
  });
  const launcher = new RemoteLauncher({ book, driver, secrets: await driver.secrets() });

  const attemptId = `experiment-${request.planHash.slice(0, 8)}-${request.seed}-${started}`;
  const outFolder = path.join(request.folder, 'fit', attemptId);
  const configFile = path.join(outFolder, 'fit.json');
  /** The folder exists before the config is written into it: the launcher makes it, and this runs first. */
  await mkdir(outFolder, { recursive: true });
  await writeFile(configFile, `${JSON.stringify({ request, dataset: uploaded }, null, 2)}\n`);

  let record = await launcher.submit(
    attemptId,
    {
      env: 'kepler/demonstrate',
      episodes: request.episodes,
      seed: request.seed,
      policy: 'checkpoint',
      gpu: true,
      /** The width and the step, because forty epochs at the wrong rate fits a constant. */
      params: { epochs: request.epochs, hidden: 128, lr: 0.005 },
    },
    outFolder,
    configFile,
  );
  const ended = (): boolean => record.state === 'exited' || record.state === 'refused' || record.state === 'unknown';
  let lastNote = record.note ?? '';
  let unchanged = 0;
  while (!ended() && Date.now() - started < FIT_DEADLINE_MS) {
    await new Promise((resolve) => setTimeout(resolve, FIT_POLL_MS));
    record = await launcher.poll(attemptId);
    /**
     * A **running** job that says the same thing forty times is stuck. A queued one is waiting for a
     * card, and the free tier's queue is measured in tens of minutes: the first T4 fit sat in it for
     * ten minutes and a state-agnostic counter here called that a stall, ending an attempt that was
     * about to run. A queued job's bound is the deadline below, not a poll count.
     */
    if (record.state === 'running' && (record.note ?? '') === lastNote) unchanged += 1;
    else unchanged = 0;
    lastNote = record.note ?? '';
    if (unchanged >= 40) break;
  }

  const checkpointFile = path.join(outFolder, 'checkpoint.json');
  const checkpoint = await readFile(checkpointFile).catch(() => null);
  const runText = await readFile(path.join(outFolder, 'run.json'), 'utf8').catch(() => null);
  const run = runText === null ? null : (JSON.parse(runText) as Record<string, unknown>);
  const held = (Date.now() - started) / 3_600_000;

  if (checkpoint === null || record.state !== 'exited') {
    return {
      status: 'refused',
      sentence: `training did not finish: the job ended ${record.state} after ${formatHours(held)} h, and ${checkpoint === null ? 'no checkpoint came home' : 'a checkpoint came home but the job did not exit'}: ${record.note ?? 'the service gave no note'}`,
      data: {
        reason: record.state === 'exited' ? 'no-checkpoint' : 'job-failed',
        attempt: attemptId,
        state: record.state,
        note: record.note ?? null,
        dataset: uploaded.ref,
        hours: held,
        quota: readQuota(book),
      },
      policyName: 'no checkpoint',
      checkpointHash: null,
      checkpointText: null,
      run,
      hours: held,
    };
  }

  const description = run === null ? null : (run['source'] as Record<string, unknown> | undefined);
  const card = cardOf(run);
  const generated = description?.['kind'] === 'generated';
  return {
    status: 'ran',
    sentence: `a fit trained on the ${uploaded.files}-file ${generated ? 'generated ' : ''}dataset ${uploaded.ref}${uploaded.newVersion ? ' (a new version)' : ''} on ${card}: ${String(run?.['samples'] ?? '?')} samples, ${String(run?.['epochs'] ?? request.epochs)} epochs, loss ${String(run?.['firstLoss'] ?? '?')} → ${String(run?.['lastLoss'] ?? '?')}, ${((Number(run?.['wallMs'] ?? 0) || 0) / 1000).toFixed(1)} s on the card and ${formatHours(held)} h of the free tier's week from submit to collect · checkpoint ${sha256(checkpoint).slice(0, 20)}…`,
    data: {
      attempt: attemptId,
      dataset: { ref: uploaded.ref, files: uploaded.files, bytes: uploaded.bytes, generated, newVersion: uploaded.newVersion },
      kernel: request.kernelSlug,
      card,
      torch: run?.['torch'] ?? null,
      run,
      hours: held,
      quota: readQuota(book),
    },
    policyName: `bc-mlp/1 · ${String(run?.['backend'] ?? 'torch')} ${String(run?.['torch'] ?? '?')} on ${card}`,
    checkpointHash: sha256(checkpoint),
    checkpointText: checkpoint.toString('utf8'),
    run,
    hours: held,
  };
}

function refused(reason: string, sentence: string, data: Readonly<Record<string, unknown>> = {}): TrainingAnswer {
  return { status: 'refused', sentence, data: { reason, ...data }, policyName: 'no checkpoint', checkpointHash: null, checkpointText: null, run: null, hours: null };
}
