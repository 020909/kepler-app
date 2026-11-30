/**
 * What class of payload this is.
 *
 * The classifier's job is to be pessimistic in one direction: text it does not
 * recognise is raw, because a payload classified too low leaves when it should have
 * been refused, and a payload classified too high is refused when it could have left.
 * Only one of those two mistakes is recoverable.
 */
import type { PayloadClass } from '../../shared/ai.ts';

export interface Classified {
  readonly classification: PayloadClass;
  /** What was found, by kind, for the receipt and the refusal message. */
  readonly found: readonly string[];
  /** The payload with every recognised identifier replaced by a typed placeholder. */
  readonly redacted: string;
}

const PATTERNS: readonly { kind: string; pattern: RegExp; placeholder: string }[] = [
  { kind: 'absolute path', pattern: /(?:^|[\s"'(])(\/[\w.\-]+){3,}/g, placeholder: '<path>' },
  { kind: 'home path', pattern: /~\/[\w.\-/]+/g, placeholder: '<path>' },
  { kind: 'ip address', pattern: /\b\d{1,3}(?:\.\d{1,3}){3}\b/g, placeholder: '<ip>' },
  { kind: 'email', pattern: /[\w.+-]+@[\w-]+\.[\w.]+/g, placeholder: '<email>' },
  { kind: 'user name', pattern: /\b(?:user|user_name|username)\s*[:=]\s*"?([\w.@-]+)"?/g, placeholder: '<user>' },
  { kind: 'hostname', pattern: /\b[a-z0-9][a-z0-9-]*\.(?:local|lan|internal|corp)\b/gi, placeholder: '<host>' },
  { kind: 'dataset id', pattern: /\b[\w-]+\/[\w.-]+[-_]\d{3,}\b/g, placeholder: '<dataset>' },
];

const NUMERIC_ALLOWED = /^[\w.\-:/\[\]{}",\s]*$/;

/**
 * Secrets, which no consent covers.
 *
 * These are matched first and they win: a payload carrying a private key is `secret` whatever else is
 * in it, because the question "may this class leave" has a different answer for a credential than for
 * prose, and a classifier that drowned the key in a prose finding would answer the wrong one.
 */
const SECRETS: readonly { kind: string; pattern: RegExp }[] = [
  { kind: 'a private key block', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: 'an AWS access key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: 'a GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { kind: 'a provider key', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { kind: 'a bearer token', pattern: /\bBearer\s+[A-Za-z0-9._-]{20,}\b/ },
  { kind: 'a credential assignment', pattern: /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|password)\s*[:=]\s*"?[A-Za-z0-9._-]{12,}"?/i },
];

/**
 * A payload is numeric when every character in it is a count, a config value, a field
 * id or a metric name: no path, no host, no free prose. Anything else is at least
 * redacted, and text with prose in it is raw because redaction cannot make prose safe.
 */
export function classifyPayload(payload: string): Classified {
  const found: string[] = [];
  let redacted = payload;

  const secrets = SECRETS.filter((one) => one.pattern.test(payload)).map((one) => one.kind);
  if (secrets.length > 0) {
    /**
     * A secret is not redacted into something else and not reclassified as prose: it is named, and the
     * whole payload takes the class no ceiling reaches.
     */
    return { classification: 'secret', found: secrets, redacted };
  }

  for (const { kind, pattern, placeholder } of PATTERNS) {
    if (!pattern.test(payload)) continue;
    found.push(kind);
    redacted = redacted.replace(pattern, placeholder);
  }

  const prose = /\b(?:the|and|because|should|could|with|from|that)\b/i.test(payload);
  const numeric = found.length === 0 && !prose && NUMERIC_ALLOWED.test(payload);
  const classification: PayloadClass = numeric ? 'numeric' : prose ? 'raw' : 'redacted';

  return { classification, found, redacted };
}

export function allowed(classification: PayloadClass, ceiling: PayloadClass): boolean {
  const order: PayloadClass[] = ['numeric', 'redacted', 'raw', 'secret'];
  return order.indexOf(classification) <= order.indexOf(ceiling);
}
