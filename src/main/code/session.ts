/**
 * The code surface: the four things an agent may do to a project, and the record of each.
 *
 * A read returns text. A search returns matches. A write is a proposal — a diff a person reviews,
 * accepts, edits or rejects — and only an accept touches the disk. A command is an ask: refused by
 * name, auto-approved by a rule the person can read, or waited on until a person says yes.
 *
 * Everything the agent does lands in the transcript before the caller gets an answer, so a run that
 * happened is a run that can be replayed from the record alone. The undo stack is the transcript's
 * own `agent_write` table: undo restores the previous bytes, and a file that changed after the
 * agent wrote it is refused rather than overwritten, because undo is not an authority to discard
 * somebody else's edit.
 *
 * This is the boundary, stated once: it is a desktop application acting as the person, with the
 * person's own permissions. What contains it is the approval and the undo, not a container.
 */
import { randomUUID } from 'node:crypto';
import { chmod, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type {
  ApprovalRule,
  CodeAnswer,
  CodeCommand,
  CodeCommandAsk,
  CodeEvent,
  CodeGlobRequest,
  CodeGlobResult,
  CodeGrepRequest,
  CodeGrepResult,
  CodePaneState,
  CodeProposal,
  CodeProposalGroup,
  CodeProposeGroupResult,
  CodeProposeRequest,
  CodeProposeResult,
  CodeReadRequest,
  CodeReadResult,
  CodeRefusal,
  CodeRunRequest,
  CodeRunResult,
  CodeUndoResult,
} from '../../shared/code.ts';
import type { ReplayStep, TranscriptStore } from '../transcript/index.ts';
import { replay } from '../transcript/index.ts';
import type { TranscriptKind } from '../../shared/code.ts';
import { applyPatch, kindOf, unifiedDiff } from './diff.ts';
import { classify, DEFAULT_RULES, ruleFor } from './policy.ts';
import { CommandRunner, type RunOutcome } from './runner.ts';
import { denialsIn, disposeProfile, planSandbox, type SandboxPlan } from './sandbox.ts';
import { formatOf, glob, grep, readFile as readProjectText, resolveInside, resolveRoot, relative } from './reader.ts';

/** The longest a command may run before the runner kills its group. */
export const MAX_TIMEOUT_MS = 600_000;

export const DEFAULT_TIMEOUT_MS = 120_000;

/** Lines in a text, counting a trailing newline as the end of the last line rather than a new one. */
function lineCount(text: string): number {
  if (text === '') return 0;
  return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n').length;
}

/** How many commands the pane keeps live. Older ones are in the record, not in the panel. */
const KEEP = 50;

/**
 * How a person's answer arrives. In the application it is a promise the window resolves; in a
 * suite it is scripted. A session without one can still be asked to run something, and the ask is
 * recorded as waiting — an ask nobody can answer is a fact about the run, not an error.
 */
export type Approver = (ask: CodeCommandAsk) => Promise<CodeAnswer>;

export interface CodeSessionOptions {
  readonly root: string;
  readonly transcript: TranscriptStore;
  readonly runner?: CommandRunner;
  readonly rules?: readonly ApprovalRule[];
  readonly approver?: Approver;
  readonly now?: () => Date;
  readonly emit?: (event: CodeEvent) => void;
  readonly home?: string;
  readonly runId?: string;
}

interface Mutable {
  proposals: Map<string, CodeProposal>;
  groups: Map<string, CodeProposalGroup>;
  commands: Map<string, CodeCommand>;
}

export class CodeSession {
  readonly root: string;
  readonly runId: string;
  readonly #transcript: TranscriptStore;
  readonly #runner: CommandRunner;
  #rules: readonly ApprovalRule[];
  readonly #approver: Approver | undefined;
  readonly #now: () => Date;
  readonly #emit: (event: CodeEvent) => void;
  readonly #home: string;
  readonly #state: Mutable = { proposals: new Map(), groups: new Map(), commands: new Map() };
  readonly #waiters = new Map<string, (command: CodeCommand) => void>();
  /** The profile each live command runs under, so it can be deleted when the command ends. */
  readonly #profiles = new Map<string, SandboxPlan>();
  #base: Promise<string> | null = null;

  constructor(options: CodeSessionOptions) {
    this.root = options.root;
    this.runId = options.runId ?? `a-${randomUUID()}`;
    this.#transcript = options.transcript;
    this.#runner = options.runner ?? new CommandRunner();
    this.#rules = options.rules ?? DEFAULT_RULES;
    this.#approver = options.approver;
    this.#now = options.now ?? (() => new Date());
    this.#emit = options.emit ?? (() => undefined);
    this.#home = options.home ?? os.homedir();
  }

  /** A rule list a person edited while this session was open. The next ask reads it. */
  refreshRules(rules: readonly ApprovalRule[]): void {
    this.#rules = rules;
  }

  /** The record, in the order it happened. */
  entries(): ReturnType<TranscriptStore['entries']> {
    return this.#transcript.entries(this.runId);
  }

  replay(): ReplayStep[] {
    return replay(this.entries());
  }

  /** The agent's own words, kept apart from what it did. */
  say(text: string): void {
    this.#record('prose', text, {});
  }

  async read(request: CodeReadRequest): Promise<CodeReadResult> {
    const result = await readProjectText(this.root, request.file, request.offset ?? 1, request.limit);
    if (!result.ok) {
      this.#record('refusal', result.sentence, { code: result.code, file: request.file });
      return result;
    }
    const from = result.lines[0]?.n ?? 0;
    const to = result.lines[result.lines.length - 1]?.n ?? from;
    this.#record(
      'read',
      `read ${result.file} lines ${from}-${to} of ${result.totalLines}${result.truncated ? ' (stopped at the caller\'s limit)' : ''}`,
      { file: result.file, from, to, totalLines: result.totalLines, truncated: result.truncated },
    );
    return result;
  }

  async glob(request: CodeGlobRequest): Promise<CodeGlobResult> {
    const result = await glob(this.root, request.pattern, request.limit);
    if (!result.ok) {
      this.#record('refusal', result.sentence, { code: result.code, pattern: request.pattern });
      return result;
    }
    this.#record('glob', `matched ${result.matches.length} path${result.matches.length === 1 ? '' : 's'} for \`${request.pattern}\``, {
      pattern: request.pattern,
      matches: result.matches,
      scanned: result.scanned,
      truncated: result.truncated,
    });
    return result;
  }

  async grep(request: CodeGrepRequest): Promise<CodeGrepResult> {
    const result = await grep(this.root, request);
    if (!result.ok) {
      this.#record('refusal', result.sentence, { code: result.code, pattern: request.pattern });
      return result;
    }
    this.#record(
      'grep',
      `found ${result.hits.length} hit${result.hits.length === 1 ? '' : 's'} for \`${request.pattern}\` in ${result.scanned} file${result.scanned === 1 ? '' : 's'}`,
      { pattern: request.pattern, hits: result.hits, scanned: result.scanned, skipped: result.skipped, truncated: result.truncated },
    );
    return result;
  }

  async propose(request: CodeProposeRequest): Promise<CodeProposeResult> {
    const prepared = await this.#prepare(request);
    if (!prepared.ok) return this.#refuse(prepared.code, prepared.sentence);
    this.#state.proposals.set(prepared.proposal.id, prepared.proposal);
    this.#record(
      'proposal',
      `proposed ${prepared.proposal.kind === 'create' ? 'a new file' : prepared.proposal.kind === 'delete' ? 'a deletion' : 'a change'}: ${prepared.proposal.file} (+${prepared.proposal.additions} −${prepared.proposal.deletions})`,
      {
        id: prepared.proposal.id,
        file: prepared.proposal.file,
        kind: prepared.proposal.kind,
        diff: prepared.proposal.diff,
        additions: prepared.proposal.additions,
        deletions: prepared.proposal.deletions,
      },
    );
    this.#emit({ kind: 'proposal', runId: this.runId });
    return { ok: true, proposal: prepared.proposal };
  }

  /**
   * One proposal over several files, reviewed and accepted as one change.
   *
   * Each file goes through the same `#prepare` a single proposal uses, so there is still one place
   * that decides what a proposal is. A file that fails refuses the whole group by name: a group with
   * the broken file quietly dropped would be a fix whose diff does not say what it leaves out.
   */
  async proposeGroup(requests: readonly CodeProposeRequest[]): Promise<CodeProposeGroupResult> {
    if (requests.length === 0) {
      return this.#refuse('bad-pattern', 'a grouped proposal needs at least one file; none was given.');
    }
    const proposals: CodeProposal[] = [];
    for (const request of requests) {
      const prepared = await this.#prepare(request);
      if (!prepared.ok) {
        return this.#refuse(prepared.code, `${prepared.sentence}${proposals.length === 0 ? '' : ` (the ${proposals.length} file(s) before it were not proposed either)`}`);
      }
      proposals.push(prepared.proposal);
    }
    const diff = proposals.map((proposal) => proposal.diff).join('');
    const group: CodeProposalGroup = {
      id: `g-${randomUUID()}`,
      runId: this.runId,
      proposals,
      diff,
      additions: proposals.reduce((sum, proposal) => sum + proposal.additions, 0),
      deletions: proposals.reduce((sum, proposal) => sum + proposal.deletions, 0),
      state: 'pending',
      reason: null,
      at: this.#now().toISOString(),
    };
    for (const proposal of proposals) this.#state.proposals.set(proposal.id, proposal);
    this.#state.groups.set(group.id, group);
    this.#record(
      'proposal',
      `proposed one change over ${proposals.length} files: ${proposals.map((proposal) => proposal.file).join(', ')} (+${group.additions} −${group.deletions})`,
      { id: group.id, files: proposals.map((proposal) => proposal.file), diff, additions: group.additions, deletions: group.deletions },
    );
    this.#emit({ kind: 'proposal', runId: this.runId });
    return { ok: true, group };
  }

  /**
   * A person's edit to the proposal, before it is applied. The diff is recomputed from the edited
   * text rather than patched, so the diff shown is always the diff that would be written.
   */
  edit(id: string, content: string): CodeProposeResult {
    const proposal = this.#state.proposals.get(id);
    if (proposal === undefined) return this.#refuse('no-such-proposal', `there is no proposal ${id} in this run.`);
    if (proposal.state !== 'pending') {
      return this.#refuse('stale-proposal', `the proposal for ${proposal.file} was already ${proposal.state}, so it cannot be edited.`);
    }
    if (proposal.kind === 'delete') {
      return this.#refuse('stale-proposal', `the proposal deletes ${proposal.file}; there is no text in it for a person to edit.`);
    }
    const diff = unifiedDiff(proposal.file, proposal.before, content);
    const edited: CodeProposal = { ...proposal, after: content, diff: diff.text, additions: diff.additions, deletions: diff.deletions };
    this.#state.proposals.set(id, edited);
    this.#record('edited', `edited the proposal for ${proposal.file}: now (+${diff.additions} −${diff.deletions})`, {
      id,
      file: proposal.file,
      diff: diff.text,
    });
    this.#emit({ kind: 'proposal', runId: this.runId });
    return { ok: true, proposal: edited };
  }

  reject(id: string, reason: string): CodeProposal | CodeRefusal {
    const proposal = this.#state.proposals.get(id);
    if (proposal === undefined) return this.#refuse('no-such-proposal', `there is no proposal ${id} in this run.`);
    if (proposal.state !== 'pending') {
      return this.#refuse('stale-proposal', `the proposal for ${proposal.file} was already ${proposal.state}.`);
    }
    const rejected: CodeProposal = { ...proposal, state: 'rejected', reason: reason.trim() === '' ? null : reason.trim() };
    this.#state.proposals.set(id, rejected);
    this.#record(
      'rejected',
      reason.trim() === ''
        ? `a person rejected the change to ${proposal.file}, and nothing was written`
        : `a person rejected the change to ${proposal.file} — ${reason.trim()} — and nothing was written`,
      { id, file: proposal.file, reason: rejected.reason },
    );
    this.#emit({ kind: 'proposal', runId: this.runId });
    return rejected;
  }

  /** The only path to disk. Atomic: a temporary file beside the target, then one rename. */
  async accept(id: string): Promise<CodeProposal | CodeRefusal> {
    const proposal = this.#state.proposals.get(id);
    if (proposal === undefined) return this.#refuse('no-such-proposal', `there is no proposal ${id} in this run.`);
    if (proposal.state !== 'pending') {
      return this.#refuse('stale-proposal', `the proposal for ${proposal.file} was already ${proposal.state}.`);
    }
    const base = await this.#root();
    if (base === null) return this.#refuse('not-a-file', `this surface needs a folder; ${this.root} could not be opened.`);
    let target: string;
    try {
      target = await resolveInside(base, proposal.file, proposal.before === null);
    } catch {
      const folder = path.dirname(path.resolve(base, proposal.file));
      const exists = (await stat(folder).catch(() => null))?.isDirectory() === true;
      return this.#refuse(
        exists ? 'outside-root' : 'not-a-file',
        exists
          ? `${proposal.file} is no longer inside the folder this window has open, so the change was not written.`
          : `${relative(base, folder)} is not a folder in this project, so ${proposal.file} cannot be created there.`,
      );
    }
    const current = await this.#bytesOf(target);
    if ((current?.text ?? null) !== proposal.before) {
      return this.#refuse(
        'stale-proposal',
        `${proposal.file} changed after this proposal was made, so accepting it would write over somebody else's edit; make the change again against what the file says now.`,
      );
    }
    try {
      await this.#apply(target, proposal.after, current === null ? null : current.mode);
    } catch (error) {
      return this.#refuse(
        'unreadable',
        `${proposal.file} could not be written: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const accepted: CodeProposal = { ...proposal, state: 'accepted' };
    this.#state.proposals.set(id, accepted);
    this.#transcript.recordWrite({
      runId: this.runId,
      file: proposal.file,
      kind: proposal.kind,
      before: proposal.before,
      after: proposal.after,
    });
    this.#record('accepted', `a person accepted the ${proposal.kind} of ${proposal.file} (+${proposal.additions} −${proposal.deletions})`, {
      id,
      file: proposal.file,
      kind: proposal.kind,
    });
    this.#record(
      'write',
      proposal.after === null
        ? `deleted ${proposal.file}`
        : `wrote ${proposal.file}: ${Buffer.byteLength(proposal.after, 'utf8')} bytes, ${lineCount(proposal.after)} lines`,
      { file: proposal.file, bytes: proposal.after === null ? 0 : Buffer.byteLength(proposal.after, 'utf8') },
    );
    this.#emit({ kind: 'proposal', runId: this.runId });
    return accepted;
  }

  /**
   * Accept a grouped proposal: every file is checked, then every file is written, then one receipt.
   *
   * The check pass runs over all of them before a byte is touched, because "the second file was stale"
   * discovered after the first was written leaves a tree that is half of one change. A write that
   * fails partway rolls the files it already wrote back to the bytes they had, so the accept either
   * lands whole or does not land.
   */
  async acceptGroup(id: string): Promise<CodeProposalGroup | CodeRefusal> {
    const group = this.#state.groups.get(id);
    if (group === undefined) return this.#refuse('no-such-proposal', `there is no grouped proposal ${id} in this run.`);
    if (group.state !== 'pending') {
      return this.#refuse('stale-proposal', `that grouped proposal was already ${group.state}, so it cannot be accepted again.`);
    }
    const base = await this.#root();
    if (base === null) return this.#refuse('not-a-file', `this surface needs a folder; ${this.root} could not be opened.`);

    const planned: { proposal: CodeProposal; target: string; mode: number | null }[] = [];
    for (const proposal of group.proposals) {
      let target: string;
      try {
        target = await resolveInside(base, proposal.file, proposal.before === null);
      } catch {
        return this.#refuse('outside-root', `${proposal.file} is no longer inside the folder this window has open, so none of the ${group.proposals.length} files were written.`);
      }
      const current = await this.#bytesOf(target);
      if ((current?.text ?? null) !== proposal.before) {
        return this.#refuse(
          'stale-proposal',
          `${proposal.file} changed after this proposal was made, so accepting it would write over somebody else's edit; make the change again against what the file says now, and none of the ${group.proposals.length} files were written.`,
        );
      }
      planned.push({ proposal, target, mode: current === null ? null : current.mode });
    }

    const groupId = `g-write-${randomUUID()}`;
    const written: { proposal: CodeProposal; target: string; mode: number | null }[] = [];
    for (const step of planned) {
      try {
        await this.#apply(step.target, step.proposal.after, step.mode);
      } catch (error) {
        /** Nothing of this change stays: the files already written go back to what they held. */
        for (const applied of [...written].reverse()) {
          await this.#apply(applied.target, applied.proposal.before, applied.mode).catch(() => undefined);
        }
        return this.#refuse(
          'unreadable',
          `${step.proposal.file} could not be written: ${error instanceof Error ? error.message : String(error)}; the ${written.length} file(s) already written were put back`,
        );
      }
      written.push(step);
    }

    for (const step of written) {
      this.#state.proposals.set(step.proposal.id, { ...step.proposal, state: 'accepted' });
      this.#transcript.recordWrite({
        runId: this.runId,
        file: step.proposal.file,
        kind: step.proposal.kind,
        before: step.proposal.before,
        after: step.proposal.after,
        groupId,
      });
    }
    const accepted: CodeProposalGroup = {
      ...group,
      state: 'accepted',
      proposals: written.map((step) => ({ ...step.proposal, state: 'accepted' })),
    };
    this.#state.groups.set(id, accepted);
    this.#record(
      'accepted',
      `a person accepted the change over ${written.length} files: ${written.map((step) => `${step.proposal.file} (+${step.proposal.additions} −${step.proposal.deletions})`).join(', ')}`,
      { id, files: written.map((step) => step.proposal.file), groupId },
    );
    this.#record('write', `wrote ${written.length} files as one change: ${written.map((step) => step.proposal.file).join(', ')}`, {
      files: written.map((step) => step.proposal.file),
      groupId,
    });
    this.#emit({ kind: 'proposal', runId: this.runId });
    return accepted;
  }

  /**
   * Put the previous bytes back: the newest write, and every file the same proposal wrote beside it.
   *
   * A grouped change is undone as a group or not at all. Each file is checked before any is
   * restored, so a file somebody edited after the agent wrote it refuses the whole undo and leaves
   * the other two as they are — a tree restored in two thirds is a tree nobody wrote, and a person
   * who has to work out which third is worse served than one who is told to look at a file.
   */
  async undo(): Promise<CodeUndoResult> {
    const group = this.#transcript.lastWriteGroup(this.runId);
    if (group.length === 0) {
      return this.#refuse('no-undo', 'nothing in this run has written a file, so there is nothing to undo.');
    }
    const base = await this.#root();
    if (base === null) return this.#refuse('no-undo', `this surface needs a folder; ${this.root} could not be opened.`);

    const planned: { write: (typeof group)[number]; target: string; mode: number | null }[] = [];
    for (const write of group) {
      let target: string;
      try {
        target = await resolveInside(base, write.file, write.before !== null);
      } catch {
        return this.#refuse('outside-root', `${write.file} is no longer inside the folder this window has open, so nothing was restored${group.length === 1 ? '' : ` — none of the ${group.length} files of this change were`}.`);
      }
      const current = await this.#bytesOf(target);
      if ((current?.text ?? null) !== write.after) {
        return this.#refuse(
          'stale-proposal',
          `${write.file} has been edited since the agent wrote it, so undoing would discard that edit; it was left as it reads now${group.length === 1 ? '' : `, and so were the other ${group.length - 1} file(s) of this change`}.`,
        );
      }
      planned.push({ write, target, mode: current === null ? null : current.mode });
    }

    const done: { write: (typeof group)[number]; target: string }[] = [];
    for (const step of planned) {
      try {
        await this.#apply(step.target, step.write.before, step.mode);
      } catch (error) {
        /** Roll the rest of the group back, so a failed undo leaves the tree it found. */
        for (const applied of [...done].reverse()) {
          await this.#apply(applied.target, applied.write.after, null).catch(() => undefined);
        }
        return this.#refuse('unreadable', `${step.write.file} could not be restored: ${error instanceof Error ? error.message : String(error)}`);
      }
      done.push({ write: step.write, target: step.target });
      this.#transcript.markUndone(step.write.id);
    }

    const files = done.map((entry) => ({ file: entry.write.file, outcome: (entry.write.before === null ? 'deleted' : 'restored') as 'restored' | 'deleted' }));
    const first = done[0]!;
    this.#record(
      'undo',
      files.length === 1
        ? files[0]!.outcome === 'deleted'
          ? `undid the write: deleted ${files[0]!.file}, which the agent had created`
          : `undid the write to ${files[0]!.file}: the previous ${first.write.before === null ? 0 : lineCount(first.write.before)} lines are back`
        : `undid one change over ${files.length} files: ${files.map((entry) => entry.file).join(', ')} are as they were before it`,
      { files: files.map((entry) => entry.file), outcomes: files, writes: done.map((entry) => entry.write.id) },
    );
    this.#emit({ kind: 'state', runId: this.runId });
    return { ok: true, file: first.write.file, outcome: files[0]!.outcome, files, remaining: this.#undoCount() };
  }

  /**
   * Ask to run a command. Refused by name, approved by a rule, or waited on — in that order, so a
   * refusal is never a question.
   */
  async run(request: CodeRunRequest): Promise<CodeRunResult> {
    const base = await this.#root();
    if (base === null) {
      return this.#refuse('not-a-file', `this surface needs a folder; ${this.root} could not be opened.`);
    }
    const command = request.command.trim();
    if (command === '') return this.#refuse('bad-pattern', 'an empty command is not a command.');
    const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(1_000, Math.floor(request.timeoutMs ?? DEFAULT_TIMEOUT_MS)));

    const refusal = classify(command, base, this.#home);
    if (refusal !== null) {
      const id = `x-${randomUUID()}`;
      this.#state.commands.set(id, {
        id,
        runId: this.runId,
        command,
        cwd: base,
        state: 'refused',
        approvedBy: null,
        refusal,
        exitCode: null,
        output: '',
        startedAt: null,
        endedAt: this.#now().toISOString(),
        timeoutMs,
        sandbox: { kind: 'none', network: request.network === true, note: 'the command was refused before it was planned' },
      });
      this.#record('refusal', refusal.sentence, { command, code: refusal.code, name: refusal.name });
      this.#emit({ kind: 'command', runId: this.runId, commandId: id });
      return { ok: false, code: 'refused-command', sentence: refusal.sentence };
    }

    const id = `x-${randomUUID()}`;
    /**
     * The profile is planned before the ask, so what a person is asked to approve is the command
     * *as it will run*: sandboxed, with the network off unless it said otherwise.
     */
    const plan = await planSandbox({ root: base, network: request.network === true });
    const rule = ruleFor(command, this.#rules);
    const ask: CodeCommandAsk = { id, runId: this.runId, command, cwd: base, rule: rule?.shows ?? null, at: this.#now().toISOString() };
    const pending: CodeCommand = {
      id,
      runId: this.runId,
      command,
      cwd: base,
      state: 'awaiting-approval',
      approvedBy: null,
      refusal: null,
      exitCode: null,
      output: '',
      startedAt: null,
      endedAt: null,
      timeoutMs,
      sandbox: { kind: plan.kind, network: plan.network, note: plan.note },
    };
    this.#state.commands.set(id, pending);
    this.#record(
      'command-asked',
      rule === null
        ? `asked to run \`${command}\` in the project folder, and no rule covers it, so it waits for a person`
        : `asked to run \`${command}\`, and the rule \`${rule.shows}\` covers it`,
      { command, cwd: base, rule: rule?.shows ?? null, timeoutMs, sandbox: plan.kind },
    );
    this.#record(
      'command-sandbox',
      plan.kind === 'sandbox-exec'
        ? `sandboxed by \`sandbox-exec\`: writes inside the project and the temp folder only, ${plan.network ? 'network declared by the caller' : 'no network'}`
        : (plan.note ?? 'the command ran with no sandbox'),
      { command, kind: plan.kind, network: plan.network, note: plan.note },
    );
    this.#emit({ kind: 'command', runId: this.runId, commandId: id });

    let approvedBy: string | null = rule === null ? null : `rule:${rule.id}`;
    if (rule !== null) {
      this.#record('command-approved', `the rule \`${rule.shows}\` approved \`${command}\``, { command, rule: rule.id });
    } else if (this.#approver !== undefined) {
      const answer = await this.#approver(ask).catch((): CodeAnswer => ({ kind: 'refuse', reason: 'the window went away before an answer came' }));
      if (answer.kind === 'refuse') {
        await disposeProfile(plan);
        const rejected: CodeCommand = { ...pending, state: 'refused', refusal: null, endedAt: this.#now().toISOString() };
        this.#state.commands.set(id, rejected);
        this.#record('command-refused', `a person refused \`${command}\`${answer.reason.trim() === '' ? '' : ` — ${answer.reason.trim()}`}`, {
          command,
          reason: answer.reason,
        });
        this.#emit({ kind: 'command', runId: this.runId, commandId: id });
        return { ok: true, command: rejected };
      }
      approvedBy = 'person';
      this.#record('command-approved', `a person approved \`${command}\``, { command });
    }

    if (approvedBy === null) {
      /**
       * Nobody is there to answer. The row stays `awaiting-approval` and the caller is told so by
       * the command's own state: an ask that was never answered is not an approval.
       */
      await disposeProfile(plan);
      return { ok: true, command: pending };
    }

    const startedAt = this.#now().toISOString();
    const running: CodeCommand = { ...pending, state: 'running', approvedBy, startedAt };
    this.#state.commands.set(id, running);
    this.#record('command-started', `started \`${command}\` in ${base}`, { command, cwd: base, timeoutMs });
    this.#emit({ kind: 'command', runId: this.runId, commandId: id });

    this.#profiles.set(id, plan);
    this.#runner.start({
      id,
      command,
      cwd: base,
      timeoutMs,
      sandbox: plan.profileFile,
      onOutput: (chunk) => {
        const live = this.#state.commands.get(id);
        if (live === undefined) return;
        const output = `${live.output}${chunk}`;
        this.#state.commands.set(id, { ...live, output: output.length > 8_192 ? output.slice(-8_192) : output });
        this.#emit({ kind: 'output', runId: this.runId, commandId: id, chunk });
      },
      onDone: (outcome) => this.#finished(id, outcome),
    });
    return { ok: true, command: running };
  }

  /** Kill a running command's group. The row records the cancel when the group is gone. */
  cancel(id: string): boolean {
    const command = this.#state.commands.get(id);
    if (command === undefined) return false;
    if (command.state !== 'running') return false;
    this.#record('command-cancelled', `a person cancelled \`${command.command}\`; its process group was signalled`, {
      command: command.command,
      requested: true,
    });
    return this.#runner.cancel(id);
  }

  /** Resolves when the command settles, which is when its exit code is a fact. */
  waitFor(id: string): Promise<CodeCommand> {
    const command = this.#state.commands.get(id);
    if (command !== undefined && command.state !== 'running' && command.state !== 'awaiting-approval') {
      return Promise.resolve(command);
    }
    return new Promise((resolve) => this.#waiters.set(id, resolve));
  }

  state(): CodePaneState {
    const proposals = [...this.#state.proposals.values()].sort((left, right) => right.at.localeCompare(left.at)).slice(0, KEEP);
    const commands = [...this.#state.commands.values()]
      .sort((left, right) => (right.endedAt ?? right.startedAt ?? '').localeCompare(left.endedAt ?? left.startedAt ?? ''))
      .slice(0, KEEP);
    const writes = this.#transcript.writes(this.runId, KEEP);
    return {
      runId: this.runId,
      running: commands.some((command) => command.state === 'running'),
      entries: this.entries(),
      proposals,
      commands,
      undo: writes.map((write) => ({
        id: write.id,
        file: write.file,
        kind: write.kind,
        at: write.at,
        undoneAt: write.undoneAt,
      })),
      rules: this.#rules,
      awaiting: {
        proposal: proposals.find((proposal) => proposal.state === 'pending')?.id ?? null,
        command: commands.find((command) => command.state === 'awaiting-approval')?.id ?? null,
      },
    };
  }

  /** Kill everything still running. The application calls this when the window goes. */
  close(): void {
    this.#runner.cancelAll();
    for (const plan of this.#profiles.values()) void disposeProfile(plan);
    this.#profiles.clear();
  }

  #finished(id: string, outcome: RunOutcome): void {
    const command = this.#state.commands.get(id);
    if (command === undefined) return;
    const state: CodeCommand['state'] = outcome.cancelled ? 'cancelled' : outcome.timedOut ? 'timed-out' : 'exited';
    const done: CodeCommand = {
      ...command,
      state,
      exitCode: outcome.exitCode,
      output: outcome.output,
      endedAt: this.#now().toISOString(),
    };
    this.#state.commands.set(id, done);
    const plan = this.#profiles.get(id);
    this.#profiles.delete(id);
    /**
     * A denial is recorded by the path the kernel refused, read from the command's own words. The
     * exit code alone would say a command failed; this says what the boundary held.
     */
    for (const denial of denialsIn(outcome.output)) {
      this.#record('command-denied', `the sandbox denied a write to ${denial.path}: the kernel refused it, and the command's own error names the path`, {
        command: command.command,
        path: denial.path,
        denied: denial.denied,
        sandbox: plan?.kind ?? 'none',
      });
    }
    if (plan !== undefined) void disposeProfile(plan);
    if (outcome.output.trim() !== '') {
      this.#record('command-output', `\`${command.command}\` printed ${outcome.output.split('\n').filter((line) => line !== '').length} lines`, {
        command: command.command,
        tail: outcome.output.slice(-4_000),
      });
    }
    this.#record(
      'command-exit',
      state === 'exited'
        ? `\`${command.command}\` exited ${outcome.exitCode ?? 'null'}`
        : state === 'cancelled'
          ? `\`${command.command}\` was cancelled and its process group is gone`
          : `\`${command.command}\` timed out after ${Math.round(command.timeoutMs / 1000)} s and its process group was killed`,
      { command: command.command, state, exitCode: outcome.exitCode, signalled: outcome.signalled },
    );
    this.#emit({ kind: 'command', runId: this.runId, commandId: id });
    const waiter = this.#waiters.get(id);
    if (waiter !== undefined) {
      this.#waiters.delete(id);
      waiter(done);
    }
  }

  async #root(): Promise<string | null> {
    if (this.#base === null) this.#base = resolveRoot(this.root).catch(() => '');
    const base = await this.#base;
    return base === '' ? null : base;
  }

  async #bytesOf(target: string): Promise<{ text: string; mode: number; binary: string | null } | null> {
    const info = await stat(target).catch(() => null);
    if (info === null || !info.isFile()) return null;
    const buffer = await readFile(target);
    const head = buffer.subarray(0, 8192);
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, Math.max(0, head.length - 3)));
    } catch {
      return { text: '', mode: info.mode, binary: formatOf(head)?.name ?? 'a binary file' };
    }
    if (head.indexOf(0) !== -1) return { text: '', mode: info.mode, binary: formatOf(head)?.name ?? 'a binary file' };
    return { text: buffer.toString('utf8'), mode: info.mode, binary: null };
  }

  /**
   * Everything a proposal needs decided, in one place: the path, whether the bytes are text, what
   * the file would become, and the diff. Single and grouped proposals both come through here, so
   * "what a proposal is" has exactly one answer in this file.
   */
  async #prepare(
    request: CodeProposeRequest,
  ): Promise<{ ok: true; proposal: CodeProposal } | { ok: false; code: CodeRefusal['code']; sentence: string }> {
    const base = await this.#root();
    if (base === null) {
      return { ok: false, code: 'not-a-file', sentence: `this surface needs a folder; ${this.root} could not be opened.` };
    }
    let target: string;
    try {
      target = await resolveInside(base, request.file, request.delete !== true);
    } catch {
      return {
        ok: false,
        code: 'outside-root',
        sentence: `${request.file} is outside the folder this window has open, and a proposal only ever changes a file inside it.`,
      };
    }
    const file = relative(base, target);
    const current = await this.#bytesOf(target);
    if (current === null && request.delete === true) {
      return { ok: false, code: 'not-a-file', sentence: `${file} is not there, so there is nothing to delete.` };
    }
    if (current !== null && current.binary !== null) {
      return {
        ok: false,
        code: 'binary',
        sentence: `${file} is ${current.binary}, and the undo this surface keeps restores text; a binary file is left to the person who owns it.`,
      };
    }

    const before: string | null = current?.text ?? null;
    let after: string | null;
    if (request.content !== undefined) {
      after = request.delete === true ? null : request.content;
    } else if (request.patch !== undefined) {
      if (before === null) {
        return { ok: false, code: 'patch-mismatch', sentence: `a patch against ${file} needs the file to exist; a new file needs its whole text.` };
      }
      const applied = applyPatch(before, request.patch);
      if (!applied.ok) return { ok: false, code: 'patch-mismatch', sentence: applied.sentence };
      after = applied.text;
    } else if (request.delete === true) {
      after = null;
    } else {
      return {
        ok: false,
        code: 'bad-pattern',
        sentence: `a proposal needs either the file's whole text, a patch, or a delete; none was given for ${file}.`,
      };
    }

    if (before === after) {
      return { ok: false, code: 'stale-proposal', sentence: `that proposal would leave ${file} exactly as it reads now, so there is nothing to review.` };
    }
    const kind = kindOf(before, after);
    const diff = unifiedDiff(file, before, after);
    return {
      ok: true,
      proposal: {
        id: `c-${randomUUID()}`,
        runId: this.runId,
        file,
        kind,
        before,
        after,
        diff: diff.text,
        additions: diff.additions,
        deletions: diff.deletions,
        state: 'pending',
        reason: null,
        at: this.#now().toISOString(),
      },
    };
  }

  /** One rename, so a half-written file is never what a person's next command reads. */
  async #apply(target: string, text: string | null, mode: number | null): Promise<void> {
    if (text === null) {
      await unlink(target).catch(() => undefined);
      return;
    }
    const folder = path.dirname(target);
    const temporary = path.join(folder, `.${path.basename(target)}.kepler-${randomUUID().slice(0, 8)}`);
    await writeFile(temporary, text, 'utf8');
    if (mode !== null) await chmod(temporary, mode & 0o777);
    await rename(temporary, target);
  }

  #undoCount(): number {
    return this.#transcript.writes(this.runId, 200).filter((write) => write.undoneAt === null).length;
  }

  #refuse(code: CodeRefusal['code'], sentence: string): CodeRefusal {
    this.#record('refusal', sentence, { code });
    return { ok: false, code, sentence };
  }

  #record(kind: TranscriptKind, say: string, data: Readonly<Record<string, unknown>>): void {
    const entry = this.#transcript.append({ runId: this.runId, kind, say, data });
    this.#emit({ kind: 'entry', runId: this.runId, entry });
  }
}
