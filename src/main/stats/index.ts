/**
 * The statistics sidecar.
 *
 * Every function here returns the estimate with the name of the method that
 * produced it, because a number in this product never travels without one. The
 * arithmetic itself is Rust: `sidecar/` holds about three hundred lines, no scipy,
 * no Python, and no question about a licence in the shipping path.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type {
  Design,
  DifferenceEstimate,
  Estimate,
  PValue,
  PowerAnswer,
  SampleSizeAnswer,
  StatsRequest,
} from '../../shared/stats.ts';
import type { SequenceAnswer, SequenceSimulation } from '../../shared/seq.ts';
import { FAMILY_ALPHA, type FamilyAnswer } from '../../shared/family.ts';
import type { ClusterAnswer, ClusterRequest } from '../../shared/cluster.ts';

const BINARY_NAME = process.platform === 'win32' ? 'kepler-stats.exe' : 'kepler-stats';

/**
 * The binary is found beside the application's own code first, then where cargo leaves it. An
 * override exists so a test or a packaging step can point at either.
 *
 * `../sidecar` is the one that matters to a person who installs this: the dmg carries the built
 * binary at `Contents/Resources/app/out/sidecar/kepler-stats`, beside `out/main`, and the working
 * directory of an application opened from Finder is `/`. Without it every run in the shipped dmg
 * died at the evaluation with *"Kepler cannot find the statistics sidecar"* — a sentence about a
 * developer command, shown to somebody who has no repository. The path candidates that depend on
 * the working directory stay for a checkout, where `pnpm stats:build` writes both places.
 */
export function statsBinary(): string {
  const candidates = [
    process.env['KEPLER_STATS_BIN'],
    typeof __dirname === 'string' ? path.join(__dirname, '../sidecar', BINARY_NAME) : undefined,
    typeof __dirname === 'string' ? path.join(__dirname, '../../../sidecar/target/release', BINARY_NAME) : undefined,
    typeof __dirname === 'string' ? path.join(__dirname, '../../sidecar', BINARY_NAME) : undefined,
    path.join(process.cwd(), 'sidecar/target/release', BINARY_NAME),
    path.join(process.cwd(), 'out/sidecar', BINARY_NAME),
  ].filter((candidate): candidate is string => typeof candidate === 'string');
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      `Kepler cannot find the statistics sidecar beside its own code. Run \`pnpm stats:build\`, which builds sidecar/ with cargo. Looked in: ${candidates.join(', ')}`,
    );
  }
  return found;
}

interface RawResponse {
  ok: boolean;
  error?: string;
  method?: string;
  [key: string]: unknown;
}

/** One request in, one response out, and the process ends. */
function ask(binary: string, request: StatsRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`the statistics sidecar exited ${code}: ${stderr.trim()}`));
    });
    child.stdin.end(JSON.stringify(request));
  });
}

export async function runStats<T>(request: StatsRequest): Promise<T & { method: string }> {
  const stdout = await ask(statsBinary(), request);
  const response = JSON.parse(stdout) as RawResponse;
  if (!response.ok) {
    throw new Error(response.error ?? 'the statistics sidecar refused the request');
  }
  return response as unknown as T & { method: string };
}

export async function wilson(successes: number, trials: number, confidence = 0.95): Promise<Estimate> {
  const answer = await runStats<{ point: number; low: number; high: number; confidence: number }>({
    method: 'wilson',
    successes,
    trials,
    confidence,
  });
  return {
    value: answer.point,
    low: answer.low,
    high: answer.high,
    confidence: answer.confidence,
    method: answer.method,
  };
}

export async function newcombe(
  first: { successes: number; trials: number },
  second: { successes: number; trials: number },
  confidence = 0.95,
): Promise<DifferenceEstimate> {
  const answer = await runStats<{ difference: number; low: number; high: number; confidence: number }>({
    method: 'newcombe',
    successes1: first.successes,
    trials1: first.trials,
    successes2: second.successes,
    trials2: second.trials,
    confidence,
  });
  return {
    difference: answer.difference,
    low: answer.low,
    high: answer.high,
    confidence: answer.confidence,
    method: answer.method,
  };
}

/**
 * Tango's score interval for a **paired** difference, second arm minus first (K31).
 *
 * Two arms run on the same seeds are pairs, and only the discordant pairs say anything about the
 * difference; Newcombe's interval treats the arms as independent samples and is too wide (or, when
 * the pairs disagree a lot, misplaced). `aOnly` counts pairs only the first arm solved, `bOnly`
 * pairs only the second solved, `pairs` every pair including ties.
 */
export async function tango(input: {
  readonly aOnly: number;
  readonly bOnly: number;
  readonly pairs: number;
  readonly confidence?: number;
}): Promise<DifferenceEstimate> {
  const answer = await runStats<{ difference: number; low: number; high: number; confidence: number }>({
    method: 'tango',
    aOnly: input.aOnly,
    bOnly: input.bOnly,
    pairs: input.pairs,
    confidence: input.confidence ?? 0.95,
  });
  return {
    difference: answer.difference,
    low: answer.low,
    high: answer.high,
    confidence: answer.confidence,
    method: answer.method,
  };
}

/**
 * K31: a real success rate tightened by simulation (prediction-powered inference, PPI++): a few
 * real trials, their simulation outcomes on the same seeds, and many simulation-only trials.
 */
export interface PpiEstimate {
  readonly estimate: number;
  readonly low: number;
  readonly high: number;
  readonly confidence: number;
  /** 0 ignores the simulator; 1 trusts it fully. Chosen to minimise the variance. */
  readonly lambda: number;
  /** The real-only interval's width over this one's. */
  readonly gain: number;
  readonly realOnlyLow: number;
  readonly realOnlyHigh: number;
  readonly method: string;
}

export async function ppi(input: {
  readonly real: readonly number[];
  readonly pairedSim: readonly number[];
  readonly unlabeledSim: readonly number[];
  readonly confidence?: number;
}): Promise<PpiEstimate> {
  return runStats<Omit<PpiEstimate, 'method'>>({
    method: 'ppi',
    real: [...input.real],
    pairedSim: [...input.pairedSim],
    unlabeledSim: [...input.unlabeledSim],
    confidence: input.confidence ?? 0.95,
  });
}

export async function mcnemar(only1: number, only2: number): Promise<PValue> {
  const answer = await runStats<{ p: number; only1: number; only2: number }>({
    method: 'mcnemar',
    only1,
    only2,
  });
  return { p: answer.p, method: answer.method, only1: answer.only1, only2: answer.only2 };
}

export async function fisher(
  first: { successes: number; trials: number },
  second: { successes: number; trials: number },
): Promise<PValue> {
  const answer = await runStats<{ p: number }>({
    method: 'fisher',
    successes1: first.successes,
    trials1: first.trials,
    successes2: second.successes,
    trials2: second.trials,
  });
  return { p: answer.p, method: answer.method };
}

export async function power(p1: number, p2: number, n: number, confidence = 0.95): Promise<PowerAnswer> {
  const answer = await runStats<{ power: number }>({ method: 'power', p1, p2, n, confidence });
  return { power: answer.power, method: answer.method };
}

export async function sampleSize(
  p1: number,
  p2: number,
  options: { design?: Design; power?: number; confidence?: number; discordantShare?: number } = {},
): Promise<SampleSizeAnswer> {
  const answer = await runStats<{
    perArm: number | null;
    resolvable: boolean;
    reason: string | null;
    design: Design;
    power: number;
    confidence: number;
  }>({
    method: 'sampleSize',
    p1,
    p2,
    design: options.design ?? 'unpaired',
    power: options.power ?? 0.8,
    confidence: options.confidence ?? 0.95,
    discordantShare: options.discordantShare ?? 0.15,
  });
  return {
    perArm: answer.perArm,
    resolvable: answer.resolvable,
    reason: answer.reason,
    design: answer.design,
    power: answer.power,
    confidence: answer.confidence,
    method: answer.method,
  };
}

/**
 * The sequential stop, read at one pair count.
 *
 * `budget` is how many pairs the whole sweep could contribute, which is what the boundary is a
 * fraction of and what the projection is measured against. `crossedAt` is the latch: a sweep that
 * has stopped crossed at a pair count, and reading it again carries that count rather than
 * revisiting a decision the person already acted on.
 */
export async function sequence(input: {
  readonly wins: number;
  readonly losses: number;
  readonly ties: number;
  readonly budget: number;
  readonly confidence?: number;
  readonly crossedAt?: number | null;
}): Promise<SequenceAnswer> {
  const answer = await runStats<SequenceAnswer>({
    method: 'sequence',
    wins: input.wins,
    losses: input.losses,
    ties: input.ties,
    budget: input.budget,
    confidence: input.confidence ?? 0.95,
    crossedAt: input.crossedAt ?? null,
  });
  return {
    method: answer.method,
    confidence: answer.confidence,
    budget: answer.budget,
    pairs: answer.pairs,
    wins: answer.wins,
    losses: answer.losses,
    ties: answer.ties,
    rate: answer.rate,
    low: answer.low,
    high: answer.high,
    decided: answer.decided,
    side: answer.side,
    crossedAt: answer.crossedAt,
    resolvesAt: answer.resolvesAt,
  };
}

/**
 * The validation, as a request rather than a claim in a document: the same null streams through
 * the sequence and through a fixed horizon interval, so the two decision rates are one experiment
 * read two ways.
 */
export async function sequenceSimulation(input: {
  readonly runs: number;
  readonly maxPairs: number;
  readonly confidence?: number;
  readonly seed: number;
}): Promise<SequenceSimulation> {
  const answer = await runStats<SequenceSimulation>({
    method: 'sequenceSimulation',
    runs: input.runs,
    maxPairs: input.maxPairs,
    confidence: input.confidence ?? 0.95,
    seed: input.seed,
  });
  return {
    method: answer.method,
    confidence: answer.confidence,
    runs: answer.runs,
    maxPairs: answer.maxPairs,
    seed: answer.seed,
    sequence: { ...answer.sequence },
    naive: { ...answer.naive },
  };
}

/**
 * Holm–Bonferroni over the family the caller declared.
 *
 * The name travels to the sidecar and comes back on the answer, because the arithmetic is
 * over a search and a search without a name is not one a reader can check. No family and no
 * correction is an error here rather than a silent raw p: the module's own sentence says why.
 */
export async function holm(input: {
  readonly family: string;
  readonly alpha?: number;
  readonly tests: readonly { readonly label: string; readonly p: number }[];
}): Promise<FamilyAnswer> {
  const answer = await runStats<FamilyAnswer>({
    method: 'holm',
    family: input.family.trim(),
    alpha: input.alpha ?? FAMILY_ALPHA,
    tests: input.tests.map((test) => ({ label: test.label, p: test.p })),
  });
  return {
    method: answer.method,
    family: answer.family,
    alpha: answer.alpha,
    count: answer.count,
    applicable: answer.applicable,
    refusal: answer.refusal,
    survivors: answer.survivors,
    tests: answer.tests.map((test) => ({ ...test })),
  };
}

/**
 * The cluster-robust interval over the unit the caller declared.
 *
 * A refusal comes back as a value rather than an exception, because "this corpus has two
 * scenes and a between-scene variance needs four" is an answer a surface prints, not a
 * failure it hides.
 */
export async function clusterWilson(input: ClusterRequest): Promise<ClusterAnswer> {
  const answer = await runStats<ClusterAnswer>({
    method: 'clusterWilson',
    unit: input.unit,
    nesting: input.nesting,
    confidence: input.confidence ?? 0.95,
    clusters: input.clusters.map((cluster) => ({
      ...(cluster.label === undefined ? {} : { label: cluster.label }),
      successes: cluster.successes,
      trials: cluster.trials,
    })),
  });
  return {
    method: answer.method,
    confidence: answer.confidence,
    unit: answer.unit,
    nesting: answer.nesting,
    clusters: answer.clusters,
    episodes: answer.episodes,
    point: answer.point,
    low: answer.low,
    high: answer.high,
    effective: answer.effective,
    designEffect: answer.designEffect,
    icc: answer.icc,
    refusal: answer.refusal,
    needed: answer.needed,
  };
}
