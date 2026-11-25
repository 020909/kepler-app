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
CREATE TABLE IF NOT EXISTS spend (
  id INTEGER PRIMARY KEY,
  month TEXT NOT NULL,
  tokens INTEGER NOT NULL,
  at TEXT NOT NULL
);
`;

export class Ledger {
  readonly #db: Database.Database;

  constructor(file: string) {
    this.#db = new Database(file);
    this.#db.exec(SCHEMA);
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
    return {
      cases,
      refusedByRule: {},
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
