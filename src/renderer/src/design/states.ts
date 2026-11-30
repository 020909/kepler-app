/**
 * The three states a surface can be in when it has nothing to show, in one vocabulary.
 *
 * A person should be able to tell which one they are in without reading a sentence, so each state
 * owns three things at once and they are decided here rather than in each stylesheet: the word the
 * surface prints, the token its rule and its word are drawn in, and the attribute the CSS keys on.
 * Three surfaces that each invented their own wording would be three vocabularies for one question,
 * which is how a product ends up with `waiting`, `pending` and `in progress` meaning the same thing.
 *
 * The rule that keeps the vocabulary small: **a surface carries a state only while it has no
 * content.** A rate and its interval are the state; nine rows that have landed are the state; an
 * answer in prose is the state. Content is never competing with a chip for the same glance.
 *
 * `nothing` draws no rule at all and speaks in `mute`, because "there is no number yet" is a fact
 * about absence and must not be painted like a demand or like work in progress — and because a word
 * in `stone` is a word at 2.03 to 1, which is a mark rather than a sentence. The absence keeps its
 * colour: no hue claims anything, which is the whole point of the third state.
 */

export type SurfaceState = 'needs-you' | 'working' | 'nothing';

export interface StateWord {
  /** The word the surface prints, and the only one it may print for this state. */
  readonly word: string;
  /** The registry token the rule and the word are drawn in. */
  readonly token: '--warn' | '--info' | '--mute';
  /** What the state means, for the person reading this file rather than the window. */
  readonly means: string;
}

export const SURFACE_STATES: Readonly<Record<SurfaceState, StateWord>> = {
  'needs-you': {
    word: 'needs you',
    token: '--warn',
    means: 'the surface is waiting for a person: a sentence, a key, a choice',
  },
  working: {
    word: 'working',
    token: '--info',
    means: 'the surface is waiting for the machine, and it says so while it does',
  },
  nothing: {
    word: 'no number yet',
    token: '--mute',
    means: 'the surface has answered and there is no content in it',
  },
};

/**
 * The attributes a surface spreads onto its root, so the surface cannot set a word and forget the
 * rule, or set a rule and print a word of its own.
 */
export function stateAttributes(state: SurfaceState | null): { 'data-surface-state'?: SurfaceState } {
  return state === null ? {} : { 'data-surface-state': state };
}

/** The loop's state, from the phase the store holds and whether a number exists to show. */
export function loopStateOf(phase: 'idle' | 'checking' | 'refused' | 'running' | 'done' | 'failed', hasResult: boolean): SurfaceState | null {
  if (hasResult) return null;
  if (phase === 'checking' || phase === 'running') return 'working';
  if (phase === 'refused' || phase === 'done' || phase === 'failed') return 'nothing';
  return 'needs-you';
}

/**
 * The agent pane's state: what it needs from a person, what it is waiting on the machine for, and
 * the plain case of a pane with a provider and no turn in it yet.
 *
 * `reading` is the machine's own half second at mount, so it says `working` rather than `needs you`:
 * a pane that asks for a key before it has read whether one exists would ask the wrong question.
 * An endpoint that does not answer is not the machine working — it is a person's to fix, so it
 * reads as `needs you` and the pane's own sentence names the refusal.
 */
export function agentStateOf(
  agent: 'reading' | 'unconfigured' | 'no-key' | 'ready' | 'unreachable',
  busy: boolean,
  turns: number,
): SurfaceState | null {
  if (busy || agent === 'reading') return 'working';
  if (agent === 'unconfigured' || agent === 'no-key' || agent === 'unreachable') return 'needs-you';
  if (turns > 0) return null;
  return 'nothing';
}
