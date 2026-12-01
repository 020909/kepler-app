// @vitest-environment node
/**
 * A vocabulary that is not the desk, to prove the resolver reads nouns rather than a branch.
 *
 * The made-up shelf and bottle have their own builders, their own assumptions and their own
 * alias. Nothing in the desk's table, drawer, cup, cube or tray appears in the plan or in the
 * refusal, and the default vocabulary still resolves the desk unchanged.
 */
import { describe, expect, it } from 'vitest';
import { planFromSentence, type SceneBuildContext, type SceneObject, type SceneVocabulary } from '../src/shared/scene.ts';
import { parseSentence } from '../src/main/experiment/parse.ts';

const shelfObject = (): SceneObject => ({
  id: 'shelf',
  label: 'shelf',
  prim: 'box',
  size: [0.4, 0.2, 0.02],
  at: [0, 0, 0.5],
  static: true,
  rgba: [0.45, 0.36, 0.28, 1],
});

const bottleObject = (context: SceneBuildContext): SceneObject => ({
  id: 'bottle',
  label: 'bottle',
  prim: 'cup',
  radius: context.radiusM,
  height: context.heightM,
  wall: 0.003,
  at: [0.2, 0, 0.56 + context.heightM / 2],
  massKg: 0.2,
  rgba: [0.08, 0.2, 0.75, 1],
});

const SHELF_AND_BOTTLE: SceneVocabulary = {
  id: 'shelf-bottle-v1',
  robotRef: 'so101',
  nouns: [
    {
      id: 'shelf',
      words: ['shelf'],
      label: 'shelf',
      radiusM: null,
      heightM: null,
      colorable: false,
      builder: 'shelf',
      pickable: false,
      container: false,
      support: true,
      needsSupport: false,
      assumptions: [
        { object: 'shelf', field: 'at[2]', what: 'shelf height', because: 'a shelf 0.5 m high is the test vocabulary\'s own assumption' },
      ],
    },
    {
      id: 'bottle',
      words: ['bottle'],
      label: 'bottle',
      radiusM: 0.03,
      heightM: 0.12,
      colorable: false,
      builder: 'bottle',
      pickable: true,
      container: false,
      support: false,
      needsSupport: true,
      assumptions: [
        { object: 'bottle', field: 'radius', what: 'bottle radius', because: 'the made-up vocabulary declares 30 mm' },
        { object: 'bottle', field: 'height', what: 'bottle height', because: 'the made-up vocabulary declares 120 mm' },
        { object: 'bottle', field: 'massKg', what: 'bottle mass', because: 'the made-up vocabulary declares 200 g' },
      ],
    },
  ],
  aliases: [{ pattern: /\bflask\b/gi, noun: 'bottle', said: 'flask' }],
  sizeWords: [],
  builders: { shelf: shelfObject, bottle: bottleObject },
  robotAssumptions: [],
  tableHeightM: 0.5,
  tableThicknessM: 0.02,
  robotBase: [0, 0, 0.5],
  jawOpeningM: 0.05,
  wallM: 0.003,
};

describe('a vocabulary that is not the desk', () => {
  it('builds a shelf and a bottle with none of the desk in the plan', () => {
    const reading = planFromSentence('pick up the bottle', SHELF_AND_BOTTLE);
    expect(reading.refusal).toBeNull();
    expect(reading.plan?.objects.map((object) => object.id)).toEqual(['shelf', 'bottle']);
    expect(reading.found).toEqual(['shelf (under what is being picked up)', 'bottle']);
    expect(reading.plan?.objects.some((object) => object.id === 'table' || object.id === 'cup')).toBe(false);
    expect(reading.plan?.task?.success).toEqual({ kind: 'at', object: 'bottle', toleranceM: 0.03, andGripperOpen: false });
  });

  it('lists the made-up nouns in a refusal instead of the desk', () => {
    const parsed = parseSentence('pick up the elephant', SHELF_AND_BOTTLE);
    expect(parsed.ok).toBe(false);
    expect(parsed.sentence).toContain('a shelf and a bottle');
    expect(parsed.sentence).not.toContain('table');
    expect(parsed.sentence).not.toContain('cup');
  });

  it('reads the vocabulary\'s own alias and shows the reading', () => {
    const parsed = parseSentence('pick up the flask', SHELF_AND_BOTTLE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.sentence);
    expect(parsed.plan.objects.map((object) => object.id)).toEqual(['shelf', 'bottle']);
    expect(parsed.spec.readings.some((reading) => reading.includes('flask') && reading.includes('bottle'))).toBe(true);
  });

  it('still resolves the desk when no vocabulary is passed', () => {
    const reading = planFromSentence('a table, a drawer and a red cup');
    expect(reading.plan?.objects.map((object) => object.id)).toEqual(['table', 'drawer', 'cup']);
    expect(reading.found).toEqual(['table', 'drawer', 'red cup']);
  });
});
