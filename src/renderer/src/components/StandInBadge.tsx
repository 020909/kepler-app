import type { JSX } from 'react';
import './standin.css';

/**
 * One badge for every surface that was exercised with a stand-in rather than on hardware (B8).
 *
 * The words are fixed so the claim cannot drift between stations, and the title says exactly what
 * was and was not run. No local, real run carries it: a badge that turns up everywhere would stop
 * meaning anything.
 */
export const STANDIN_TEXT = 'Stand-in tested · Unverified on hardware';
export const STANDIN_TITLE =
  'Kepler ran this surface against stand-ins (a simulator, a fixture, a mock target or a recording) and checked its behaviour there. It has not been run against a physical robot or a customer fleet.';

export function StandInBadge({ detail }: { readonly detail?: string }): JSX.Element {
  return (
    <span className="standin-badge" data-standin="unverified" title={detail === undefined ? STANDIN_TITLE : `${STANDIN_TITLE} ${detail}`}>
      {STANDIN_TEXT}
    </span>
  );
}
