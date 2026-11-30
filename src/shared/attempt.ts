/**
 * An attempt: the unit of work the record is made of, in the shape the launch surface reads.
 *
 * A run is not "a process that is running". It is a row that says what would be launched and,
 * after it starts, what is known about it — and the row survives the application that started
 * it. That is why `unknown` is a state of its own: a process nobody can see is not `exited`,
 * because nothing has said it exited, and it is certainly not finished.
 *
 * `LaunchPlan` and `AttemptView` here are the same types the train station's launch surface
 * renders, so the surface hands a plan to the launcher and draws the view that comes back
 * without a translation in between. Everything the record knows beyond that view is in
 * `AttemptRecord`, which is a view with the parts that only a reader of the record needs.
 */
import type { BillKey } from './bill.ts';

/** The attempt this would create, named before anything runs. */
export interface LaunchPlan {
  /** The identity, minted by the surface before the start is confirmed. */
  readonly attemptId: string;
  /** The executable and its arguments, in the order the child receives them. */
  readonly argv: readonly string[];
  readonly cwd: string;
  /** The config the attempt resolves against, so the printed line is not the whole story. */
  readonly configFile: string;
  /**
   * Whether this attempt takes a GPU, which is what spends a person's quota.
   *
   * It is on the plan rather than read back off a command line because a remote job's argv says
   * `kaggle:submit` and nothing about the card it asked for. Without it the budget cannot be counted,
   * and a budget nobody counts is the one a free tier silently exhausts.
   */
  readonly gpu?: boolean;
}

export type AttemptState = 'ready' | 'starting' | 'running' | 'exited' | 'unknown' | 'refused';

export const ATTEMPT_STATES: readonly AttemptState[] = ['ready', 'starting', 'running', 'exited', 'unknown', 'refused'];

/** An attempt as the launch surface reads it. */
export interface AttemptView {
  readonly plan: LaunchPlan;
  readonly state: AttemptState;
  /** When the process was seen to start, in epoch milliseconds. Null before it did. */
  readonly startedAt: number | null;
  readonly exitCode: number | null;
  /** The sentence an attempt carries when it was refused before it ran. */
  readonly refusal: string | null;
}

/**
 * What a run used, as opposed to how it was invoked.
 *
 * A command line answers "what did this run do"; it does not answer "what did it read, what
 * checkpoint was behind the policy, and which controller ran". Those three are what makes two runs
 * the same experiment or two different ones, and a person asking about a run from last week has only
 * the record to ask. So they are read **from the command the run actually ran** rather than from
 * what a surface intended to send, and a field the command does not name is null with its own
 * sentence — a record that guessed a dataset from a path would be a record that lies confidently.
 */
export interface RunUses {
  /** The environment or dataset the command names, from `--env`. */
  readonly dataset: string | null;
  readonly checkpoint: string | null;
  readonly policy: string | null;
  /** One sentence per field the command does not name, in the words a person reads. */
  readonly absence: readonly string[];
}

/** The value after a flag on a command line, or null when the flag is not there. */
function flagValue(argv: readonly string[], name: string): string | null {
  const at = argv.indexOf(name);
  const value = at === -1 ? undefined : argv[at + 1];
  return value === undefined || value === '' ? null : value;
}

export function runUses(argv: readonly string[]): RunUses {
  const dataset = flagValue(argv, '--env');
  const checkpoint = flagValue(argv, '--checkpoint');
  const policy = flagValue(argv, '--policy');
  const absence: string[] = [];
  if (dataset === null) absence.push('its command names no --env, so the record cannot say what this run read');
  if (checkpoint === null) absence.push('its command names no --checkpoint, so this run carried no learned checkpoint');
  if (policy === null) absence.push('its command names no --policy, so the record cannot say which controller ran');
  return { dataset, checkpoint, policy, absence };
}

/** One finished episode, as a rollout's JSON lines state it. */
export interface TakeOutcome {
  readonly episode: number;
  readonly success: boolean;
  readonly reward: number | null;
  readonly ms: number | null;
}

/**
 * One line from a running child, as it crosses into the renderer.
 *
 * The event is the runner's own parsed JSON line, unchanged: this application owns the protocol
 * and the surface owns what to draw, and a main process that started reshaping a take would give
 * two places their own opinion of what a take is.
 */
export interface AttemptEventView {
  readonly attemptId: string;
  /** When the main process read the line, in ISO 8601. Not the child's clock. */
  readonly at: string;
  /** The child's line. A line that was not JSON arrives as the string it was. */
  readonly event: unknown;
}

/** What a bill and a set of expectations name when they attach to an attempt. */
export interface AttemptAttachments {
  readonly billKey?: BillKey | null | undefined;
  readonly expectationIds?: readonly string[] | null | undefined;
}

/** A view plus what only a reader of the record needs. The surface takes the view it wants. */
export interface AttemptRecord extends AttemptView {
  /** The identity, for a board that lists attempts rather than one at a time. */
  readonly id: string;
  /** True when this attempt took a GPU, so the hours it held are quota rather than local time. */
  readonly gpu: boolean;
  /** How many lines the child has written. Zero is a process that has said nothing yet. */
  readonly lines: number;
  /** The last take the child reported, when the attempt runs a rollout. */
  readonly take: TakeOutcome | null;
  /** What the bill and the expectations attached by id, when they did. */
  readonly attachments: AttemptAttachments;
  /** Why the state is `unknown` or `refused`, in the sentence a person reads. */
  readonly note: string | null;
  /** What the run used, read from the command it ran: what a person asks the record afterwards. */
  readonly uses: RunUses;
  /** When the row was written, in ISO form: ordering, not display. */
  readonly recordedAt: string;
  readonly endedAt: string | null;
}

/**
 * One word, quoted only where a shell would need it.
 *
 * Unquoted where it is safe, because a command line a person reads is more useful that way,
 * and the inverse below has to give back exactly the same words.
 */
export function quoteWord(word: string): string {
  if (word !== '' && /^[A-Za-z0-9_@%+=:,./-]+$/.test(word)) return word;
  return `'${word.replace(/'/g, `'\\''`)}'`;
}

/** The command as the surface prints it: the same words, quoted only where they must be. */
export function commandLine(plan: LaunchPlan): string {
  return plan.argv.map(quoteWord).join(' ');
}

/**
 * The inverse, used by the test that proves the printed line is the one the child receives.
 * A person pasting `commandLine` into a shell runs the same argv, or the string is a lie.
 */
export function splitCommandLine(line: string): string[] {
  const words: string[] = [];
  let current = '';
  let quoted = false;
  let started = false;
  for (let at = 0; at < line.length; at += 1) {
    const character = line[at]!;
    if (quoted) {
      if (character === "'") {
        if (line[at + 1] === '\\' && line[at + 2] === "'" && line[at + 3] === "'") {
          current += "'";
          at += 3;
          continue;
        }
        quoted = false;
        continue;
      }
      current += character;
      continue;
    }
    if (character === "'") {
      quoted = true;
      started = true;
      continue;
    }
    if (character === ' ') {
      if (started) words.push(current);
      current = '';
      started = false;
      continue;
    }
    current += character;
    started = true;
  }
  if (started) words.push(current);
  return words;
}

/** How long it has been running, in the coarse words a person reads. */
export function elapsedLine(startedAt: number | null, nowMs: number): string | null {
  if (startedAt === null) return null;
  const seconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

/** What the attempt says about itself, in the sentence a person reads. */
export function attemptLine(attempt: AttemptView, nowMs: number): string {
  switch (attempt.state) {
    case 'ready':
      return 'nothing has run yet: this is the command the start button would execute';
    case 'starting':
      return `starting ${attempt.plan.attemptId}`;
    case 'running': {
      const elapsed = elapsedLine(attempt.startedAt, nowMs);
      return elapsed === null
        ? `${attempt.plan.attemptId} is running`
        : `${attempt.plan.attemptId} is running, ${elapsed} since it started`;
    }
    case 'exited':
      return attempt.exitCode === null
        ? `${attempt.plan.attemptId} exited, and no exit code was recorded`
        : `${attempt.plan.attemptId} exited with code ${attempt.exitCode}`;
    case 'unknown':
      return `${attempt.plan.attemptId} is unknown: Kepler cannot see its process, so it cannot say whether the fit is still alive. It may have exited, and closing it here would be a guess`;
    case 'refused':
      return attempt.refusal ?? `${attempt.plan.attemptId} was refused before it started`;
  }
}
