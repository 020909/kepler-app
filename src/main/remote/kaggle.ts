/**
 * Kaggle as a backend: submit a kernel, poll it, collect what it wrote.
 *
 * **The network paths here are unverified.** They are written against the API as documented and
 * they are the shape the stub already proves, but no submission has been made with a real
 * credential yet, and code that has never run is not evidence. The first real submission is its own
 * step, and this note goes when it passes.
 *
 * The rule that is not deferred is the credential's: it is read from the environment or from the
 * user's own `~/.kaggle/kaggle.json`, it never appears in an argv, a take, a bundle or a log, and
 * anything the service says is redacted before it is written down. A service's error message is
 * exactly where a key leaks.
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { RemoteDriver, RemoteJob, RemoteReport } from '../../shared/remote.ts';
import { redact } from '../../shared/remote.ts';

export interface KaggleCredential {
  readonly username: string;
  /** Never logged, never stored in a record, redacted out of anything a service says. */
  readonly key: string;
}

export interface KaggleOptions {
  readonly slug: string;
  /** Defaults to the environment, then the user's own kaggle.json. */
  readonly credential?: () => Promise<KaggleCredential>;
  readonly fetch?: typeof fetch;
  /** Injected so a test can watch what is sent without a network. */
  readonly endpoint?: string;
}

const ENDPOINT = 'https://www.kaggle.com/api/v1';

/**
 * Every host this driver is allowed to reach.
 *
 * Exported because a test asserts it, rather than a test retyping it: a third host added tomorrow
 * has to be added here, and the assertion that the driver contacts nothing else then fails on the
 * code that changed instead of quietly joining a list nobody re-read.
 */
export const KAGGLE_HOSTS: readonly string[] = ['www.kaggle.com', 'www.kaggleusercontent.com'];

/**
 * The credential, or a sentence naming what is missing.
 *
 * The refusal never echoes a partial key: a person who pasted the wrong variable needs to know
 * which variable, not which characters survived.
 */
export async function readKaggleCredential(root = homedir()): Promise<KaggleCredential> {
  const user = process.env['KAGGLE_USERNAME'];
  const key = process.env['KAGGLE_KEY'];
  if (user !== undefined && key !== undefined && user !== '' && key !== '') {
    return { username: user, key };
  }
  const file = path.join(root, '.kaggle', 'kaggle.json');
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) {
    throw new Error(`no Kaggle credential: set KAGGLE_USERNAME and KAGGLE_KEY, or write ${file}`);
  }
  const parsed = JSON.parse(text) as { username?: unknown; key?: unknown };
  if (typeof parsed.username !== 'string' || typeof parsed.key !== 'string') {
    throw new Error(`${file} carries no username and key`);
  }
  return { username: parsed.username, key: parsed.key };
}

/** The kernel source a rollout becomes, so the remote job is the same job in different clothes. */
export function kernelSource(job: RemoteJob): string {
  return [
    'import json, subprocess, sys',
    'subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gym-pusht==0.1.8", "gymnasium==1.0.0", "numpy<2"], check=True)',
    `args = ["python", "rollout.py", "--episodes", "${job.episodes}", "--seed", "${job.seed}", "--policy", "${job.policy}", "--out", "."]`,
    'subprocess.run(args, check=True)',
  ].join('\n');
}

const STATE_OF: Readonly<Record<string, RemoteReport['state']>> = {
  queued: 'queued',
  running: 'running',
  complete: 'complete',
  error: 'failed',
  failed: 'failed',
  cancelled: 'failed',
};

export class KaggleDriver implements RemoteDriver {
  readonly name = 'kaggle';
  private readonly options: KaggleOptions;
  private readonly credentials: Promise<KaggleCredential>;

  constructor(options: KaggleOptions) {
    this.options = options;
    this.credentials = (options.credential ?? (() => readKaggleCredential()))();
  }

  /** Everything that must never appear in a record, for the launcher to redact with. */
  async secrets(): Promise<readonly string[]> {
    const credential = await this.credentials.catch(() => null);
    return credential === null ? [] : [credential.key];
  }

  private async call(pathname: string, init: RequestInit, credential: KaggleCredential): Promise<Response> {
    const send = this.options.fetch ?? fetch;
    return send(`${this.options.endpoint ?? ENDPOINT}${pathname}`, {
      ...init,
      headers: {
        ...init.headers,
        authorization: `Basic ${Buffer.from(`${credential.username}:${credential.key}`).toString('base64')}`,
        'content-type': 'application/json',
      },
    });
  }

  async submit(job: RemoteJob, outFolder: string): Promise<{ foreignId: string; report: RemoteReport }> {
    const credential = await this.credentials;
    const body = JSON.stringify({
      slug: this.options.slug,
      newTitle: false,
      text: kernelSource(job),
      language: 'python',
      kernelType: 'script',
      isPrivate: true,
      enableGpu: false,
      datasetDataSources: [],
    });
    const answer = await this.call('/kernels/push', { method: 'POST', body }, credential).catch((error: unknown) => {
      throw new Error(redact(`could not submit to Kaggle: ${String(error)}`, [credential.key]));
    });
    if (!answer.ok) {
      const text = redact(await answer.text().catch(() => ''), [credential.key]);
      throw new Error(`Kaggle answered ${answer.status}: ${text.slice(0, 300)}`);
    }
    void outFolder;
    return { foreignId: this.options.slug, report: { state: 'queued', note: `pushed ${this.options.slug} to Kaggle` } };
  }

  async poll(foreignId: string): Promise<RemoteReport> {
    const credential = await this.credentials;
    const status = await this.call(`/kernels/status?kernel=${encodeURIComponent(foreignId)}`, { method: 'GET' }, credential);
    if (!status.ok) {
      /** Not being able to ask is not the same as the job being gone; the launcher decides that. */
      throw new Error(`Kaggle answered ${status.status} about ${foreignId}`);
    }
    const parsed = (await status.json()) as { status?: unknown };
    const state = STATE_OF[String(parsed.status ?? '')] ?? 'running';
    if (state !== 'complete') {
      return { state, note: `Kaggle says ${String(parsed.status ?? 'nothing')}` };
    }
    const output = await this.call(`/kernels/output/${encodeURIComponent(foreignId)}`, { method: 'GET' }, credential);
    if (!output.ok) {
      return { state: 'running', note: `the job is complete but its output was answered ${output.status}` };
    }
    const files = (await output.json()) as unknown;
    return { state: 'complete', note: 'the job finished', files: takeFiles(files, credential.key) };
  }
}

/**
 * The take files a job produced, read out of whatever shape the service answered in.
 *
 * Only names that look like takes survive: a remote job does not get to choose a path on this
 * disk, and every body is redacted before it is written.
 */
export function takeFiles(files: unknown, secret: string): { name: string; text: string }[] {
  const list = Array.isArray(files) ? files : [];
  const takes: { name: string; text: string }[] = [];
  for (const entry of list) {
    const record = entry as { name?: unknown; ref?: unknown; content?: unknown };
    const name = typeof record.name === 'string' ? record.name : null;
    const text = typeof record.content === 'string' ? record.content : null;
    if (name === null || text === null || !/^episode-\d+\.json$/.test(name)) continue;
    takes.push({ name, text: redact(text, [secret]) });
  }
  return takes;
}
