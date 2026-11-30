/**
 * What a tool is, and what a refusal sounds like.
 *
 * A tool that throws teaches the model nothing, so every tool here answers in sentences: the
 * sentence names what it could not do and what would make it possible. `ToolRefusal` is the way a
 * tool says one deliberately; anything else a tool throws is caught and turned into the tool's own
 * fallback sentence, because a stack trace in a transcript is a row nobody can act on.
 *
 * The one thing a tool may not do is reach something a person cannot. Its `spec.channel` is the
 * channel its button uses, and `tests/agent-catalogue.test.ts` refuses a tool whose channel is not
 * a registered one — a model with a private door is worse than no model.
 */
import type { OperationToolSpec, ToolClass } from '../../shared/operation.ts';

/** A refusal a tool chose to make, in its own words, naming what to try next. */
export class ToolRefusal extends Error {
  constructor(sentence: string) {
    super(sentence);
    this.name = 'ToolRefusal';
  }
}

export interface AgentToolContext {
  /** The folder the run was opened against, resolved by the runtime rather than by the model. */
  readonly root: string | null;
  /** Aborts when a person stops the run or the call passes its ceiling. */
  readonly signal: AbortSignal;
}

export interface AgentTool {
  readonly spec: OperationToolSpec;
  /** The same function the surface's channel calls. Arguments are already validated. */
  call(args: Readonly<Record<string, unknown>>, context: AgentToolContext): Promise<unknown>;
  /** The sentence a failure becomes when it is not a deliberate refusal. */
  unexpected(detail: string): string;
}

/**
 * A tool, declared once.
 *
 * `registers` ties the declaration to the channel it shares with a button: a registrar passes the
 * channel constant it already exports, so the tool and the surface cannot drift to two names.
 */
export function tool(declaration: {
  readonly name: string;
  readonly description: string;
  /**
   * Which half of the product this tool is. Defaults to an operation, because every tool that was
   * here before this field existed is one; a code tool says so and nothing else has to change.
   */
  readonly toolClass?: ToolClass;
  readonly channel: string;
  readonly surface: string;
  readonly properties: Readonly<Record<string, { readonly type: 'string' | 'number' | 'boolean'; readonly description: string }>>;
  readonly required?: readonly string[];
  readonly call: (args: Readonly<Record<string, unknown>>, context: AgentToolContext) => Promise<unknown>;
  readonly unexpected: (detail: string) => string;
}): AgentTool {
  const spec: OperationToolSpec = {
    name: declaration.name,
    description: declaration.description,
    input: { type: 'object', properties: declaration.properties, required: declaration.required ?? [] },
    toolClass: declaration.toolClass ?? 'operation',
    channel: declaration.channel,
    surface: declaration.surface,
  };
  return { spec, call: declaration.call, unexpected: declaration.unexpected };
}

/** A string argument, or `''` — which every tool above refuses by name. */
export function stringArg(args: Readonly<Record<string, unknown>>, name: string): string {
  const value = args[name];
  return typeof value === 'string' ? value.trim() : '';
}

/** A finite number argument, or null. */
export function numberArg(args: Readonly<Record<string, unknown>>, name: string): number | null {
  const value = args[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The first thing wrong with the arguments, as the sentence the model is given.
 *
 * The message names the argument and repeats the description the model was given for it, so the
 * next attempt is a different attempt rather than the same one again.
 */
export function argumentProblem(spec: OperationToolSpec, args: Readonly<Record<string, unknown>>): string | null {
  for (const name of spec.input.required) {
    const property = spec.input.properties[name];
    const value = args[name];
    if (value === undefined || value === null || value === '') {
      const description = property?.description ?? '';
      return `${spec.name} needs \`${name}\`: ${description}`;
    }
  }
  for (const [name, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue;
    const property = spec.input.properties[name];
    if (property === undefined) {
      const known = Object.keys(spec.input.properties).join(', ') || 'none';
      return `${spec.name} takes no argument called \`${name}\`; it takes ${known}`;
    }
    if (property.type === 'number' ? typeof value !== 'number' : typeof value !== property.type) {
      return `${spec.name}'s \`${name}\` is a ${property.type}: ${property.description}`;
    }
  }
  return null;
}

/** How much of one observation the model is shown. Past this the read is narrowed, not truncated silently. */
export const OBSERVATION_BUDGET = 24_000;

/**
 * What a tool's answer becomes in the transcript.
 *
 * A read answers with an object, and a model reads JSON better than a prose retelling of JSON. What
 * it must never see is an unbounded answer: a take table over a thousand episodes is megabytes, and
 * a payload that size is refused by the gate rather than trimmed by a guess. So the budget is
 * explicit and the cut says so.
 */
export function observationText(value: unknown): string {
  if (typeof value === 'string') return value;
  const text = JSON.stringify(value ?? null);
  if (text.length <= OBSERVATION_BUDGET) return text;
  return `${text.slice(0, OBSERVATION_BUDGET)}\n… this answer was cut at ${OBSERVATION_BUDGET} characters: ask for fewer rows or a narrower column set`;
}
