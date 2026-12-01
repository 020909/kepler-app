/**
 * A crash report, redacted and bounded, written locally rather than sent.
 *
 * The beta has no telemetry. A crash becomes a small file the person can read and choose to send,
 * with tokens and keys removed and the file contents never included. The report names the kind of
 * crash (main, renderer, worker) so the next launch can say what happened in one sentence.
 */
import { createHash } from 'node:crypto';

export type CrashKind = 'main' | 'renderer' | 'worker';

export interface CrashInput {
  readonly kind: CrashKind;
  readonly message: string;
  readonly stack: string | null;
  readonly version: string;
  readonly commit: string;
  readonly logTail: readonly string[];
}

export interface CrashReport {
  readonly id: string;
  readonly text: string;
  readonly redacted: number;
}

const SECRET = /(sk-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|xox[bap]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{10,}|api[_-]?key\s*[:=]\s*\S+|token=[A-Za-z0-9._-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/gi;

const PEM = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

function scrub(line: string): { readonly line: string; readonly hits: number } {
  const block = line.replace(PEM, () => { return '[redacted]'; });
  const hits = (line.match(SECRET) ?? []).length;
  return { line: block.replace(SECRET, '[redacted]'), hits };
}

export function buildCrashReport(input: CrashInput): CrashReport {
  let redacted = 0;
  const tail = input.logTail.slice(-200).map((line) => {
    const scrubbed = scrub(line);
    redacted += scrubbed.hits;
    return scrubbed.line;
  });
  const message = scrub(input.message);
  redacted += message.hits;
  const stack = input.stack === null ? null : scrub(input.stack);
  redacted += stack?.hits ?? 0;
  const body = [
    `kind ${input.kind}`,
    `kepler ${input.version} (${input.commit})`,
    `message ${message.line}`,
    stack === null ? 'stack none' : `stack ${stack.line.split('\n').slice(0, 20).join(' | ')}`,
    '--- last 200 log lines ---',
    ...tail,
  ].join('\n');
  const id = `crash-${createHash('sha256').update(body).digest('hex').slice(0, 12)}`;
  return { id, text: `${body}\nid ${id}\n`, redacted };
}

export function crashFileName(id: string): string {
  return `${id}.txt`;
}