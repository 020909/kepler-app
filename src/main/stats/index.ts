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

const BINARY_NAME = process.platform === 'win32' ? 'kepler-stats.exe' : 'kepler-stats';

/**
 * The binary is found where the build puts it, then where cargo leaves it. An
 * override exists so a test or a packaging step can point at either.
 */
export function statsBinary(): string {
  const candidates = [
    process.env['KEPLER_STATS_BIN'],
    typeof __dirname === 'string' ? path.join(__dirname, '../../../sidecar/target/release', BINARY_NAME) : undefined,
    typeof __dirname === 'string' ? path.join(__dirname, '../../sidecar', BINARY_NAME) : undefined,
    path.join(process.cwd(), 'sidecar/target/release', BINARY_NAME),
    path.join(process.cwd(), 'out/sidecar', BINARY_NAME),
  ].filter((candidate): candidate is string => typeof candidate === 'string');
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      'Kepler cannot find the statistics sidecar. Run `pnpm stats:build`, which builds sidecar/ with cargo.',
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
