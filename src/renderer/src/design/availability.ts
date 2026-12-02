import { STATIONS, type StationId } from '@renderer/design/shell';
import { findPrefixPair } from '@renderer/stations/brief/brief';
import type { KeplerState } from '@renderer/state/store';
import type { Iteration } from '../../../shared/iteration.ts';

/**
 * Whether a station is live, and the sentence that answers the dimming.
 *
 * A dimmed glyph raises a question the rail has to answer, or it is just an unavailable button.
 * The question is always the same — "what would make this live, and what do I do right now" — so
 * the answer is computed from the state the station actually reads, in one place, and used by both
 * the rail and the keyboard. A key that refuses with the same sentence its glyph raises is how a
 * person learns the product has one rule rather than six.
 *
 * A station that is live has no sentence: a tooltip on something that works is noise.
 */
export interface Availability {
  readonly live: boolean;
  /** The sentence a dimmed station raises on hover or focus, and the sentence its key prints. */
  readonly reason: string | null;
}

export interface AvailabilityState {
  readonly folder: string | null;
  readonly dataset: string | null;
  readonly evaluations: number;
  readonly pairs: boolean;
  readonly iteration: Iteration | null;
  readonly verdicts: number;
}

/** The inputs the predicates read: three slices of the store, so the rules stay a pure function. */
export interface AvailabilityInputs {
  readonly fossils: KeplerState['fossils'];
  readonly dataset: KeplerState['dataset'];
  readonly verdicts: readonly unknown[];
}

/** The state the predicates read, taken once from the store so the rules are a pure function. */
export function availabilityStateOf(state: AvailabilityInputs, iteration: Iteration | null): AvailabilityState {
  const fossils = state.fossils;
  return {
    folder:
      fossils.status === 'ready' ? fossils.root : state.dataset.status === 'ready' ? state.dataset.index.root : null,
    dataset: state.dataset.status === 'ready' ? state.dataset.index.root : null,
    evaluations: fossils.status === 'ready' ? fossils.index.evaluations.length : 0,
    pairs: fossils.status === 'ready' && findPrefixPair(fossils.index.evaluations) !== null,
    iteration,
    verdicts: state.verdicts.length,
  };
}

const OPEN = 'press \u2318O to open a folder';

export function availabilityOf(station: StationId, state: AvailabilityState): Availability {
  const live = (live: boolean, reason: string): Availability => ({ live, reason: live ? null : reason });

  switch (station) {
    case 'project':
      return { live: true, reason: null };
    case 'code':
      return live(state.folder !== null, `no folder is open, so there is no policy to read \u00b7 ${OPEN}`);
    case 'record':
      // Live, because it is: the board renders and its `connect rig` button works against the
      // simulator, and `Cmd 2` opens it. The rail used to grey it out as waiting for step 18's
      // robot agent, which greyed out a station that functions — a rail that lies about what is
      // reachable is the first thing a person learns not to trust. What a station needs once it is
      // open belongs in the station: the board says whether a rig is attached, and a connect that
      // cannot find an interpreter refuses in its own words.
      return live(true, '');
    case 'train':
      return live(state.folder !== null, `no folder is open, so there are no attempts to fit \u00b7 ${OPEN}`);
    case 'data':
      // The station draws an empty dataset honestly, so it opens without one; what it cannot do is
      // show a dataset that was never imported, and it says so in its own words.
      return live(true, '');
    case 'visualise':
      return live(state.dataset !== null, `no dataset is open, so there is no episode to show \u00b7 ${OPEN} and choose one`);
    case 'replay':
      return live(
        state.pairs,
        state.evaluations === 0
          ? `no evaluation is in this folder, so there is nothing to replay \u00b7 ${OPEN} on a run's outputs`
          : 'no two evaluations here are one seed range and its prefix, so there is no pair to put on one axis',
      );
    case 'evaluate': {
      const name = state.iteration === null ? 'the selected iteration' : state.iteration.id;
      return live(
        state.evaluations > 0,
        `no evaluation of ${name} yet \u00b7 run one, or press E to build a set from the last fit`,
      );
    }
    case 'loop':
      // Live on a machine with nothing open: the loop's only input is a sentence and it writes to
      // the profile's own experiment folder, which is why the refusal that names the jaw and the
      // cup is the first thing a person can meet rather than the last thing they can reach.
      return live(true, '');
  }
}

/** Every station's availability, in the rail's order. */
export function availabilityOfAll(state: AvailabilityState): readonly { station: StationId; availability: Availability }[] {
  return STATIONS.map((station) => ({ station: station.id, availability: availabilityOf(station.id, state) }));
}