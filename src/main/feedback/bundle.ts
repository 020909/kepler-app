/**
 * The feedback bundle: what a person sends, after reading it.
 *
 * It contains version, commit, OS, the last run and crash ids, and the tail of the renderer/main log
 * with secrets redacted. It never contains file contents, dataset rows or a model key. The preview is
 * the file: the same builder returns both, so a line the person did not see cannot be sent.
 */
export interface FeedbackInput {
  readonly version: string;
  readonly commit: string;
  readonly platform: string;
  readonly lastRunId: string | null;
  readonly lastCrashId: string | null;
  readonly logLines: readonly string[];
}

export interface FeedbackBundle {
  readonly preview: string;
  readonly secretsRedacted: number;
}

const SECRET = /(sk-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|xox[bap]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{10,}|api[_-]?key\s*[:=]\s*\S+|token=[A-Za-z0-9._-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/gi;

export function buildFeedbackBundle(input: FeedbackInput): FeedbackBundle {
  let secretsRedacted = 0;
  const lines = input.logLines.slice(-200).map((line) => {
    const matches = line.match(SECRET) ?? [];
    secretsRedacted += matches.length;
    return line.replace(SECRET, '[redacted]');
  });
  const preview = [
    `kepler ${input.version} (${input.commit})`,
    `platform ${input.platform}`,
    `last run ${input.lastRunId ?? 'none'}`,
    `last crash ${input.lastCrashId ?? 'none'}`,
    '--- last 200 log lines, secrets redacted ---',
    ...lines,
  ].join('\n');
  return { preview, secretsRedacted };
}