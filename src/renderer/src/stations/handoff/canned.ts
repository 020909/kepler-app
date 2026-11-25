import { DEMO_AUDIT } from '@renderer/stations/audit/canned';
import { worstEpisodes, type HandoffInput } from './handoff';

/**
 * The card the demo renders, built from the same recorded audit the audit beat
 * shows so the worst episodes on the card are the ones a reader just watched.
 */
export const DEMO_HANDOFF: HandoffInput = {
  referenceRoot: '/lab/kepler-fossils/lab',
  intervals: [
    { label: 'the first 50', rate: 74, low: 60.4, high: 84.1, n: 50, seeds: '1000-1049' },
    { label: 'all 500', rate: 65.4, low: 61.1, high: 69.4, n: 500, seeds: '1000-1499' },
  ],
  episodes: worstEpisodes(DEMO_AUDIT, 3),
  note: '',
};
