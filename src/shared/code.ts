/**
 * The code surface: what the agent may do to a project, and how a person sees it.
 *
 * Three verbs read, one verb proposes, one runs. None of them writes a file and none of them
 * starts a process without the person having seen it first: a read returns text, a proposal
 * returns a diff to review, a command returns an ask. Accepting is the only path to disk.
 *
 * The types here are the whole contract between the agent loop, the main process and the pane,
 * so a surface cannot invent a fourth kind of thing the agent did. Prose, a diff and a command
 * are three different shapes on purpose — a person must be able to tell what the agent said from
 * what it did, and a shape that could be either is how that distinction is lost.
 */

/** Why a read, a search or a write was not performed. Each one carries the sentence a person reads. */
export type CodeRefusalCode =
  | 'outside-root'
  | 'not-a-file'
  | 'too-large'
  | 'binary'
  | 'unreadable'
  | 'patch-mismatch'
  | 'no-such-proposal'
  | 'stale-proposal'
  | 'no-undo'
  | 'bad-pattern'
  | 'refused-command';

export interface CodeRefusal {
  readonly ok: false;
  readonly code: CodeRefusalCode | CommandRefusalCode;
  /** The full sentence, printed as written. Never a bare code. */
  readonly sentence: string;
}

/** One line as the reader returns it: the number the editor shows, and the text without its end. */
export interface CodeReadLine {
  readonly n: number;
  readonly text: string;
}

export interface CodeReadRequest {
  readonly file: string;
  /** First line, 1 based. Omit to read from the top. */
  readonly offset?: number;
  /** How many lines. Omit to read to the end or to the byte cap. */
  readonly limit?: number;
}

export type CodeReadResult =
  | {
      readonly ok: true;
      /** Project relative, so a transcript row means the same thing on another machine. */
      readonly file: string;
      readonly bytes: number;
      readonly totalLines: number;
      readonly lines: readonly CodeReadLine[];
      /** True when the returned lines stop short of the file, and why is in `stoppedBy`. */
      readonly truncated: boolean;
      readonly stoppedBy: 'end' | 'limit' | 'cap' | null;
    }
  | CodeRefusal;

export interface CodeGlobRequest {
  /** A glob with `*`, `?` and `**`, matched against project relative paths. */
  readonly pattern: string;
  readonly limit?: number;
}

export type CodeGlobResult =
  | {
      readonly ok: true;
      readonly matches: readonly string[];
      readonly scanned: number;
      readonly truncated: boolean;
    }
  | CodeRefusal;

export interface CodeGrepRequest {
  /** A JavaScript regular expression, not a shell word. */
  readonly pattern: string;
  /** Optional glob the file's project relative path must match. */
  readonly filePattern?: string;
  readonly ignoreCase?: boolean;
  readonly limit?: number;
}

export interface CodeGrepHit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

export type CodeGrepResult =
  | {
      readonly ok: true;
      readonly hits: readonly CodeGrepHit[];
      readonly scanned: number;
      /** Files the search did not read, by name, because they were binary or past the cap. */
      readonly skipped: readonly string[];
      readonly truncated: boolean;
    }
  | CodeRefusal;

/** What a proposal would do, decided from the bytes rather than from what the agent claimed. */
export type CodeChangeKind = 'create' | 'modify' | 'delete';

export interface CodeProposal {
  readonly id: string;
  readonly runId: string;
  /** Project relative. */
  readonly file: string;
  readonly kind: CodeChangeKind;
  /** The bytes on disk now, or null for a create. */
  readonly before: string | null;
  /** The bytes an accept would leave, or null for a delete. */
  readonly after: string | null;
  /** Unified diff, computed here. This is what the person reviews. */
  readonly diff: string;
  readonly additions: number;
  readonly deletions: number;
  readonly state: 'pending' | 'accepted' | 'rejected';
  /** The sentence a rejection carried, when a person gave one. */
  readonly reason: string | null;
  readonly at: string;
}

export interface CodeProposeRequest {
  readonly file: string;
  /** The whole file as it should read. Mutually exclusive with `patch`. */
  readonly content?: string;
  /** A unified diff against the file as it reads now. */
  readonly patch?: string;
  /** Null deletes the file. Only meaningful with neither `content` nor `patch`. */
  readonly delete?: boolean;
}

/**
 * One proposal that touches several files, reviewed and accepted as one thing.
 *
 * An agent's fix is often three files — a model, a config and the test that pins them — and a person
 * judging it is judging one change. The group carries each file's own proposal and the whole diff,
 * and its accept writes all of them or none: a half-applied fix is a tree nobody proposed.
 */
export interface CodeProposalGroup {
  readonly id: string;
  readonly runId: string;
  readonly proposals: readonly CodeProposal[];
  /** Every file's diff, in the order the files were given. */
  readonly diff: string;
  readonly additions: number;
  readonly deletions: number;
  readonly state: 'pending' | 'accepted' | 'rejected';
  readonly reason: string | null;
  readonly at: string;
}

export type CodeProposeGroupResult =
  | { readonly ok: true; readonly group: CodeProposalGroup }
  | CodeRefusal;

export type CodeProposeResult =
  | { readonly ok: true; readonly proposal: CodeProposal }
  | CodeRefusal;

/** The named refusals. No regex decides these; a token that matches nothing is left to a person. */
export type CommandRefusalCode =
  | 'privilege'
  | 'history-rewrite'
  | 'untracked-delete'
  | 'delete-outside'
  | 'secret-path';

export interface CommandRefusal {
  readonly code: CommandRefusalCode;
  /** The name the pane shows in its header: `sudo`, `git reset --hard`, `git clean`. */
  readonly name: string;
  /** Why it is refused, in one sentence, naming what the command would have done. */
  readonly sentence: string;
}

/** A rule a person can read and edit. A command no rule matches waits for a human. */
export interface ApprovalRule {
  readonly id: string;
  /** The rule as a person reads it: `pnpm test`. */
  readonly shows: string;
  /** The exact leading words a command must start with to match, in order. */
  readonly startsWith: readonly string[];
  /** Words that cannot appear anywhere, so `pnpm test; rm -rf x` never matches. */
  readonly never: readonly string[];
}

export interface CodeCommandAsk {
  readonly id: string;
  readonly runId: string;
  /** The command as the agent wrote it. */
  readonly command: string;
  /** The folder it would run in, which is always the project root. */
  readonly cwd: string;
  /** The rule that auto-approved it, or null when a person is being asked. */
  readonly rule: string | null;
  readonly at: string;
}

export type CommandState =
  | 'awaiting-approval'
  | 'running'
  | 'exited'
  | 'refused'
  | 'cancelled'
  | 'timed-out';

/**
 * Whether a command ran inside the kernel's boundary, and why it did not when it did not.
 *
 * This is a field on the command rather than a note in a log somewhere: a record that does not
 * say whether a command was sandboxed cannot be trusted a month later about what it contained.
 */
export interface CommandSandbox {
  readonly kind: 'sandbox-exec' | 'none';
  /** Whether the caller declared the network. Off means no socket was allowed at all. */
  readonly network: boolean;
  /** The sentence a person reads when the sandbox did not apply, or null when it did. */
  readonly note: string | null;
}

export interface CodeCommand {
  readonly id: string;
  readonly runId: string;
  readonly command: string;
  readonly cwd: string;
  readonly state: CommandState;
  /** Who let it run: a rule by name, or a person. Null until one did. */
  readonly approvedBy: string | null;
  /** Why it did not run, when it did not. */
  readonly refusal: CommandRefusal | null;
  readonly exitCode: number | null;
  /** The last lines of output, for the pane and the record. A full log is not kept. */
  readonly output: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  /** Milliseconds the runner allowed, so a timeout is a stated fact rather than an absence. */
  readonly timeoutMs: number;
  readonly sandbox: CommandSandbox;
}

export interface CodeRunRequest {
  readonly command: string;
  /** Milliseconds before the runner kills the tree. Defaults to two minutes. */
  readonly timeoutMs?: number;
  /**
   * Whether this command needs to open a socket. Off by default: the profile denies the network
   * unless the command says it needs one, and the record keeps the declaration.
   */
  readonly network?: boolean;
}

export type CodeRunResult =
  | { readonly ok: true; readonly command: CodeCommand }
  | CodeRefusal;

/** An answer a person gives to a command ask or a proposal. */
export type CodeAnswer =
  | { readonly kind: 'approve' }
  | { readonly kind: 'refuse'; readonly reason: string };

export interface CodeUndoEntry {
  readonly id: string;
  readonly file: string;
  readonly kind: CodeChangeKind;
  readonly at: string;
  readonly undoneAt: string | null;
}

export type CodeUndoResult =
  | {
      readonly ok: true;
      /** The first file this undo restored, for a surface that prints one line about it. */
      readonly file: string;
      /** `restored` put the old bytes back; `deleted` removed a file the write had created. */
      readonly outcome: 'restored' | 'deleted';
      /** Every file restored, each with its own outcome: one for a single write, three for a group. */
      readonly files: readonly { readonly file: string; readonly outcome: 'restored' | 'deleted' }[];
      readonly remaining: number;
    }
  | CodeRefusal;

/**
 * One row of the record. The kind is closed, so a replay reads every action the agent took
 * without a set of kinds nobody validates.
 */
export type TranscriptKind =
  | 'run-start'
  | 'prose'
  /**
   * A thinking model working. Its own kind, because a reader has to be able to tell what the model
   * said from what it thought: one is an answer, the other is a monologue on the way to one.
   */
  | 'thinking'
  | 'read'
  | 'glob'
  | 'grep'
  | 'proposal'
  | 'edited'
  | 'accepted'
  | 'rejected'
  | 'write'
  | 'undo'
  | 'command-asked'
  | 'command-approved'
  | 'command-refused'
  | 'command-started'
  | 'command-sandbox'
  | 'command-output'
  | 'command-denied'
  | 'command-exit'
  | 'command-cancelled'
  | 'refusal'
  /**
   * The operation surface's rows: one per typed call it made, and one for how its run ended. They
   * live in this list because both producers write one transcript, and a kind that only one side
   * could write would have been a second record wearing a shared table's name.
   */
  | 'operation'
  | 'run-end'
  /**
   * A person granting or withdrawing what may leave the machine. It is a transcript row rather than a
   * settings file because a later reader of a record has to know what was permitted when it was made.
   */
  | 'consent';

export interface TranscriptEntry {
  readonly seq: number;
  readonly runId: string;
  readonly at: string;
  readonly kind: TranscriptKind;
  /** The row in one sentence, written when it happened, never reconstructed later. */
  readonly say: string;
  /** The payload a reader needs to check the sentence: the diff, the argv, the exit code. */
  readonly data: Readonly<Record<string, unknown>>;
}

/** What the pane draws. One shape, refetched after every event. */
export interface CodePaneState {
  readonly runId: string | null;
  readonly running: boolean;
  readonly entries: readonly TranscriptEntry[];
  readonly proposals: readonly CodeProposal[];
  readonly commands: readonly CodeCommand[];
  readonly undo: readonly CodeUndoEntry[];
  readonly rules: readonly ApprovalRule[];
  /** The proposal or command waiting on this person right now, if any. */
  readonly awaiting: { readonly proposal: string | null; readonly command: string | null };
}

/** One thing the pane must hear about immediately rather than on the next refetch. */
export interface CodeEvent {
  readonly kind: 'entry' | 'proposal' | 'command' | 'output' | 'state';
  readonly runId: string;
  readonly entry?: TranscriptEntry;
  readonly commandId?: string;
  readonly chunk?: string;
}
