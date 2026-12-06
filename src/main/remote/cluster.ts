/**
 * Launch configs for the three GPU simulators Kepler does not install.
 *
 * Isaac Lab, Newton and Cosmos are not things this application can pip-install on a Mac, and they
 * are not things a beta should silently start on someone's cluster either. What it can do is turn a
 * typed, validated spec into two inspectable files — a JSON config and a shell script — that a
 * person reads, copies and runs themselves. **Nothing here spawns, writes or reads the network.**
 *
 * The validation is the security boundary. A cluster job line is a shell string on another machine,
 * so every field is checked for the characters that would end a word or start a second command
 * before it is quoted into the script. Secrets are refused outright rather than redacted: a config
 * that once held a token has a way of ending up in a repository, and the correct number of tokens
 * in a generated file is zero.
 */

export type ClusterKind = 'isaac-lab' | 'newton' | 'cosmos';

export interface ClusterSpec {
  readonly kind: ClusterKind;
  /** An SSH alias from `~/.ssh/config`, or user@host. */
  readonly host: string;
  /** Absolute path on the remote machine. */
  readonly workspace: string;
  /** A stable job name, used in the filenames and the scheduler label. */
  readonly jobName: string;
  /** The container image, for the kinds that run in one. */
  readonly image?: string;
  /** The Python module, for the kinds that run one. */
  readonly module?: string;
  /** Absolute dataset paths on the remote machine. */
  readonly datasets?: readonly string[];
}

export type ClusterCheck =
  | { readonly ok: true; readonly spec: ClusterSpec }
  | { readonly ok: false; readonly field: string; readonly sentence: string };

export interface ClusterConfig {
  /** Canonical JSON; deterministic for the same spec. */
  readonly json: string;
  /** A shell script a person can read before running. */
  readonly script: string;
}

export interface ClusterDryRun {
  readonly files: readonly { readonly name: string; readonly text: string }[];
  /** The commands a person would run, shown rather than executed. */
  readonly commands: readonly string[];
  readonly sentence: string;
}

/** Fields a spec may hold. Anything else is refused, so a pasted token cannot ride along as an extra key. */
const FIELDS = ['kind', 'host', 'workspace', 'jobName', 'image', 'module', 'datasets'] as const;

/** A shell metacharacter, a quote, a newline or a backslash: any of them could change the command. */
const SHELL_UNSAFE = /[\0\n\r`$;&|<>(){}\[\]!'"\\*?~]/;

/** Values that look like a credential are refused rather than written into an inspectable file. */
const SECRET = /(?:^|[^a-z])(?:token|secret|password|passwd|api[_-]?key|private[_-]?key)(?:[^a-z]|$)|hf_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{8,}|BEGIN [A-Z ]*PRIVATE KEY/i;

const KINDS: readonly ClusterKind[] = ['isaac-lab', 'newton', 'cosmos'];
const IMAGE = /^[a-z0-9][a-z0-9._/-]*(?::[A-Za-z0-9._-]+)?(?:@sha256:[0-9a-f]{64})?$/;
const MODULE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const HOST = /^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const JOB = /^[a-z][a-z0-9-]{0,39}$/;
const PATH = /^\/[A-Za-z0-9._@+/-]+$/;

function refusal(field: string, sentence: string): ClusterCheck {
  return { ok: false, field, sentence };
}

function unsafe(value: string): boolean {
  return SHELL_UNSAFE.test(value) || SECRET.test(value);
}

function validPath(value: string, field: string): ClusterCheck | null {
  if (value.trim() === '') return refusal(field, `${field} is empty; give an absolute path on the remote machine.`);
  if (!value.startsWith('/')) return refusal(field, `${field} must be an absolute path on the remote machine, not ${JSON.stringify(value)}.`);
  if (value.split('/').includes('..')) return refusal(field, `${field} contains "..", which could escape the workspace; give the resolved path.`);
  if (unsafe(value) || !PATH.test(value)) {
    return refusal(field, `${field} contains a character a shell or a path resolver treats as syntax; use letters, digits, ".", "_", "-", "+", "@" and "/" only.`);
  }
  return null;
}

/**
 * Check one spec, field by field, before any text is generated.
 *
 * A missing field names itself. An unknown field is refused rather than ignored, because an ignored
 * `token` field would be an inspectable file with a secret in it the moment a caller adds one.
 */
export function validateClusterSpec(input: unknown): ClusterCheck {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return refusal('spec', 'a cluster spec must be an object with a kind, host, workspace and jobName.');
  }
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(FIELDS as readonly string[]).includes(key)) {
      return refusal(key, `"${key}" is not a cluster-spec field; a token, secret or extra option is refused rather than written into an inspectable config.`);
    }
    const value = record[key];
    if (typeof value === 'string' && SECRET.test(value)) {
      return refusal(key, `"${key}" looks like a credential, and a generated cluster config never holds one; keep it in your own environment.`);
    }
  }
  const kind = record['kind'];
  if (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) {
    return refusal('kind', 'kind must be one of isaac-lab, newton or cosmos.');
  }
  const host = record['host'];
  if (typeof host !== 'string' || host.trim() === '') return refusal('host', 'host is empty; give an SSH alias or user@host.');
  if (unsafe(host) || !HOST.test(host) || host.includes('..')) {
    return refusal('host', 'host must be an SSH alias or user@host, with no spaces, quotes, shell characters or "..".');
  }
  const workspace = record['workspace'];
  if (typeof workspace !== 'string') return refusal('workspace', 'workspace is missing; give an absolute path on the remote machine.');
  const workspaceProblem = validPath(workspace, 'workspace');
  if (workspaceProblem !== null) return workspaceProblem;
  const jobName = record['jobName'];
  if (typeof jobName !== 'string' || !JOB.test(jobName)) {
    return refusal('jobName', 'jobName must start with a lowercase letter and hold only lowercase letters, digits and dashes (at most 40).');
  }

  const image = record['image'];
  if (image !== undefined) {
    if (typeof image !== 'string' || unsafe(image) || !IMAGE.test(image)) {
      return refusal('image', 'image must be a lowercase registry path with an optional tag or sha256 digest, and no shell characters.');
    }
  }
  const module = record['module'];
  if (module !== undefined) {
    if (typeof module !== 'string' || unsafe(module) || !MODULE.test(module)) {
      return refusal('module', 'module must be a dotted Python module name, with no shell characters.');
    }
  }
  if (kind === 'newton' && module === undefined) return refusal('module', 'newton needs a module to run, for example newton.train.');
  if ((kind === 'isaac-lab' || kind === 'cosmos') && image === undefined) {
    return refusal('image', `${kind} runs in a container; give the image, for example nvcr.io/nvidia/isaac-lab:2.3.0.`);
  }

  const datasets = record['datasets'];
  if (datasets !== undefined) {
    if (!Array.isArray(datasets) || datasets.some((one) => typeof one !== 'string')) {
      return refusal('datasets', 'datasets must be a list of absolute paths.');
    }
    if (datasets.length > 8) return refusal('datasets', 'a cluster job takes at most eight datasets; split it rather than mounting a directory of surprises.');
    for (const [index, one] of datasets.entries()) {
      const problem = validPath(one as string, `datasets[${String(index)}]`);
      if (problem !== null) return problem;
    }
  }

  const clean: ClusterSpec = {
    kind: kind as ClusterKind,
    host,
    workspace: workspace.replace(/\/+$/, '') || '/',
    jobName,
    ...(image === undefined ? {} : { image }),
    ...(module === undefined ? {} : { module }),
    ...(datasets === undefined ? {} : { datasets: [...new Set(datasets as string[])].sort() }),
  };
  return { ok: true, spec: clean };
}

/** The command vector for one kind, with the container/module already chosen. */
function launchArgv(spec: ClusterSpec): readonly string[] {
  if (spec.kind === 'isaac-lab') {
    return ['apptainer', 'exec', '--nv', spec.image!, 'isaaclab.sh', '-p', `${spec.workspace}/train.py`, '--headless'];
  }
  if (spec.kind === 'cosmos') {
    return ['apptainer', 'exec', '--nv', spec.image!, 'python', '-m', spec.module ?? 'cosmos_predict1.train', '--config', `${spec.workspace}/config.yaml`];
  }
  return ['python', '-m', spec.module!];
}

function shellQuote(value: string): string {
  /** Validation has already excluded quotes and backslashes; the single quotes are still added here. */
  return `'${value}'`;
}

/**
 * The two generated files, as text.
 *
 * The JSON is the source of truth and the script is derived from it; a person can diff the config
 * and read every command. The script has no environment expansion for user values, so a workspace
 * path cannot become a second command even if a caller skipped validation.
 */
export function clusterConfig(spec: ClusterSpec): ClusterConfig {
  const checked = validateClusterSpec(spec);
  if (!checked.ok) throw new Error(checked.sentence);
  const clean = checked.spec;
  const argv = launchArgv(clean);
  const config = {
    schema: 'kepler.cluster/1',
    kind: clean.kind,
    jobName: clean.jobName,
    host: clean.host,
    workspace: clean.workspace,
    runtime:
      clean.kind === 'newton'
        ? { module: clean.module }
        : { image: clean.image, ...(clean.module === undefined ? {} : { module: clean.module }) },
    datasets: clean.datasets ?? [],
    launch: argv,
    /** Generated by Kepler; there is deliberately no credential field. */
    credentials: 'none: keep tokens in your own environment',
  };
  const json = `${JSON.stringify(config, null, 2)}\n`;
  const lines = [
    '#!/usr/bin/env bash',
    '# Generated by Kepler. Read it before running it; Kepler did not start this job.',
    'set -euo pipefail',
    `cd ${shellQuote(clean.workspace)}`,
    ...(clean.datasets ?? []).map((one) => `test -e ${shellQuote(one)} || { echo "missing dataset: ${one}" >&2; exit 78; }`),
    argv.map(shellQuote).join(' '),
    '',
  ];
  return { json, script: lines.join('\n') };
}

function runDir(spec: ClusterSpec): string {
  return `kepler-${spec.jobName}`;
}

/**
 * What a person would do, without doing it.
 *
 * The filenames are relative to the generated directory, not to any real path; `commands` names the
 * SSH invocation a person can copy. No file is written and no process is started — the function is
 * pure, and the test that calls it checks that nothing appeared on disk.
 */
export function dryRunPlan(input: unknown): ClusterDryRun {
  const checked = validateClusterSpec(input);
  if (!checked.ok) {
    return { files: [], commands: [], sentence: checked.sentence };
  }
  const spec = checked.spec;
  const config = clusterConfig(spec);
  const dir = runDir(spec);
  const remoteScript = `${spec.workspace}/${dir}/launch.sh`;
  return {
    files: [
      { name: `${dir}/cluster.json`, text: config.json },
      { name: `${dir}/launch.sh`, text: config.script },
    ],
    commands: [
      `ssh ${spec.host} ${shellQuote(`mkdir -p ${spec.workspace}/${dir}`)}`,
      `scp ${dir}/cluster.json ${dir}/launch.sh ${spec.host}:${spec.workspace}/${dir}/`,
      `ssh ${spec.host} ${shellQuote(`bash ${remoteScript}`)}`,
    ],
    sentence: `${spec.kind} job "${spec.jobName}" on ${spec.host}: two files and three commands, nothing started; the config has no credential field.`,
  };
}
