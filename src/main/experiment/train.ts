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
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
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

  /**
   * The kernel is this account's, not a name baked into the build.
   *
   * `alymaknojiya/kepler-fit-live` is the kernel this was developed against. A stranger's account
   * does not own it, and a push to it is a write to somebody else's namespace. An empty request
   * means the caller has no preference, so the slug comes from the credential that was just read.
   */
  const kernelSlug = request.kernelSlug.trim() === '' ? `${credential.username}/kepler-fit` : request.kernelSlug;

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
    slug: kernelSlug,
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
      kernel: kernelSlug,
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

/**
 * A fit on this machine, when the free tier cannot take the job.
 *
 * The promise is that a sentence becomes a trained policy. The free tier is where that fit *wants*
 * to run, but a product whose only training path is a remote queue has no trained policy on the day
 * the queue refuses, and this build's own record is exactly that: every physics number so far is the
 * scripted controller's, labelled untrained, because Kaggle would not open a session. So the floor is
 * the same floor the rest of this build stands on — `sim/train.py` on the run's own generated dataset,
 * on this machine, on the CPU — and the sentence it returns says it is that and not a GPU.
 *
 * It is a separate process for the same reason the simulator is: torch does not belong in the
 * application, and a fit that dies must not take the window with it.
 */
export interface LocalFitRequest {
  /** The run's own LeRobot dataset, `folder/dataset`, which this fit reads the demonstrations from. */
  readonly dataset: string;
  /** The run's folder. The fit writes `fit/checkpoint.json` and `fit/run.json`, as the kernel does. */
  readonly folder: string;
  /** An interpreter that can read parquet and has torch, or numpy at the floor. */
  readonly python: string;
  readonly simRoot: string;
  readonly epochs: number;
  readonly hidden: number;
  readonly seed: number;
}

export interface LocalFitPort {
  (request: LocalFitRequest): Promise<TrainingAnswer>;
}

/**
 * Epochs the local fit runs, which is deliberately not the free tier's forty.
 *
 * Forty epochs is a GPU session budget: it is what fits inside a shared card's ten minutes. On this
 * machine the same 19,200 samples cost about eleven seconds for four hundred, and forty was measured
 * to leave the fit at four times the loss (0.0052 against 0.0014) and a checkpoint that scored **0 of
 * 5** held-out scenes in the kinematic rollout where the four-hundred-epoch fit scored **5 of 5**.
 * The recipe with a recorded result behind it is four hundred epochs with 128 hidden units, lr 0.005
 * and two hundredths of a radian of input noise; that is what this floor runs.
 */
export const LOCAL_FIT_EPOCHS = 400;

const exec = promisify(execFile);

export async function fitLocally(request: LocalFitRequest): Promise<TrainingAnswer> {
  const out = path.join(request.folder, 'fit');
  await mkdir(out, { recursive: true });
  const checkpointFile = path.join(out, 'checkpoint.json');
  const recordFile = path.join(out, 'run.json');
  const started = Date.now();
  let stdout = '';
  let stderr = '';
  try {
    const answer = await exec(
      request.python,
      [
        path.join(request.simRoot, 'sim', 'train.py'),
        '--dataset',
        request.dataset,
        '--epochs',
        String(Math.max(request.epochs, LOCAL_FIT_EPOCHS)),
        '--hidden',
        String(request.hidden),
        '--lr',
        '0.005',
        '--input-noise',
        '0.02',
        '--seed',
        String(request.seed),
        '--out',
        checkpointFile,
        '--run-record',
        recordFile,
      ],
      { cwd: request.simRoot, maxBuffer: 16 * 1024 * 1024 },
    );
    stdout = answer.stdout;
    stderr = answer.stderr;
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    const written = (error as { stderr?: string }).stderr ?? stderr;
    const tail = written.trim().split('\n').filter((line) => line.trim() !== '').slice(-1)[0] ?? '';
    return refused('local-fit-failed', `the fit on this machine did not run: ${said}${tail === '' ? '' : ` · ${tail}`}`, {
      python: request.python,
      dataset: request.dataset,
    });
  }

  let start: Record<string, unknown> | null = null;
  let done: Record<string, unknown> | null = null;
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue;
    let row: Record<string, unknown>;
    try {
      row = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (row['kind'] === 'start') start = row;
    if (row['kind'] === 'done') done = row;
  }
  const checkpoint = await readFile(checkpointFile).catch(() => null);
  if (checkpoint === null || done === null) {
    return refused('local-fit-failed', `the fit on this machine ran and wrote no checkpoint, so there are no weights to evaluate: ${path.relative(process.cwd(), checkpointFile)}`, {
      python: request.python,
      dataset: request.dataset,
      start,
    });
  }
  const runText = await readFile(recordFile, 'utf8').catch(() => null);
  let run: Record<string, unknown> | null = null;
  try {
    run = runText === null ? null : (JSON.parse(runText) as Record<string, unknown>);
  } catch {
    run = null;
  }
  const backend = String(done['backend'] ?? run?.['backend'] ?? 'unknown');
  const device = String(done['device'] ?? run?.['device'] ?? 'cpu');
  const torch = run?.['torch'];
  const samples = Number(run?.['samples'] ?? start?.['samples'] ?? 0);
  const wall = Number(run?.['wallMs'] ?? Date.now() - started) / 1000;
  const first = run?.['firstLoss'] ?? '?';
  const last = run?.['lastLoss'] ?? done['loss'] ?? '?';
  const place = `${backend}${typeof torch === 'string' ? ` ${torch}` : ''} on ${device}`;
  return {
    status: 'ran',
    sentence: `fitted on this machine, on the run's own dataset: ${samples} samples, ${String(run?.['epochs'] ?? Math.max(request.epochs, LOCAL_FIT_EPOCHS))} epochs, loss ${String(first)} → ${String(last)}, ${wall.toFixed(1)} s · ${place} · no GPU, no network, no spend · checkpoint ${sha256(checkpoint).slice(0, 20)}…`,
    data: {
      machine: 'this machine',
      python: request.python,
      dataset: request.dataset,
      backend,
      device,
      torch: torch ?? null,
      run,
      hours: 0,
    },
    policyName: `bc-mlp/1 · ${place}`,
    checkpointHash: sha256(checkpoint),
    checkpointText: checkpoint.toString('utf8'),
    run,
    hours: 0,
  };
}

/**
 * A checkpoint the caller already has, read as this step's answer.
 *
 * The evaluation may be asked to score weights this run did not train — the owner's own fit, a fit
 * collected from an earlier run — and the one thing it must not do with a path is fall back to the
 * scripted controller when the path is wrong. Absence is a refusal here so the evaluation step can
 * refuse in its own words rather than score a plan and call it a policy.
 */
export async function readCheckpointAnswer(file: string): Promise<TrainingAnswer> {
  const bytes = await readFile(file).catch((error: unknown) => {
    void error;
    return null;
  });
  if (bytes === null) {
    return refused('checkpoint-absent', `the checkpoint this run was asked to evaluate is absent at ${file}: nothing is readable there`, { checkpoint: file });
  }
  let described: Record<string, unknown> = {};
  try {
    described = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  } catch {
    described = {};
  }
  const backend = String(described['backend'] ?? 'an unnamed backend');
  const device = String(described['device'] ?? 'an unnamed device');
  const card = typeof described['card'] === 'string' ? ` on ${described['card']}` : '';
  return {
    status: 'ran',
    sentence: `evaluating the checkpoint at ${file} (${sha256(bytes).slice(0, 20)}…), ${backend} on ${device}${card}, which this run did not train`,
    data: {
      checkpoint: {
        path: file,
        sha256: sha256(bytes),
        backend,
        device,
        observation: described['observation'] ?? null,
        inputs: described['inputs'] ?? null,
      },
      hours: 0,
    },
    policyName: `bc-mlp/1 · ${backend} on ${device}${card}`,
    checkpointHash: sha256(bytes),
    checkpointText: bytes.toString('utf8'),
    run: null,
    hours: 0,
  };
}
