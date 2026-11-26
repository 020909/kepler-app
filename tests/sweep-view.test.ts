import { describe, expect, it } from 'vitest';
import type { SweepDefinition, SweepRecord, SweepRun } from '../src/shared/sweep.ts';
import {
  EMPTY_SWEEP,
  askLine,
  baseLine,
  definitionFrom,
  editorFrom,
  knobLine,
  runLine,
  runRefusal,
  runValues,
  spendLine,
  spentLine,
  stopLine,
  sweepId,
  winnerLine,
  type SweepEditor,
} from '../src/shared/sweep-view.ts';

const AT = '2026-11-25T20:41:00.000Z';

function editor(patch: Partial<SweepEditor> = {}): SweepEditor {
  return {
    ...EMPTY_SWEEP,
    name: 'coverage by episodes',
    takes: '/Users/alymaknojiya/.capy/work/kepler-datasets/libero',
    episodes: '20',
    epochs: '10',
    slug: 'lerobot/act',
    gpu: true,
    episodeValues: '10, 20, 40',
    ...patch,
  };
}

function definition(patch: Partial<SweepEditor> = {}): SweepDefinition {
  const made = definitionFrom(editor(patch), AT);
  if ('refusal' in made) throw new Error(`fixture editor was refused: ${made.refusal}`);
  return made.definition;
}

function run(patch: Partial<SweepRun> = {}): SweepRun {
  return {
    attemptId: 'fit-act-a',
    values: { episodes: 10 },
    state: 'ended',
    metric: 0.421,
    reason: null,
    recordedAt: AT,
    gpu: true,
    probes: null,
    ...patch,
  };
}

describe('a sweep definition reads back as the form a person edits', () => {
  it('spells every field, so a saved sweep is editable rather than re-typed', () => {
    const saving = definition({
      metric: 'loss',
      epochValues: '3, 6',
      stop: 'until-worse-than-best',
      stopValue: '0.02',
      pruneAt: '2',
    });
    expect(editorFrom(saving)).toEqual({
      id: saving.id,
      name: 'coverage by episodes',
      takes: '/Users/alymaknojiya/.capy/work/kepler-datasets/libero',
      episodes: '20',
      epochs: '10',
      slug: 'lerobot/act',
      gpu: true,
      episodeValues: '10, 20, 40',
      epochValues: '3, 6',
      metric: 'loss',
      direction: 'lower',
      pruneAt: '2',
      stop: 'until-worse-than-best',
      stopValue: '0.02',
    });
  });

  it('keeps a saved id, so editing rewrites the row instead of minting a second sweep', () => {
    expect(definitionFrom(editor({ id: 'sweep-kept' }), AT)).toEqual({
      definition: expect.objectContaining({ id: 'sweep-kept' }),
    });
    expect(sweepId('Coverage by episodes', '2026-11-25T20:41:00.000Z')).toBe(
      'sweep-coverage-by-episodes-20261125t204100000z',
    );
    expect(sweepId('   ', '2026-11-25T20:41:00.000Z')).toBe('sweep-definition-20261125t204100000z');
  });
});

describe('a field that would ask nothing is refused in words that name it', () => {
  const refusals: [string, Partial<SweepEditor>, string][] = [
    ['a name', { name: '  ' }, 'a sweep needs a name, so that the runs it leaves behind can be found again'],
    [
      'a folder',
      { takes: '' },
      'a sweep needs the folder its base fit reads takes from, and this one names none: every run starts from that folder',
    ],
    [
      'the base episodes',
      { episodes: '20.5' },
      'the base episodes say "20.5", and a fit needs a whole number above zero',
    ],
    ['the base epochs', { epochs: '0' }, 'the base epochs say "0", and a fit needs a whole number above zero'],
    [
      'the kernel',
      { slug: 'act' },
      'the kernel has to be a slug like owner/name, because that is what decides where each run goes; this says "act"',
    ],
    ['the metric', { metric: ' ' }, 'a sweep needs the metric its runs report, and this one names none: without it there is nothing to compare'],
    [
      'a knob value',
      { episodeValues: '10, twenty' },
      'the episodes knob says "twenty", and a knob takes whole numbers above zero: a run at "twenty" would ask for something a fit cannot do',
    ],
    [
      'every knob',
      { episodeValues: '', epochValues: '' },
      'this sweep moves no knob, so every run would ask the same question: give episodes or epochs a value to try',
    ],
    [
      'the cap',
      { stop: 'max-runs', stopValue: '' },
      'the cap says "", and a sweep stops after a whole number of runs above zero: leave it empty to ask every question instead',
    ],
    [
      'the distance',
      { stop: 'until-worse-than-best', stopValue: '0' },
      'the distance says "0", and "until worse than the best" needs a distance above zero, because a distance of zero stops after every run',
    ],
  ];

  for (const [what, patch, sentence] of refusals) {
    it(`refuses ${what}`, () => {
      expect(definitionFrom(editor(patch), AT)).toEqual({ refusal: sentence });
    });
  }

  it('accepts a knob with no values on one axis, because the other one still moves', () => {
    const made = definition({ epochValues: '' });
    expect(made.knobs).toEqual([{ name: 'episodes', values: [10, 20, 40] }]);
  });

  it('drops a repeated value rather than asking the same question twice', () => {
    expect(definition({ episodeValues: '10, 10, 20' }).knobs).toEqual([{ name: 'episodes', values: [10, 20] }]);
  });
});

describe('the surface states the questions and the quota before anything runs', () => {
  it('counts the runs the knobs expand to and names them', () => {
    expect(askLine(definition())).toBe('3 runs: episodes 10 · episodes 20 · episodes 40');
    expect(askLine(definition({ epochValues: '3, 6' }))).toBe(
      '6 runs: episodes 10, epochs 3 · episodes 10, epochs 6 · episodes 20, epochs 3 · episodes 20, epochs 6 · and 2 more',
    );
  });

  it('states the GPU sessions a GPU base spends, because it spends them without asking again', () => {
    expect(spendLine(definition())).toBe(
      '3 runs, each a submit to lerobot/act: 3 GPU sessions of your quota, spent without being asked again',
    );
  });

  it('says plainly when nothing is spent, rather than leaving silence to mean it', () => {
    expect(spendLine(definition({ gpu: false }))).toBe('3 runs on the CPU, so no GPU sessions: the base fit asks for none');
  });

  it('counts a cap rather than the plans it would have asked', () => {
    const capped = definition({ stop: 'max-runs', stopValue: '2' });
    expect(askLine(capped)).toBe('2 of 3 runs: episodes 10 · episodes 20 · episodes 40');
    expect(stopLine(capped)).toBe('stops after 2 runs, and these knobs name 3, or earlier if the paired boundary crosses');
    expect(spendLine(capped)).toBe(
      '2 runs, each a submit to lerobot/act: 2 GPU sessions of your quota, spent without being asked again; the boundary may stop it earlier and spend less',
    );
  });

  it('states a distance rule as the reason it stops', () => {
    expect(stopLine(definition({ stop: 'until-worse-than-best', stopValue: '0.02' }))).toBe(
      'stops when a run comes in 0.02 below the best, or when the paired boundary crosses',
    );
    expect(stopLine(definition())).toBe('asks every question the knobs name, 3 of them');
  });

  it('names the base fit and the knobs it moves', () => {
    expect(baseLine(definition())).toBe(
      'the base fit: 20 episodes over 10 epochs from kepler-datasets/libero to lerobot/act, on a GPU, which spends quota',
    );
    expect(knobLine(definition())).toBe('moving episodes over 10, 20, 40');
  });

  it('refuses to spend on knobs that expand past the cap, naming the count', () => {
    const wide = definition({ episodeValues: Array.from({ length: 30 }, (_, index) => `${index + 1}`).join(', ') });
    expect(spendLine(wide)).toBe(
      'nothing will be spent: these knobs expand to 30 runs and a sweep asks at most 24: narrow the values rather than spending somebody\'s quota on a number nobody read',
    );
    expect(runRefusal(wide)).toBe(
      'these knobs expand to 30 runs and a sweep asks at most 24: narrow the values rather than spending somebody\'s quota on a number nobody read',
    );
  });

  it('refuses to compare runs of a metric with no direction', () => {
    const directionless: SweepDefinition = { ...definition(), metric: { name: 'coverage', direction: 'none' } };
    expect(runRefusal(directionless)).toBe(
      'the metric coverage has no direction, so no run of this sweep can be called better than another: say whether coverage is better higher or lower',
    );
    expect(winnerLine(directionless, [run()])).toBe(
      'no winner: coverage has no direction, so no run can be better than another',
    );
  });
});

describe('each run carries its own value, or its own sentence', () => {
  it('states the value it measured at the knob values it was given', () => {
    const sweep = definition();
    expect(runValues(run())).toBe('episodes 10');
    expect(runLine(sweep, run())).toBe('coverage 0.4210');
  });

  it('says a missing value in words, and never draws a zero', () => {
    const sweep = definition();
    const failed = run({
      state: 'failed',
      metric: null,
      reason: 'the checkpoint never appeared: the job exited 1 after six minutes',
    });
    expect(runLine(sweep, failed)).toBe(
      'coverage was not measured: the checkpoint never appeared: the job exited 1 after six minutes',
    );
    expect(runLine(sweep, run({ metric: null, reason: null }))).toBe('coverage was not measured: no reason recorded');
  });

  it('promotes the record\u2019s own winner, under the metric\u2019s direction', () => {
    const sweep = definition();
    const runs = [run({ metric: 0.421 }), run({ attemptId: 'fit-act-b', values: { episodes: 20 }, metric: 0.577 })];
    expect(winnerLine(sweep, runs)).toBe('the best of these runs is episodes 20 at 0.5770');
    const lower: SweepDefinition = { ...definition(), metric: { name: 'loss', direction: 'lower' } };
    expect(winnerLine(lower, runs)).toBe('the best of these runs is episodes 10 at 0.4210');
  });

  it('says there is no winner when no run measured anything', () => {
    const sweep = definition();
    expect(winnerLine(sweep, [run({ metric: null, reason: 'no checkpoint' })])).toBe(
      'no winner: none of the 1 run measured coverage',
    );
    expect(winnerLine(sweep, [])).toBeNull();
  });

  it('counts the GPU sessions the record has already spent', () => {
    const record: SweepRecord = {
      definition: definition(),
      runs: [run(), run({ attemptId: 'fit-act-b', gpu: false, metric: 0.5 })],
      stoppedEarly: null,
    };
    expect(spentLine(record)).toBe('1 GPU session spent so far');
    expect(spentLine({ ...record, runs: [run({ gpu: false })] })).toBe(
      'no GPU session has been spent: every run went to the CPU',
    );
    expect(spentLine({ ...record, runs: [] })).toBe('nothing has run yet, so nothing has been spent');
  });
});
