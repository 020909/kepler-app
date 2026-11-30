/**
 * The operation surface: what the agent may call, and the shape of one call.
 *
 * Kepler's agent has two halves and this is the typed one. The code surface reads files, proposes
 * diffs and asks to run commands; the operation surface calls the application's own typed
 * operations — a take table, a checkpoint shelf, an audit. **Only this half may produce something a
 * claim cites**, because only this half produces one record rather than a file that will be reviewed.
 *
 * Both halves write to one transcript (`src/main/transcript/`), which is what makes that predicate
 * readable from the record rather than asserted by whoever wrote a run.
 */
import type { PayloadClass } from './ai.ts';
import type { TranscriptEntry, TranscriptKind } from './code.ts';

/**
 * Which surface produced a run.
 *
 * `claimableBy` is the whole safety model in one line, and it is a function of the producer rather
 * than a field a caller sets: a diff is never a claim, so the code surface's runs are visibly not
 * claimable instead of merely not cited.
 */
export type TranscriptProducer = 'typed-operation' | 'code-surface';

export function claimableBy(producer: TranscriptProducer): boolean {
  return producer === 'typed-operation';
}

/** The two row kinds this surface writes, named here so a reader can find them from either side. */
export const OPERATION_KIND: TranscriptKind = 'operation';
export const RUN_END_KIND: TranscriptKind = 'run-end';
export const RUN_START_KIND: TranscriptKind = 'run-start';

/** One property of a tool's arguments, described for a model rather than for a person. */
export interface OperationArg {
  readonly type: 'string' | 'number' | 'boolean';
  /** What the value means, in the words that tell a model what to put there. */
  readonly description: string;
}

export interface OperationSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, OperationArg>>;
  readonly required: readonly string[];
}

/**
 * What a model is told about one tool: its name, its one-line purpose, its arguments, and the
 * surface a person reaches with the same button.
 */
/**
 * Which half of the product a tool belongs to, which is a property of the tool and not a pane.
 *
 * The routing rule the brief teaches is *a reviewed file edit is the code surface, a
 * ledger-countable result is an operation*, and it is the right rule — but a person should not have
 * to hold it in their head to know where to type. Declaring it on the tool lets one catalogue carry
 * both and one pane offer both, and the class is what the pane prints beside the call.
 *
 * Nothing about the safety model changes with the class: a code tool's write is still a proposal a
 * person accepts as a diff, and its command still runs under the sandbox profile and the approval
 * rule. The class says where the work belongs, never what it is allowed to do.
 */
export type ToolClass = 'code' | 'operation';

export interface OperationToolSpec {
  readonly name: string;
  readonly description: string;
  readonly input: OperationSchema;
  /** Which half of the product this tool is, so one list can hold both without ambiguity. */
  readonly toolClass: ToolClass;
  /** The channel behind the button, so a test can prove the surface exists. */
  readonly channel: string;
  /** Where a person presses it: a station, a drawer, a key. The sentence is the evidence. */
  readonly surface: string;
}

/**
 * Whether every number in an answer came from a tool.
 *
 * The honesty rule is a sentence in the brief and this is the fact behind it: the answer's numbers
 * are looked up in what the tools returned during the run, and the ones that are not there are
 * named. A person reading the pane sees the verdict on the answer itself, so a figure the model made
 * up cannot pass as one the record gave.
 */
export interface ProvenanceVerdict {
  /** How many numbers the answer stated. */
  readonly checked: number;
  /** The literals no tool returned, at most six, in the order they appear. */
  readonly unbacked: readonly string[];
  /** How many there were in total, so a truncated list is not mistaken for the whole. */
  readonly unbackedTotal: number;
  readonly ok: boolean;
  /** The line the pane prints, written where the check ran so a reader of the record gets it too. */
  readonly sentence: string;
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

/** One call, as it is stored: the `data` of an `operation` row in the shared transcript. */
export interface OperationCall {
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

/** The `data` a `run-start` row carries, so a run's header is a row rather than a table of its own. */
export interface OperationRunHeader {
  readonly prompt: string;
  readonly root: string | null;
  readonly provider: string;
  readonly model: string;
  readonly producer: TranscriptProducer;
  readonly claimable: boolean;
  readonly ceiling: PayloadClass;
}

export type OperationRunState = 'running' | 'answered' | 'capped' | 'cancelled' | 'failed';

/** A whole run, assembled from the transcript rather than kept beside it. */
export interface OperationRun {
  readonly id: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly header: OperationRunHeader | null;
  readonly state: OperationRunState;
  readonly entries: readonly TranscriptEntry[];
}

/** The catalogue as the pane shows it: what this build lets the agent do, and where a person can. */
export interface OperationCatalogueView {
  readonly tools: readonly OperationToolSpec[];
  /** What answers: `scripted`, or the provider and model. Null when this build has neither. */
  readonly provider: string | null;
  /**
   * True when `provider` is this build's fixed script rather than a model.
   *
   * It is a field rather than a prefix on the name because the pane has to say it in words a person
   * reads without knowing the vocabulary: a scripted run must never look like a model's.
   */
  readonly scripted: boolean;
  /** What to add and where, or who is answering. The pane prints this under the header. */
  readonly sentence: string;
  readonly ceiling: PayloadClass;
}

/** One thing sent to the provider, shaped the way an OpenAI-compatible body is. */
export interface AgentMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
  /**
   * On an assistant message: the calls it asked for, so the next request can carry them back.
   *
   * A provider that is asked for a tool result with no matching call in the history refuses the whole
   * request, and the loop's history is what it refuses: without this field the second round of every
   * run is a tool message answering a call the provider was never shown.
   */
  readonly toolCalls?: readonly AgentToolCall[];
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
  /** What a thinking model wrote before it answered. Never the answer, and recorded as its own row. */
  readonly thinking?: string;
  /** Fields the provider filled in that this build does not read, by name. */
  readonly unread?: readonly string[];
}

/**
 * The harness's ceilings. They are constants rather than settings because a run that quietly
 * exceeded them would be the one thing this build must not do: act without a bound.
 */
export const OPERATION_LIMITS = {
  /** Iterations of plan-act-observe. The run stops here with a sentence, never silently. */
  iterations: 8,
  /** One tool call's ceiling. Past it the tool is aborted and the model is told so. */
  callMs: 15_000,
  /** One generation's ceiling, which is the provider's problem to honour. */
  generationMs: 60_000,
} as const;

/** The sentence a person reads when no model is configured, said the same everywhere. */
export const NO_PROVIDER = 'no model is configured in this build, so nothing was asked; the catalogue is still readable';

/** The call inside an `operation` row, or null for a row of any other kind. */
export function callOf(entry: TranscriptEntry): OperationCall | null {
  if (entry.kind !== OPERATION_KIND) return null;
  const data = entry.data as Partial<OperationCall>;
  if (typeof data.id !== 'string' || typeof data.tool !== 'string') return null;
  return {
    id: data.id,
    tool: data.tool,
    args: (data.args ?? {}) as Readonly<Record<string, unknown>>,
    surface: typeof data.surface === 'string' ? data.surface : '',
    channel: typeof data.channel === 'string' ? data.channel : '',
    gate: (data.gate ?? null) as GateLine | null,
    outcome: (data.outcome ?? 'failed') as CallOutcome,
    observation: typeof data.observation === 'string' ? data.observation : null,
    refusal: typeof data.refusal === 'string' ? data.refusal : null,
    ms: typeof data.ms === 'number' ? data.ms : 0,
  };
}

/** The verdict a `run-end` row carries about the answer's numbers, or null when it was not checked. */
export function provenanceOf(entry: TranscriptEntry): ProvenanceVerdict | null {
  if (entry.kind !== RUN_END_KIND) return null;
  const data = entry.data as Record<string, unknown>;
  const verdict = data['provenance'];
  if (verdict === null || typeof verdict !== 'object') return null;
  const view = verdict as Partial<ProvenanceVerdict>;
  if (typeof view.ok !== 'boolean' || typeof view.sentence !== 'string') return null;
  return {
    checked: typeof view.checked === 'number' ? view.checked : 0,
    unbacked: Array.isArray(view.unbacked) ? view.unbacked.map(String) : [],
    unbackedTotal: typeof view.unbackedTotal === 'number' ? view.unbackedTotal : 0,
    ok: view.ok,
    sentence: view.sentence,
  };
}

/** The header a `run-start` row carries, or null. */
export function headerOf(entry: TranscriptEntry): OperationRunHeader | null {
  if (entry.kind !== RUN_START_KIND) return null;
  const data = entry.data as Record<string, unknown>;
  const producer = data['producer'] === 'code-surface' ? 'code-surface' : 'typed-operation';
  return {
    prompt: String(data['prompt'] ?? ''),
    root: typeof data['root'] === 'string' ? data['root'] : null,
    provider: String(data['provider'] ?? 'none'),
    model: String(data['model'] ?? 'none'),
    producer,
    claimable: claimableBy(producer),
    ceiling: (data['ceiling'] ?? 'numeric') as PayloadClass,
  };
}

/** How a run ended, from its last `run-end` row, or `running` while there is none. */
export function stateOf(entries: readonly TranscriptEntry[]): OperationRunState {
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    const entry = entries[at];
    if (entry === undefined) continue;
    if (entry.kind !== RUN_END_KIND) continue;
    const state = entry.data['state'];
    if (state === 'answered' || state === 'capped' || state === 'cancelled' || state === 'failed') return state;
  }
  return 'running';
}
