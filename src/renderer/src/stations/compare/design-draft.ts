/**
 * A design, as a person writes it: eight fields, and every refusal naming the field.
 *
 * The design is frozen at the write — the record refuses a second, different design for the same
 * sample — so the surface's job is to hand it one that can be stated rather than to let a person
 * discover after a run that the number was never designed.
 *
 * The seventh and eighth fields are blank in an empty draft rather than defaulted to `episode`
 * and `training-seed`: whether two rows are independent is the claim the interval rests on, and a
 * form that guessed it would be making that claim on the person's behalf.
 */
import type { DesignSampleRef, EvaluationDesign, NestingName, UnitName } from '../../../../shared/design';
import { pluralOf } from '../../../../shared/design';

export interface DesignDraft {
  readonly pairing: EvaluationDesign['pairing'];
  /** Episodes per arm, as typed. */
  readonly perArm: string;
  readonly statistic: string;
  /** The strata, one per line as `name levels`, because that is how a person says them. */
  readonly strata: string;
  /** The smallest difference the run could resolve, in points, as typed. */
  readonly resolvesPoints: string;
  /** What one independent observation is, or blank when nobody has said. */
  readonly unit: UnitName | '';
  /** What it is nested inside, or blank when nobody has said. */
  readonly nesting: NestingName | '';
}

export const EMPTY_DESIGN: DesignDraft = {
  pairing: 'paired',
  perArm: '',
  statistic: 'Wilson 95',
  strata: 'episode 1',
  resolvesPoints: '',
  unit: '',
  nesting: '',
};

/** The strata a draft names, or the sentence saying which line is not one. */
export function strataOf(text: string): { strata: { name: string; levels: number }[] } | { refusal: string } {
  const rows = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (rows.length === 0) {
    return { refusal: 'a design names at least one stratum, because a number scored over one group of episodes has one' };
  }
  const strata: { name: string; levels: number }[] = [];
  for (const row of rows) {
    const parts = row.split(/\s+/);
    const name = parts[0] ?? '';
    const levels = Number(parts[1] ?? '');
    if (name === '' || !Number.isInteger(levels) || levels <= 0) {
      return {
        refusal: `the stratum ${JSON.stringify(row)} is not a name and a whole number of levels, and a stratum nobody can count is not a design`,
      };
    }
    strata.push({ name, levels });
  }
  return { strata };
}

/** Why this draft is not a design, or null when it is. */
export function designRefusal(draft: DesignDraft): string | null {
  const perArm = Number(draft.perArm.trim());
  if (draft.perArm.trim() === '' || !Number.isInteger(perArm) || perArm <= 0) {
    return `episodes per arm says ${JSON.stringify(draft.perArm)}, and a design needs a whole number above zero: the interval depends on it`;
  }
  const points = Number(draft.resolvesPoints.trim());
  if (draft.resolvesPoints.trim() === '' || !Number.isFinite(points) || points <= 0) {
    return `the smallest difference says ${JSON.stringify(draft.resolvesPoints)}, and a design has to state what it could resolve in points: a run that could not have seen the effect is not evidence either way`;
  }
  if (draft.statistic.trim() === '') {
    return 'a design names the statistic it will be read with, because a number without one cannot be checked by a reader';
  }
  const strata = strataOf(draft.strata);
  if ('refusal' in strata) return strata.refusal;
  if (draft.unit === '') {
    return 'a design says what one independent observation is, because 200 episodes from one scene counted as 200 independent trials is how an interval comes out too narrow';
  }
  if (draft.nesting === '') {
    return 'a design says what its unit is nested in, because a number whose rows are not independent has to say so before it is computed rather than after';
  }
  return null;
}

/** The design the draft describes, or null when it describes none. Only call it on a draft that passed. */
export function designFrom(draft: DesignDraft, sample: DesignSampleRef): EvaluationDesign | null {
  if (designRefusal(draft) !== null) return null;
  if (draft.unit === '' || draft.nesting === '') return null;
  const strata = strataOf(draft.strata);
  if ('refusal' in strata) return null;
  return {
    sample,
    pairing: draft.pairing,
    perArm: Number(draft.perArm.trim()),
    statistic: draft.statistic.trim(),
    strata: strata.strata,
    resolvesPoints: Number(draft.resolvesPoints.trim()),
    unit: draft.unit,
    nesting: draft.nesting,
  };
}

/** `paired, 20 an arm, Wilson 95, 1 stratum, resolving 5 points`. */
export function designDraftLine(draft: DesignDraft): string {
  const strata = strataOf(draft.strata);
  const count = 'strata' in strata ? strata.strata.length : 0;
  return `${draft.pairing}, ${draft.perArm.trim() === '' ? 'no episodes per arm' : `${draft.perArm.trim()} an arm`}, ${
    draft.statistic.trim() === '' ? 'no statistic' : draft.statistic.trim()
  }, ${count === 1 ? '1 stratum' : `${count} strata`}, resolving ${
    draft.resolvesPoints.trim() === '' ? 'nothing yet' : `${draft.resolvesPoints.trim()} points`
  }, ${draft.unit === '' ? 'no unit' : pluralOf(draft.unit)} nested in ${
    draft.nesting === '' ? 'nothing yet' : pluralOf(draft.nesting)
  }`;
}

/** The sample reference a dataset's own initial states are known by. */
export function sampleRefFor(root: string): DesignSampleRef {
  return { id: root, version: 'v1' };
}
