/**
 * Failure archetypes: the shapes a failed episode takes when the evidence already points at one.
 *
 * An archetype is not a diagnosis the product invents. Each one has a rule over evidence that was
 * measured elsewhere — an audit flag, a physics flag, a motion measurement, or an episode outcome —
 * and it is only reported when an episode failed *and* that evidence names an episode and frame.
 * A successful episode is never counted, and an episode with no outcome is never guessed at.
 *
 * The five shapes are the ones a robot-learning person can act on:
 *
 * - **pre-grasp-stall** — the arm froze before it reached the object; the rest of the episode cannot
 *   say anything about the policy.
 * - **mid-trajectory-drop** — the object left the hand, or the simulator moved it out of a support,
 *   after the grasp.
 * - **wrist-oscillation** — the wrist reversed direction repeatedly, so the end effector never
 *   settled.
 * - **joint-saturation** — a joint sat at its own limit, so the command asked for motion the arm
 *   could not make.
 * - **early-timeout** — the episode ended well before the horizon the dataset declares.
 */
import type { AuditFlag } from './audit.ts';
import type { PhysicsFlag } from './physics-audit.ts';

export type ArchetypeId =
  | 'pre-grasp-stall'
  | 'mid-trajectory-drop'
  | 'wrist-oscillation'
  | 'joint-saturation'
  | 'early-timeout';

export type ArchetypeSeverity = 'info' | 'warn' | 'critical';

/** The frame before which a freeze is before the grasp rather than during the trajectory. */
export const PRE_GRASP_FRAMES = 20;

/** A reversal count below this is a wobble, not an oscillation. */
export const WRIST_REVERSALS_MIN = 3;

/** An episode shorter than this share of its declared horizon timed out early. */
export const EARLY_TIMEOUT_SHARE = 0.5;

/** A measured wrist oscillation, from the frames; absent when nothing measured it. */
export interface WristOscillationEvidence {
  readonly kind: 'wrist-oscillation';
  readonly episode: number;
  readonly frame: number;
  /** Direction changes the wrist made over the measured window. */
  readonly reversals: number;
  readonly detail?: string;
}

/** A joint measured at its own limit. */
export interface JointSaturationEvidence {
  readonly kind: 'joint-saturation';
  readonly episode: number;
  readonly frame: number;
  readonly joint: string;
  readonly value: number;
  readonly limit: number;
  readonly detail?: string;
}

export type MotionFlag = WristOscillationEvidence | JointSaturationEvidence;

/**
 * What became of one episode. `frames` and `expectedFrames` are optional because a caller that did
 * not measure them must not have a timeout invented for it; `timedOut` is the explicit statement.
 */
export interface FailureOutcome {
  readonly episode: number;
  readonly success: boolean;
  readonly frames?: number;
  readonly expectedFrames?: number;
  readonly timedOut?: boolean;
  /** Why the episode ended, when the caller knows; shown in the evidence line. */
  readonly detail?: string;
}

export interface ClassifyFailuresInput {
  readonly audit: readonly AuditFlag[];
  readonly physics: readonly PhysicsFlag[];
  readonly outcomes: readonly FailureOutcome[];
  /** Measured motion evidence. Absent means those two archetypes are not assessed. */
  readonly motion?: readonly MotionFlag[];
}

export interface ArchetypeEvidence {
  readonly episode: number;
  readonly frame: number | null;
  readonly detail: string;
  readonly source: 'audit' | 'physics' | 'motion' | 'outcome';
  /** The same fragment `frameHref` returns, carried with the evidence so it survives JSON. */
  readonly href: string;
}

export interface FailureArchetype {
  readonly id: ArchetypeId;
  readonly title: string;
  readonly severity: ArchetypeSeverity;
  /** The number of distinct failed episodes with this shape. */
  readonly count: number;
  readonly sentence: string;
  readonly evidence: readonly ArchetypeEvidence[];
  /** A stable fragment a surface can use to open the exact episode and frame. */
  frameHref(episode: number, frame: number | null): string;
}

export const ARCHETYPE_TITLES: Readonly<Record<ArchetypeId, string>> = {
  'pre-grasp-stall': 'Pre-grasp stall',
  'mid-trajectory-drop': 'Mid-trajectory drop',
  'wrist-oscillation': 'Wrist oscillation',
  'joint-saturation': 'Joint saturation',
  'early-timeout': 'Early timeout',
};

export const ARCHETYPE_ORDER: readonly ArchetypeId[] = [
  'pre-grasp-stall',
  'mid-trajectory-drop',
  'wrist-oscillation',
  'joint-saturation',
  'early-timeout',
];

/** `#episode-3-frame-12` opens frame 12 of episode 3; a null frame opens the episode. */
export function frameHref(episode: number, frame: number | null): string {
  return frame === null ? `#episode-${String(episode)}` : `#episode-${String(episode)}-frame-${String(frame)}`;
}

type RawEvidence = Omit<ArchetypeEvidence, 'href'>;

interface Rule {
  readonly id: ArchetypeId;
  readonly severity: ArchetypeSeverity;
  readonly pick: (input: ClassifyFailuresInput, failed: ReadonlySet<number>) => RawEvidence[];
}

function byPlace(a: Pick<ArchetypeEvidence, 'episode' | 'frame'>, b: Pick<ArchetypeEvidence, 'episode' | 'frame'>): number {
  return (a.episode ?? -1) - (b.episode ?? -1) || (a.frame ?? Number.MAX_SAFE_INTEGER) - (b.frame ?? Number.MAX_SAFE_INTEGER);
}

function unique(evidence: readonly RawEvidence[]): ArchetypeEvidence[] {
  const seen = new Set<string>();
  const kept: ArchetypeEvidence[] = [];
  for (const one of [...evidence].sort(byPlace)) {
    const key = `${String(one.episode)}:${String(one.frame)}:${one.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ ...one, href: frameHref(one.episode, one.frame) });
  }
  return kept;
}

function sentenceFor(id: ArchetypeId, count: number, evidence: readonly ArchetypeEvidence[]): string {
  const first = evidence[0];
  const place = first === undefined ? '' : first.frame === null ? `episode ${String(first.episode)}` : `episode ${String(first.episode)}, frame ${String(first.frame)}`;
  const noun = count === 1 ? 'failed episode' : 'failed episodes';
  return `${String(count)} ${noun} show ${ARCHETYPE_TITLES[id].toLowerCase()}; the first is ${place}: ${first?.detail ?? 'no evidence was recorded'}`;
}

/**
 * Rules, in one list so the order of the report is not incidental.
 *
 * Each `pick` sees only already-measured evidence and the set of episodes whose outcome was a
 * failure. No rule infers a failure from a flag alone: an ejection in a successful episode is a
 * curiosity, not a failure shape.
 */
const RULES: readonly Rule[] = [
  {
    id: 'pre-grasp-stall',
    severity: 'warn',
    pick: (input, failed) =>
      input.audit
        .filter(
          (flag) =>
            flag.kind === 'stall' &&
            flag.episode !== null &&
            failed.has(flag.episode) &&
            flag.frame !== null &&
            flag.frame <= PRE_GRASP_FRAMES,
        )
        .map((flag) => ({
          episode: flag.episode as number,
          frame: flag.frame,
          detail: flag.detail,
          source: 'audit' as const,
        })),
  },
  {
    id: 'mid-trajectory-drop',
    severity: 'critical',
    pick: (input, failed) =>
      input.physics
        .filter(
          (flag) =>
            (flag.check === 'solver-ejection' || flag.check === 'stuck-to-gripper') &&
            failed.has(flag.episode) &&
            flag.frame > PRE_GRASP_FRAMES,
        )
        .map((flag) => ({
          episode: flag.episode,
          frame: flag.frame,
          detail: flag.detail,
          source: 'physics' as const,
        })),
  },
  {
    id: 'wrist-oscillation',
    severity: 'warn',
    pick: (input, failed) =>
      (input.motion ?? []).flatMap((flag) => {
        if (
          flag.kind !== 'wrist-oscillation' ||
          !failed.has(flag.episode) ||
          !Number.isInteger(flag.reversals) ||
          flag.reversals < WRIST_REVERSALS_MIN
        ) {
          return [];
        }
        return [
          {
            episode: flag.episode,
            frame: flag.frame,
            detail: flag.detail ?? `the wrist reversed direction ${String(flag.reversals)} times around frame ${String(flag.frame)}`,
            source: 'motion' as const,
          },
        ];
      }),
  },
  {
    id: 'joint-saturation',
    severity: 'critical',
    pick: (input, failed) =>
      (input.motion ?? []).flatMap((flag) => {
        if (
          flag.kind !== 'joint-saturation' ||
          !failed.has(flag.episode) ||
          !Number.isFinite(flag.value) ||
          !Number.isFinite(flag.limit) ||
          Math.abs(flag.value) < Math.abs(flag.limit)
        ) {
          return [];
        }
        return [
          {
            episode: flag.episode,
            frame: flag.frame,
            detail:
              flag.detail ??
              `${flag.joint} is at ${String(flag.value)} against its limit ${String(flag.limit)} at frame ${String(flag.frame)}`,
            source: 'motion' as const,
          },
        ];
      }),
  },
  {
    id: 'early-timeout',
    severity: 'info',
    pick: (input, failed) =>
      input.outcomes
        .filter((outcome) => {
          if (!failed.has(outcome.episode)) return false;
          if (outcome.timedOut === true) return true;
          return (
            outcome.frames !== undefined &&
            outcome.expectedFrames !== undefined &&
            outcome.expectedFrames > 0 &&
            outcome.frames < outcome.expectedFrames * EARLY_TIMEOUT_SHARE
          );
        })
        .map((outcome) => ({
          episode: outcome.episode,
          frame: null,
          detail:
            outcome.detail ??
            (outcome.frames !== undefined && outcome.expectedFrames !== undefined
              ? `the episode ended after ${String(outcome.frames)} of ${String(outcome.expectedFrames)} declared frames`
              : 'the episode reported that it timed out before its horizon'),
          source: 'outcome' as const,
        })),
  },
];

/**
 * Group the evidence into archetypes, in the fixed order above.
 *
 * Only archetypes with at least one failed episode are returned. A rule whose evidence is absent is
 * simply not reported, which is the difference between "no evidence" and "no problem".
 */
export function classifyFailures(input: ClassifyFailuresInput): FailureArchetype[] {
  const failed = new Set(input.outcomes.filter((outcome) => !outcome.success).map((outcome) => outcome.episode));
  const found: FailureArchetype[] = [];
  for (const rule of RULES) {
    const evidence = unique(rule.pick(input, failed));
    if (evidence.length === 0) continue;
    const count = new Set(evidence.map((one) => one.episode)).size;
    found.push({
      id: rule.id,
      title: ARCHETYPE_TITLES[rule.id],
      severity: rule.severity,
      count,
      sentence: sentenceFor(rule.id, count, evidence),
      evidence,
      frameHref,
    });
  }
  return found;
}
