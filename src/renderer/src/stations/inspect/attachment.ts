/**
 * A range of the timeline, attached to the agent as a question that cannot move.
 *
 * The point of this module is the word *immutable*. A person finds the frame it went wrong in,
 * marks the range around it, and attaches it; then they keep scrubbing, because finding one frame is
 * how you find the next. If the agent's question read the live cursor, the question would drift every
 * time somebody looked at another frame, and two people reading the same attached range would be
 * asking about different moments without either of them noticing.
 *
 * So a range is copied and frozen at the moment it is attached, along with the sentence the agent is
 * given. Nothing afterwards reaches it: not the cursor, not the station unmounting, not the episode
 * being reopened.
 */

export interface AttachedRange {
  /** The episode the range is a part of, so a question about frame 40 is about a frame of what. */
  readonly episode: string;
  /** The first frame, as the timeline counts them. */
  readonly from: number;
  /** The last frame, both bounds inclusive. */
  readonly to: number;
  /** How many frames the range holds, which is what a person is really asking about. */
  readonly frames: number;
  /** The question the agent is given, written once and never recomputed. */
  readonly question: string;
  /** When it was attached, so a stale attachment is visible rather than assumed fresh. */
  readonly at: string;
}

let attached: AttachedRange | null = null;

/**
 * Take the range, coerce it into order, and keep a frozen copy.
 *
 * The ends are sorted rather than refused: a person who marks out before in meant the range between
 * them, and refusing that would be a surface teaching its own vocabulary at the exact moment somebody
 * is looking for a bug.
 */
export function attachRange(input: {
  readonly episode: string;
  readonly from: number;
  readonly to: number;
  readonly at: Date;
}): AttachedRange {
  const low = Math.min(Math.round(input.from), Math.round(input.to));
  const high = Math.max(Math.round(input.from), Math.round(input.to));
  const frames = high - low + 1;
  attached = Object.freeze({
    episode: input.episode,
    from: low,
    to: high,
    frames,
    question: `in ${input.episode}, frames ${low} to ${high} (${frames} frame${frames === 1 ? '' : 's'})`,
    at: input.at.toISOString(),
  });
  return attached;
}

/** The attached range, or null when nothing has been attached. */
export function attachedRange(): AttachedRange | null {
  return attached;
}

/** For a window that is closing, and for a test: the attachment is per window, not per folder. */
export function clearAttached(): void {
  attached = null;
}
