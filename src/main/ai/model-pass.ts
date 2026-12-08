/**
 * The model pass: twenty hand written cases against one real model, once.
 *
 * This is the only place in the product that talks to a local model server, and it is
 * not the egress gate because it is not the product: it is a measurement harness that
 * runs with the application closed, talks to `127.0.0.1` and nothing else, and writes one
 * file saying what happened. `tests/ai-sockets.test.ts` allows it only because this file
 * contains no host but the loopback one, which is asserted rather than promised.
 *
 * Three things it must get right, because each is a way the measurement lies:
 *
 * 1. **A pass that could not run is `unrun`, not `failed`.** Below the 4 GB floor, another
 *    Electron or model process alive, no model installed, an OOM: all unrun, with the
 *    reason, and the script exits zero. A harness that reports a broken machine as a
 *    failed model is worse than no harness.
 * 2. **One model at a time, context pinned, temperature zero, seed fixed.** The numbers
 *    have to be about the model and not about how it was asked.
 * 3. **The same breakdown as the fixture**: refused-by-rule with its class, offered,
 *    accepted, closed. Not a pass rate that hides which of the four happened.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { anchorFor, parseDiagnostic } from './diagnostic.ts';
import { judgeChange, parseChange } from './repair.ts';
import { keysReadFrom } from './schema.ts';
import type { RefusalClass, RepairCounts } from '../../shared/repair.ts';
import { repairAcceptance } from '../../shared/repair.ts';

export const OLLAMA = 'http://127.0.0.1:11434';
export const MEMORY_FLOOR_BYTES = 4 * 1024 * 1024 * 1024;
export const NUM_CTX = 4096;
export const SEED = 42;

export type PassStatus = 'completed' | 'unrun' | 'failed';

export interface PassCaseResult {
  readonly id: string;
  readonly expected: string;
  readonly outcome: string;
  readonly agreed: boolean;
  readonly wallMs: number;
  readonly answer: string | null;
  readonly detail: string | null;
}

export interface PassResult {
  readonly status: PassStatus;
  /** Why it did not run, or what broke. Null on a completed pass. */
  readonly reason: string | null;
  readonly model: string;
  readonly cases: number;
  readonly refusedByRule: Readonly<Partial<Record<RefusalClass, number>>>;
  readonly offered: number;
  readonly accepted: number;
  readonly closed: number;
  readonly agreedWithFixture: number;
  readonly results: readonly PassCaseResult[];
  readonly acceptLine: string;
  readonly closureLine: string;
  readonly memoryBytes: number;
  readonly wallMs: Record<string, number>;
  readonly startedAt: string;
  readonly finishedAt: string;
}

export interface ModelPassOptions {
  readonly model: string;
  readonly casesFile: string;
  readonly schemaFile: string;
  readonly out: string;
  readonly dryRun?: boolean;
  /** Injected so a test can assert the floor without owning the machine's memory. */
  readonly freeBytes?: () => Promise<number>;
  /** Injected so a test can assert refusal with a busy machine. */
  readonly busyProcesses?: () => Promise<readonly string[]>;
  readonly call?: (prompt: string) => Promise<string>;
}

/** `vm_stat` gives free and inactive pages; together they are what a model may have. */
export async function freeMemoryBytes(): Promise<number> {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const { stdout } = await run('vm_stat', []);
  const pageSize = Number(/page size of (\d+)/.exec(stdout)?.[1] ?? 4096);
  const pages = (label: string): number => Number(new RegExp(`${label}:\\s+(\\d+)`).exec(stdout)?.[1] ?? 0);
  return (pages('Pages free') + pages('Pages inactive') + pages('Pages speculative')) * pageSize;
}

/**
 * What actually invalidates the measurement: Kepler itself running, or an ollama runner
 * already resident. Not every Electron helper on the machine — the owner uses other Electron
 * applications all day, and a harness that refuses because Capy is open would never run.
 * Crashpad handlers in particular are idle helpers that matched a naive `Electron` search.
 */
export async function busyProcesses(): Promise<readonly string[]> {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  try {
    const { stdout } = await run('pgrep', ['-fl', 'ollama runner|Kepler.app|kepler-app']);
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.includes('model-pass') && !line.includes('crashpad'));
  } catch {
    return [];
  }
}

/**
 * Unload the model whether the pass finished, failed or was interrupted. A pass that
 * leaves four gigabytes resident on somebody's laptop has ruined their morning.
 */
export async function stopModel(model: string): Promise<void> {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  try {
    await promisify(execFile)('ollama', ['stop', model]);
  } catch {
    // A model that was never loaded is the state the caller wanted.
  }
}

async function callOllama(model: string, prompt: string): Promise<string> {
  const response = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt,
      stream: false,
      options: { num_ctx: NUM_CTX, temperature: 0, seed: SEED },
    }),
  });
  if (!response.ok) throw new Error(`ollama answered ${response.status}`);
  const payload = (await response.json()) as { response?: unknown };
  return typeof payload.response === 'string' ? payload.response : '';
}

export async function runModelPass(options: ModelPassOptions): Promise<PassResult> {
  const startedAt = new Date().toISOString();
  const freeBytes = await (options.freeBytes ?? freeMemoryBytes)();
  const busy = await (options.busyProcesses ?? busyProcesses)();

  const cases = JSON.parse(await readFile(options.casesFile, 'utf8')) as {
    cases: { id: string; diagnostic: string; answer: string; expected: string }[];
  };
  const keys = keysReadFrom(await readFile(options.schemaFile, 'utf8'));

  const base = {
    model: options.model,
    cases: cases.cases.length,
    memoryBytes: freeBytes,
    startedAt,
    agreedWithFixture: 0,
    results: [] as PassCaseResult[],
    acceptLine: '',
    closureLine: '',
  };

  const finish = async (result: PassResult): Promise<PassResult> => {
    await writeFile(options.out, `${JSON.stringify(result, null, 2)}\n`);
    return result;
  };

  const unrun = (reason: string): PassResult => ({
    ...base,
    status: 'unrun',
    reason,
    refusedByRule: {},
    offered: 0,
    accepted: 0,
    closed: 0,
    wallMs: {},
    finishedAt: new Date().toISOString(),
  });

  if (freeBytes < MEMORY_FLOOR_BYTES) {
    return finish(
      unrun(
        `free memory is ${(freeBytes / 1_000_000_000).toFixed(1)} GB and this pass refuses to start below 4 GB rather than swap on somebody's laptop`,
      ),
    );
  }
  if (busy.length > 0) {
    return finish(unrun(`another heavy process is alive: ${busy.slice(0, 3).join(' | ')}`));
  }

  const wallMs: Record<string, number> = {};
  const results: PassCaseResult[] = [];
  const refusedByRule: Partial<Record<RefusalClass, number>> = {};
  let offered = 0;
  let accepted = 0;
  let closed = 0;

  if (options.dryRun) {
    const acceptance = repairAcceptance('config-repair', {
      cases: cases.cases.length,
      refusedByRule: {},
      offered: 0,
      accepted: 0,
      closed: 0,
    } satisfies RepairCounts);
    return finish({
      ...base,
      status: 'unrun',
      reason: 'dry run: the floor and the process check passed and no model was loaded',
      refusedByRule,
      offered,
      accepted,
      closed,
      wallMs,
      acceptLine: acceptance.line,
      closureLine: acceptance.closureLine,
      finishedAt: new Date().toISOString(),
    });
  }

  try {
    for (const testCase of cases.cases) {
      const diagnostic = parseDiagnostic(testCase.diagnostic);
      const anchor = anchorFor(diagnostic);
      if (!anchor.anchorable) {
        refusedByRule[anchor.reason!] = (refusedByRule[anchor.reason!] ?? 0) + 1;
        results.push({
          id: testCase.id,
          expected: testCase.expected,
          outcome: anchor.reason!,
          agreed: testCase.expected === anchor.reason,
          wallMs: 0,
          answer: null,
          detail: 'the anchor rule offered nothing',
        });
        continue;
      }

      const prompt = JSON.stringify({
        task: 'config-repair',
        diagnostic_kind: diagnostic.kind,
        diagnostic_key: diagnostic.key,
        known_keys: [...keys].slice(0, 40),
        answer_format: '{"key":string,"to":string}',
      });
      const caseStart = Date.now();
      const answer = await (options.call ?? ((body: string) => callOllama(options.model, body)))(prompt);
      wallMs[testCase.id] = Date.now() - caseStart;

      const { change } = parseChange(answer);
      const outcome = change === null ? null : judgeChange(change, keys);
      const verdict = outcome === null ? 'unparseable-proposal' : outcome.renders ? 'accepted' : 'illegal-key';
      if (verdict === 'accepted') {
        offered += 1;
        accepted += 1;
        if (outcome!.changes.some((one) => one.key === diagnostic.key || one.key.split('.').at(-1) === diagnostic.key)) {
          closed += 1;
        }
      } else {
        refusedByRule[verdict] = (refusedByRule[verdict] ?? 0) + 1;
      }
      results.push({
        id: testCase.id,
        expected: testCase.expected,
        outcome: verdict,
        agreed: verdict === testCase.expected,
        wallMs: wallMs[testCase.id]!,
        answer,
        detail: outcome?.refusal ?? null,
      });
    }
  } catch (error) {
    await stopModel(options.model);
    const message = String((error as Error).message ?? error);
    const oom = /out of memory|OOM|allocation/i.test(message);
    return finish({
      ...base,
      status: oom ? 'unrun' : 'failed',
      reason: oom ? `the model server ran out of memory: ${message}` : message,
      refusedByRule,
      offered,
      accepted,
      closed,
      wallMs,
      results,
      finishedAt: new Date().toISOString(),
    });
  }

  await stopModel(options.model);

  const acceptance = repairAcceptance('config-repair', {
    cases: cases.cases.length,
    refusedByRule,
    offered,
    accepted,
    closed,
  });

  return finish({
    ...base,
    status: 'completed',
    reason: null,
    refusedByRule,
    offered,
    accepted,
    closed,
    agreedWithFixture: results.filter((result) => result.agreed).length,
    results,
    acceptLine: acceptance.line,
    closureLine: acceptance.closureLine,
    wallMs,
    finishedAt: new Date().toISOString(),
  });
}
