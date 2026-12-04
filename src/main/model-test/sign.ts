/**
 * Sign a model test (K31 Task 1.9).
 *
 * The claim pins what the number is about and what it was measured over, and the bundle carries the
 * files a stranger needs to check it with `node bin/kepler-verify.mjs <bundle>`, offline:
 *
 *   policy          the Hub model and the commit it ran at
 *   checkpoint      the same commit: a Hub commit is content-addressed, so it fixes the weights
 *   reference-set   every episode's (task group, task, seed), in order
 *   evidence        the run receipt below
 *   design          single model, fixed horizon (or the comparison's stop), tasks as strata
 *   recompute       the rate counted again from the evidence's own rows
 *   rig             the machine the job reported (GPU, driver, Python, LeRobot pin, lock digest)
 *
 * What it proves, in the words the screen uses (outside review O8): these files and this record
 * were not changed after signing, and the person who signed held this machine's key. It does not
 * prove that Kaggle ran the model; that needs someone to run the same job again.
 *
 * An unverified pair (D4) is refused: its score may reflect a setup mismatch, and a signature would
 * make that number look settled.
 */
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { writeBundle } from '../bundle/index.ts';
import { canonicalJson, writeClaim } from '../claim/index.ts';
import type { EnvelopeKey } from '../envelope/index.ts';
import { hashBytes } from '../hashing/blake3.ts';
import { verifierOpinion } from '../verifier/index.ts';
import { episodeKey, readModelTestFolder, scoreRun } from './score.ts';

const digestOf = async (value: unknown): Promise<string> => `blake3-${await hashBytes(new TextEncoder().encode(canonicalJson(value)))}`;

export interface SignModelTestOptions {
  readonly folder: string;
  readonly label?: 'a' | 'b';
  /** From the run's record: whether the pair is on Kepler's verified list. */
  readonly verified: boolean;
  readonly key: EnvelopeKey;
  readonly human: { readonly present: boolean; readonly how: string };
  /** `bin/kepler-verify.mjs`, or null when this machine has none. */
  readonly verifier: string | null;
  readonly now?: Date;
}

export interface SignedModelTest {
  readonly signed: boolean;
  readonly bundle: string | null;
  readonly verdict: string | null;
  readonly verified: boolean;
  readonly line: string;
  readonly sentence: string;
}

/** Every round's LeRobot result for one model, the files a verifier can recount from. */
async function evalInfos(folder: string, label: string): Promise<string[]> {
  const base = path.join(folder, 'runs', label);
  const rounds = (await readdir(base).catch(() => [] as string[])).filter((name) => name.startsWith('round-')).sort();
  return rounds.map((round) => path.join(base, round, 'eval_info.json'));
}

export async function signModelTest(options: SignModelTestOptions): Promise<SignedModelTest> {
  const label = options.label ?? 'a';
  if (!options.verified) {
    return {
      signed: false,
      bundle: null,
      verdict: null,
      verified: false,
      line: "Unverified setups can't be signed",
      sentence:
        "This model and benchmark pair isn't on Kepler's verified list, so its score may come from a setup mismatch (action format, camera order) rather than the model; Kepler won't sign it.",
    };
  }
  const run = await readModelTestFolder(options.folder);
  const score = await scoreRun(options.folder, label);
  const receipt = JSON.parse(await readFile(path.join(options.folder, 'run.json'), 'utf8')) as Record<string, unknown> & {
    machine?: unknown;
    lock_sha256?: string;
    device?: string;
    steps?: { name: string; argv: string[] }[];
  };
  const manifest = JSON.parse(await readFile(path.join(options.folder, 'artefact.json'), 'utf8')) as { entries: { path: string; digest: string }[] };
  const rows = run.rows.filter((row) => row.label === label);
  const model = run.receipt.config.models.find((entry) => entry.label === label)!;

  const evidence = {
    version: 1,
    kind: 'kepler-model-test',
    run: run.receipt.run,
    model: { id: model.name ?? model.id, revision: model.revision },
    benchmark: run.receipt.config.benchmark.id,
    lerobot: run.receipt.config.pin,
    seed: run.receipt.config.seed,
    episodesPerTask: run.receipt.episodesPerTask ?? run.receipt.config.episodesPerTask,
    device: receipt.device ?? null,
    lock: receipt.lock_sha256 ?? null,
    commands: (receipt.steps ?? []).filter((step) => step.name.startsWith(`eval-${label}-`)).map((step) => step.argv.slice(1)),
    episodes: rows.map((row) => ({ task: `${row.task_group ?? ''}/${String(row.task_id ?? '')}`, seed: row.seed, success: row.success })),
    files: manifest.entries.map((entry) => ({ path: entry.path, digest: entry.digest })),
    proves: 'These files and this record were not changed after signing, and the signer held this key. It does not prove the job ran the model; running the same job again does.',
  };
  const claims = path.join(options.folder, 'claims');
  await mkdir(claims, { recursive: true });
  const evidenceFile = path.join(claims, `model-test-${label}.evidence.json`);
  const bytes = new TextEncoder().encode(`${JSON.stringify(evidence, null, 2)}\n`);
  await writeFile(evidenceFile, bytes);

  /** The recompute: the rate counted again from the bytes just written, not from memory. */
  const reread = JSON.parse(new TextDecoder().decode(bytes)) as { episodes: { success: boolean }[] };
  const recomputed = reread.episodes.filter((episode) => episode.success).length / reread.episodes.length;
  const at = (options.now ?? new Date()).toISOString();

  const written = await writeClaim({
    policyHash: await digestOf({ kind: 'hub-model', id: model.id, revision: model.revision }),
    checkpointHash: await digestOf({ kind: 'hub-commit', id: model.id, revision: model.revision }),
    referenceSetRoot: await digestOf(rows.map(episodeKey)),
    evidenceHash: await digestOf(JSON.parse(new TextDecoder().decode(bytes)) as unknown),
    number: {
      metric: 'success',
      successes: score.successes,
      trials: score.episodes,
      rate: score.rate,
      low: score.low,
      high: score.high,
      confidence: 0.95,
      method: score.method,
      reported: score.rate,
      recomputed,
      agrees: Math.abs(score.rate - recomputed) <= 1e-9,
    },
    design: {
      pairing: 'single-arm',
      stopping: run.receipt.stop === null ? 'fixed-horizon' : 'early-stop',
      strata: score.perTask.length,
      preregistered: false,
    },
    rigDigest: await digestOf({ machine: receipt.machine ?? null, lerobot: run.receipt.config.pin, lock: receipt.lock_sha256 ?? null }),
    assistedBy: null,
    proposals: [],
    into: claims,
    writtenAt: at,
  });
  if (written.refused || written.path === null) {
    return {
      signed: false,
      bundle: null,
      verdict: null,
      verified: false,
      line: 'Not signed',
      sentence: `No claim was written: ${written.claim.incompleteReason ?? 'the writer refused it without a reason'}.`,
    };
  }

  const made = await writeBundle({
    claim: written.claim,
    evidence: [
      evidenceFile,
      path.join(options.folder, 'kepler_episodes.json'),
      path.join(options.folder, 'run.json'),
      path.join(options.folder, 'artefact.json'),
      ...(await evalInfos(options.folder, label)),
    ],
    egress: [],
    into: path.join(options.folder, 'bundle', label),
    ai: 'off',
    key: options.key,
    human: options.human,
    signedAt: at,
  });
  if (options.verifier === null) {
    return {
      signed: true,
      bundle: made.directory,
      verdict: null,
      verified: false,
      line: 'Signed',
      sentence: `Signed into ${made.directory}; this machine has no verifier to check it with.`,
    };
  }
  const opinion = await verifierOpinion(options.verifier, made.directory);
  const ok = /verdict\s+ok$/.test(opinion.verdict ?? '');
  return {
    signed: true,
    bundle: made.directory,
    verdict: opinion.verdict,
    verified: ok,
    line: ok ? 'Signed · verifies' : 'Signed, but does not verify',
    sentence: ok
      ? `Signed and checked: \`node bin/kepler-verify.mjs ${made.directory}\` says ${opinion.verdict ?? ''}. It proves these files were not changed after signing, not that the job ran the model.`
      : `The bundle at ${made.directory} does not verify: ${opinion.refused ?? opinion.verdict ?? 'no verdict'}.`,
  };
}
