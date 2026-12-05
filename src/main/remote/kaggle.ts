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
import { ARTEFACT_RECORD, parseArtefactManifest, type ArtefactEntry, type ArtefactManifest } from '../../shared/artefact.ts';
import type { RemoteDriver, RemoteJob, RemoteReport } from '../../shared/remote.ts';
import { isOutputFile, redact } from '../../shared/remote.ts';
import { PUSHED_ROLLOUT, PUSHED_TRAINER, codeRevision, revisionCheck } from './revision.ts';

export type { KaggleCredential } from '../credentials/index.ts';
import type { KaggleCredential } from '../credentials/index.ts';
import { keychainCredential, environmentCredential } from '../credentials/index.ts';
import type { KeychainRun } from '../keychain/index.ts';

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
  /**
   * The kernel's whole source, pushed as written (K31).
   *
   * A model test is not Kepler's runner or trainer: it is LeRobot's own evaluator behind a script
   * that installs the pinned version and records what ran. When this is here it is the kernel, and
   * `runner`/`trainer` are not used to build one.
   */
  readonly kernelText?: string | undefined;
  /**
   * A dataset this kernel reads its episodes from, as `owner/slug`.
   *
   * It goes out as the push's `datasetDataSources`, which is what mounts the folder under
   * `/kaggle/input/` on the running kernel. Without it the kernel generates its own episodes, which
   * is the fallback and not the path: a fit that trained on the service's own draws is a fit on a
   * different task from the one the person typed.
   */
  readonly dataset?: string | undefined;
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
 * The title a slug becomes, because Kaggle derives the other way round.
 *
 * A push whose `slug` names a kernel that does not exist yet **creates one named after its title**
 * and ignores the slug: asking for `alymaknojiya/kepler-fit-live` with the title `Kepler fit 10
 * episodes` created `alymaknojiya/kepler-fit-10-episodes`, answered `200` with no error, and left the
 * driver polling a kernel that was never created. Keeping the title a humanisation of the slug is
 * what makes the ref the push returns the one that was asked for.
 */
export function titleFor(slug: string): string {
  const last = slug.split('/').pop() ?? slug;
  const words = last.replace(/[-_]+/g, ' ').replace(/^kepler /i, '').trim();
  return `Kepler ${words}`;
}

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
 * Three paths, in the order a person's own comes before a developer's: the environment (how this
 * build was tested), the keychain (how a person who installed the dmg adds theirs), and the
 * `kaggle.json` a command line tool would have left behind. The refusal names all three, because a
 * refusal that names one is a refusal that sends somebody down the wrong path.
 *
 * It never echoes a partial key: a person who pasted the wrong value needs to know which path is
 * empty, not which characters survived.
 */
export async function readKaggleCredential(root = homedir(), run?: KeychainRun): Promise<KaggleCredential> {
  const carried = environmentCredential();
  if (carried !== null) return carried;
  const stored = await keychainCredential(run);
  if (stored !== null) return stored;
  const file = path.join(root, '.kaggle', 'kaggle.json');
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) {
    throw new Error(
      `no Kaggle credential: add yours in Kepler's Kaggle credentials, or set KAGGLE_USERNAME and KAGGLE_KEY, or write ${file}. None of the three is present, so nothing was sent anywhere`,
    );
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

/** What a fit kernel is given: the two scripts as source, and the dataset it should read, if any. */
export interface FitSources {
  readonly rollout: string;
  readonly trainer: string;
  /**
   * A dataset the kernel reads its episodes from, as `owner/slug`.
   *
   * When this is here the kernel does not generate anything: it finds the mounted dataset under
   * `/kaggle/input/`, checks it is a LeRobot v3 folder with `meta/info.json` in it, and trains on
   * the episodes the person's own generator wrote. When it is absent the kernel falls back to
   * generating its own, which is what a machine with no dataset (and no upload path) can honestly do.
   */
  readonly dataset?: string | undefined;
}

/**
 * The kernel a fit becomes: the same two scripts, in the order a loop runs them.
 *
 * Two shapes, one script. With a dataset the kernel **reads** it — the mounted folder under
 * `/kaggle/input/` is the LeRobot v3 dataset the run generated, and the episodes the person's scene
 * produced are what gets fitted. Without one it generates its own episodes on the GPU it was given
 * and trains on those, which is the fallback rather than the path.
 *
 * Both branches run the same `sim/train.py`, so there is no second implementation of what a fit is,
 * and both write `run.json` beside the checkpoint: the card, the torch build, the input, the
 * dataset's own provenance and the wall clock. A record that says which branch ran is the difference
 * between a number that came from the person's data and one that came from the service's.
 */
export function fitKernelSource(job: RemoteJob, sources: FitSources): string {
  const epochs = job.params['epochs'] ?? 5;
  /**
   * The width and the step the fit runs at, when the request names them.
   *
   * They travel as arguments rather than constants here because the same kernel is submitted by a
   * person choosing a budget: forty epochs at the wrong learning rate is a fit that converges to a
   * constant, which looks exactly like a policy that cannot do the task.
   */
  const tuning = [
    typeof job.params['hidden'] === 'number' ? ['--hidden', String(job.params['hidden'])] : [],
    typeof job.params['lr'] === 'number' ? ['--lr', String(job.params['lr'])] : [],
  ]
    .filter((pair) => pair.length === 2)
    .flat();
  const dataset = sources.dataset;
  /**
   * The revision of the two scripts this push carries (K10.3).
   *
   * It is computed from the text that goes into the kernel, so it cannot describe a file the job did
   * not receive, and the kernel checks it before training: a script mangled in transit refuses
   * rather than fitting a program nobody asked for.
   */
  const revision = codeRevision([
    { path: PUSHED_TRAINER, text: sources.trainer },
    { path: PUSHED_ROLLOUT, text: sources.rollout },
  ]);
  /**
   * The session cap and the checkpoint interval travel as arguments, because the service kills a
   * job at its cap and a fit that only saves at the end loses every epoch it ran (K10.8).
   */
  const session = [
    typeof job.params['session_cap_minutes'] === 'number' ? ['--session-cap-minutes', String(job.params['session_cap_minutes'])] : [],
    typeof job.params['checkpoint_every_minutes'] === 'number' ? ['--checkpoint-every-minutes', String(job.params['checkpoint_every_minutes'])] : [],
  ]
    .filter((pair) => pair.length === 2)
    .flat();
  /** One argv tail for both branches, so a dataset run and a generated run are told the same things. */
  const fitArgs = [...tuning, ...session, '--code-revision', revision.hash]
    .map((value) => JSON.stringify(value))
    .join(', ');
  const fitTail = `, ${fitArgs}`;
  const lines = [
    'import glob, json, pathlib, subprocess, sys, time',
    `pathlib.Path("train.py").write_text(${JSON.stringify(sources.trainer)})`,
    'pathlib.Path("rollout.py").write_text(' + JSON.stringify(sources.rollout) + ')',
    revisionCheck(sources),
    'started = time.time()',
    '# A dataset is a folder with LeRobot v3 metadata, and the mount nests it one level deeper',
    '# than the slug suggests: a dataset source arrives at /kaggle/input/datasets/<owner>/<slug>/,',
    '# which was read off a probe kernel rather than guessed. The recursive glob covers both.',
    'found = sorted(glob.glob("/kaggle/input/**/meta/info.json", recursive=True))',
    'source = "dataset" if found else "generated"',
    'if found:',
    '    root = str(pathlib.Path(found[0]).parent.parent)',
    `    print(json.dumps({"kind": "input", "source": "dataset", "root": root, "ref": ${JSON.stringify(dataset ?? null)}}), flush=True)`,
    `    code = subprocess.run([sys.executable, "train.py", "--dataset", root, "--epochs", "${epochs}", "--out", "checkpoint.json", "--run-record", "run.json"${fitTail}]).returncode`,
    'else:',
    '    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gymnasium==1.0.0", "numpy<2", "gym-pusht==0.1.8"], check=True)',
    '    print(json.dumps({"kind": "input", "source": "generated"}), flush=True)',
    `    roll = subprocess.run([sys.executable, "rollout.py", "--episodes", "${job.episodes}", "--seed", "${job.seed}", "--policy", "expert", "--out", "."])`,
    '    if roll.returncode != 0: raise SystemExit(roll.returncode)',
    `    code = subprocess.run([sys.executable, "train.py", "--takes", ".", "--epochs", "${epochs}", "--out", "checkpoint.json", "--run-record", "run.json"${fitTail}]).returncode`,
    '# The record the application reads beside the checkpoint, and the reason it exists at all.',
    'record = json.loads(pathlib.Path("run.json").read_text()) if pathlib.Path("run.json").exists() else {}',
    'record["input"] = source',
    `record["datasetRef"] = ${JSON.stringify(dataset ?? null)}`,
    'record["codeRevision"] = CODE_REVISION',
    'record["wallMs"] = round((time.time() - started) * 1000)',
    'pathlib.Path("run.json").write_text(json.dumps(record, indent=2))',
    'raise SystemExit(code)',
  ];
  return lines.join('\n');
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
  /** Kaggle shows no log while a kernel runs, so an unchanged "running" is not a stall. */
  readonly silentWhileRunning = true;
  private readonly options: KaggleOptions;
  private readonly credentials: Promise<KaggleCredential>;
  /**
   * The last output listing per job, as declared path to signed URL.
   *
   * A manifest names paths inside the run's folder and the service hands out URLs for names; the
   * listing is the only place the two meet, so it is kept from the poll that read it until the
   * collection that follows. Nothing else about it is trusted: a file whose URL is not here is a file
   * the job did not offer, and the collector records it as missing.
   */
  private readonly listings = new Map<string, Map<string, string>>();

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
     * **camelCase, and a title that is a string.**
     *
     * This was written snake_case for an hour on the strength of a note, and the first fit driven
     * from the application proved it wrong: the push answered `200`, created no kernel at all, and
     * `hasError` carried `New kernels must have a title specified` — because `new_title` is ignored
     * and a missing title is a failure the status code does not show. The shape that has created
     * kernels on this account is this one, from the two scripts that ran before the driver did.
     */
    const body = JSON.stringify({
      slug: this.options.slug,
      newTitle: this.options.title ?? titleFor(this.options.slug),
      text:
        this.options.kernelText !== undefined
          ? this.options.kernelText
          : this.options.trainer === undefined
          ? kernelSource(job, this.options.runner)
          : fitKernelSource(job, {
              rollout: this.options.runner,
              trainer: this.options.trainer,
              ...(this.options.dataset === undefined ? {} : { dataset: this.options.dataset }),
            }),
      language: 'python',
      kernelType: 'script',
      isPrivate: this.options.private ?? true,
      enableGpu: this.options.gpu ?? false,
      /**
       * The card, named.
       *
       * `enableGpu: true` was the field this build sent and the service ignored: a pushed kernel came
       * back from `kernels/list` with `enableGpu: false` and sat in the queue without ever starting.
       * The current API takes `machineShape`, and `NvidiaTeslaT4` is the free tier's card.
       */
      ...(this.options.gpu === true ? { machineShape: 'NvidiaTeslaT4' } : {}),
      /** The job installs three pinned packages before it runs anything. */
      enableInternet: true,
      datasetDataSources: this.options.dataset === undefined ? [] : [this.options.dataset],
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
    const receipt = (await answer.json().catch(() => null)) as {
      hasError?: unknown;
      error?: unknown;
      ref?: unknown;
      invalidDatasetSources?: unknown;
    } | null;
    if (receipt !== null && receipt.hasError === true) {
      throw new Error(redact(`Kaggle refused the push: ${String(receipt.error ?? 'no reason given')}`, [credential.key]));
    }
    /**
     * A dataset source the service could not attach is **not** an error line: the push answers `200`,
     * the kernel runs without the dataset, and a fit that meant to read the person's episodes silently
     * generates its own instead. The list is the only place it says so.
     */
    const invalid = Array.isArray(receipt?.invalidDatasetSources) ? (receipt?.invalidDatasetSources as unknown[]) : [];
    if (invalid.length > 0) {
      throw new Error(
        `Kaggle accepted the push but could not attach ${invalid.map((entry) => String(entry)).join(', ')}, so the kernel would have run without the dataset this run generated`,
      );
    }
    /**
     * The ref the service returns is the kernel that exists, which is not always the slug that was
     * asked for — a title Kaggle rewrites is a slug Kaggle rewrites with it. Polling the requested
     * slug instead answered `403` about a kernel nobody had created.
     */
    const named = receipt !== null && typeof receipt.ref === 'string' ? receipt.ref : '';
    /**
     * The ref arrives as a path — `/code/alymaknojiya/kepler-fit-live` — not as `owner/name`, and
     * splitting that on `/` gave an empty owner and the slug `code`. The status endpoint wants the
     * two halves, so the route prefix is stripped here rather than being carried into every poll.
     */
    const ref = named.replace(/^\/?code\//, '').replace(/^\//, '') || this.options.slug;
    void outFolder;
    return {
      foreignId: ref,
      report: {
        state: 'queued',
        note: ref === this.options.slug ? `pushed ${ref} to Kaggle` : `pushed ${this.options.slug}, which Kaggle named ${ref}`,
      },
    };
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
    const listed = await output.json().catch(() => null);
    /**
     * The listing is the only place a declared path and a signed URL meet. It is stored before
     * anything is collected, because the collector asks for files by their declared path afterwards.
     */
    const byPath = new Map<string, string>();
    for (const entry of ((listed as { files?: unknown } | null)?.files ?? []) as {
      fileName?: unknown;
      fileNameNullable?: unknown;
      url?: unknown;
      urlNullable?: unknown;
    }[]) {
      const name = [entry.fileName, entry.fileNameNullable].find((value): value is string => typeof value === 'string');
      const url = typeof entry.url === 'string' ? entry.url : typeof entry.urlNullable === 'string' ? entry.urlNullable : null;
      if (name === undefined || name === null || url === null) continue;
      byPath.set(name, url);
      /** A manifest declares `checkpoint-50000/model.safetensors`, and a listing names a file. */
      const base = name.split('/').pop();
      if (base !== undefined && !byPath.has(base)) byPath.set(base, url);
    }
    this.listings.set(foreignId, byPath);
    /**
     * A fit's output arrives a file at a time, and the status says `complete` before the listing does:
     * the first live fit came back `exited` with seven of its ten takes and no checkpoint, and the
     * measurement then refused the folder. A finish with no checkpoint is not a finished fit, so it
     * stays running with the count in the note and the next poll collects the rest.
     */
    if (this.options.trainer !== undefined) {
      const names = ((listed as { files?: unknown } | null)?.files ?? []) as { fileName?: unknown; fileNameNullable?: unknown; url?: unknown; urlNullable?: unknown }[];
      const hasCheckpoint = names.some((entry) => {
        const name = [entry.fileName, entry.fileNameNullable].find((value): value is string => typeof value === 'string');
        const url = String(entry.url ?? entry.urlNullable ?? '');
        return (name ?? url.split('/').pop() ?? '') === 'checkpoint.json';
      });
      if (!hasCheckpoint) {
        return { state: 'running', note: `the job finished and its output lists ${names.length} files, with no checkpoint.json yet` };
      }
    }
    const fetchText = async (url: string): Promise<string | null> => {
      const answer = await download(url, { headers: { authorization: `Bearer ${credential.key}` } });
      if (answer.ok) return answer.text();
      /** The URLs are signed; a plain fetch is the second attempt rather than a retry loop. */
      const plain = await download(url);
      return plain.ok ? plain.text() : null;
    };
    const files = await takeFiles(listed, credential.key, fetchText);
    /**
     * What the job declared it will produce, if it declared anything.
     *
     * A manifest this build cannot read is a refusal that names the reason rather than a silent
     * fallback to takes: a run that meant to hand back weights and came back with nothing must not
     * read as a run that produced nothing to hand back.
     */
    let artefact: ArtefactManifest | undefined;
    let note = 'the job finished';
    const manifestUrl = byPath.get(ARTEFACT_RECORD);
    if (manifestUrl !== undefined) {
      /**
       * A connection that dies while the declaration is being fetched is **not** a lost job: the job
       * finished, its takes are already on disk, and the declaration is one small file that a later
       * poll can ask for again. Reporting `lost` here would throw away the takes a person waited an
       * hour for because one request failed, so the attempt stays `running` with the reason and the
       * stall rule is what bounds it.
       */
      const text = await fetchText(manifestUrl).catch(() => null);
      if (text === null) {
        return {
          state: 'running',
          note: `the job finished and its ${ARTEFACT_RECORD} could not be downloaded, so what it declared cannot be collected yet`,
          /** The takes that did arrive are kept: they are not the declaration's business. */
          files,
        };
      }
      const reading = parseArtefactManifest(text);
      if (reading.ok) artefact = reading.manifest;
      else note = `the job declared an artefact this build cannot collect: ${reading.reason}`;
    }
    return { state: 'complete', note, files, artefact };
  }

  /**
   * One declared file, by its manifest entry.
   *
   * The bytes are downloaded rather than read as text because a safetensors is not a document. The
   * collector verifies the size and digest it receives, so this does not: a download that answered
   * with an error page is caught by the digest, and a download that answered with nothing is a
   * refusal the collection records by name.
   */
  async readArtefact(foreignId: string, entry: ArtefactEntry): Promise<Uint8Array | null> {
    const credential = await this.credentials;
    const listing = this.listings.get(foreignId);
    if (listing === undefined) return null;
    const url = listing.get(entry.path) ?? listing.get(entry.path.split('/').pop() ?? '');
    if (url === undefined) return null;
    const download = this.options.fetch ?? fetch;
    const answer = await download(url, { headers: { authorization: `Bearer ${credential.key}` } }).catch(() => null);
    if (answer === null) return null;
    if (!answer.ok) {
      const plain = await download(url).catch(() => null);
      if (plain === null || !plain.ok) return null;
      return new Uint8Array(await plain.arrayBuffer());
    }
    return new Uint8Array(await answer.arrayBuffer());
  }
}

/**
 * The take files a job produced.
 *
 * The output call answers `files: [{ url }]` — **URLs, not inline content** — so a take is a second
 * download per file and the caller supplies the fetch. Only two kinds of name survive: an episode,
 * and the `checkpoint.json` a fit writes. A remote job does not get to choose a path on this disk,
 * and every body is redacted before it is written.
 *
 * The checkpoint was left out for an evening on the reasoning that a take is named by its episode.
 * That meant a fit driven from the application came back `exited`, wrote a checkpoint on the other
 * machine, and collected nothing but its takes — so the one file a fit exists to produce was the one
 * file the collector dropped.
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
    const record = entry as {
      name?: unknown;
      nameNullable?: unknown;
      fileName?: unknown;
      fileNameNullable?: unknown;
      url?: unknown;
      urlNullable?: unknown;
      content?: unknown;
    };
    /** The wire names it `fileName`; `name` is what an older shape used. */
    const named = [record.name, record.nameNullable, record.fileName, record.fileNameNullable];
    const name = named.find((value): value is string => typeof value === 'string') ?? null;
    const url = typeof record.url === 'string' ? record.url : typeof record.urlNullable === 'string' ? record.urlNullable : null;
    /** An episode, or the checkpoint a fit writes; anything else in the output is somebody's log. */
    const guessed = name ?? (url === null ? null : decodeURIComponent(url.split('/').pop() ?? ''));
    if (guessed === null || !isOutputFile(guessed)) continue;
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
