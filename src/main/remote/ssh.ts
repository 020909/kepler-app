import { spawn } from 'node:child_process';
import { artefactPathRefusal, parseArtefactManifest, type ArtefactEntry } from '../../shared/artefact.ts';
import type { RemoteDriver, RemoteJob, RemoteReport } from '../../shared/remote.ts';
import { slurmRefusal, type SlurmOptions } from '../../shared/slurm.ts';

export { slurmRefusal, type SlurmOptions };

/**
 * The SSH target's contract (K10.19), and since K31 the transport itself (SshDriver, below).
 *
 * Until K31 this rung was marked `later` and its probe could not succeed. Model tests now run on a
 * machine of your own over SSH, so a fully configured target probes as ready; training a fit over
 * SSH and Slurm stay later, and the status sentence says exactly that.
 *
 * The original note, kept for the history of the decision:
 *
 * A second remote is the obvious next question — a university cluster, a lab machine, a workstation
 * under a desk — and the answer this beta gives is that it is **not built**. What is built is the
 * shape of the answer: the fields a target needs, and a probe that says which one is missing rather
 * than disabling a button with no reason. That is the difference between a feature that is late and
 * a feature that quietly does nothing.
 *
 * The probe is deliberately unable to succeed. A `configured: true` target still refuses, with the
 * sentence that says SSH is `later`, because a probe that could return "ready" would be a promise
 * this build cannot keep and a test that would have to lie about.
 */

export type SshStatus = 'later' | 'model-tests';

/** K31: model tests run over SSH; fits and Slurm do not yet. */
export const SSH_STATUS: SshStatus = 'model-tests';

/** The fields a target needs. Every one of them is required, and every one is named when missing. */
export interface SshTarget {
  /** `host` or `host:port`, as `ssh` itself takes it. */
  readonly host: string;
  readonly user: string;
  /** The interpreter on the far side, by absolute path. */
  readonly python: string;
  /** Where a job writes, by absolute path. */
  readonly workspace: string;
}

export type SshField = keyof SshTarget;

export type SshProbe =
  | { readonly ok: false; readonly code: 'NOT_CONFIGURED'; readonly field: SshField; readonly sentence: string }
  | { readonly ok: true; readonly code: 'READY'; readonly sentence: string };

const FIELD_ORDER: readonly SshField[] = ['host', 'user', 'python', 'workspace'];

const FIELD_SENTENCE: Readonly<Record<SshField, string>> = {
  host: 'no SSH host is configured',
  user: 'no SSH user is configured',
  python: 'no remote interpreter is configured',
  workspace: 'no remote workspace is configured',
};

/**
 * Whether a target could run a job, which this build answers with a refusal either way.
 *
 * A partial configuration names the **first** missing field rather than the list, because that is the
 * one a person fills in next; a complete one gets the honest sentence about the rung being `later`.
 */
export function probeSshTarget(config: Partial<Record<SshField, unknown>>): SshProbe {
  for (const field of FIELD_ORDER) {
    const value = config[field];
    if (typeof value !== 'string' || value.trim() === '') {
      return { ok: false, code: 'NOT_CONFIGURED', field, sentence: `${FIELD_SENTENCE[field]}: set ssh.${field} before this target can be probed` };
    }
  }
  return {
    ok: true,
    code: 'READY',
    sentence: 'the SSH target is configured: model tests can run there, directly or through Slurm (choose Your machine); fits still train on Kaggle',
  };
}

/** The line a surface shows beside the rung, so `later` is visible before anyone configures it. */
export function sshStatusSentence(): string {
  return 'Model tests run over SSH on a machine of your own or through Slurm on a cluster; training a fit over SSH is later';
}

/**
 * A machine of your own, over SSH (K31, after M9): a campus GPU box, a lab workstation, a rented
 * server. The same job file Kaggle runs is copied to the host and started detached; Kepler asks
 * whether it finished by looking for the job's own manifest, and brings each declared file home
 * with `ssh host cat`, where the same sha256 check as Kaggle's decides whether it arrived intact.
 *
 *   host        an alias from ~/.ssh/config or user@name; keys only (BatchMode), never a password
 *   python      the interpreter on the host that starts the job (default python3); the job makes
 *               its own environment with uv, as on Kaggle
 *
 * Nothing is left running when Kepler closes that would not also be left by Kaggle: the job is
 * detached on purpose, and polling picks it up again on the next launch.
 */
export const SSH_HOST_PATTERN = /^(?:[\w.-]+@)?[\w.-]+$/;
const NAME_PATTERN = /^[\w.-]+$/;

export interface SshDriverOptions {
  readonly host: string;
  readonly kernelText?: string;
  /** The interpreter that starts the job on the host. */
  readonly python?: string;
  /** The `ssh` program; a test passes a stand-in that runs the command on this machine. */
  readonly ssh?: string;
  readonly timeoutMs?: number;
  /** K31: checkpoint folders on this machine to send with the job, one per model label. */
  readonly uploads?: readonly { readonly label: string; readonly folder: string }[];
  /** K31: submit through the host's Slurm scheduler instead of starting the job directly. */
  readonly slurm?: SlurmOptions | null;
}

/** How a job that left Slurm's queue ended, in words, from sacct's state. */
const SLURM_ENDINGS: Readonly<Record<string, string>> = {
  TIMEOUT: 'hit its time limit',
  OUT_OF_MEMORY: 'ran out of memory',
  CANCELLED: 'was cancelled',
  PREEMPTED: 'was preempted by a higher-priority job',
  NODE_FAIL: 'lost its node',
  FAILED: 'failed',
  BOOT_FAIL: 'could not boot its node',
  DEADLINE: 'passed its deadline',
  COMPLETED: 'ended without writing its manifest',
};

interface Answer {
  readonly code: number;
  readonly stdout: Buffer;
  readonly stderr: string;
}

export function sshRefusal(host: string): string | null {
  if (!SSH_HOST_PATTERN.test(host)) return `"${host}" is not an SSH host Kepler will use: give an alias from ~/.ssh/config or user@name`;
  return null;
}

export class SshDriver implements RemoteDriver {
  readonly name = 'ssh';
  /** A detached job prints nothing Kepler reads until it ends, like Kaggle. */
  readonly silentWhileRunning = true;

  /** A plain field, not a parameter property: the MCP server runs this file under Node's type stripping. */
  private readonly options: SshDriverOptions;

  constructor(options: SshDriverOptions) {
    this.options = options;
    const refused = sshRefusal(options.host);
    if (refused !== null) throw new Error(refused);
    if (options.python !== undefined && !/^[\w./-]+$/.test(options.python)) throw new Error(`"${options.python}" is not an interpreter path Kepler will run`);
    if (options.slurm !== undefined && options.slurm !== null) {
      const slurm = slurmRefusal(options.slurm);
      if (slurm !== null) throw new Error(slurm);
    }
  }

  private run(command: string, input?: string): Promise<Answer> {
    return new Promise((resolve) => {
      const child = spawn(
        this.options.ssh ?? 'ssh',
        ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', this.options.host, command],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );
      const out: Buffer[] = [];
      let err = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), this.options.timeoutMs ?? 120_000);
      child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString('utf8')));
      child.on('error', (error) => {
        clearTimeout(timer);
        resolve({ code: 127, stdout: Buffer.alloc(0), stderr: error.message });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code: code ?? 1, stdout: Buffer.concat(out), stderr: err });
      });
      child.stdin.end(input ?? '');
    });
  }

  /** A local folder streamed as tar into a command on the host: how a checkpoint travels. */
  private sendFolder(folder: string, command: string): Promise<Answer> {
    return new Promise((resolve) => {
      const tar = spawn('tar', ['-C', folder, '-cf', '-', '.'], { stdio: ['ignore', 'pipe', 'pipe'] });
      const child = spawn(this.options.ssh ?? 'ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', this.options.host, command], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let err = '';
      tar.stdout.pipe(child.stdin);
      tar.stderr.on('data', (chunk: Buffer) => (err += chunk.toString('utf8')));
      child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString('utf8')));
      child.stdout.resume();
      const timer = setTimeout(() => child.kill('SIGKILL'), this.options.timeoutMs ?? 30 * 60_000);
      child.on('error', (error) => {
        clearTimeout(timer);
        resolve({ code: 127, stdout: Buffer.alloc(0), stderr: error.message });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code: code ?? 1, stdout: Buffer.alloc(0), stderr: err });
      });
    });
  }

  /** The job's folder on the host, from the local run folder's name. */
  static jobDir(outFolder: string): string {
    const name = outFolder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? 'job';
    const safe = name.replace(/[^\w.-]/g, '-');
    return `$HOME/.kepler-jobs/${safe}`;
  }

  async submit(_job: RemoteJob, outFolder: string): Promise<{ readonly foreignId: string; readonly report: RemoteReport }> {
    if (this.options.kernelText === undefined) throw new Error('there is no job file to send');
    const dir = SshDriver.jobDir(outFolder);
    const copied = await this.run(`mkdir -p "${dir}/out" "${dir}/work" && cat > "${dir}/kepler-job.py"`, this.options.kernelText);
    if (copied.code !== 0) throw new Error(`${this.options.host} refused the job file: ${copied.stderr.trim().split('\n').pop() ?? `exit ${String(copied.code)}`}`);
    for (const upload of this.options.uploads ?? []) {
      if (!/^[ab]$/.test(upload.label)) throw new Error(`"${upload.label}" is not a model label`);
      const sent = await this.sendFolder(upload.folder, `mkdir -p "${dir}/models/${upload.label}" && tar -xf - -C "${dir}/models/${upload.label}"`);
      if (sent.code !== 0) throw new Error(`the checkpoint did not reach ${this.options.host}: ${sent.stderr.trim().split('\n').pop() ?? `exit ${String(sent.code)}`}`);
    }
    const python = this.options.python ?? 'python3';
    const slurm = this.options.slurm ?? null;
    if (slurm !== null) {
      /** Options on the command line, not #SBATCH lines, so the shell expands $HOME in the paths. */
      const flags = [
        '--parsable',
        '--job-name=kepler',
        `--partition=${slurm.partition}`,
        `--time=${slurm.time}`,
        ...(slurm.gpus > 0 ? [`--gres=gpu:${String(slurm.gpus)}`] : []),
        ...(slurm.account ? [`--account=${slurm.account}`] : []),
        `--chdir="${dir}"`,
        `--output="${dir}/job.log"`,
        `--export=ALL,KEPLER_OUT="${dir}/out",KEPLER_WORK="${dir}/work",KEPLER_MODELS="${dir}/models"`,
      ];
      const queued = await this.run(`cd "${dir}" && printf '#!/bin/sh\\nexec ${python} kepler-job.py\\n' > kepler-job.sbatch && sbatch ${flags.join(' ')} kepler-job.sbatch > jobid && cat jobid`);
      if (queued.code !== 0) throw new Error(`Slurm on ${this.options.host} refused the job: ${queued.stderr.trim().split('\n').pop() ?? `exit ${String(queued.code)}`}`);
      const jobId = queued.stdout.toString('utf8').trim().split(';')[0] ?? '';
      return { foreignId: dir, report: { state: 'queued', note: `queued on ${this.options.host}'s ${slurm.partition} partition (Slurm job ${jobId})` } };
    }
    const started = await this.run(
      `cd "${dir}" && KEPLER_OUT="${dir}/out" KEPLER_WORK="${dir}/work" KEPLER_MODELS="${dir}/models" nohup ${python} kepler-job.py > job.log 2>&1 < /dev/null & echo $! > "${dir}/pid" && cat "${dir}/pid"`,
    );
    if (started.code !== 0) throw new Error(`${this.options.host} would not start the job: ${started.stderr.trim().split('\n').pop() ?? `exit ${String(started.code)}`}`);
    return { foreignId: dir, report: { state: 'running', note: `started on ${this.options.host} (pid ${started.stdout.toString('utf8').trim()})` } };
  }

  async poll(foreignId: string): Promise<RemoteReport> {
    if (!foreignId.startsWith('$HOME/.kepler-jobs/') || !NAME_PATTERN.test(foreignId.slice('$HOME/.kepler-jobs/'.length))) {
      throw new Error(`"${foreignId}" is not a job Kepler started`);
    }
    /**
     * A Slurm job leaves a `jobid` file where a direct one leaves `pid`, so the follower needs no
     * more than the host to tell them apart after a restart.
     */
    const asked = await this.run(
      `cd "${foreignId}" 2>/dev/null || { echo GONE; exit 0; }; ` +
        `if [ -f jobid ]; then id=$(cut -d';' -f1 jobid); s=$(squeue -h -j "$id" -o %T 2>/dev/null | head -1); ` +
        `if [ -n "$s" ]; then echo "SLURM $s"; elif [ -f out/artefact.json ]; then echo DONE; cat out/artefact.json; ` +
        `else echo "ENDED $(sacct -n -X -P -j "$id" -o State 2>/dev/null | head -1 | cut -d' ' -f1)"; tail -5 job.log 2>/dev/null; fi; ` +
        `elif [ -f out/artefact.json ] && ! kill -0 "$(cat pid)" 2>/dev/null; then echo DONE; cat out/artefact.json; elif kill -0 "$(cat pid)" 2>/dev/null; then echo RUNNING; else echo DEAD; tail -5 job.log; fi`,
    );
    if (asked.code !== 0) throw new Error(`could not reach ${this.options.host}: ${asked.stderr.trim().split('\n').pop() ?? `exit ${String(asked.code)}`}`);
    const text = asked.stdout.toString('utf8');
    const [word, ...rest] = text.split('\n');
    if (word === 'RUNNING') return { state: 'running', note: `running on ${this.options.host}` };
    if (word?.startsWith('SLURM ')) {
      const state = word.slice('SLURM '.length).trim();
      return state === 'PENDING' || state === 'CONFIGURING' || state === 'REQUEUED' || state === 'SUSPENDED'
        ? { state: 'queued', note: `waiting in Slurm's queue on ${this.options.host} (${state.toLowerCase()})` }
        : { state: 'running', note: `running under Slurm on ${this.options.host}` };
    }
    if (word?.startsWith('ENDED')) {
      const state = word.slice('ENDED'.length).trim();
      const ending = SLURM_ENDINGS[state] ?? (state === '' ? 'left the queue and Slurm keeps no record of it' : `ended as ${state}`);
      return { state: 'failed', note: `the Slurm job on ${this.options.host} ${ending}: ${rest.join(' ').trim().slice(-300)}` };
    }
    if (word === 'GONE') return { state: 'lost', note: `${this.options.host} has no folder for this job any more` };
    if (word === 'DEAD') return { state: 'failed', note: `the job stopped on ${this.options.host} without its manifest: ${rest.join(' ').trim().slice(-300)}` };
    const reading = parseArtefactManifest(rest.join('\n'));
    return reading.ok
      ? { state: 'complete', note: `finished on ${this.options.host}`, artefact: reading.manifest }
      : { state: 'complete', note: `the job declared an artefact this build cannot collect: ${reading.reason}` };
  }

  async readArtefact(foreignId: string, entry: ArtefactEntry): Promise<Uint8Array | null> {
    const file = entry.path;
    if (artefactPathRefusal(file) !== null || !/^[\w./-]+$/.test(file)) return null;
    const read = await this.run(`cat "${foreignId}/out/${file}"`);
    return read.code === 0 ? new Uint8Array(read.stdout) : null;
  }
}
