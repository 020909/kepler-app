/**
 * The proposal ledger.
 *
 * Four tables: the proposal with its model identity and its output verbatim, the
 * disposition with the acting person and a timestamp, the egress row with bytes,
 * destination and class, and the token spend. Four properties are load bearing.
 *
 * The proposal row is written **before** the slot renders, so a proposal that was not
 * recorded is a proposal that never existed rather than one nobody logged. The ledger
 * is append only. Every row can be exported. The whole table is deleted with the
 * project, and nothing is copied anywhere.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  ActionId,
  Disposition,
  DispositionKind,
  EgressRow,
  PayloadClass,
  Proposal,
  ProposalVerdict,
  Receipt,
} from '../../shared/ai.ts';
import type { RepairCounts } from '../../shared/repair.ts';
import type { Verdict, VerdictRequest, VerdictState, VerdictTarget } from '../../shared/verdict.ts';
import type {
  AgentCallRecord,
  AgentEvent,
  AgentEventKind,
  AgentRunState,
  AgentRunView,
  TranscriptProducer,
} from '../../shared/agent.ts';
import { claimableBy } from '../../shared/agent.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS proposal (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  selection TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  output TEXT NOT NULL,
  verdicts TEXT NOT NULL,
  payload_class TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS disposition (
  proposal_id TEXT NOT NULL REFERENCES proposal(id),
  kind TEXT NOT NULL,
  actor TEXT,
  reason TEXT,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS egress (
  id INTEGER PRIMARY KEY,
  proposal_id TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  destination TEXT NOT NULL,
  classification TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sent INTEGER NOT NULL,
  refused TEXT,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS refusal (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  code TEXT NOT NULL,
  target TEXT,
  sentence TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS verdict (
  id TEXT PRIMARY KEY,
  root TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_evidence TEXT,
  value TEXT NOT NULL,
  reason TEXT NOT NULL,
  actor TEXT NOT NULL,
  at TEXT NOT NULL,
  supersedes TEXT
);
CREATE TABLE IF NOT EXISTS spend (
  id INTEGER PRIMARY KEY,
  month TEXT NOT NULL,
  tokens INTEGER NOT NULL,
  at TEXT NOT NULL
);
/*
 * The agent's transcript, in the same file the claims read.
 *
 * An agent action that cannot be shown did not happen, so a run is a row before its first
 * generation and every row it produces is appended to it. The producer column is what separates a typed
 * operation, which may be cited by a claim, from the code surface, which may not — the predicate is
 * in claimableBy and the value here is derived from it rather than asserted by a caller.
 */
CREATE TABLE IF NOT EXISTS agent_run (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  prompt TEXT NOT NULL,
  root TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  producer TEXT NOT NULL,
  ceiling TEXT NOT NULL,
  state TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_event (
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
);
`;

/**
 * The target a stored row names, rebuilt from the row rather than from what the caller expected.
 *
 * A claim's evidence travels with the row, so a claim re-pinned tomorrow is still judged as the
 * document somebody read.
 */
function targetOf(row: { target_kind: string; target_id: string; target_evidence: string | null }): VerdictTarget {
  if (row.target_kind === 'claim') return { kind: 'claim', id: row.target_id, evidence: row.target_evidence };
  return { kind: 'episode', id: Number(row.target_id) };
}

export class Ledger {
  readonly #db: Database.Database;

  constructor(file: string) {
    /** A ledger opens anywhere, including a profile folder that a first launch has not made yet. */
    mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.#db = new Database(file);
    this.#db.exec(SCHEMA);
    /**
     * A profile written before a column existed keeps working: the table is created with
     * every column above, and a database from an earlier build gains the ones it lacks.
     */
    const columns = this.#db.prepare('PRAGMA table_info(verdict)').all() as { name: string }[];
    if (!columns.some((column) => column.name === 'root')) {
      this.#db.exec("ALTER TABLE verdict ADD COLUMN root TEXT NOT NULL DEFAULT ''");
    }
    /**
     * The evidence a claim was judged against arrived with the second target kind. A profile written
     * before it keeps its episode verdicts, which carry no evidence and need none.
     */
    if (!columns.some((column) => column.name === 'target_evidence')) {
      this.#db.exec('ALTER TABLE verdict ADD COLUMN target_evidence TEXT');
    }
  }

  close(): void {
    this.#db.close();
  }

  /** Written before the slot renders. The id is minted here, so it exists before the output does. */
  recordProposal(input: {
    action: ActionId;
    provider: string;
    model: string;
    selection: string;
    inputHash: string;
    output: string;
    verdicts: readonly ProposalVerdict[];
    payloadClass: PayloadClass;
    id?: string;
    createdAt?: string;
  }): Proposal {
    const id = input.id ?? `p-${randomUUID()}`;
    const createdAt = input.createdAt ?? new Date().toISOString();
    this.#db
      .prepare(
        `INSERT INTO proposal (id, action, provider, model, selection, input_hash, output, verdicts, payload_class, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.action,
        input.provider,
        input.model,
        input.selection,
        input.inputHash,
        input.output,
        JSON.stringify(input.verdicts),
        input.payloadClass,
        createdAt,
      );
    return {
      id,
      action: input.action,
      provider: input.provider,
      model: input.model,
      selection: input.selection,
      inputHash: input.inputHash,
      output: input.output,
      verdicts: input.verdicts,
      payloadClass: input.payloadClass,
      createdAt,
    };
  }

  /**
   * A refusal, written where it happened.
   *
   * The count of refusals is the product's honesty: a refusal that leaves no row is
   * indistinguishable from a proposal that was never made, and the accept-rate arithmetic that
   * retired the repair action reads these rows rather than anybody's memory.
   */
  recordRefusal(input: {
    action: string;
    code: string;
    target?: string | null;
    sentence: string;
    at?: string;
  }): { id: string; action: string; code: string; sentence: string } {
    const id = `r-${randomUUID()}`;
    const at = input.at ?? new Date().toISOString();
    this.#db
      .prepare('INSERT INTO refusal (id, action, code, target, sentence, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, input.action, input.code, input.target ?? null, input.sentence, at);
    return { id, action: input.action, code: input.code, sentence: input.sentence };
  }

  /** Refusals by code for one action: the denominator of the layer's own honesty. */
  refusals(action: string): Record<string, number> {
    const rows = this.#db
      .prepare('SELECT code, COUNT(*) AS n FROM refusal WHERE action = ? GROUP BY code')
      .all(action) as { code: string; n: number }[];
    return Object.fromEntries(rows.map((row) => [row.code, row.n]));
  }

  /** Every refusal row, newest last, for the report the model pass prints. */
  refusalRows(): { action: string; code: string; sentence: string; at: string }[] {
    return this.#db
      .prepare('SELECT action, code, sentence, at FROM refusal ORDER BY at ASC, rowid ASC')
      .all() as { action: string; code: string; sentence: string; at: string }[];
  }

  /**
   * A person's judgement. Append only: a change of mind is a second row naming the row it
   * replaces, so the record shows that somebody thought twice rather than showing one
   * opinion that was always held.
   */
  recordVerdict(input: VerdictRequest, id = `v-${randomUUID()}`, at = new Date().toISOString()): Verdict {
    const supersedes = input.supersedes ?? null;
    if (supersedes !== null) {
      const existing = this.#db.prepare('SELECT id FROM verdict WHERE id = ?').get(supersedes) as
        | { id: string }
        | undefined;
      if (existing === undefined) {
        throw new Error(`there is no verdict ${supersedes} to supersede`);
      }
    }
    this.#db
      .prepare(
        `INSERT INTO verdict (id, root, target_kind, target_id, target_evidence, value, reason, actor, at, supersedes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        path.resolve(input.root),
        input.target.kind,
        String(input.target.id),
        input.target.kind === 'claim' ? input.target.evidence : null,
        input.value,
        input.reason,
        input.actor,
        at,
        supersedes,
      );
    return {
      id,
      target: input.target,
      value: input.value,
      reason: input.reason,
      actor: input.actor,
      at,
      supersedes,
    };
  }

  /**
   * Every judgement on one folder, resolved: one row per episode, carrying the judgement in
   * force and the history that got there. A root nobody judged returns nothing, which is an
   * answer and not an error.
   */
  verdictsFor(root: string): VerdictState[] {
    const rows = this.#db
      .prepare(
        `SELECT id, target_kind, target_id, target_evidence, value, reason, actor, at, supersedes FROM verdict
         WHERE root = ? ORDER BY at ASC, rowid ASC`,
      )
      .all(path.resolve(root)) as {
      id: string;
      target_kind: string;
      target_id: string;
      target_evidence: string | null;
      value: string;
      reason: string;
      actor: string;
      at: string;
      supersedes: string | null;
    }[];

    /** Keyed by kind and identity, because an episode 4 and a claim whose id holds a 4 are not one row. */
    const byTarget = new Map<string, { target: VerdictTarget; history: Verdict[] }>();
    for (const row of rows) {
      const target = targetOf(row);
      const key = `${target.kind}:${String(target.id)}`;
      const verdict: Verdict = {
        id: row.id,
        target,
        value: row.value as Verdict['value'],
        reason: row.reason as Verdict['reason'],
        actor: row.actor,
        at: row.at,
        supersedes: row.supersedes,
      };
      const entry = byTarget.get(key);
      if (entry !== undefined) entry.history.push(verdict);
      else byTarget.set(key, { target, history: [verdict] });
    }

    return [...byTarget.values()]
      .sort((a, b) => {
        if (a.target.kind !== b.target.kind) return a.target.kind === 'episode' ? -1 : 1;
        if (a.target.kind === 'episode' && b.target.kind === 'episode') return a.target.id - b.target.id;
        return String(a.target.id) < String(b.target.id) ? -1 : 1;
      })
      .map(({ target, history }) => {
        /** The row in force is the newest one that no later row names. */
        const superseded = new Set(history.map((row) => row.supersedes).filter((value) => value !== null));
        const standing = history.filter((row) => !superseded.has(row.id));
        return {
          target,
          current: standing.length === 0 ? null : standing[standing.length - 1]!,
          history,
        };
      });
  }

  /** Every judgement on one target, oldest first, so a supersession chain reads in order. */
  verdicts(target: VerdictTarget): Verdict[] {
    const rows = this.#db
      .prepare(
        `SELECT id, target_kind, target_id, target_evidence, value, reason, actor, at, supersedes FROM verdict
         WHERE target_kind = ? AND target_id = ? ORDER BY at ASC, rowid ASC`,
      )
      .all(target.kind, String(target.id)) as {
      id: string;
      target_kind: string;
      target_id: string;
      target_evidence: string | null;
      value: string;
      reason: string;
      actor: string;
      at: string;
      supersedes: string | null;
    }[];
    return rows.map((row) => ({
      id: row.id,
      target: targetOf(row),
      value: row.value as Verdict['value'],
      reason: row.reason as Verdict['reason'],
      actor: row.actor,
      at: row.at,
      supersedes: row.supersedes,
    }));
  }

  /**
   * The counts `repairAcceptance` judges, read from what the ledger already holds.
   *
   * Offered is what actually rendered: a proposal somebody kept or turned down. A proposal
   * recorded with no disposition never reached a person, so counting it would make every
   * action look worse than it is. Closure is recorded as its own disposition because the
   * demotion and the closure rate answer different questions.
   */
  repairCounts(action: ActionId): RepairCounts {
    const cases = (
      this.#db.prepare('SELECT COUNT(*) AS n FROM proposal WHERE action = ?').get(action) as { n: number }
    ).n;
    const kinds = this.#db
      .prepare(
        `SELECT d.kind AS kind, COUNT(*) AS n FROM disposition d
         JOIN proposal p ON p.id = d.proposal_id
         WHERE p.action = ? GROUP BY d.kind`,
      )
      .all(action) as { kind: string; n: number }[];
    const count = (kind: string): number => kinds.find((row) => row.kind === kind)?.n ?? 0;
    const byCode = this.refusals(action);
    return {
      cases,
      /** The refusals are read from their own table, so the count cannot be remembered wrongly. */
      refusedByRule: byCode as RepairCounts['refusedByRule'],
      offered: count('accepted') + count('rejected'),
      accepted: count('accepted'),
      closed: count('closed'),
    };
  }

  recordDisposition(input: {
    proposalId: string;
    kind: DispositionKind;
    actor?: string | null;
    reason?: string | null;
    at?: string;
  }): Disposition {
    const at = input.at ?? new Date().toISOString();
    this.#db
      .prepare('INSERT INTO disposition (proposal_id, kind, actor, reason, at) VALUES (?, ?, ?, ?, ?)')
      .run(input.proposalId, input.kind, input.actor ?? null, input.reason ?? null, at);
    return { proposalId: input.proposalId, kind: input.kind, actor: input.actor ?? null, reason: input.reason ?? null, at };
  }

  recordEgress(input: {
    proposalId?: string | null;
    provider: string;
    model: string;
    destination: string;
    classification: PayloadClass;
    bytes: number;
    sent: boolean;
    refused?: string | null;
    at?: string;
  }): EgressRow {
    const at = input.at ?? new Date().toISOString();
    const result = this.#db
      .prepare(
        `INSERT INTO egress (proposal_id, provider, model, destination, classification, bytes, sent, refused, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.proposalId ?? null,
        input.provider,
        input.model,
        input.destination,
        input.classification,
        input.bytes,
        input.sent ? 1 : 0,
        input.refused ?? null,
        at,
      );
    return {
      id: Number(result.lastInsertRowid),
      proposalId: input.proposalId ?? null,
      provider: input.provider,
      model: input.model,
      destination: input.destination,
      classification: input.classification,
      bytes: input.bytes,
      sent: input.sent,
      refused: input.refused ?? null,
      at,
    };
  }

  /**
   * A run, written before its first generation.
   *
   * The same rule as a proposal row: a run that was never recorded is a run that never happened,
   * so the id exists before anything is asked and every event below hangs off it.
   */
  startAgentRun(input: {
    id: string;
    prompt: string;
    root: string | null;
    provider: string;
    model: string;
    producer: TranscriptProducer;
    ceiling: PayloadClass;
    startedAt?: string;
  }): AgentRunView {
    const startedAt = input.startedAt ?? new Date().toISOString();
    const claimable = claimableBy(input.producer);
    this.#db
      .prepare(
        `INSERT INTO agent_run (id, started_at, ended_at, prompt, root, provider, model, producer, ceiling, state)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 'running')`,
      )
      .run(input.id, startedAt, input.prompt, input.root, input.provider, input.model, input.producer, input.ceiling);
    return {
      id: input.id,
      startedAt,
      endedAt: null,
      prompt: input.prompt,
      root: input.root,
      provider: input.provider,
      model: input.model,
      producer: input.producer,
      claimable,
      state: 'running',
      events: [],
    };
  }

  /** One row per thing the agent said or did, appended in the order it happened. */
  recordAgentEvent(runId: string, event: AgentEvent): AgentEvent {
    this.#db
      .prepare('INSERT INTO agent_event (run_id, seq, at, kind, payload) VALUES (?, ?, ?, ?, ?)')
      .run(runId, event.seq, event.at, event.kind, JSON.stringify({ text: event.text, call: event.call }));
    return event;
  }

  finishAgentRun(runId: string, state: AgentRunState, endedAt = new Date().toISOString()): void {
    this.#db.prepare('UPDATE agent_run SET state = ?, ended_at = ? WHERE id = ?').run(state, endedAt, runId);
  }

  /**
   * A whole run, replayed from its rows.
   *
   * The events are read back rather than reconstructed from anything a caller remembers, which is
   * what makes this a record: a run stopped halfway still reads back as the rows it produced.
   */
  readAgentRun(runId: string): AgentRunView | null {
    const run = this.#db.prepare('SELECT * FROM agent_run WHERE id = ?').get(runId) as Record<string, unknown> | undefined;
    if (run === undefined) return null;
    const events = this.#db
      .prepare('SELECT * FROM agent_event WHERE run_id = ? ORDER BY seq ASC')
      .all(runId) as Record<string, unknown>[];
    return {
      id: String(run['id']),
      startedAt: String(run['started_at']),
      endedAt: run['ended_at'] === null ? null : String(run['ended_at']),
      prompt: String(run['prompt']),
      root: run['root'] === null ? null : String(run['root']),
      provider: String(run['provider']),
      model: String(run['model']),
      producer: String(run['producer']) as TranscriptProducer,
      claimable: claimableBy(String(run['producer']) as TranscriptProducer),
      state: String(run['state']) as AgentRunState,
      events: events.map((row) => {
        const payload = JSON.parse(String(row['payload'])) as { text?: string | null; call?: AgentCallRecord | null };
        return {
          runId,
          seq: Number(row['seq']),
          at: String(row['at']),
          kind: String(row['kind']) as AgentEventKind,
          text: payload.text ?? null,
          call: payload.call ?? null,
        };
      }),
    };
  }

  /** The newest runs, which is what the pane lists when it opens on work already done. */
  agentRuns(limit = 20): readonly AgentRunView[] {
    const rows = this.#db
      .prepare('SELECT id FROM agent_run ORDER BY started_at DESC, rowid DESC LIMIT ?')
      .all(limit) as { id: string }[];
    return rows.map((row) => this.readAgentRun(row.id)).filter((run): run is AgentRunView => run !== null);
  }

  recordSpend(month: string, tokens: number): void {
    this.#db
      .prepare('INSERT INTO spend (month, tokens, at) VALUES (?, ?, ?)')
      .run(month, tokens, new Date().toISOString());
  }

  tokensThisMonth(month: string): number {
    const row = this.#db.prepare('SELECT COALESCE(SUM(tokens), 0) AS total FROM spend WHERE month = ?').get(month) as
      | { total: number }
      | undefined;
    return Number(row?.total ?? 0);
  }

  proposals(): Proposal[] {
    const rows = this.#db.prepare('SELECT * FROM proposal ORDER BY created_at, rowid').all() as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row['id']),
      action: String(row['action']) as ActionId,
      provider: String(row['provider']),
      model: String(row['model']),
      selection: String(row['selection']),
      inputHash: String(row['input_hash']),
      output: String(row['output']),
      verdicts: JSON.parse(String(row['verdicts'])) as ProposalVerdict[],
      payloadClass: String(row['payload_class']) as PayloadClass,
      createdAt: String(row['created_at']),
    }));
  }

  dispositions(): Disposition[] {
    const rows = this.#db.prepare('SELECT * FROM disposition ORDER BY at, rowid').all() as Record<string, unknown>[];
    return rows.map((row) => ({
      proposalId: String(row['proposal_id']),
      kind: String(row['kind']) as DispositionKind,
      actor: row['actor'] === null ? null : String(row['actor']),
      reason: row['reason'] === null ? null : String(row['reason']),
      at: String(row['at']),
    }));
  }

  egressRows(): EgressRow[] {
    const rows = this.#db.prepare('SELECT * FROM egress ORDER BY id').all() as Record<string, unknown>[];
    return rows.map((row) => ({
      id: Number(row['id']),
      proposalId: row['proposal_id'] === null ? null : String(row['proposal_id']),
      provider: String(row['provider']),
      model: String(row['model']),
      destination: String(row['destination']),
      classification: String(row['classification']) as PayloadClass,
      bytes: Number(row['bytes']),
      sent: Number(row['sent']) === 1,
      refused: row['refused'] === null ? null : String(row['refused']),
      at: String(row['at']),
    }));
  }

  /**
   * A proposal that was shown and not answered is `not-shown` here rather than
   * rejected, because the two measure different things and a ledger that conflates
   * them cannot say whether the layer or the interface is failing.
   */
  dispositionOf(proposalId: string): DispositionKind | null {
    const row = this.#db
      .prepare('SELECT kind FROM disposition WHERE proposal_id = ? ORDER BY at DESC, rowid DESC LIMIT 1')
      .get(proposalId) as { kind: string } | undefined;
    return row ? (String(row['kind']) as DispositionKind) : null;
  }

  receipt(month: string): Receipt {
    const row = this.#db
      .prepare('SELECT COALESCE(SUM(bytes),0) AS bytes, COUNT(*) AS calls FROM egress WHERE sent = 1 AND at LIKE ?')
      .get(`${month}%`) as { bytes: number; calls: number };
    const refusals = this.#db
      .prepare('SELECT COUNT(*) AS n FROM egress WHERE sent = 0 AND at LIKE ?')
      .get(`${month}%`) as { n: number };
    const hosts = this.#db
      .prepare('SELECT DISTINCT destination FROM egress WHERE at LIKE ? ORDER BY destination')
      .all(`${month}%`) as { destination: string }[];
    return {
      month,
      bytesOut: Number(row.bytes),
      calls: Number(row.calls),
      refusals: Number(refusals.n),
      hosts: hosts.map((entry) => entry.destination),
    };
  }
}
