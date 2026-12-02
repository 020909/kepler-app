/**
 * The fix a ranked cause implies, as bytes a person can read.
 *
 * A cause is a sentence until it becomes a change. Two kinds exist in this build and they are the two
 * shapes the product already writes: a config value (a delay, a scale, a noise level) and a physical
 * overlay entry (a joint's friction). Both are produced as a candidate rather than applied, so the
 * smoke test and the sealed comparison can run against them before anything on disk moves.
 *
 * The mapping is deliberately narrow. A cause whose factor has no patch in this build is refused by
 * name rather than turned into a plausible-looking edit, because a fix nobody can test is a guess
 * wearing a diff.
 */
import { unifiedDiff, type UnifiedDiff } from '../code/diff.ts';
import type { RankedCause } from './counterfactual.ts';

export type ProposedFix =
  | {
      readonly kind: 'config';
      readonly factor: string;
      /** Project-relative path of the file the value lives in. */
      readonly file: string;
      readonly field: string;
      readonly from: number;
      readonly to: number;
      readonly before: string;
      readonly after: string;
      readonly diff: UnifiedDiff;
      readonly sentence: string;
    }
  | {
      readonly kind: 'overlay';
      readonly factor: string;
      readonly target: string;
      readonly joint: string;
      readonly from: number;
      readonly to: number;
      readonly overrides: { readonly joints: Record<string, { readonly friction: number }> };
      readonly sentence: string;
    };

export type FixProposal =
  | { readonly ok: true; readonly fix: ProposedFix }
  | { readonly ok: false; readonly sentence: string };

/**
 * What each config factor is called in the rig's own file, and the value that removes it.
 *
 * `null` means the fix is not a number in the config: friction is a body parameter and goes through
 * the overlay instead.
 */
const CONFIG_VALUE: Record<string, { readonly field: string; readonly value: number; readonly unit: string } | null> = {
  'observation latency': { field: 'latency_ms', value: 0, unit: 'ms' },
  'sensor noise': { field: 'sensor_noise', value: 0, unit: 'rad' },
  'action scale': { field: 'action_scale', value: 1, unit: '' },
  'frame drop': { field: 'frame_drop_ms', value: 0, unit: 'ms' },
  friction: null,
};

export interface FixContext {
  /** The file the config text belongs to, project-relative, for the diff header. */
  readonly file?: string;
  /** The file's current text. A config fix without it is refused rather than invented. */
  readonly text?: string;
  /** The overlay's target embodiment, for a friction fix. */
  readonly target?: string;
  /** The joint the friction fix is about, when the divergence named one. */
  readonly joint?: string;
  /** The friction in force, which the ablation multiplies. */
  readonly nominalFriction?: number;
}

/** `friction ×2` and `friction ×0.5`: the factor an ablation applied, and the multiplier it used. */
function frictionMultiplier(factor: string): number | null {
  const match = /^friction (?:×|x)\s*([\d.]+)$/i.exec(factor.trim());
  return match === null ? null : Number(match[1]);
}

export function proposeFix(cause: RankedCause, context: FixContext = {}): FixProposal {
  const factor = cause.factor.trim();
  const multiplier = frictionMultiplier(factor);
  if (multiplier !== null) {
    if (context.target === undefined || context.joint === undefined) {
      return {
        ok: false,
        sentence: `a friction fix needs the embodiment and the joint it is about, and this one names ${context.target === undefined ? 'no embodiment' : 'no joint'}: the overlay cannot be written for a body nobody named`,
      };
    }
    if (context.nominalFriction === undefined) {
      return {
        ok: false,
        sentence: `the ${factor} ablation multiplies the joint's friction, and its nominal value was not supplied, so the corrected value would be invented`,
      };
    }
    const to = Number((context.nominalFriction * multiplier).toFixed(6));
    return {
      ok: true,
      fix: {
        kind: 'overlay',
        factor,
        target: context.target,
        joint: context.joint,
        from: context.nominalFriction,
        to,
        overrides: { joints: { [context.joint]: { friction: to } } },
        sentence: `set ${context.joint} friction to ${to} in the overlay for ${context.target}, from the nominal ${context.nominalFriction} times ${multiplier}`,
      },
    };
  }

  const known = CONFIG_VALUE[factor];
  if (known === undefined) {
    return {
      ok: false,
      sentence: `no fix in this build applies to ${factor}: the ablation matrix names latency, friction, sensor noise, action scale and a dropped frame, and a factor outside it is a finding rather than a patch`,
    };
  }
  if (known === null) {
    return {
      ok: false,
      sentence: `${factor} is a body parameter, so it is fixed through the overlay rather than a config value, and this proposal was given no joint to override`,
    };
  }
  if (context.text === undefined || context.file === undefined) {
    return {
      ok: false,
      sentence: `a ${factor} fix edits ${known.field} in the rig's config, and no config text was supplied, so there is no diff to propose`,
    };
  }

  const pattern = new RegExp(`^(\\s*)${known.field}\\s*:\\s*(-?[\\d.]+)\\s*$`, 'm');
  const match = pattern.exec(context.text);
  if (match === null) {
    return {
      ok: false,
      sentence: `the config in ${context.file} has no ${known.field} line, so this proposal cannot change the ${factor} it blames`,
    };
  }
  const from = Number(match[2]);
  const replacement = `${match[1]}${known.field}: ${known.value}`;
  const after = `${context.text.slice(0, match.index)}${replacement}${context.text.slice(match.index + match[0].length)}`;
  return {
    ok: true,
    fix: {
      kind: 'config',
      factor,
      file: context.file,
      field: known.field,
      from,
      to: known.value,
      before: context.text,
      after,
      diff: unifiedDiff(context.file, context.text, after),
      sentence: `set ${known.field} from ${from}${known.unit === '' ? '' : ` ${known.unit}`} to ${known.value}${known.unit === '' ? '' : ` ${known.unit}`} in ${context.file}, which is the ablation that flipped the outcome`,
    },
  };
}
