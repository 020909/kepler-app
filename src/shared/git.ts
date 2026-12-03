/**
 * Git, as a bar and a diff view need it: three facts and one refusal shape.
 *
 * The engine behind this file is a set of `git` invocations, and every one of them returns a value
 * rather than throwing: `{ok: true, value}` or `{ok: false, refusal}`, where the refusal is a
 * sentence naming what git said and what a person can do about it. Nothing above this layer has to
 * know how git reports failure, and an Electron handler never has to wrap a thrown error.
 *
 * The parsers live here rather than beside the process calls because they are the part with rules:
 * porcelain v2 has a documented grammar, and every ambiguity in it (a rename, a path with a space, a
 * branch with no upstream) is decided once, in a function a test can drive without a repository.
 *
 * The sentences are placeholder copy. The owner put the words on screen under the designer's hand,
 * so `CAPY-UI-REQUESTS.md` records each one with the fact it states and asks for the final wording;
 * the tests hold the fact, never the phrasing.
 */

/** What happened to a path, as the bar prints it. */
export type GitChangeKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';

/** One path git reports, with the two sides it can be on. */
export interface GitChange {
  /** Project relative, as git prints it. */
  readonly path: string;
  /** The name a rename or copy came from, and null otherwise. */
  readonly from: string | null;
  readonly kind: GitChangeKind;
  /** The index holds a change for this path. */
  readonly staged: boolean;
  /** The working tree holds a change for this path. */
  readonly unstaged: boolean;
}

/** What the bar reads: where the folder stands, in one call. */
export interface GitStatus {
  /** The repository's top level, absolute. Null when the folder is not in a repository. */
  readonly root: string | null;
  readonly inRepo: boolean;
  /** The branch name, or null on a detached head. */
  readonly branch: string | null;
  readonly detached: boolean;
  /** The upstream ref, when one is configured. */
  readonly upstream: string | null;
  readonly ahead: number;
  readonly behind: number;
  readonly changes: readonly GitChange[];
  readonly clean: boolean;
  /** One line for the bar. Placeholder copy; `CAPY-UI-REQUESTS.md` asks for the final wording. */
  readonly sentence: string;
}

export interface GitBranches {
  readonly current: string | null;
  readonly local: readonly string[];
  readonly remote: readonly string[];
}

/** One `git diff` file, parsed into hunks so a view can render unified or split from the same data. */
export type GitDiffFileStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'binary';

export type GitDiffLineKind = 'context' | 'added' | 'removed';

export interface GitDiffLine {
  readonly kind: GitDiffLineKind;
  /** The line's text without its marker and without its newline. */
  readonly text: string;
  /** The line's number in the old file, or null on an added line. */
  readonly oldLine: number | null;
  /** The line's number in the new file, or null on a removed line. */
  readonly newLine: number | null;
}

export interface GitHunk {
  /** The `@@` header as git printed it, so a person can check the numbers. */
  readonly header: string;
  readonly oldStart: number;
  readonly oldLines: number;
  readonly newStart: number;
  readonly newLines: number;
  readonly lines: readonly GitDiffLine[];
}

export interface GitFileDiff {
  readonly path: string;
  readonly from: string | null;
  readonly status: GitDiffFileStatus;
  readonly binary: boolean;
  readonly hunks: readonly GitHunk[];
  readonly additions: number;
  readonly deletions: number;
}

export interface GitDiff {
  readonly files: readonly GitFileDiff[];
  readonly additions: number;
  readonly deletions: number;
  /** True when there is nothing to show, whichever side was asked for. */
  readonly empty: boolean;
  /** One line for the view's header. Placeholder copy, like every sentence here. */
  readonly sentence: string;
}

/** Why an operation did not happen. One code, one sentence, and never a stack. */
export type GitRefusalCode =
  | 'not-a-repository'
  | 'git-missing'
  | 'timeout'
  | 'unknown-branch'
  | 'detached-head'
  | 'dirty-tree'
  | 'nothing-staged'
  | 'empty-message'
  | 'path-outside'
  | 'refused-by-policy'
  | 'command-failed';

export interface GitRefusal {
  readonly code: GitRefusalCode;
  readonly sentence: string;
}

export type GitResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: GitRefusal };

/**
 * One clone event.
 *
 * The running phases are git's own percentages; the last event carries `state: 'done'` or
 * `'failed'` with the folder and branch, or the refusal, so a surface never needs a second call to
 * learn how the clone ended.
 */
export interface GitCloneEvent {
  readonly id: string;
  readonly phase: string;
  readonly percent: number | null;
  readonly sentence: string;
  readonly state: 'running' | 'done' | 'failed';
  readonly folder: string | null;
  readonly branch: string | null;
  readonly refusal: GitRefusal | null;
}

export function refused(code: GitRefusalCode, sentence: string): { readonly ok: false; readonly refusal: GitRefusal } {
  return { ok: false, refusal: { code, sentence } };
}

export function accepted<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

/** The sentence a folder that is not a repository gets. Named once; the bar and the tests share it. */
export const NOT_A_REPOSITORY = 'this folder is not a git repository, so there is no branch to show and nothing to stage; open a folder that git already knows.';

/**
 * The status sentence: branch, the count of what changed, and how far it has drifted.
 *
 * It is built here rather than in the bar so the same words appear in the panel, the tests and a
 * support answer. A clean tree says so once; a dirty one names the counts rather than the paths,
 * because the paths are the diff view's job.
 */
export function statusSentence(status: Omit<GitStatus, 'sentence'>): string {
  if (!status.inRepo) return NOT_A_REPOSITORY;
  const head = status.detached || status.branch === null ? 'detached head' : status.branch;
  const changed = status.changes.length;
  const staged = status.changes.filter((one) => one.staged).length;
  const untracked = status.changes.filter((one) => one.kind === 'untracked').length;
  const parts = [head];
  if (changed === 0) parts.push('clean');
  else {
    parts.push(`${changed} ${changed === 1 ? 'path' : 'paths'} changed`);
    if (staged > 0) parts.push(`${staged} staged`);
    if (untracked > 0) parts.push(`${untracked} untracked`);
  }
  if (status.ahead > 0) parts.push(`ahead ${status.ahead}`);
  if (status.behind > 0) parts.push(`behind ${status.behind}`);
  return parts.join(' · ');
}

/** A status with its sentence filled in, from the fields alone. */
export function withSentence(status: Omit<GitStatus, 'sentence'>): GitStatus {
  return { ...status, sentence: statusSentence(status) };
}

/** The empty status of a folder that is not a repository. */
export function notARepository(): GitStatus {
  return withSentence({
    root: null,
    inRepo: false,
    branch: null,
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    changes: [],
    clean: true,
  });
}

interface PorcelainLine {
  readonly xy: string;
  readonly path: string;
  readonly from: string | null;
}

/**
 * Split `git status --porcelain=v2 --branch` output into its branch header and its entries.
 *
 * The grammar is git's own: `#` lines are headers, `1` and `2` are tracked entries (the second with
 * a rename source after a tab), `?` is untracked and `u` is a conflict. A line this parser does not
 * understand is skipped rather than guessed at — a status that invents an entry is worse than one
 * that undercounts, because the count is what a person stages against.
 */
function readPorcelain(text: string): { header: Map<string, string>; entries: PorcelainLine[] } {
  const header = new Map<string, string>();
  const entries: PorcelainLine[] = [];
  for (const line of text.split('\n')) {
    if (line === '') continue;
    if (line.startsWith('# ')) {
      const [key, ...rest] = line.slice(2).split(' ');
      if (key !== undefined) header.set(key, rest.join(' '));
      continue;
    }
    if (line.startsWith('1 ')) {
      // 1 XY sub mH mI mW hH hI path
      const fields = line.split(' ');
      const xy = fields[1] ?? '..';
      const path = fields.slice(8).join(' ');
      if (path !== '') entries.push({ xy, path, from: null });
      continue;
    }
    if (line.startsWith('2 ')) {
      // 2 XY sub mH mI mW hH hI Xscore path<TAB>origPath
      const fields = line.split(' ');
      const xy = fields[1] ?? '..';
      const rest = fields.slice(9).join(' ');
      const tab = rest.indexOf('\t');
      const path = tab === -1 ? rest : rest.slice(0, tab);
      const from = tab === -1 ? null : rest.slice(tab + 1);
      if (path !== '') entries.push({ xy, path, from });
      continue;
    }
    if (line.startsWith('u ')) {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const fields = line.split(' ');
      const xy = fields[1] ?? 'UU';
      const path = fields.slice(10).join(' ');
      if (path !== '') entries.push({ xy, path, from: null });
      continue;
    }
    if (line.startsWith('? ')) {
      entries.push({ xy: '??', path: line.slice(2), from: null });
      continue;
    }
    if (line.startsWith('! ')) {
      // Ignored paths are asked for by nobody; the bar does not count them.
      continue;
    }
  }
  return { header, entries };
}

/** The change kind a porcelain XY pair names, from the side that moved. */
export function kindOf(xy: string): GitChangeKind {
  const x = xy[0] ?? '.';
  const y = xy[1] ?? '.';
  if (x === '?' || y === '?') return 'untracked';
  if (x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D')) return 'conflicted';
  const side = y !== '.' ? y : x;
  if (side === 'R' || x === 'R') return 'renamed';
  if (side === 'A') return 'added';
  if (side === 'D') return 'deleted';
  return 'modified';
}

/**
 * Parse a status from git's own text.
 *
 * `root` is the repository top level the command was run against; it is passed rather than derived
 * because a linked worktree and a subdirectory both print paths the same way and only the caller
 * knows which tree the bar is describing.
 */
export function parseStatus(text: string, root: string): GitStatus {
  const { header, entries } = readPorcelain(text);
  const head = header.get('branch.head') ?? '';
  const detached = head === '(detached)' || head === '';
  const oid = header.get('branch.oid') ?? '';
  const initial = oid === '(initial)';
  const upstream = header.get('branch.upstream') ?? null;
  const ab = header.get('branch.ab') ?? '';
  const abMatch = /^\+(\d+) -(\d+)$/.exec(ab);
  const changes = entries.map((entry): GitChange => ({
    path: entry.path,
    from: entry.from,
    kind: kindOf(entry.xy),
    staged: entry.xy[0] !== '.' && entry.xy[0] !== '?',
    unstaged: entry.xy[1] !== '.' || entry.xy[0] === '?',
  }));
  const status: Omit<GitStatus, 'sentence'> = {
    root,
    inRepo: true,
    branch: detached ? null : head,
    detached: detached && !initial,
    upstream,
    ahead: abMatch === null ? 0 : Number(abMatch[1]),
    behind: abMatch === null ? 0 : Number(abMatch[2]),
    changes,
    clean: changes.length === 0,
  };
  return withSentence(status);
}

/** Parse `git for-each-ref` output: one `refs/heads` or `refs/remotes` name per line. */
export function parseBranches(text: string, current: string | null): GitBranches {
  const local: string[] = [];
  const remote: string[] = [];
  for (const line of text.split('\n')) {
    const name = line.trim();
    if (name === '') continue;
    if (name.startsWith('refs/heads/')) local.push(name.slice('refs/heads/'.length));
    else if (name.startsWith('refs/remotes/')) remote.push(name.slice('refs/remotes/'.length));
  }
  return { current, local: local.sort(), remote: remote.sort() };
}

/** The sentence the diff view's header prints, for a parsed diff. */
export function diffSentence(diff: Pick<GitDiff, 'files' | 'additions' | 'deletions'>): string {
  if (diff.files.length === 0) return 'no changes';
  const files = `${diff.files.length} ${diff.files.length === 1 ? 'file' : 'files'}`;
  return `${files} · +${diff.additions} −${diff.deletions}`;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Parse unified diff text into files, hunks and lines.
 *
 * Only what a viewer draws is kept: the file's two names, its status, its hunks with both line
 * numbers, and the counts. A binary file is one row with `binary: true` and no hunks, because a
 * viewer that pretends to show bytes is lying about what it read.
 */
export function parseDiff(text: string): GitDiff {
  const files: GitFileDiff[] = [];
  let current: { path: string; from: string | null; status: GitDiffFileStatus; binary: boolean; hunks: GitHunk[]; additions: number; deletions: number } | null = null;
  let hunk: { header: string; oldStart: number; oldLines: number; newStart: number; newLines: number; lines: GitDiffLine[] } | null = null;
  let oldLine = 0;
  let newLine = 0;

  const finishHunk = (): void => {
    if (current !== null && hunk !== null) current.hunks.push(hunk);
    hunk = null;
  };
  const finishFile = (): void => {
    finishHunk();
    if (current !== null) files.push(current);
    current = null;
  };

  for (const raw of text.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      finishFile();
      const rest = raw.slice('diff --git '.length);
      const cut = rest.indexOf(' b/');
      const from = cut === -1 ? null : rest.slice(0, cut).replace(/^a\//, '');
      const path = cut === -1 ? rest : rest.slice(cut + 3);
      current = { path, from, status: 'modified', binary: false, hunks: [], additions: 0, deletions: 0 };
      continue;
    }
    if (current === null) continue;
    if (raw.startsWith('new file mode')) {
      current.status = 'added';
      continue;
    }
    if (raw.startsWith('deleted file mode')) {
      current.status = 'deleted';
      continue;
    }
    if (raw.startsWith('rename from ')) {
      current.from = raw.slice('rename from '.length);
      current.status = 'renamed';
      continue;
    }
    if (raw.startsWith('rename to ')) {
      current.path = raw.slice('rename to '.length);
      current.status = 'renamed';
      continue;
    }
    if (raw.startsWith('Binary files ') || raw.startsWith('GIT binary patch')) {
      current.binary = true;
      current.status = current.status === 'added' ? 'added' : current.status === 'deleted' ? 'deleted' : 'binary';
      continue;
    }
    if (raw.startsWith('--- ')) continue;
    if (raw.startsWith('+++ ')) continue;
    const match = HUNK.exec(raw);
    if (match !== null) {
      finishHunk();
      const oldStart = Number(match[1]);
      const oldLines = match[2] === undefined ? 1 : Number(match[2]);
      const newStart = Number(match[3]);
      const newLines = match[4] === undefined ? 1 : Number(match[4]);
      hunk = { header: raw, oldStart, oldLines, newStart, newLines, lines: [] };
      oldLine = oldStart;
      newLine = newStart;
      continue;
    }
    if (hunk === null) continue;
    const marker = raw[0];
    const body = raw.slice(1);
    if (marker === ' ') hunk.lines.push({ kind: 'context', text: body, oldLine: oldLine++, newLine: newLine++ });
    else if (marker === '-') {
      hunk.lines.push({ kind: 'removed', text: body, oldLine: oldLine++, newLine: null });
      current.deletions += 1;
    } else if (marker === '+') {
      hunk.lines.push({ kind: 'added', text: body, oldLine: null, newLine: newLine++ });
      current.additions += 1;
    } else if (marker === '\\') {
      // `\ No newline at end of file` describes the line above it; the viewer keeps no marker.
      continue;
    }
  }
  finishFile();

  const additions = files.reduce((sum, one) => sum + one.additions, 0);
  const deletions = files.reduce((sum, one) => sum + one.deletions, 0);
  return { files, additions, deletions, empty: files.length === 0, sentence: diffSentence({ files, additions, deletions }) };
}
