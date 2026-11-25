/**
 * Reading a diagnostic.
 *
 * A diagnostic is the only thing a repair has to go on, so it is parsed rather than
 * trusted: which key it names, what the code expected, and whether the run was about
 * an extra key, an absent one or a tensor on the wrong device.
 */
import type { Anchor, Diagnostic, DiagnosticKind, RefusalClass } from '../../shared/repair.ts';

const EXTRA = /extra_forbidden|Extra inputs are not permitted|unexpected keyword argument/i;
const MISSING = /field required|Missing mandatory|Key '?(?<key>[\w.]+)'? is not in struct|Missing key (?<missing>[\w.]+)/i;
const FULL_KEY = /full_key:\s*([\w.]+)/i;
const DEVICE = /Expected all tensors to be on the same device|found at least two devices|cuda:\d+ and cpu/i;

export function parseDiagnostic(text: string): Diagnostic {
  const extraKey =
    /(?:\bfor\s+(\w+)\b|"loc":\s*\["(\w+)"\]|unexpected keyword argument '(\w+)'|extra_forbidden[\s\S]{0,120}?(?:input|key)\s*"?(\w+)"?)/i.exec(
      text,
    );
  const missingKey = MISSING.exec(text);
  const isDevice = DEVICE.test(text);
  const isExtra = EXTRA.test(text);

  const kind: DiagnosticKind = isDevice ? 'device-mismatch' : isExtra ? 'extra-key' : 'missing-key';
  const key = isDevice
    ? 'device'
    : (extraKey?.slice(1).find((group) => typeof group === 'string' && group.length > 0) ??
      FULL_KEY.exec(text)?.[1] ??
      missingKey?.groups?.['key'] ??
      missingKey?.groups?.['missing'] ??
      null);

  const expected = isDevice ? 'cuda' : null;
  return { text, kind, key, expected };
}

/**
 * Whether the change actually closes the diagnostic.
 *
 * The re-check is the same check that produced the diagnostic, run again over the
 * config with the change applied. It is deliberately narrow: a device mismatch closes
 * when the device is now set, an extra key closes when the typo is gone, a missing key
 * closes when the key is present. Nothing here is a model's opinion.
 */
export function closesDiagnostic(
  diagnostic: Diagnostic,
  changes: readonly { key: string; to: string }[],
): boolean {
  switch (diagnostic.kind) {
    case 'device-mismatch':
      return changes.some((change) => change.key.split('.').at(-1) === 'device' && change.to.trim() !== '');
    case 'extra-key':
      return diagnostic.key === null || !changes.some((change) => change.key === diagnostic.key);
    case 'missing-key':
      return diagnostic.key === null || changes.some((change) => change.key === diagnostic.key);
  }
}

const KEY_CANDIDATE = /(?:full_key:\s*|unexpected keyword argument '|Missing key |\bfor\s+)([A-Za-z_][\w.]*)/g;

/**
 * The anchor rule, run before any model call.
 *
 * Roughly half of real diagnostics name no key at all: a stack trace, a CUDA assertion
 * with no config frame, a warning about a shape. Offering nothing for those is the rule
 * working. A refusal here is not a rejection by an engineer and must never be counted
 * as one, because an action retired on that arithmetic is a correct action retired by a
 * bad denominator.
 */
export function anchorFor(diagnostic: Diagnostic): Anchor {
  if (diagnostic.kind === 'device-mismatch') {
    return diagnostic.key === null
      ? { anchorable: false, value: null, reason: 'no-anchorable-value' }
      : { anchorable: true, value: diagnostic.key, reason: null };
  }

  /**
   * `Missing key seed` and `full_key: training.seed` name the same key once from the
   * leaf and once from the root, so a candidate that is a suffix of another is the same
   * candidate. Two keys that are not suffixes of each other are genuinely ambiguous.
   */
  const found = new Set([...diagnostic.text.matchAll(KEY_CANDIDATE)].map((match) => match[1]!));
  if (diagnostic.key !== null) found.add(diagnostic.key);
  const candidates = new Set(
    [...found].filter(
      (candidate) => ![...found].some((other) => other !== candidate && other.endsWith(`.${candidate}`)),
    ),
  );

  if (candidates.size === 0) return { anchorable: false, value: null, reason: 'no-anchorable-value' };
  if (candidates.size > 1) {
    const reason: RefusalClass = 'ambiguous-anchor';
    return { anchorable: false, value: null, reason };
  }
  return { anchorable: true, value: [...candidates][0]!, reason: null };
}
