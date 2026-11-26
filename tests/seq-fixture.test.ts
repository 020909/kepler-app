// @vitest-environment node
/**
 * The fixture's boundary is arithmetic, not decoration.
 *
 * A capture is a picture, and a picture is where an invented number would survive longest: the
 * frames in `renders/KEPL-82/` show a "stopped at 30 of 90 · boundary crossed", and if that number
 * were typed onto the fixture then the render would be proving nothing about the product. So the
 * fixture's typed inputs are the paired counts each run contributed — the thing a run reports — and
 * this test asks the sidecar for the boundary those counts produce, then fails when the fixture's
 * stored reading disagrees with it.
 *
 * The budget is the definition's own (`pairBudget`), so the denominator in "of 90" comes from the
 * knobs rather than from the fixture.
 */
import { describe, expect, it } from 'vitest';
import { sequence } from '../src/main/stats/index.ts';
import { pairBudget, type SweepRecord } from '../src/shared/sweep.ts';
import { FIXTURE_RECORD, FIXTURE_STOPPED_RECORD } from '../src/renderer/src/components/sweep-fixtures.ts';

const records: readonly SweepRecord[] = [FIXTURE_RECORD, FIXTURE_STOPPED_RECORD];

describe('the sweep fixtures', () => {
  for (const record of records) {
    it(`draws ${record.definition.name} from a boundary the sidecar computes for the same pairs`, async () => {
      const pairs = record.runs.reduce(
        (total, run) => ({
          wins: total.wins + (run.paired?.wins ?? 0),
          losses: total.losses + (run.paired?.losses ?? 0),
          ties: total.ties + (run.paired?.ties ?? 0),
        }),
        { wins: 0, losses: 0, ties: 0 },
      );
      const computed = await sequence({
        wins: pairs.wins,
        losses: pairs.losses,
        ties: pairs.ties,
        budget: pairBudget(record.definition),
      });
      expect(record.sequence).toEqual(computed);
    });

    it(`counts no more pairs for ${record.definition.name} than its plans run episodes`, () => {
      for (const run of record.runs) {
        if (run.paired === null) continue;
        const episodes = run.values['episodes'] ?? record.definition.base.episodes;
        expect(run.paired.wins + run.paired.losses + run.paired.ties).toBeLessThanOrEqual(episodes);
      }
    });
  }

  it('shows one sweep still deciding and one the boundary stopped, so the frames prove both', () => {
    expect(FIXTURE_RECORD.sequence?.decided).toBe(false);
    expect(FIXTURE_STOPPED_RECORD.sequence?.decided).toBe(true);
    expect(FIXTURE_STOPPED_RECORD.stoppedEarly).toContain('the betting confidence sequence crossed at 30 of 90 pairs');
  });
});
