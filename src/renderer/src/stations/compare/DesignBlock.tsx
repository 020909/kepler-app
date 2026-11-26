import type { JSX } from 'react';
import { DESIGN_UNKNOWN, designLine, membershipLine, type EvaluationDesign, type Membership } from './design';

export interface DesignBlockProps {
  readonly design: EvaluationDesign | null;
  /**
   * How many states the number was scored over, which is what `paired on` refers to.
   *
   * Null when the surface holds the design but not the sample it was written over — a design
   * written in this window before anybody read the episodes. The line then says what the design
   * itself states, rather than printing a count of zero the record never claimed.
   */
  readonly sampleCount: number | null;
  readonly membership: Membership | null;
  /** Why the membership line is not there, when the join could not be made. */
  readonly membershipNote?: string | null;
  /** Why there is no design, when there is none. Defaults to the imported-number sentence. */
  readonly absentNote?: string | undefined;
}

/**
 * The design of the number, ruled under it.
 *
 * Six fields in one line, because a person checking a number does not want a form: they
 * want to see, at a glance, whether the thing they are reading had a design at all. The
 * line is the block and the block is 12 pixels of rule away from the number it belongs
 * to, so it reads as part of the number rather than as commentary on it.
 *
 * A number imported from outside Kepler renders with a dashed rule and `design unknown`,
 * permanently. That is the feature, not a missing state: a number of unknown provenance
 * must never be able to look like one of ours, however green its interval looks.
 */
const IMPORTED =
  'this number came from outside Kepler. Nothing here records how it was designed, so it cannot be read beside one that was';

export function DesignBlock({
  design,
  sampleCount,
  membership,
  membershipNote = null,
  absentNote,
}: DesignBlockProps): JSX.Element {
  return (
    <div className="design" data-design={design === null ? 'unknown' : 'known'}>
      {design === null ? (
        <>
          <p className="design-line mono">{DESIGN_UNKNOWN}</p>
          <p className="design-note">{absentNote ?? IMPORTED}</p>
        </>
      ) : (
        <p className="design-line mono">{designLine(design, sampleCount ?? design.perArm)}</p>
      )}

      {membership === null ? (
        membershipNote === null ? null : (
          <p className="design-membership mono" data-membership="unjoined">
            {membershipNote}
          </p>
        )
      ) : (
        <p className="design-membership mono" data-membership="joined">
          {membershipLine(membership)}
        </p>
      )}
    </div>
  );
}
