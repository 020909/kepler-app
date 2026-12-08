import { useMemo, useState, type JSX } from 'react';
import type {
  ApprovalRule,
  CodeCommand,
  CodePaneState,
  CodeProposal,
  TranscriptEntry,
} from '../../../../shared/code.ts';
import {
  commandWord,
  diffRows,
  sandboxLine,
  proposalHeadline,
  ruleText,
  toneOf,
  undoLine,
  verbOf,
  parseRule,
} from './agent';
import './agent.css';

/**
 * The agent's pane: one column where what it said, what it proposed and what it ran look like
 * three different things.
 *
 * That separation is the product decision. Cursor is trusted because a person can tell an
 * assistant's sentence from an edit from a command, so here prose is the body face with a quote
 * rule, a diff is monospace with counted columns and a decision, and a command is a prompt line
 * with a state and an ask. Nothing shares a shape with anything else: a diff that looked like a
 * sentence would be a change nobody read before accepting.
 *
 * The pane decides nothing. Accept, reject, edit, answer and undo are calls it hands back; the main
 * process owns the record and the disk.
 */

const NO_RULES: readonly ApprovalRule[] = [];

export interface AgentPaneProps {
  readonly state: CodePaneState | null;
  /** Why the record could not be read, when it could not. */
  readonly refusal?: string | null;
  readonly onAccept: (id: string) => void;
  readonly onReject: (id: string, reason: string) => void;
  readonly onEdit: (id: string, content: string) => void;
  readonly onUndo: () => void;
  readonly onAnswer: (id: string, approve: boolean, reason: string) => void;
  readonly onCancel: (id: string) => void;
  readonly onRules: (rules: readonly ApprovalRule[]) => void;
}

export function AgentPane({
  state,
  refusal = null,
  onAccept,
  onReject,
  onEdit,
  onUndo,
  onAnswer,
  onCancel,
  onRules,
}: AgentPaneProps): JSX.Element {
  const [rulesOpen, setRulesOpen] = useState(false);

  if (state === null) {
    return (
      <section className="agent-pane" data-agent-pane="empty">
        <p className="agent-empty-title">No agent record yet</p>
        <p className="agent-standing">
          {refusal ?? 'When the agent works in this folder, what it read, the changes it proposed and the commands it ran show here for you to review.'}
        </p>
      </section>
    );
  }

  const undo = undoLine(state);
  const undoCandidate = state.undo.find((entry) => entry.undoneAt === null) ?? null;

  return (
    <section className="agent-pane" data-agent-pane={state.running ? 'running' : 'idle'} data-agent-run={state.runId ?? 'none'}>
      <header className="agent-head">
        <div className="agent-head-line">
          <span className="agent-title">The agent</span>
          <span className="agent-run mono">{state.runId ?? 'no run'}</span>
        </div>
        <div className="agent-head-line">
          <span className="agent-undo-line" data-agent-undo={undo}>
            {undo}
          </span>
          <button
            type="button"
            className="agent-button"
            data-agent-undo-button
            disabled={undoCandidate === null}
            onClick={onUndo}
          >
            Undo
          </button>
          <button
            type="button"
            className="agent-button"
            data-agent-rules-toggle
            aria-expanded={rulesOpen}
            onClick={() => setRulesOpen((open) => !open)}
          >
            Rules
          </button>
        </div>
      </header>

      {rulesOpen ? (
        <RulesEditor rules={state.rules} onSave={onRules} />
      ) : null}

      {state.entries.length === 0 ? (
        <p className="agent-standing">this run has not done anything yet, so the record is empty</p>
      ) : (
        <ol className="agent-record">
          {state.entries.map((entry) => (
            <RecordRow
              key={entry.seq}
              entry={entry}
              state={state}
              onAccept={onAccept}
              onReject={onReject}
              onEdit={onEdit}
              onAnswer={onAnswer}
              onCancel={onCancel}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

interface RowProps {
  readonly entry: TranscriptEntry;
  readonly state: CodePaneState;
  readonly onAccept: (id: string) => void;
  readonly onReject: (id: string, reason: string) => void;
  readonly onEdit: (id: string, content: string) => void;
  readonly onAnswer: (id: string, approve: boolean, reason: string) => void;
  readonly onCancel: (id: string) => void;
}

function RecordRow({ entry, state, onAccept, onReject, onEdit, onAnswer, onCancel }: RowProps): JSX.Element | null {
  const id = typeof entry.data['id'] === 'string' ? (entry.data['id'] as string) : null;

  if (entry.kind === 'proposal' && id !== null) {
    const proposal = state.proposals.find((candidate) => candidate.id === id) ?? null;
    const diff = proposal?.diff ?? (typeof entry.data['diff'] === 'string' ? (entry.data['diff'] as string) : '');
    return (
      <li className="agent-row diff" data-agent-row="proposal" data-proposal-state={proposal?.state ?? 'recorded'}>
        <div className="agent-row-head">
          <span className="agent-verb">proposed</span>
          <span className="agent-row-say mono">
            {proposal === null ? String(entry.data['file'] ?? '') : proposalHeadline(proposal)}
          </span>
          <span className="agent-count mono">
            +{proposal?.additions ?? Number(entry.data['additions'] ?? 0)} −
            {proposal?.deletions ?? Number(entry.data['deletions'] ?? 0)}
          </span>
        </div>
        <DiffBlock diff={diff} />
        {proposal !== null && proposal.state === 'pending' ? (
          <ProposalDecision proposal={proposal} onAccept={onAccept} onReject={onReject} onEdit={onEdit} />
        ) : (
          <p className="agent-disposition mono" data-agent-disposition={proposal?.state ?? 'recorded'}>
            {proposal === null
              ? 'from an earlier session: the diff is in the record and the file is not open'
              : proposal.state === 'accepted'
                ? 'accepted, and written'
                : `rejected${proposal.reason === null ? '' : ` — ${proposal.reason}`}`}
          </p>
        )}
      </li>
    );
  }

  if (entry.kind === 'command-asked' && id !== null) {
    const command = state.commands.find((candidate) => candidate.id === id) ?? null;
    return (
      <li className="agent-row command">
        <CommandCard command={command} entry={entry} onAnswer={onAnswer} onCancel={onCancel} />
      </li>
    );
  }

  const tone = toneOf(entry.kind);
  return (
    <li className={`agent-row ${tone}`} data-agent-row={entry.kind}>
      <div className="agent-row-head">
        <span className="agent-verb">{verbOf(entry.kind)}</span>
        {entry.kind === 'prose' ? (
          <p className="agent-prose">{entry.say}</p>
        ) : (
          <span className="agent-row-say mono">{entry.say}</span>
        )}
      </div>
    </li>
  );
}

function DiffBlock({ diff }: { readonly diff: string }): JSX.Element {
  const rows = useMemo(() => diffRows(diff), [diff]);
  return (
    <div className="agent-diff" data-agent-diff={rows.length}>
      {rows.map((row, index) => (
        <div key={`${index}-${row.text.slice(0, 24)}`} className={`agent-diff-row ${row.kind}`} data-diff-row={row.kind}>
          <span className="agent-diff-mark mono" aria-hidden="true">
            {row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : row.kind === 'hunk' ? '@@' : ' '}
          </span>
          <span className="agent-diff-text mono">{row.text}</span>
        </div>
      ))}
    </div>
  );
}

function ProposalDecision({
  proposal,
  onAccept,
  onReject,
  onEdit,
}: {
  readonly proposal: CodeProposal;
  readonly onAccept: (id: string) => void;
  readonly onReject: (id: string, reason: string) => void;
  readonly onEdit: (id: string, content: string) => void;
}): JSX.Element {
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="agent-decision" data-agent-decision="proposal">
      {editing === null ? (
        <>
          <button type="button" className="agent-button primary" data-agent-accept onClick={() => onAccept(proposal.id)}>
            Accept
          </button>
          <button
            type="button"
            className="agent-button"
            data-agent-edit
            disabled={proposal.kind === 'delete'}
            onClick={() => setEditing(proposal.after ?? '')}
          >
            Edit
          </button>
          <input
            className="agent-reason"
            data-agent-reject-reason
            placeholder="why not"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <button type="button" className="agent-button" data-agent-reject onClick={() => onReject(proposal.id, reason)}>
            Reject
          </button>
        </>
      ) : (
        <>
          <textarea
            className="agent-edit mono"
            data-agent-edit-text
            value={editing}
            spellCheck={false}
            rows={Math.min(24, Math.max(6, editing.split('\n').length + 1))}
            onChange={(event) => setEditing(event.target.value)}
          />
          <div className="agent-decision-row">
            <button
              type="button"
              className="agent-button primary"
              data-agent-edit-save
              onClick={() => {
                onEdit(proposal.id, editing);
                setEditing(null);
              }}
            >
              Save the edit
            </button>
            <button type="button" className="agent-button" data-agent-edit-cancel onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function CommandCard({
  command,
  entry,
  onAnswer,
  onCancel,
}: {
  readonly command: CodeCommand | null;
  readonly entry: TranscriptEntry;
  readonly onAnswer: (id: string, approve: boolean, reason: string) => void;
  readonly onCancel: (id: string) => void;
}): JSX.Element {
  const [reason, setReason] = useState('');
  const text = command?.command ?? String(entry.data['command'] ?? '');
  const state = command?.state ?? 'awaiting-approval';
  const word = commandWord(state, command?.exitCode ?? null);
  const waiting = command !== null && command.state === 'awaiting-approval';
  const live = command !== null && command.state === 'running';
  return (
    <div className="agent-command" data-agent-command={command?.id ?? 'recorded'} data-command-state={state}>
      <div className="agent-row-head">
        <span className="agent-verb">ran</span>
        <span className="agent-prompt mono" data-agent-prompt>
          <span className="agent-prompt-mark" aria-hidden="true">
            $
          </span>
          {text}
        </span>
        <span className={`agent-chip ${word.tone}`} data-command-word={word.label}>
          {word.label}
        </span>
      </div>
      {command?.refusal !== null && command?.refusal !== undefined ? (
        <p className="agent-refusal" data-agent-command-refusal={command.refusal.code}>
          {command.refusal.sentence}
        </p>
      ) : null}
      {waiting ? (
        <div className="agent-decision" data-agent-decision="command">
          <button
            type="button"
            className="agent-button primary"
            data-agent-approve
            onClick={() => onAnswer(command.id, true, '')}
          >
            Run it
          </button>
          <input
            className="agent-reason"
            data-agent-refuse-reason
            placeholder="why not"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <button type="button" className="agent-button" data-agent-refuse onClick={() => onAnswer(command.id, false, reason)}>
            Refuse
          </button>
        </div>
      ) : null}
      {live ? (
        <div className="agent-decision">
          <button type="button" className="agent-button" data-agent-cancel-command onClick={() => onCancel(command.id)}>
            Stop it
          </button>
        </div>
      ) : null}
      {command !== null && command.output !== '' ? (
        <pre className="agent-output mono" data-agent-output={command.output.split('\n').length}>
          {command.output.trimEnd()}
        </pre>
      ) : null}
      {command !== null && command.approvedBy !== null ? (
        <p className="agent-approved mono" data-agent-approved-by={command.approvedBy}>
          {command.approvedBy.startsWith('rule:')
            ? `let run by the rule \`${command.approvedBy.slice(5)}\``
            : 'let run by a person'}
        </p>
      ) : null}
      {command !== null && command.state !== 'awaiting-approval' ? (
        <p className="agent-sandbox mono" data-agent-sandbox={command.sandbox.kind} data-agent-network={command.sandbox.network ? 'declared' : 'none'}>
          {sandboxLine(command.sandbox)}
        </p>
      ) : null}
    </div>
  );
}

function RulesEditor({
  rules,
  onSave,
}: {
  readonly rules: readonly ApprovalRule[];
  readonly onSave: (rules: readonly ApprovalRule[]) => void;
}): JSX.Element {
  const [draft, setDraft] = useState<readonly string[]>(() => rules.map(ruleText));
  const [next, setNext] = useState('');
  return (
    <div className="agent-rules" data-agent-rules>
      <p className="agent-rules-note">
        These run without asking. Everything else, and the same words inside a compound command, waits
        for you.
      </p>
      {draft.map((line, index) => (
        <div className="agent-rule-row" key={`${index}-${line}`}>
          <input
            className="agent-rule mono"
            data-agent-rule={index}
            value={line}
            onChange={(event) => {
              const copy = [...draft];
              copy[index] = event.target.value;
              setDraft(copy);
            }}
          />
          <button
            type="button"
            className="agent-button"
            data-agent-rule-remove={index}
            onClick={() => setDraft(draft.filter((_, at) => at !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      <div className="agent-rule-row">
        <input
          className="agent-rule mono"
          data-agent-rule-new
          placeholder="a command prefix, like pnpm typecheck"
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
        <button
          type="button"
          className="agent-button"
          data-agent-rule-add
          onClick={() => {
            if (next.trim() === '') return;
            setDraft([...draft, next.trim()]);
            setNext('');
          }}
        >
          Add
        </button>
      </div>
      <button
        type="button"
        className="agent-button primary"
        data-agent-rules-save
        onClick={() => {
          const parsed = draft
            .map((line, index) => parseRule(`r${index}`, line))
            .filter((rule): rule is NonNullable<typeof rule> => rule !== null);
          onSave(parsed.length === 0 ? NO_RULES : parsed);
        }}
      >
        Save the rules
      </button>
    </div>
  );
}
