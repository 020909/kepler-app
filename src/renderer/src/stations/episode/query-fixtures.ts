import type { Condition, CorpusRow } from '../../../../shared/discriminate';

/**
 * A corpus and a condition, in the shape the run sheet will produce.
 *
 * The counts are the ones the specification uses to describe this surface: 23 episodes
 * where the gripper closes before contact and 18 of them failed, 27 where it does not and
 * 4 failed, and 6 episodes whose gripper timing nobody measured. The arithmetic that
 * turns those into an interval and a refusal is the shared one, computed here rather
 * than written down.
 */
export const DEMO_CONDITION: Condition = {
  variable: 'gripper_closes_before_contact',
  phrase: 'gripper closes before contact',
};

function rows(): readonly CorpusRow[] {
  const built: CorpusRow[] = [];
  let episode = 0;
  // 18 failures and 5 successes where the condition holds.
  for (let at = 0; at < 23; at += 1) {
    built.push({ episode: episode++, matched: true, failed: at < 18 });
  }
  // 4 failures and 23 successes where it does not.
  for (let at = 0; at < 27; at += 1) {
    built.push({ episode: episode++, matched: false, failed: at < 4 });
  }
  // 6 episodes nobody measured the gripper timing on.
  for (let at = 0; at < 6; at += 1) {
    built.push({ episode: episode++, matched: null, failed: at % 2 === 0 });
  }
  return built;
}

export const DEMO_CORPUS: readonly CorpusRow[] = rows();

/** A corpus that cannot settle anything: 23 episodes inside the condition, 3 outside. */
export const SHORT_CORPUS: readonly CorpusRow[] = [
  ...Array.from({ length: 23 }, (_, at) => ({ episode: at, matched: true, failed: at < 18 })),
  ...Array.from({ length: 3 }, (_, at) => ({ episode: 23 + at, matched: false, failed: at < 1 })),
];

/** A corpus big enough to settle the same question: 200 episodes each side. */
export const ENOUGH_CORPUS: readonly CorpusRow[] = [
  ...Array.from({ length: 200 }, (_, at) => ({ episode: at, matched: true, failed: at < 160 })),
  ...Array.from({ length: 200 }, (_, at) => ({ episode: 200 + at, matched: false, failed: at < 30 })),
];

export function corpusFromHash(hash: string): readonly CorpusRow[] | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('query');
  if (name === 'demo') return DEMO_CORPUS;
  if (name === 'short') return SHORT_CORPUS;
  if (name === 'enough') return ENOUGH_CORPUS;
  return null;
}
