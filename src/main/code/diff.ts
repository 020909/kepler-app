/**
 * A unified diff, computed here and never taken from a model's word.
 *
 * The pane reviews what this produces, so it has to be the same text a person would get from
 * `diff -u`: headers naming the file twice, hunks with three lines of context, and a
 * `\ No newline at end of file` marker where the last line has none. A patch the agent wrote
 * is applied by `applyPatch` below, which verifies every context line before it returns
 * anything — a patch that does not describe the file as it reads is refused, not guessed at.
 */
import type { CodeChangeKind } from '../../shared/code.ts';

interface Op {
  readonly tag: ' ' | '-' | '+';
  readonly text: string;
  readonly noNewline: boolean;
}

/** Line arrays that keep their own line ending out of the comparison but not out of the text. */
function split(text: string): { lines: string[]; finalNewline: boolean } {
  if (text === '') return { lines: [], finalNewline: true };
  const finalNewline = text.endsWith('\n');
  const body = finalNewline ? text.slice(0, -1) : text;
  return { lines: body.split('\n'), finalNewline };
}

function join(lines: readonly string[], finalNewline: boolean): string {
  if (lines.length === 0) return '';
  return finalNewline ? `${lines.join('\n')}\n` : lines.join('\n');
}

/**
 * The edit script between two line arrays.
 *
 * Common prefix and suffix are trimmed first, which is what keeps a one line change in a
 * thousand line file cheap. The middle is an LCS table, capped: past the cap the pair is
 * reported as a whole replacement, because a diff that takes ten seconds to compute on a
 * file a person is waiting to review is worse than an honest coarse one.
 */
function script(before: readonly string[], after: readonly string[]): Op[] {
  const ops: Op[] = [];
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }
  const left = before.slice(head, before.length - tail);
  const right = after.slice(head, after.length - tail);

  for (let index = 0; index < head; index += 1) ops.push({ tag: ' ', text: before[index]!, noNewline: false });

  const CAP = 1_600;
  if (left.length * right.length > CAP * CAP) {
    for (const text of left) ops.push({ tag: '-', text, noNewline: false });
    for (const text of right) ops.push({ tag: '+', text, noNewline: false });
  } else {
    const rows = left.length + 1;
    const columns = right.length + 1;
    const table = new Uint32Array(rows * columns);
    for (let row = left.length - 1; row >= 0; row -= 1) {
      for (let column = right.length - 1; column >= 0; column -= 1) {
        table[row * columns + column] =
          left[row] === right[column]
            ? table[(row + 1) * columns + column + 1]! + 1
            : Math.max(table[(row + 1) * columns + column]!, table[row * columns + column + 1]!);
      }
    }
    let row = 0;
    let column = 0;
    while (row < left.length && column < right.length) {
      if (left[row] === right[column]) {
        ops.push({ tag: ' ', text: left[row]!, noNewline: false });
        row += 1;
        column += 1;
      } else if (table[(row + 1) * columns + column]! >= table[row * columns + column + 1]!) {
        ops.push({ tag: '-', text: left[row]!, noNewline: false });
        row += 1;
      } else {
        ops.push({ tag: '+', text: right[column]!, noNewline: false });
        column += 1;
      }
    }
    for (; row < left.length; row += 1) ops.push({ tag: '-', text: left[row]!, noNewline: false });
    for (; column < right.length; column += 1) ops.push({ tag: '+', text: right[column]!, noNewline: false });
  }

  for (let index = before.length - tail; index < before.length; index += 1) {
    ops.push({ tag: ' ', text: before[index]!, noNewline: false });
  }
  return ops;
}

export interface UnifiedDiff {
  readonly text: string;
  readonly additions: number;
  readonly deletions: number;
}

/**
 * The diff a person reviews. A create reads as `--- /dev/null`, a delete as `+++ /dev/null`,
 * which is how a patch of each applies anywhere.
 */
export function unifiedDiff(file: string, before: string | null, after: string | null): UnifiedDiff {
  const left = before === null ? null : split(before);
  const right = after === null ? null : split(after);
  const ops = script(left?.lines ?? [], right?.lines ?? []);
  const additions = ops.filter((op) => op.tag === '+').length;
  const deletions = ops.filter((op) => op.tag === '-').length;

  const lines = [`--- ${left === null ? '/dev/null' : `a/${file}`}`, `+++ ${right === null ? '/dev/null' : `b/${file}`}`];
  const CONTEXT = 3;
  const changed = ops.map((op) => op.tag !== ' ');
  if (!changed.includes(true)) return { text: '', additions: 0, deletions: 0 };

  let index = 0;
  while (index < ops.length) {
    if (!changed[index]) {
      index += 1;
      continue;
    }
    let start = Math.max(0, index - CONTEXT);
    let end = Math.min(ops.length, index + CONTEXT + 1);
    // Grow the hunk while a later change is close enough that the two would share context.
    for (;;) {
      let next = end;
      while (next < ops.length && !changed[next]) next += 1;
      if (next < ops.length && next - end <= CONTEXT * 2) {
        end = Math.min(ops.length, next + CONTEXT + 1);
        continue;
      }
      break;
    }
    // Widen back over the leading context so the hunk starts where the person reads.
    while (start > 0 && !changed[start - 1] && index - start < CONTEXT) start -= 1;

    const leftBefore = ops.slice(0, start).filter((op) => op.tag !== '+').length;
    const rightBefore = ops.slice(0, start).filter((op) => op.tag !== '-').length;
    const body = ops.slice(start, end);
    const leftCount = body.filter((op) => op.tag !== '+').length;
    const rightCount = body.filter((op) => op.tag !== '-').length;
    lines.push(`@@ -${leftCount === 0 ? leftBefore : leftBefore + 1},${leftCount} +${rightCount === 0 ? rightBefore : rightBefore + 1},${rightCount} @@`);
    for (const op of body) lines.push(`${op.tag}${op.text}`);
    if (left !== null && right !== null) {
      const lastLeft = left.lines[left.lines.length - 1];
      const lastRight = right.lines[right.lines.length - 1];
      const touchesEnd = body.some((op) => op.text === lastLeft && op.tag !== '+') || body.some((op) => op.text === lastRight && op.tag === '+');
      if (touchesEnd && !left.finalNewline) lines.push('\\ No newline at end of file');
    }
    index = end;
  }
  return { text: lines.join('\n'), additions, deletions };
}

export type PatchOutcome =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly sentence: string };

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Apply a unified diff to text, verifying it first.
 *
 * Every context line and every removed line is compared with what is on disk. The first
 * disagreement stops the whole patch with the line number and both spellings, because a patch
 * applied one hunk at a time against a file that has moved is how a half-edit lands.
 */
export function applyPatch(before: string, patch: string): PatchOutcome {
  const source = split(before);
  const lines = patch.split('\n');
  let header = 0;
  while (header < lines.length && !HUNK.test(lines[header]!)) header += 1;
  if (header === lines.length) {
    return { ok: false, sentence: 'the patch has no hunk header, so there is nothing in it to apply' };
  }
  const out: string[] = [];
  let cursor = 0;
  let offset = 0;
  let index = header;
  while (index < lines.length) {
    const line = lines[index]!;
    const match = HUNK.exec(line);
    if (match === null) {
      index += 1;
      continue;
    }
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    const target = count === 0 ? start : start - 1;
    const at = target + offset;
    if (at < cursor || at > source.lines.length) {
      return { ok: false, sentence: `the patch says line ${start}, and the file has ${source.lines.length}` };
    }
    out.push(...source.lines.slice(cursor, at));
    cursor = at;
    index += 1;
    let added = 0;
    let removed = 0;
    const consume = (): string | null => {
      const next = lines[index] ?? null;
      index += 1;
      if (next === null) return null;
      if (next === '\\ No newline at end of file') return consume();
      return next;
    };
    while (index < lines.length) {
      const body = lines[index]!;
      if (body.startsWith('@@') || body.startsWith('--- ') || body.startsWith('+++ ')) break;
      if (body.startsWith(' ')) {
        const text = body.slice(1);
        const actual = source.lines[cursor];
        if (actual !== text) {
          return {
            ok: false,
            sentence: `the patch does not apply: line ${cursor + 1} expects \`${text}\` and the file says \`${actual ?? 'nothing'}\``,
          };
        }
        out.push(actual);
        cursor += 1;
        index += 1;
      } else if (body.startsWith('-')) {
        const text = body.slice(1);
        const actual = source.lines[cursor];
        if (actual !== text) {
          return {
            ok: false,
            sentence: `the patch does not apply: line ${cursor + 1} removes \`${text}\` and the file says \`${actual ?? 'nothing'}\``,
          };
        }
        cursor += 1;
        removed += 1;
        index += 1;
        if ((lines[index] ?? '') === '\\ No newline at end of file') index += 1;
      } else if (body.startsWith('+')) {
        out.push(body.slice(1));
        added += 1;
        index += 1;
        if ((lines[index] ?? '') === '\\ No newline at end of file') index += 1;
      } else if (body === '') {
        // A trailing empty line is the split's own artefact, not a context line.
        index += 1;
      } else {
        const stray = consume();
        if (stray === null) break;
        return { ok: false, sentence: `the patch has a line that is neither context, added nor removed: \`${body}\`` };
      }
    }
    offset += added - removed;
  }
  out.push(...source.lines.slice(cursor));
  return { ok: true, text: join(out, source.finalNewline) };
}

/** The kind of change, read from the two sides rather than from the request that asked for it. */
export function kindOf(before: string | null, after: string | null): CodeChangeKind {
  if (before === null) return 'create';
  if (after === null) return 'delete';
  return 'modify';
}
