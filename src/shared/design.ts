/**
 * The design of a number, and the sample it was measured over.
 *
 * It lives in `shared` because two things read it and they must not drift: the card on the
 * station composes the six fields into a sentence, and the record store keeps the row that
 * sentence was composed from. A design that the card could invent and the store could not
 * hold would be a caption rather than a record.
 *
 * A number without its design is a typing accident that happens to have an interval,
 * so every number this product shows carries eight fields written before the run: the
 * sample and its version, the arm pairing, n per arm, the statistic, the strata, the
 * smallest difference the run could actually resolve, what one independent observation
 * is, and what that observation is nested inside. The last two arrived on 30 November
 * 2026 because the unit of replication changes at every layer and getting it wrong is
 * the most common way a robot number inflates: two hundred episodes driven in one scene
 * are not two hundred independent trials, and an interval computed as if they were is
 * the wrong interval rather than a wide one. The eight are frozen once the evaluation
 * starts, and a number imported from outside Kepler carries no design at all: it renders
 * as `design unknown` permanently, with a dashed rule, so a number of unknown provenance
 * can never look like one of ours.
 *
 * The sample is the other half of the same idea. Every number is scored over a sample,
 * which is why this vocabulary never says "the test set": that phrase is where the
 * ambiguity starts. A sample has an identity, a version, the rig its states were
 * performed on, and the task instructions they were performed under. A reference set
 * without its instructions is half a sample.
 *
 * A field the product cannot know is a sentence, never a blank and never a zero. The
 * sample's held-out status is the loudest of them: `held out: no` is the error that
 * invalidates a quarter of the comparisons published in this field.
 */
import type { ExcludedEpisode } from './exclusion.ts';

export interface DesignSampleRef {
  /** `libero-object-r3`, a dataset's own initial states, or a colleague's published file. */
  readonly id: string;
  /** The sample's own version string, not a date the app made up. */
  readonly version: string;
}

/**
 * What one independent observation is.
 *
 * The list is closed on purpose: adding a unit is a decision about what a number means,
 * so it is written here once rather than typed into a form, and a layer that measures
 * something new adds its unit deliberately. `hour-of-operation` is the field statistic:
 * its exposure is the hours, which is a different mechanism and not a different word.
 */
export const UNITS = [
  'episode',
  'state',
  'object-instance',
  'trajectory',
  'problem-instance',
  'hour-of-operation',
] as const;

export type UnitName = (typeof UNITS)[number];

/**
 * What the unit is clustered inside.
 *
 * A nesting is not a stratum: a stratum is a grouping the design holds fixed in the
 * analysis, and a nesting is the reason two rows are not independent. `training-seed` is
 * the one that catches the commonest inflation in this field — two hundred episodes from
 * one lucky seed printed as two hundred independent trials.
 */
export const NESTINGS = ['training-seed', 'scene', 'rig', 'session', 'deployment-site'] as const;

export type NestingName = (typeof NESTINGS)[number];

const PLURALS: Readonly<Record<UnitName | NestingName, string>> = {
  episode: 'episodes',
  state: 'states',
  'object-instance': 'object instances',
  trajectory: 'trajectories',
  'problem-instance': 'problem instances',
  'hour-of-operation': 'hours of operation',
  'training-seed': 'training seeds',
  scene: 'scenes',
  rig: 'rigs',
  session: 'sessions',
  'deployment-site': 'deployment sites',
};

/** `episodes`, `object instances`, `hours of operation`: the words a sentence counts with. */
export function pluralOf(name: UnitName | NestingName): string {
  return PLURALS[name];
}

/** The eight fields, written when the evaluation starts and immutable after. */
export interface EvaluationDesign {
  readonly sample: DesignSampleRef;
  readonly pairing: 'paired' | 'unpaired' | 'single-arm';
  readonly perArm: number;
  /** The method, in the words it is cited by: `Wilson 95`, `Newcombe 95`, `McNemar exact`. */
  readonly statistic: string;
  readonly strata: readonly { readonly name: string; readonly levels: number }[];
  /** The smallest difference this run could resolve, in percentage points. */
  readonly resolvesPoints: number;
  /**
   * One independent observation, or null only for a row written before 30 November 2026.
   *
   * The record refuses a new design that leaves it unstated, because a card that could
   * default this to `episode` would print a claim nobody made: whether two rows are
   * independent is the fact the interval rests on.
   */
  readonly unit: UnitName | null;
  /** What the unit is clustered in, or null only for a row written before 30 November 2026. */
  readonly nesting: NestingName | null;
}

/** Which episodes are in the number and which are out, in three counts. */
export interface Membership {
  readonly scored: number;
  readonly total: number;
  readonly quarantined: number;
  readonly notRun: number;
}

/**
 * The frame a state's picture is decoded from: a video on disk and the second inside it.
 *
 * It is the frame's identity rather than its pixels, because the pixels belong to the window that
 * decodes them and the identity belongs to the record. A state whose record never named a frame
 * carries null here, which is a different fact from a frame that failed to decode.
 */
export interface SampleFrame {
  readonly video: string;
  readonly timeSec: number;
}

export interface SampleState {
  /** The scene digest the sample is keyed by, so the same state is the same state twice. */
  readonly id: string;
  readonly index: number;
  /** How often the candidate failed on this state, which is the order the list is read in. */
  readonly failures: number;
  readonly trials: number;
  /** The frame the reader could produce, or null when it could not produce one. */
  readonly thumbnail: string | null;
  /** Where that picture comes from, or null when nothing in the record names a frame. */
  readonly frame: SampleFrame | null;
}

export interface SampleValidity {
  readonly count: number;
  /** Whether the states were held out of training. Null when nothing in the record says. */
  readonly heldOut: boolean | null;
  /** How many states came from the candidate's own dataset revision. Null when unknown. */
  readonly fromCandidateRevision: number | null;
}

export interface SampleView {
  readonly id: string;
  readonly version: string;
  readonly recordedAt: string;
  readonly rig: string;
  /** The task instructions the states were performed under. A sample without them is half a sample. */
  readonly instructions: string;
  readonly candidateRevision: string;
  readonly validity: SampleValidity;
  readonly states: readonly SampleState[];
  readonly excluded: readonly ExcludedEpisode[];
}

/** A design as the record keeps it: the six fields, their content hash, and when it was written. */
export interface DesignRecord {
  /** The hash of the design's content, so a row can be cited by something other than its place. */
  readonly id: string;
  readonly design: EvaluationDesign;
  readonly recordedAt: string;
  /**
   * How many states the design was written over, kept with it rather than read off the surface.
   *
   * `paired on 40 states` is a field of the design, not a decoration: a reader checking whether the
   * number had a design needs the count the design was written against, and a surface that supplies
   * its own count from whatever corpus happens to be open prints a line the record never claimed.
   */
  readonly sampleCount: number;
}

/** Writing a design, with the count of states it was written over. */
export interface DesignWriteRequest {
  readonly design: EvaluationDesign;
  readonly sampleCount: number;
}

export const DESIGN_UNKNOWN = 'design unknown';

/**
 * Which of a sample's states the number actually covers, joined by the state's own episode.
 *
 * Membership is the sentence an engineer repeats to their manager — `41/50 scored · 4 quarantined ·
 * 5 not run` — so it cannot come from the window's address or from a count the surface keeps. It is
 * computed here from two things the record holds: the sample's states, each carrying the episode it
 * came from, and the episodes the evaluation named in its own `per_episode` list. A state whose
 * episode the evaluation never named is `not run`, not a zero and not a failure.
 */
export function membershipOf(
  sample: {
    readonly states: readonly { readonly index: number }[];
    readonly excluded: readonly { readonly episode: number }[];
  },
  scoredEpisodes: readonly number[],
): Membership {
  const scored = new Set(scoredEpisodes);
  const quarantined = new Set(sample.excluded.map((entry) => entry.episode));
  let inNumber = 0;
  let held = 0;
  for (const state of sample.states) {
    if (quarantined.has(state.index)) {
      held += 1;
      continue;
    }
    if (scored.has(state.index)) inNumber += 1;
  }
  const total = sample.states.length;
  return { scored: inNumber, total, quarantined: held, notRun: total - inNumber - held };
}

/** `50 per arm · paired on 40 states · Wilson 95 · strata task 4, rig 2 · resolves 11 pp · episodes nested in training seeds` */
export function designLine(design: EvaluationDesign, sampleCount: number): string {
  const arms =
    design.pairing === 'paired'
      ? `paired on ${sampleCount} states`
      : design.pairing === 'unpaired'
        ? 'unpaired'
        : 'single arm';
  const strata = design.strata.map((entry) => `${entry.name} ${entry.levels}`).join(', ');
  const clustering =
    design.unit === null || design.nesting === null
      ? 'unit and nesting not stated'
      : `${pluralOf(design.unit)} nested in ${pluralOf(design.nesting)}`;
  const parts = [
    `${design.perArm} per arm`,
    arms,
    design.statistic,
    `strata ${strata}`,
    `resolves ${design.resolvesPoints} pp`,
    clustering,
  ];
  return parts.join(' \u00b7 ');
}



/**
 * The line a surface prints when the corpus has no sample.
 *
 * It lives here rather than in the reader because the window shows it: a renderer that imported the
 * reader's module for this sentence would pull the main process's file system and hashing into the
 * window's bundle. The read itself stays in the main process; the sentence about a missing sample is
 * shared, and it names the missing fact rather than offering a fallback.
 */
export function sampleRefusalSentence(read: {
  readonly root: string;
  readonly refusal: string | null;
  readonly sample: { readonly validity: { readonly count: number } } | null;
}): string {
  if (read.refusal !== null) return read.refusal;
  if (read.sample === null) {
    return 'no episode in this dataset yielded an initial state, so there is no sample to read';
  }
  const hint = read.root.split('/').filter(Boolean).pop() ?? read.root;
  return `${read.sample.validity.count} initial states read from ${hint}`;
}
