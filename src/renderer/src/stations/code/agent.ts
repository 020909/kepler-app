/**
 * The pane's arithmetic, kept out of its markup so a test can hold it without a browser.
 *
 * The one rule that matters here: prose, a diff and a command are three different things, and this
 * module is where the difference is decided. A row is `said`, `did` or `refused`, a diff row is
 * one of five shapes, and a command's state is a word a person can read — never a colour with no
 * sentence beside it.
 */
import type { CodeCommand, CodePaneState, CodeProposal, CommandState, TranscriptKind } from '../../../../shared/code.ts';

export type DiffRowKind = 'file' | 'hunk' | 'add' | 'del' | 'context';

export interface DiffRow {
  readonly kind: DiffRowKind;
  readonly text: string;
}

/** A unified diff, split into rows the pane colours. Headers are not content and are tagged so. */
export function diffRows(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  for (const line of diff.split('\n')) {
    if (line === '') continue;
    if (line.startsWith('--- ') || line.startsWith('+++ ')) rows.push({ kind: 'file', text: line });
    else if (line.startsWith('@@')) rows.push({ kind: 'hunk', text: line });
    else if (line.startsWith('+')) rows.push({ kind: 'add', text: line.slice(1) });
    else if (line.startsWith('-')) rows.push({ kind: 'del', text: line.slice(1) });
    else rows.push({ kind: 'context', text: line.startsWith(' ') ? line.slice(1) : line });
  }
  return rows;
}

export type RowTone = 'said' | 'did' | 'refused';

/** Whether a record row is something the agent said, something it did, or something refused. */
export function toneOf(kind: TranscriptKind): RowTone {
  if (kind === 'prose') return 'said';
  // A denial and a refusal are the two rows that say something did not happen, and they read
  // as the same shape because they are the same answer.
  if (kind === 'refusal' || kind === 'command-denied' || kind === 'command-refused') return 'refused';
  return 'did';
}

/** The verb a row leads with, so a person can scan a run without reading the sentences. */
export function verbOf(kind: TranscriptKind): string {
  switch (kind) {
    case 'run-start':
      return 'run';
    case 'prose':
      return 'said';
    case 'read':
      return 'read';
    case 'glob':
      return 'listed';
    case 'grep':
      return 'searched';
    case 'proposal':
      return 'proposed';
    case 'edited':
      return 'edited';
    case 'accepted':
      return 'accepted';
    case 'rejected':
      return 'rejected';
    case 'write':
      return 'wrote';
    case 'undo':
      return 'undid';
    case 'command-asked':
      return 'asked';
    case 'command-sandbox':
      return 'sandbox';
    case 'command-denied':
      return 'denied';
    case 'command-approved':
      return 'approved';
    case 'command-refused':
      return 'refused';
    case 'command-started':
      return 'ran';
    case 'command-output':
      return 'printed';
    case 'command-exit':
      return 'exited';
    case 'command-cancelled':
      return 'cancelled';
    case 'refusal':
      return 'refused';
    default:
      return 'did';
  }
}

export interface CommandWord {
  readonly label: string;
  /** `waiting` is the only word that asks the person for something. */
  readonly tone: 'waiting' | 'live' | 'ok' | 'bad' | 'off';
}

export function commandWord(state: CommandState, exitCode: number | null): CommandWord {
  switch (state) {
    case 'awaiting-approval':
      return { label: 'waiting for you', tone: 'waiting' };
    case 'running':
      return { label: 'running', tone: 'live' };
    case 'exited':
      return exitCode === 0
        ? { label: 'exited 0', tone: 'ok' }
        : { label: `exited ${exitCode ?? 'unknown'}`, tone: 'bad' };
    case 'refused':
      return { label: 'refused', tone: 'off' };
    case 'cancelled':
      return { label: 'cancelled', tone: 'off' };
    case 'timed-out':
      return { label: 'timed out', tone: 'bad' };
    default:
      return { label: state, tone: 'off' };
  }
}

/**
 * Whether a command ran inside the kernel's boundary, in one line a person can read.
 *
 * A command that ran with no sandbox is not hidden behind a chip: the note says why, because a
 * boundary that silently is not there is the failure this whole pass exists to prevent.
 */
export function sandboxLine(sandbox: { readonly kind: string; readonly network: boolean; readonly note: string | null }): string {
  if (sandbox.kind !== 'sandbox-exec') return sandbox.note ?? 'no sandbox applied';
  return sandbox.network ? 'sandboxed · network declared' : 'sandboxed · no network';
}

/** What a proposal does, in the words a person decides with. */
export function proposalHeadline(proposal: Pick<CodeProposal, 'kind' | 'file'>): string {
  if (proposal.kind === 'create') return `create ${proposal.file}`;
  if (proposal.kind === 'delete') return `delete ${proposal.file}`;
  return `change ${proposal.file}`;
}

/** The undo strip's one line: how many writes are waiting, and the file the last one touched. */
export function undoLine(state: Pick<CodePaneState, 'undo'>): string {
  const live = state.undo.filter((entry) => entry.undoneAt === null);
  if (live.length === 0) return 'no write in this run to undo';
  const last = live[0]!;
  return `${live.length} write${live.length === 1 ? '' : 's'} can be undone · last: ${last.file} (${last.kind})`;
}

/** The rule's own spelling, which is what a person edits. */
export function ruleText(rule: { readonly startsWith: readonly string[] }): string {
  return rule.startsWith.join(' ');
}

/** Parse an edited rule line. An empty line is dropped rather than saved as a rule that matches all. */
export function parseRule(id: string, text: string): { id: string; shows: string; startsWith: string[]; never: string[] } | null {
  const words = text.trim().split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return null;
  return { id, shows: words.join(' '), startsWith: words, never: [';', '|', '>', '<', '&', '$('] };
}

/**
 * The rows in the order a person reads them, with each pending decision at the position where it
 * was asked for. A command waiting for an answer is the one row that blocks the run, so it is
 * never summarised away.
 */
export function waitingCommand(state: Pick<CodePaneState, 'commands'>): CodeCommand | null {
  return state.commands.find((command) => command.state === 'awaiting-approval') ?? null;
}

export function pendingProposal(state: Pick<CodePaneState, 'proposals'>): CodeProposal | null {
  return state.proposals.find((proposal) => proposal.state === 'pending') ?? null;
}
