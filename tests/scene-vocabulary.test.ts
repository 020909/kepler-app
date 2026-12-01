// @vitest-environment node
/**
 * The desk vocabulary, and the two functions that now read it.
 *
 * A7's point is that the words belong to `desk-v1`, not to a branch in the resolver: the noun list,
 * the box/bin/basket aliases, the two cup size words and the builders are one object. The tests
 * below check the object itself and that the resolver and parser still produce the same desk.
 */
import { describe, expect, it } from 'vitest';
import { planFromSentence } from '../src/shared/scene.ts';
import { DESK_V1 } from '../src/shared/embodiment/desk-v1.ts';
import { parseSentence } from '../src/main/experiment/parse.ts';

const CONTEXT = { text: '', colour: [0.55, 0.55, 0.58, 1] as const, radiusM: 0, heightM: 0 };

describe('desk-v1', () => {
  it('names the five nouns, the aliases and the size words', () => {
    expect(DESK_V1.id).toBe('desk-v1');
    expect(DESK_V1.robotRef).toBe('so101');
    expect(DESK_V1.nouns.map((noun) => noun.id)).toEqual(['table', 'drawer', 'cup', 'cube', 'tray']);
    expect(DESK_V1.nouns.find((noun) => noun.id === 'cube')?.words).toEqual(['cube', 'block']);
    expect(DESK_V1.aliases.map((alias) => alias.said)).toEqual(['box', 'bin', 'basket']);
    expect(DESK_V1.sizeWords.map((word) => word.radiusM)).toEqual([0.04, 0.018]);
  });

  it('builds the table, drawer, cup, cube and tray', () => {
    expect(DESK_V1.builders.table(CONTEXT).id).toBe('table');
    expect(DESK_V1.builders.drawer(CONTEXT).joint?.type).toBe('slide');
    expect(DESK_V1.builders.cube(CONTEXT).prim).toBe('box');
    expect(DESK_V1.builders.tray(CONTEXT).prim).toBe('tray');
    const cup = DESK_V1.builders.cup({ ...CONTEXT, radiusM: 0.022, heightM: 0.06 });
    expect(cup.radius).toBe(0.022);
    expect(cup.height).toBe(0.06);
    expect(cup.prim).toBe('cup');
    expect(DESK_V1.robotBase).toEqual([0, -0.2, 0.77]);
    expect(DESK_V1.jawOpeningM).toBe(0.05);
  });

  it('is the vocabulary the resolver still uses for the desk', () => {
    const reading = planFromSentence('a table, a drawer and a red cup');
    expect(reading.plan?.objects.map((object) => object.id)).toEqual(['table', 'drawer', 'cup']);
    expect(reading.plan?.robot.ref).toBe(DESK_V1.robotRef);
  });

  it('keeps the parser\'s alias and size readings reading the same words', () => {
    const boxed = parseSentence('pick up the red cup and put it in the box');
    expect(boxed.ok).toBe(true);
    if (boxed.ok) {
      expect(boxed.plan.objects.some((object) => object.id === 'tray')).toBe(true);
      expect(boxed.spec.readings.some((reading) => reading.includes('box') && reading.includes('tray'))).toBe(true);
    }
    const wide = parseSentence('pick up the wide cup');
    expect(wide.ok).toBe(true);
    if (wide.ok) expect(wide.plan.objects.find((object) => object.id === 'cup')?.radius).toBe(0.04);
  });
});
