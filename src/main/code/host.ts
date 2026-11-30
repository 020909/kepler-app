/**
 * The code surface as the application holds it: one session per open folder, and the ask a person
 * answers.
 *
 * The host is the only thing that knows a window is watching. A session emits, the host forwards
 * to every window, and an `answer` from the pane resolves the promise the session is waiting on.
 * A question nobody answers stays open in the record — which is the honest state of an agent that
 * asked and was not heard — and closing the host refuses everything still waiting, so a command
 * cannot run after the window it was shown in has gone.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  ApprovalRule,
  CodeAnswer,
  CodeCommandAsk,
  CodeEvent,
  CodePaneState,
  CodeProposal,
  CodeProposeRequest,
  CodeProposeResult,
  CodeRefusal,
  CodeRunRequest,
  CodeRunResult,
  CodeUndoResult,
} from '../../shared/code.ts';
import { DEFAULT_RULES } from './policy.ts';
import { CodeSession } from './session.ts';
import { TranscriptStore } from '../transcript/index.ts';

export interface CodeHostOptions {
  /** The record's database. The transcript shares the profile's ledger file. */
  readonly file: string;
  /** Where a person's edited rule list is kept. */
  readonly rulesFile: string;
  readonly emit: (event: CodeEvent) => void;
  readonly home?: string;
  readonly clock?: () => Date;
  /** Injected so a test can drive the host without a window. */
  readonly transcript?: TranscriptStore;
}

export class CodeHost {
  readonly #transcript: TranscriptStore;
  readonly #sessions = new Map<string, CodeSession>();
  readonly #waiting = new Map<string, (answer: CodeAnswer) => void>();
  readonly #rulesFile: string;
  readonly #emit: (event: CodeEvent) => void;
  readonly #home: string | undefined;
  readonly #clock: (() => Date) | undefined;
  #rules: readonly ApprovalRule[];

  constructor(options: CodeHostOptions) {
    this.#transcript = options.transcript ?? new TranscriptStore(options.file, options.clock);
    this.#rulesFile = options.rulesFile;
    this.#emit = options.emit;
    this.#home = options.home;
    this.#clock = options.clock;
    this.#rules = this.#readRules();
  }

  /**
   * The record itself, so the operation surface writes the same table rather than one of its own.
   * A second transcript would make "one record, two producers" a sentence in a comment.
   */
  get transcript(): TranscriptStore {
    return this.#transcript;
  }

  /** The rules a person reads at the top of the pane. */
  get rules(): readonly ApprovalRule[] {
    return this.#rules;
  }

  /** Replace the rule list. Written to the profile, so the next launch keeps it. */
  setRules(rules: readonly ApprovalRule[]): readonly ApprovalRule[] {
    const clean = rules
      .filter((rule) => rule.id.trim() !== '' && rule.startsWith.length > 0)
      .map((rule) => ({
        id: rule.id.trim(),
        shows: rule.shows.trim() === '' ? rule.startsWith.join(' ') : rule.shows.trim(),
        startsWith: rule.startsWith.map((word) => word.trim()).filter((word) => word !== ''),
        never: rule.never ?? [],
      }))
      .filter((rule) => rule.startsWith.length > 0);
    this.#rules = clean;
    writeFileSync(this.#rulesFile, `${JSON.stringify({ rules: clean }, null, 2)}\n`, 'utf8');
    for (const session of this.#sessions.values()) session.refreshRules(clean);
    return this.#rules;
  }

  /** The session for a folder, created on first use with an approver pointed at this host. */
  session(root: string): CodeSession {
    const key = path.resolve(root);
    const existing = this.#sessions.get(key);
    if (existing !== undefined) return existing;
    const session = new CodeSession({
      root: key,
      transcript: this.#transcript,
      rules: this.#rules,
      emit: this.#emit,
      approver: (ask) => this.#ask(ask),
      ...(this.#home === undefined ? {} : { home: this.#home }),
      ...(this.#clock === undefined ? {} : { now: this.#clock }),
    });
    this.#sessions.set(key, session);
    return session;
  }

  /** A person's answer to an ask. False when the ask is gone, which a pane should say rather than swallow. */
  answer(requestId: string, answer: CodeAnswer): boolean {
    const resolve = this.#waiting.get(requestId);
    if (resolve === undefined) return false;
    this.#waiting.delete(requestId);
    resolve(answer);
    return true;
  }

  state(root: string): CodePaneState {
    return this.session(root).state();
  }

  propose(root: string, request: CodeProposeRequest): Promise<CodeProposeResult> {
    return this.session(root).propose(request);
  }

  run(root: string, request: CodeRunRequest): Promise<CodeRunResult> {
    return this.session(root).run(request);
  }

  accept(root: string, id: string): Promise<CodeProposal | CodeRefusal> {
    return this.session(root).accept(id);
  }

  reject(root: string, id: string, reason: string): CodeProposal | CodeRefusal {
    return this.session(root).reject(id, reason);
  }

  edit(root: string, id: string, content: string): CodeProposeResult {
    return this.session(root).edit(id, content);
  }

  undo(root: string): Promise<CodeUndoResult> {
    return this.session(root).undo();
  }

  cancel(root: string, commandId: string): boolean {
    return this.session(root).cancel(commandId);
  }

  /** Everything still running is killed and every open ask refused: the window is gone. */
  close(): void {
    for (const [id, resolve] of this.#waiting) {
      this.#waiting.delete(id);
      resolve({ kind: 'refuse', reason: 'the window closed before an answer came' });
    }
    for (const session of this.#sessions.values()) session.close();
    this.#transcript.close();
  }

  #ask(ask: CodeCommandAsk): Promise<CodeAnswer> {
    return new Promise((resolve) => {
      this.#waiting.set(ask.id, resolve);
      this.#emit({ kind: 'command', runId: ask.runId, commandId: ask.id });
    });
  }

  #readRules(): readonly ApprovalRule[] {
    try {
      const parsed = JSON.parse(readFileSync(this.#rulesFile, 'utf8')) as { rules?: ApprovalRule[] };
      // An empty list is a person's decision too: nothing is auto-approved until they add a rule.
      if (Array.isArray(parsed.rules)) return parsed.rules;
    } catch {
      // No rule file yet is the first launch, not a failure.
    }
    return DEFAULT_RULES;
  }
}
