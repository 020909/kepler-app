/**
 * The agent's record: what a tool is, what a run did, and the one transcript both surfaces write.
 *
 * Kepler is an agent product now, and the safety story that survived the change is that a model
 * proposes and the application computes. That story holds only if every tool the model can call is
 * a surface a person can press, so a tool declares the channel its button uses and a test refuses
 * a tool whose channel is not registered.
 *
 * Two producers write this record — the typed operation surface in `src/main/agent/`, and the code
 * surface that owns file reads and diffs — and they write the same rows. What separates them is not
 * the shape but the right to be cited: only a typed operation may produce something the ledger
 * counts, so `claimable` is derived from the producer and never set by a caller.
 */
import type { PayloadClass } from './ai.ts';

/** Which surface produced a run. The predicate is the safety model, so it is a type. */
export type TranscriptProducer = 'typed-operation' | 'code-surface';

/**
 * Only the typed operation surface writes a claim-citable record.
 *
 * A trained policy, an evaluation, a signed claim: the right answer is one record, and a record is
 * what the ledger can count. A file that will be reviewed is a diff, and a diff is never a claim —
 * so the code surface's runs are visibly not claimable rather than merely not cited.
 */
export function claimableBy(producer: TranscriptProducer): boolean {
  return producer === 'typed-operation';
}

/** One property of a tool's arguments, described for a model rather than for a person. */
export interface AgentToolProperty {
  readonly type: 'string' | 'number' | 'boolean';
  /** What the value means, in the words that tell a model what to put there. */
  readonly description: string;
}

export interface AgentToolSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, AgentToolProperty>>;
  readonly required: readonly string[];
}

/**
 * What a model is told about one tool: its name, its one-line purpose, its arguments, and the
 * surface a person reaches with the same button.
 */
export interface AgentToolSpec {
  readonly name: string;
  readonly description: string;
  readonly input: AgentToolSchema;
  /** The channel behind the button, so a test can prove the surface exists. */
  readonly channel: string;
  /** Where a person presses it: a station, a drawer, a key. The sentence is the evidence. */
  readonly surface: string;
}

/** What the egress gate said about one observation before the model was shown it. */
export interface GateLine {
  readonly classification: PayloadClass;
  readonly ceiling: PayloadClass;
  readonly allowed: boolean;
  readonly bytes: number;
}

/**
 * What became of one call. `refused` is the arguments, `blocked` is the gate, `stopped` is a person
 * pressing stop, and `timeout` is the per-call ceiling — four different failures that a single
 * "error" would hide from both the model and the person reading the pane.
 */
export type CallOutcome = 'observed' | 'refused' | 'blocked' | 'failed' | 'stopped' | 'timeout';

export interface AgentCallRecord {
  readonly id: string;
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
  /** The surface this tool is, which is the argument that it is not a backdoor. */
  readonly surface: string;
  readonly channel: string;
  readonly gate: GateLine | null;
  readonly outcome: CallOutcome;
  /** What came back, as a sentence, or null when nothing did. */
  readonly observation: string | null;
  /** The sentence the model was given in place of an observation. */
  readonly refusal: string | null;
  readonly ms: number;
}

/**
 * One row of the transcript. `said` is prose from the model and `call` is a call from it; a person
 * must be able to tell what was said from what was done, so they are different kinds rather than
 * different colours of the same row.
 */
export type AgentEventKind = 'said' | 'call' | 'answered' | 'capped' | 'cancelled' | 'failed';

export interface AgentEvent {
  /** The run it belongs to. One stream carries every run, so a row names the run it is a row of. */
  readonly runId: string;
  readonly seq: number;
  readonly at: string;
  readonly kind: AgentEventKind;
  /** The prose, or the closing sentence that ended the run. */
  readonly text: string | null;
  readonly call: AgentCallRecord | null;
}

export type AgentRunState = 'running' | 'answered' | 'capped' | 'cancelled' | 'failed';

/** A whole run, which is what a pane reads and what a replay returns. */
export interface AgentRunView {
  readonly id: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly prompt: string;
  readonly root: string | null;
  readonly provider: string;
  readonly model: string;
  readonly producer: TranscriptProducer;
  readonly claimable: boolean;
  readonly state: AgentRunState;
  readonly events: readonly AgentEvent[];
}

/** The catalogue as the pane shows it: what this build lets the agent do, and where a person can. */
export interface AgentCatalogueView {
  readonly tools: readonly AgentToolSpec[];
  /** Whether a model is configured. A harness with no model says so rather than looking idle. */
  readonly provider: string | null;
  readonly ceiling: PayloadClass;
}

/** One thing sent to the provider, shaped the way an OpenAI-compatible body is. */
export interface AgentMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
  readonly toolCallId?: string;
}

/** A call the model asked for. Arguments are whatever the model emitted; the runtime validates. */
export interface AgentToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

export interface AgentCompletion {
  readonly text: string;
  readonly toolCalls: readonly AgentToolCall[];
}

/**
 * The harness's ceilings. They are constants rather than settings because a run that quietly
 * exceeded them would be the one thing this build must not do: act without a bound.
 */
export const AGENT_LIMITS = {
  /** Iterations of plan-act-observe. The run stops here with a sentence, never silently. */
  iterations: 8,
  /** One tool call's ceiling. Past it the tool is aborted and the model is told so. */
  callMs: 15_000,
  /** One generation's ceiling, which is the provider's problem to honour. */
  generationMs: 60_000,
} as const;

/** The argument refusal every tool shares: a model that names nothing is told what to name. */
export function missingArgument(tool: string, name: string, description: string): string {
  return `${tool} needs \`${name}\`: ${description}`;
}

/** The sentence a person reads when no model is configured, said the same everywhere. */
export const NO_PROVIDER = 'no model is configured in this build, so nothing was asked; the catalogue is still readable';
