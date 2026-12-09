/**
 * The loop: plan, call a tool, observe, decide.
 *
 * Four bounds and one gate, and each of them is a thing this build must not be able to skip.
 *
 * - **A hard iteration cap.** A model that keeps asking is a model that keeps costing; the run ends
 *   with a sentence naming what it did, not with silence.
 * - **A per-call ceiling.** Past it the tool is aborted, and the model is told it was, because a call
 *   that never returned and a call that returned nothing are different facts.
 * - **Cancellation that reaches the generation and the tool.** One signal goes to the provider and to
 *   the tool in flight, so "stop" means stopped rather than "stopped after this one".
 * - **A gate on every observation.** What a tool returns is data off this machine; before it is shown
 *   to the model it is classified against the project's ceiling, and a refusal reaches the model as a
 *   sentence saying what to ask for instead.
 *
 * Every row goes to the **shared transcript** (`src/main/transcript/`), the same table the code
 * surface writes, so one record has two producers rather than two records having one each. The
 * request body itself is classified at the socket by `egress.send`, which is where the product has
 * always classified it; this module's gate is the second door — the one the agent opened.
 */
import { randomUUID } from 'node:crypto';
import type { ProjectPolicy } from '../../shared/ai.ts';
import type { TranscriptEntry } from '../../shared/code.ts';
import type {
  AgentCompletion,
  AgentMessage,
  OperationCall,
  OperationRun,
  OperationRunState,
  OperationToolSpec,
  TranscriptProducer,
} from '../../shared/operation.ts';
import { OPERATION_KIND, OPERATION_LIMITS, NO_PROVIDER, RUN_END_KIND, RUN_START_KIND, callOf, headerOf, stateOf } from '../../shared/operation.ts';
import type { TranscriptStore } from '../transcript/index.ts';
import { gateObservation } from './gate.ts';
import { systemPrompt } from './prompt.ts';
import { abortedError, isAbort, type AgentProvider } from './provider.ts';
import { checkProvenance, correctionSentence, type ProvenanceVerdict } from './provenance.ts';
import { RepairWatch, type Failure, type FailureKind } from './repair.ts';
import { argumentProblem, observationText, ToolRefusal, type AgentTool } from './tools.ts';
import { contextSections, historyMessages, NEEDS_APPROVAL, planTools, type RunMode, type Turn } from './context.ts';
import type { RunBudget } from './budget.ts';
import type { OperationRole } from './roles.ts';
import { PROMPT_TOO_LONG, promptTooLong } from '../../shared/prompt-limit.ts';

export interface OperationRunDeps {
  /** Null when this build has no model: the run is recorded as such rather than looking idle. */
  readonly provider: AgentProvider | null;
  readonly tools: readonly AgentTool[];
  /** The record every row lands in, shared with the code surface. */
  readonly transcript: TranscriptStore;
  readonly policy: ProjectPolicy;
  readonly limits?: Partial<Record<keyof typeof OPERATION_LIMITS, number>>;
  readonly now?: () => Date;
  readonly millis?: () => number;
  /** Every row as it lands, which is what the pane subscribes to. */
  readonly onEntry?: (entry: TranscriptEntry) => void;
  /**
   * Prose as the model writes it. Not a row: the row is written once, when the generation is done,
   * because a row per token is a transcript nobody can read. This is what makes a slow model look
   * like work rather than like a hang.
   */
  readonly onDelta?: (text: string) => void;
  /** Thinking as it is written. Not a row either, and shown in its own place for the same reason. */
  readonly onThinking?: (text: string) => void;
  /** K31 (M5): asks the person; resolves true to run the call. Absent means nothing can be asked, so nothing waits. */
  readonly approve?: (ask: OperationAsk, signal: AbortSignal) => Promise<boolean>;
  /**
   * A pool shared with sibling lanes. Absent for a single run, which keeps its own ceilings; present
   * for a coordinated run, where the bound belongs to the investigation rather than to one lane.
   */
  readonly budget?: RunBudget;
  /** A parent's stop. When it fires this run stops the same way its own stop does. */
  readonly signal?: AbortSignal;
  /** The lane this run is, which narrows the catalogue and is written on its header. */
  readonly role?: OperationRole;
  /** Where the lane sat in the plan; the coordinator knows, and a lone run does not need to. */
  readonly laneIndex?: number;
}

export interface OperationStartRequest {
  readonly prompt: string;
  readonly root: string | null;
  readonly runId?: string;
  /** K31 (M4): the conversation so far, oldest first; compacted when it passes its budget. */
  readonly history?: readonly Turn[];
  /** K31 (M4): a plan turn reads and proposes; the acting tools are withheld. */
  readonly mode?: RunMode;
  /** K31 (M4): AGENTS.md and .kepler/rules, already read. */
  readonly rules?: string | null;
  /** K31 (M5): false sends the whole history uncompacted. */
  readonly compact?: boolean;
  /** K31 (M5): 'ask' (the default) waits for the person before a tool that starts a job or spends quota. */
  readonly approvals?: 'ask' | 'auto';
}

/** What the person is asked before an acting tool runs. */
export interface OperationAsk {
  readonly callId: string;
  readonly tool: string;
  readonly arguments: Record<string, unknown>;
}

export interface StartedOperationRun {
  readonly id: string;
  readonly done: Promise<OperationRun>;
  /** Stops the generation in flight and the tool in flight, and leaves the record coherent. */
  cancel(): void;
}

class Deadline extends Error {
  constructor(readonly ms: number) {
    super(`this took longer than ${Math.round(ms / 1000)} s`);
    this.name = 'Deadline';
  }
}

/**
 * Runs one thing under a ceiling, and aborts it when the ceiling is crossed.
 *
 * The abort is the point: a race that returned early while the work kept running would report a
 * timeout and leave a read in progress, so the controller is aborted before the rejection is raised.
 */
async function underDeadline<T>(work: () => Promise<T>, ms: number, controller: AbortController): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Deadline(ms));
    }, ms);
  });
  try {
    return await Promise.race([work(), expiry]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/** The one sentence an `operation` row carries, written when it happened. */
function sayOf(call: OperationCall): string {
  const gate =
    call.gate === null
      ? 'not gated'
      : call.gate.allowed
        ? `gate allowed it as ${call.gate.classification}`
        : `the gate refused it: ${call.gate.classification} over ${call.gate.ceiling}`;
  if (call.outcome === 'observed') return `${call.tool} answered in ${call.ms} ms · ${gate}`;
  if (call.outcome === 'refused') return `${call.tool} was refused: ${call.refusal ?? 'no sentence'}`;
  if (call.outcome === 'blocked') return `${call.tool} was read and withheld: ${call.refusal ?? 'no sentence'}`;
  if (call.outcome === 'timeout') return `${call.tool} passed its ceiling and was aborted`;
  if (call.outcome === 'stopped') return `${call.tool} was stopped while it was running`;
  return `${call.tool} failed: ${call.refusal ?? 'no sentence'}`;
}

function sentenceFor(tool: AgentTool, error: unknown): { outcome: 'refused' | 'failed'; sentence: string } {
  if (error instanceof ToolRefusal) return { outcome: 'refused', sentence: error.message };
  const detail = error instanceof Error ? error.message : String(error);
  return { outcome: 'failed', sentence: tool.unexpected(detail) };
}

/** A run read back from the transcript, which is what replay is: the rows, in the order they happened. */
export function readOperationRun(transcript: TranscriptStore, runId: string): OperationRun | null {
  const entries = transcript.entries(runId);
  if (entries.length === 0) return null;
  const first = entries[0];
  const last = entries[entries.length - 1];
  return {
    id: runId,
    startedAt: first?.at ?? '',
    endedAt: stateOf(entries) === 'running' ? null : (last?.at ?? null),
    header: first === undefined ? null : headerOf(first),
    state: stateOf(entries),
    entries,
  };
}

/** The newest runs, which is what a pane lists when it opens on work already done. */
export function readOperationRuns(transcript: TranscriptStore, limit = 20): readonly OperationRun[] {
  return transcript
    .runs(limit)
    .map((run) => readOperationRun(transcript, run.runId))
    .filter((run): run is OperationRun => run !== null);
}

export function startOperationRun(request: OperationStartRequest, deps: OperationRunDeps): StartedOperationRun {
  if (promptTooLong(request.prompt)) throw new Error(PROMPT_TOO_LONG);
  const limits = { ...OPERATION_LIMITS, ...(deps.limits ?? {}) };
  const now = deps.now ?? ((): Date => new Date());
  const millis = deps.millis ?? ((): number => Date.now());
  const id = request.runId ?? `o-${randomUUID()}`;
  const controller = new AbortController();
  /** A lane sees only its remit, and an unknown name is refused with the remit in the sentence. */
  const scoped = deps.role === undefined ? deps.tools : deps.tools.filter((one) => deps.role!.allows.includes(one.spec.name));
  const byName = new Map((request.mode === 'plan' ? planTools(scoped) : scoped).map((one) => [one.spec.name, one]));
  const producer: TranscriptProducer = 'typed-operation';
  /**
   * A parent's stop reaches this run through one listener, removed when the run ends so a long-lived
   * parent cannot accumulate listeners for every lane it ever started.
   */
  const stopFromParent = (): void => controller.abort(abortedError());
  if (deps.signal !== undefined) {
    if (deps.signal.aborted) stopFromParent();
    else deps.signal.addEventListener('abort', stopFromParent, { once: true });
  }

  const append = (kind: Parameters<TranscriptStore['append']>[0]['kind'], say: string, data: Record<string, unknown> = {}): TranscriptEntry => {
    const entry = deps.transcript.append({ runId: id, kind, say, data, at: now().toISOString() });
    deps.onEntry?.(entry);
    return entry;
  };

  /**
   * The header is a row, written before the first generation, so a run that was never recorded cannot
   * exist and a run that stopped halfway still reads back with the prompt that started it.
   */
  append(RUN_START_KIND, `run started: ${request.prompt}`, {
    prompt: request.prompt,
    root: request.root,
    provider: deps.provider?.name ?? 'none',
    model: deps.provider?.model ?? 'none',
    producer,
    claimable: producer === 'typed-operation',
    ceiling: deps.policy.ceiling,
    ...(deps.role === undefined ? {} : { lane: { index: deps.laneIndex ?? 0, role: deps.role.id } }),
  });

  const mode: RunMode = request.mode ?? 'agent';
  const allowed = mode === 'plan' ? planTools(scoped) : scoped;
  const withheld = scoped.filter((tool) => !allowed.includes(tool)).map((tool) => tool.spec.name);
  const extra = contextSections({ rules: request.rules ?? null, mode, withheld });
  const messages: AgentMessage[] = [
    { role: 'system', content: extra === '' ? systemPrompt(allowed, request.root) : `${systemPrompt(allowed, request.root)}\n\n${extra}` },
    ...historyMessages(request.history ?? [], request.compact === false ? Number.POSITIVE_INFINITY : undefined),
    { role: 'user', content: request.prompt },
  ];
  /**
   * The repair loop, and the observations it is checked against.
   *
   * The watch is the loop's discipline rather than the model's: a refusal it repeats, or a budget it
   * spends, ends the run with a sentence naming what was tried. The observations are kept because
   * the answer is checked against them — every number in it must be one of theirs.
   */
  const watch = new RepairWatch();
  const observations: string[] = [];
  /** One correction round, ever: a model given a chance to fix a figure is not given a second. */
  let corrected = false;

  const finish = (state: OperationRunState, sentence: string, extra: Record<string, unknown> = {}): OperationRun => {
    deps.signal?.removeEventListener('abort', stopFromParent);
    append(RUN_END_KIND, sentence, { state, ...extra });
    const run = readOperationRun(deps.transcript, id);
    if (run === null) throw new Error(`the record lost the run ${id}`);
    return run;
  };

  const recordCall = (input: {
    call: { id: string; name: string; arguments: Readonly<Record<string, unknown>> };
    tool: AgentTool | null;
    gate: OperationCall['gate'];
    outcome: OperationCall['outcome'];
    observation: string | null;
    refusal: string | null;
    startedAt: number;
  }): OperationCall => ({
    id: input.call.id,
    tool: input.call.name,
    args: input.call.arguments,
    surface: input.tool?.spec.surface ?? 'no surface: this name is not in the catalogue',
    channel: input.tool?.spec.channel ?? '',
    gate: input.gate,
    outcome: input.outcome,
    observation: input.observation,
    refusal: input.refusal,
    ms: Math.max(0, Math.round(millis() - input.startedAt)),
  });

  /**
   * One failing attempt, booked against the repair budget.
   *
   * A stop is returned rather than thrown so the run ends the way every other ending does: a
   * `refusal` row naming what the loop saw, then a `run-end` carrying the same sentence. Otherwise
   * the answer is the note the model reads, which is how a refusal and a failure stay different
   * facts in the conversation as well as in the record.
   */
  const book = (failure: Failure): { readonly stop: OperationRun } | { readonly note: string } => {
    const answer = watch.note(failure);
    if (answer.stop) {
      append('refusal', answer.sentence);
      return { stop: finish('capped', answer.sentence) };
    }
    return { note: answer.note };
  };

  const done = (async (): Promise<OperationRun> => {
    /**
     * No model is a recorded fact rather than an empty pane. The catalogue is still readable — that
     * is the half of this build that is finished — and the run says so in the product's words.
     */
    if (deps.provider === null) return finish('failed', NO_PROVIDER);

    const tools: readonly OperationToolSpec[] = allowed.map((one) => one.spec);

    for (let round = 0; round < limits.iterations; round += 1) {
      if (controller.signal.aborted) break;
      /**
       * The shared pool is taken before the round is asked for, not after it is spent: a lane that
       * drew a round it could not afford would show a generation in the record that the investigation
       * never paid for.
       */
      if (deps.budget !== undefined && (deps.budget.remainingMs() <= 0 || !deps.budget.takeIteration())) {
        return finish('capped', deps.budget.exhaustedSentence());
      }
      const roundMs = deps.budget === undefined ? limits.generationMs : Math.min(limits.generationMs, deps.budget.remainingMs());
      if (roundMs <= 0) return finish('capped', deps.budget?.exhaustedSentence() ?? 'the run had no time left');

      let completion: AgentCompletion;
      const callController = new AbortController();
      const stop = (): void => callController.abort();
      controller.signal.addEventListener('abort', stop, { once: true });
      try {
        completion = await underDeadline(
          () =>
            deps.provider!.complete({
              messages: [...messages],
              tools,
              signal: callController.signal,
              ...(deps.onDelta === undefined ? {} : { onDelta: deps.onDelta }),
              ...(deps.onThinking === undefined ? {} : { onThinking: deps.onThinking }),
            }),
          roundMs,
          callController,
        );
      } catch (error) {
        controller.signal.removeEventListener('abort', stop);
        if (isAbort(error) || controller.signal.aborted) {
          return finish('cancelled', 'the run was stopped, and the record stops here: everything above it was recorded as it happened');
        }
        if (error instanceof Deadline) {
          return finish('failed', `the model did not answer within ${Math.round(limits.generationMs / 1000)} s and the run was ended`);
        }
        return finish('failed', `the model could not be reached: ${error instanceof Error ? error.message : String(error)}`);
      }
      controller.signal.removeEventListener('abort', stop);

      /**
       * Thinking is recorded before the prose it led to, and as its own kind. A run whose model spent
       * four minutes thinking and then answered has a row saying so; one whose model thought and then
       * stopped has the same row and no prose, which is the difference the pane needs to show.
       */
      if ((completion.thinking ?? '').trim() !== '') append('thinking', completion.thinking ?? '');
      /**
       * A field the provider filled in and this build does not read is named, not dropped. It is the
       * one signal that would otherwise be invisible: an answer that looks empty because the payload
       * went somewhere nobody was listening.
       */
      if ((completion.unread ?? []).length > 0) {
        append('refusal', `the provider filled in ${(completion.unread ?? []).join(', ')}, which this build does not read, so that content was not shown to the model or kept in this record`);
      }

      if (completion.text.trim() !== '') append('prose', completion.text);

      if (completion.toolCalls.length === 0) {
        const verdict: ProvenanceVerdict = checkProvenance(completion.text, observations);
        /**
         * A figure no tool returned gets one correction round rather than being shipped as if it
         * came from the record. The model is told which numbers are its own and asked to answer from
         * the tools; if it does it again the answer lands with the verdict beside it, because hiding
         * an answer hides the work, and a person reading the pane can judge what is flagged.
         */
        if (!verdict.ok && !corrected && completion.text.trim() !== '') {
          corrected = true;
          append('refusal', verdict.sentence);
          messages.push({ role: 'assistant', content: completion.text });
          messages.push({ role: 'user', content: correctionSentence(verdict) });
          continue;
        }
        const thought = (completion.thinking ?? '').trim() !== '';
        return finish(
          'answered',
          completion.text.trim() !== ''
            ? completion.text
            : thought
              ? 'the model thought and then said nothing: the thinking above is everything it wrote, and no call came from it'
              : 'the model said nothing and called nothing',
          { provenance: verdict },
        );
      }

      /**
       * The calls ride on the assistant message as well as in its text, because the next request has
       * to show the provider what it asked for: a tool result answering a call the provider was
       * never shown is a request OpenAI and Anthropic refuse outright.
       */
      messages.push({
        role: 'assistant',
        content:
          completion.text.trim() === ''
            ? completion.toolCalls.map((one) => `call ${one.name}(${JSON.stringify(one.arguments)})`).join('\n')
            : completion.text,
        toolCalls: completion.toolCalls,
      });

      for (const call of completion.toolCalls) {
        if (controller.signal.aborted) {
          return finish('cancelled', 'the run was stopped before this call ran: the model asked for it and it never left');
        }
        const startedAt = millis();
        const tool = byName.get(call.name) ?? null;
        let answer: string;

        if (tool === null) {
          const names = allowed.map((one) => one.spec.name).join(', ');
          answer =
            deps.role === undefined
              ? `there is no tool called \`${call.name}\`. The catalogue is: ${names || 'empty'}`
              : `the ${deps.role.title} lane has no tool called \`${call.name}\`; its remit is ${names || 'empty'}, and another lane may be the one for this`;
          const record = recordCall({ call, tool, gate: null, outcome: 'refused', observation: null, refusal: answer, startedAt });
          append(OPERATION_KIND, sayOf(record), { ...record });
          const booked = book({ tool: call.name, args: call.arguments, kind: 'refusal', sentence: answer });
          if ('stop' in booked) return booked.stop;
          messages.push({ role: 'tool', toolCallId: call.id, content: `${answer}\n\n${booked.note}` });
          continue;
        }

        const problem = argumentProblem(tool.spec, call.arguments);
        if (problem !== null) {
          const record = recordCall({ call, tool, gate: null, outcome: 'refused', observation: null, refusal: problem, startedAt });
          append(OPERATION_KIND, sayOf(record), { ...record });
          const booked = book({ tool: call.name, args: call.arguments, kind: 'refusal', sentence: problem });
          if ('stop' in booked) return booked.stop;
          messages.push({ role: 'tool', toolCallId: call.id, content: `${problem}\n\n${booked.note}` });
          continue;
        }

        /** K31 (M5): a call that starts a job or spends quota waits for the person, unless they chose automatic. */
        if (deps.approve !== undefined && request.approvals !== 'auto' && NEEDS_APPROVAL.has(call.name)) {
          const allowedByPerson = await deps.approve({ callId: call.id, tool: call.name, arguments: call.arguments }, controller.signal).catch(() => false);
          if (controller.signal.aborted) {
            return finish('cancelled', 'the run was stopped while it waited for the person to approve a call');
          }
          if (!allowedByPerson) {
            const declined = `the person declined \`${call.name}\` this time; do not call it again unless they ask, and say what you would have done instead`;
            const record = recordCall({ call, tool, gate: null, outcome: 'refused', observation: null, refusal: declined, startedAt });
            append(OPERATION_KIND, sayOf(record), { ...record });
            messages.push({ role: 'tool', toolCallId: call.id, content: declined });
            continue;
          }
        }

        /** The pool's call budget, taken where the tool actually leaves rather than when it was asked for. */
        if (deps.budget !== undefined && (deps.budget.remainingMs() <= 0 || !deps.budget.takeCall())) {
          return finish('capped', deps.budget.exhaustedSentence());
        }
        const callMs = deps.budget === undefined ? limits.callMs : Math.min(limits.callMs, deps.budget.remainingMs());
        if (callMs <= 0) return finish('capped', deps.budget?.exhaustedSentence() ?? 'the run had no time left');

        const toolController = new AbortController();
        const stopTool = (): void => toolController.abort();
        controller.signal.addEventListener('abort', stopTool, { once: true });
        try {
          const value = await underDeadline(
            () => tool.call(call.arguments, { root: request.root, signal: toolController.signal }),
            callMs,
            toolController,
          );
          const observed = observationText(value);
          const decision = gateObservation(observed, deps.policy);
          if (decision.sentence === null) {
            const record = recordCall({ call, tool, gate: decision.line, outcome: 'observed', observation: observed, refusal: null, startedAt });
            append(OPERATION_KIND, sayOf(record), { ...record });
            /** Only what the model was shown can back its answer; a withheld read backs nothing. */
            observations.push(observed);
            messages.push({ role: 'tool', toolCallId: call.id, content: observed });
          } else {
            /**
             * The gate's sentence is what the model reads, and the observation stays in the record.
             * A person can see what the read found; the model is told why it cannot see it and what
             * would be permitted instead.
             */
            const record = recordCall({ call, tool, gate: decision.line, outcome: 'blocked', observation: observed, refusal: decision.sentence, startedAt });
            append(OPERATION_KIND, sayOf(record), { ...record });
            messages.push({ role: 'tool', toolCallId: call.id, content: decision.sentence });
          }
        } catch (error) {
          if (controller.signal.aborted || (isAbort(error) && !toolController.signal.aborted)) {
            const record = recordCall({
              call,
              tool,
              gate: null,
              outcome: 'stopped',
              observation: null,
              refusal: 'the run was stopped while this call was running',
              startedAt,
            });
            append(OPERATION_KIND, sayOf(record), { ...record });
            return finish('cancelled', 'the run was stopped during a tool call, and the record keeps the call it interrupted');
          }
          if (error instanceof Deadline) {
            const sentence = `\`${call.name}\` did not answer within ${Math.round(limits.callMs / 1000)} s and was aborted; ask for less, or a narrower read`;
            const record = recordCall({ call, tool, gate: null, outcome: 'timeout', observation: null, refusal: sentence, startedAt });
            append(OPERATION_KIND, sayOf(record), { ...record });
            const booked = book({ tool: call.name, args: call.arguments, kind: 'failure', sentence });
            if ('stop' in booked) return booked.stop;
            messages.push({ role: 'tool', toolCallId: call.id, content: `${sentence}\n\n${booked.note}` });
            continue;
          }
          const { outcome, sentence } = sentenceFor(tool, error);
          const record = recordCall({ call, tool, gate: null, outcome, observation: null, refusal: sentence, startedAt });
          append(OPERATION_KIND, sayOf(record), { ...record });
          const kind: FailureKind = outcome === 'refused' ? 'refusal' : 'failure';
          const booked = book({ tool: call.name, args: call.arguments, kind, sentence });
          if ('stop' in booked) return booked.stop;
          messages.push({ role: 'tool', toolCallId: call.id, content: `${sentence}\n\n${booked.note}` });
        } finally {
          controller.signal.removeEventListener('abort', stopTool);
        }
      }
    }

    /**
     * A stop that landed between rounds is not a ceiling: the loop left because a person stopped it,
     * and a record that called that "capped" would blame the budget for a decision somebody made.
     */
    if (controller.signal.aborted) {
      return finish('cancelled', 'the run was stopped, and the record stops here: everything above it was recorded as it happened');
    }

    return finish(
      'capped',
      `the run hit its ceiling of ${limits.iterations} rounds and stopped with the work unfinished; the record holds every round it took`,
    );
  })().catch((error: unknown): OperationRun => {
    /**
     * A harness that threw is still a run that happened, so it lands as a failed row rather than as
     * an exception the pane never hears about.
     */
    const detail = error instanceof Error ? error.message : String(error);
    return finish('failed', `the harness itself failed: ${detail}`);
  });

  return {
    id,
    done,
    cancel: () => {
      if (controller.signal.aborted) return;
      controller.abort(abortedError());
    },
  };
}

export { callOf, headerOf, stateOf };
