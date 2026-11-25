/**
 * The repair, end to end: assemble the input, run the model, re-run the validator,
 * record the disposition.
 *
 * The order is the acceptance criterion. Rules run **before** the card renders, so a
 * change naming a key the code does not read is refused and never becomes a card with
 * a plausible wrong answer inside it. A change that passes renders, and the
 * disposition it gets is written to the ledger by the caller: the ledger row exists
 * before anybody sees the slot.
 */
import { readFile } from 'node:fs/promises';
import type { ConfigChange, Diagnostic, RepairOutcome, RepairVerdict } from '../../shared/repair.ts';
import { anchorFor, closesDiagnostic } from './diagnostic.ts';
import { parse as parseYaml } from 'yaml';
import { checkKey, keysReadFrom } from './schema.ts';

export interface RepairRequest {
  readonly configFile: string;
  /** The target's Python file, from the config's `_target_`. */
  readonly targetFile: string;
  readonly diagnostic: Diagnostic;
  /** The model call, injected so a test can supply twenty hand-written proposals. */
  readonly propose: (body: string) => Promise<string>;
}

export interface RepairResult {
  readonly outcome: RepairOutcome;
  /** The payload that was sent, so a caller can log its class without logging contents. */
  readonly payload: string;
}

/** The config as a dotted map, so a proposed key can be compared against a real value. */
export function flattenConfig(value: unknown, prefix = ''): Map<string, string> {
  const flat = new Map<string, string>();
  if (value === null || typeof value !== 'object') return flat;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const at = prefix === '' ? key : `${prefix}.${key}`;
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
      for (const [inner, innerValue] of flattenConfig(entry, at)) flat.set(inner, innerValue);
    } else {
      flat.set(at, JSON.stringify(entry) ?? String(entry));
    }
  }
  return flat;
}

/**
 * The input a repair is worth proposing from, and nothing else: the diagnostic's own
 * sentence, the key it named, the keys the code reads, and the current value of the key
 * in question. No file contents, no paths, no prose from the engineer.
 */
export function assembleRepairInput(input: {
  diagnostic: Diagnostic;
  keys: readonly string[];
  currentValue: string | null;
}): string {
  return JSON.stringify({
    task: 'config-repair',
    diagnostic_kind: input.diagnostic.kind,
    diagnostic_key: input.diagnostic.key,
    expected: input.diagnostic.expected,
    known_keys: input.keys.slice(0, 40),
    current_value: input.currentValue,
    answer_format: '{"key":string,"to":string,"why":string}',
  });
}

/** Parses the model's answer, and a malformed answer is a verdict rather than an exception. */
export function parseChange(output: string): { change: ConfigChange | null; detail: string } {
  const trimmed = output.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { change: null, detail: 'the answer is not JSON, so there is no change to check' };
  }
  const record = parsed as { key?: unknown; to?: unknown; from?: unknown };
  if (typeof record.key !== 'string' || typeof record.to !== 'string') {
    return { change: null, detail: 'the answer has no key and no value' };
  }
  return {
    change: {
      key: record.key,
      from: typeof record.from === 'string' ? record.from : null,
      to: record.to,
    },
    detail: 'the answer parses as a change',
  };
}

/** The card renders only when every rule passes. A failed rule is the refusal. */
export function judgeChange(change: ConfigChange, keys: ReadonlySet<string>): RepairOutcome {
  const verdicts: RepairVerdict[] = [];
  const key = checkKey(change.key, keys);
  verdicts.push({
    name: 'the key is one the code reads',
    passed: key.known,
    detail: key.known
      ? `the target reads ${change.key}`
      : key.suggestion === null
        ? `nothing in the target reads ${change.key}`
        : `nothing in the target reads ${change.key}; it reads ${key.suggestion}`,
  });

  const renders = verdicts.every((verdict) => verdict.passed);
  return {
    renders,
    changes: renders ? [change] : [],
    verdicts,
    closes: false,
    refusal: renders
      ? null
      : `the proposed change was refused before the card rendered: ${verdicts.find((verdict) => !verdict.passed)!.detail}`,
    refusalClass: renders ? null : 'illegal-key',
  };
}

export async function repair(request: RepairRequest): Promise<RepairResult> {
  const anchor = anchorFor(request.diagnostic);
  if (!anchor.anchorable) {
    const reason =
      anchor.reason === 'ambiguous-anchor'
        ? 'this diagnostic names more than one candidate key, so there is nothing unambiguous to anchor a change to'
        : 'this diagnostic names no key, so there is nothing to anchor a change to';
    return {
      payload: '',
      outcome: {
        renders: false,
        changes: [],
        verdicts: [{ name: 'the diagnostic anchors a value', passed: false, detail: reason }],
        closes: false,
        refusal: `no proposal was made: ${reason}`,
        refusalClass: anchor.reason,
      },
    };
  }

  const config = await readFile(request.configFile, 'utf8');
  const parsed = parseYaml(config) as unknown;
  const flat = flattenConfig(parsed);
  const source = await readFile(request.targetFile, 'utf8');
  const keys = keysReadFrom(source);

  const keyed = request.diagnostic.key;
  const currentValue = keyed === null ? null : (flat.get(keyed) ?? null);
  const payload = assembleRepairInput({ diagnostic: request.diagnostic, keys: [...keys], currentValue });

  const output = await request.propose(payload);
  const { change, detail } = parseChange(output);
  if (change === null) {
    return {
      payload,
      outcome: {
        renders: false,
        changes: [],
        verdicts: [{ name: 'the answer parses as a change', passed: false, detail }],
        closes: false,
        refusal: `the proposed change was refused before the card rendered: ${detail}`,
        refusalClass: 'unparseable-proposal',
      },
    };
  }

  const outcome = judgeChange(change, keys);
  return {
    payload,
    outcome: {
      ...outcome,
      closes: outcome.renders ? closesDiagnostic(request.diagnostic, outcome.changes) : false,
      refusalClass: outcome.renders ? null : 'illegal-key',
    },
  };
}
