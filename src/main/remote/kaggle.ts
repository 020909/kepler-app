/**
 * Kaggle as a backend: submit a kernel, poll it, collect what it wrote.
 *
 * Every endpoint and parameter here was read off the live API with a real token before anything was
 * pushed, because the documentation and the wire disagreed twice: kernels reject basic auth with a
 * `401` while datasets accept it, and the status endpoint takes `userName` and `kernelSlug` rather
 * than `user` and `kernel`. What is still unverified is the push body — a push spends a person's
 * quota and it is sent once, deliberately, with its body reviewed first.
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
  /** The runner's own source, embedded in the kernel so both sides run the same protocol. */
  readonly runner: string;
  /**
   * The trainer's source. When it is here the kernel is a fit rather than a rollout: it generates
   * its own episodes with the same runner and then trains on them, so a GPU job needs no dataset
   * upload and hands back a checkpoint.
   */
  readonly trainer?: string | undefined;
  readonly title?: string | undefined;
  readonly private?: boolean | undefined;
  readonly gpu?: boolean | undefined;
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

/**
 * The kernel a rollout becomes: **the same runner, shipped as source**.
 *
 * A remote job is the same job in different clothes, so the kernel does not reimplement the
 * protocol — it writes `sim/rollout.py` to the working directory from the text this application
 * already has and runs it. A second implementation on the other side of a network is a second
 * opinion about what a take is.
 *
 * The download size is the reason `enableInternet` is true: three pinned packages install before
 * the environment exists, and without internet the job fails at the first import.
 */
export function kernelSource(job: RemoteJob, runnerText: string): string {
  const lines = [
    'import subprocess, sys, pathlib',
    'subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gymnasium==1.0.0", "numpy<2", "gym-pusht==0.1.8"], check=True)',
    `RUNNER = ${JSON.stringify(runnerText)}`,
    'pathlib.Path("rollout.py").write_text(RUNNER)',
    `args = [sys.executable, "rollout.py", "--episodes", "${job.episodes}", "--seed", "${job.seed}", "--policy", "${job.policy}", "--out", "."]`,
    'raise SystemExit(subprocess.run(args).returncode)',
  ];
  return lines.join('\n');
}

/**
 * The kernel a fit becomes: the same two scripts, in the order a loop runs them.
 *
 * A fit needs takes, and the takes are not on the service — pushing a person's folder as a dataset
 * is a second upload path, so the kernel generates its own episodes on the GPU it was given and
 * trains on those. Both scripts travel as source, so neither side has a second implementation of
 * what an episode or a fit is, and the checkpoint comes back as an output file like any other.
 */
export function fitKernelSource(job: RemoteJob, sources: { readonly rollout: string; readonly trainer: string }): string {
  const epochs = job.params['epochs'] ?? 5;
  return [
    'import subprocess, sys, pathlib',
    'subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gymnasium==1.0.0", "numpy<2", "gym-pusht==0.1.8"], check=True)',
    `pathlib.Path("rollout.py").write_text(${JSON.stringify(sources.rollout)})`,
    `pathlib.Path("train.py").write_text(${JSON.stringify(sources.trainer)})`,
    `roll = subprocess.run([sys.executable, "rollout.py", "--episodes", "${job.episodes}", "--seed", "${job.seed}", "--policy", "${job.policy}", "--out", "."])`,
    'if roll.returncode != 0: raise SystemExit(roll.returncode)',
    `raise SystemExit(subprocess.run([sys.executable, "train.py", "--takes", ".", "--epochs", "${epochs}", "--out", "checkpoint.json"]).returncode)`,
  ].join('\n');
}

/**
 * The status words this build knows. Anything else is reported, not classified.
 *
 * `complete` and `error` were read off the live API. The queued and running words are the ones the
 * CLI's own documentation implies and have not been observed here, which is exactly why an
 * unrecognised string leaves the attempt running with the word in its note.
 */
const STATE_OF: Readonly<Record<string, RemoteReport['state'] | undefined>> = {
  queued: 'queued',
  running: 'running',
  complete: 'complete',
  error: 'failed',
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

  /**
   * One call to the kernel API, authenticated with a bearer token.
   *
   * Basic auth is what a dataset call accepts and a kernel call refuses: the same key returned
   * `401 {"code":401,"message":"Unauthenticated"}` on `/kernels/list` and `200` on
   * `/datasets/list` in the same second. A `401` here therefore means the shape of the auth is
   * wrong, not that the credential is bad, and the sentence says so.
   */
  private async call(pathname: string, init: RequestInit, credential: KaggleCredential): Promise<Response> {
    const send = this.options.fetch ?? fetch;
    const answer = await send(`${this.options.endpoint ?? ENDPOINT}${pathname}`, {
      ...init,
      headers: {
        ...init.headers,
        authorization: `Bearer ${credential.key}`,
        'content-type': 'application/json',
      },
    });
    if (answer.status === 401) {
      throw new Error(
        'Kaggle answered 401: this endpoint does not accept the auth this call sent. A bearer token works for kernels and basic works for datasets, so a 401 here is an auth shape error rather than a bad credential',
      );
    }
    return answer;
  }

  async submit(job: RemoteJob, outFolder: string): Promise<{ foreignId: string; report: RemoteReport }> {
    const credential = await this.credentials;
    /**
     * **snake_case, exactly.** The API ignores a camelCase body without complaining: a push with
     * `newTitle: false` answered `200` and created a kernel called `false`, which is a worse failure
     * than a rejection because it looks like success.
     */
    const body = JSON.stringify({
      slug: this.options.slug,
      new_title: this.options.title ?? `Kepler rollout ${job.episodes} episodes`,
      text:
        this.options.trainer === undefined
          ? kernelSource(job, this.options.runner)
          : fitKernelSource(job, { rollout: this.options.runner, trainer: this.options.trainer }),
      language: 'python',
      kernel_type: 'script',
      is_private: this.options.private ?? true,
      enable_gpu: this.options.gpu ?? false,
      /** The job installs three pinned packages before it runs anything. */
      enable_internet: true,
      dataset_data_sources: [],
    });
    const answer = await this.call('/kernels/push', { method: 'POST', body }, credential).catch((error: unknown) => {
      throw new Error(redact(`could not submit to Kaggle: ${String(error)}`, [credential.key]));
    });
    if (!answer.ok) {
      const text = redact(await answer.text().catch(() => ''), [credential.key]);
      throw new Error(`Kaggle answered ${answer.status}: ${text.slice(0, 300)}`);
    }
    /**
     * A `200` is not a success here. A push with no `newTitle` answers `200` and
     * `{"error":"New kernels must have a title specified","hasError":true}`, and one with
     * `newTitle: false` answers `200` and creates a kernel literally called `false` — so the field
     * that decides is `hasError`, and a wrong artefact is worse than a rejection.
     */
    const receipt = (await answer.json().catch(() => null)) as { hasError?: unknown; error?: unknown; ref?: unknown } | null;
    if (receipt !== null && receipt.hasError === true) {
      throw new Error(redact(`Kaggle refused the push: ${String(receipt.error ?? 'no reason given')}`, [credential.key]));
    }
    void outFolder;
    return { foreignId: this.options.slug, report: { state: 'queued', note: `pushed ${this.options.slug} to Kaggle` } };
  }

  /**
   * Ask how the job is doing, and collect it when it says it is done.
   *
   * A status word this code has never seen is **reported rather than classified**: it travels in
   * the note and leaves the attempt running, because a table that maps an unknown word to `failed`
   * will one day call a finished job a failure. `complete` and `error` are the two the API has
   * shown; the rest are guesses and are treated as such.
   */
  async poll(foreignId: string): Promise<RemoteReport> {
    const credential = await this.credentials;
    const [owner, slug] = foreignId.split('/');
    const query = `userName=${encodeURIComponent(owner ?? '')}&kernelSlug=${encodeURIComponent(slug ?? '')}`;
    const status = await this.call(`/kernels/status?${query}`, { method: 'GET' }, credential);
    if (!status.ok) {
      /** Not being able to ask is not the same as the job being gone; the launcher decides that. */
      throw new Error(`Kaggle answered ${status.status} about ${foreignId}`);
    }
    const parsed = (await status.json()) as { status?: unknown; failureMessage?: unknown };
    const word = String(parsed.status ?? '');
    const state = STATE_OF[word];
    if (state === undefined) {
      return { state: 'running', note: `Kaggle says ${word === '' ? 'nothing' : word}, which this build does not recognise` };
    }
    if (state !== 'complete') {
      const failure = typeof parsed.failureMessage === 'string' && parsed.failureMessage !== '' ? `: ${parsed.failureMessage}` : '';
      return { state, note: `Kaggle says ${word}${failure}` };
    }
    const output = await this.call(`/kernels/output?${query}`, { method: 'GET' }, credential);
    if (!output.ok) {
      return { state: 'running', note: `the job is complete but its output was answered ${output.status}` };
    }
    const download = this.options.fetch ?? fetch;
    const files = await takeFiles(await output.json().catch(() => null), credential.key, async (url) => {
      const answer = await download(url, { headers: { authorization: `Bearer ${credential.key}` } });
      if (answer.ok) return answer.text();
      /** The URLs are signed; a plain fetch is the second attempt rather than a retry loop. */
      const plain = await download(url);
      return plain.ok ? plain.text() : null;
    });
    return { state: 'complete', note: 'the job finished', files };
  }
}

/**
 * The take files a job produced.
 *
 * The output call answers `files: [{ url }]` — **URLs, not inline content** — so a take is a second
 * download per file and the caller supplies the fetch. Only names that look like takes survive: a
 * remote job does not get to choose a path on this disk, and every body is redacted before it is
 * written.
 */
export async function takeFiles(
  output: unknown,
  secret: string,
  download: (url: string) => Promise<string | null>,
): Promise<{ name: string; text: string }[]> {
  const listed = (output as { files?: unknown } | null)?.files;
  const list = Array.isArray(listed) ? listed : [];
  const takes: { name: string; text: string }[] = [];
  for (const entry of list) {
    const record = entry as { name?: unknown; nameNullable?: unknown; url?: unknown; urlNullable?: unknown; content?: unknown };
    const name =
      typeof record.name === 'string' ? record.name : typeof record.nameNullable === 'string' ? record.nameNullable : null;
    const url = typeof record.url === 'string' ? record.url : typeof record.urlNullable === 'string' ? record.urlNullable : null;
    /** A take is named by its episode; anything else in the output is somebody's log. */
    const guessed = name ?? (url === null ? null : decodeURIComponent(url.split('/').pop() ?? ''));
    if (guessed === null || !/^episode-\d+\.json$/.test(guessed)) continue;
    const text =
      typeof record.content === 'string'
        ? record.content
        : url === null
          ? null
          : await download(url).catch(() => null);
    if (text === null) continue;
    takes.push({ name: guessed, text: redact(text, [secret]) });
  }
  return takes;
}
