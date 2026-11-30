import { describe, expect, it } from 'vitest';
import {
  EMPTY_COMPOSE,
  composeLine,
  composeRefusal,
  composeRequest,
  effectPointsOf,
  parseCli,
  type ComposeDraft,
} from '../src/renderer/src/stations/code/compose.ts';
import {
  EMPTY_DESIGN,
  designDraftLine,
  designFrom,
  designRefusal,
  sampleRefFor,
  strataOf,
  type DesignDraft,
} from '../src/renderer/src/stations/compare/design-draft.ts';

function draft(patch: Partial<ComposeDraft> = {}): ComposeDraft {
  return { ...EMPTY_COMPOSE, file: 'config/real_pusht_image.yaml', after: 'name: real_image\n', effectPoints: '6', ...patch };
}

function design(patch: Partial<DesignDraft> = {}): DesignDraft {
  return { ...EMPTY_DESIGN, perArm: '20', resolvesPoints: '5', unit: 'episode', nesting: 'training-seed', ...patch };
}

describe('a change is composed from a file, a text and an author', () => {
  it('names the field that would compose nothing', () => {
    expect(composeRefusal(draft({ file: '  ' }))).toBe(
      'a change needs the file it lands in: the four bands are computed from that file and the text it would leave',
    );
    expect(composeRefusal(draft({ after: '' }))).toBe(
      'no text was given for "config/real_pusht_image.yaml", and the bands are computed from the file as the edit would leave it: load the file, then edit it here',
    );
    expect(composeRefusal(draft({ author: 'model', reference: '' }))).toBe(
      'a change a model proposed has to say where it read it, or nobody can check the proposal against the log line it came from: give the file and line',
    );
    expect(composeRefusal(draft({ effectPoints: '0' }))).toBe(
      'the effect says "0", and an effect has to be a number of points above zero: a bill for an effect nobody could see is a bill for nothing',
    );
    expect(composeRefusal(draft())).toBeNull();
  });

  it('turns a command line into the words the launcher would receive', () => {
    expect(parseCli('--batch_size 32 --name \'two words\'')).toEqual(['--batch_size', '32', '--name', 'two words']);
    expect(parseCli('')).toEqual([]);
    expect(parseCli('--flag="a b"')).toEqual(['--flag=a b']);
  });

  it('sends the resolver the file, the text and who wrote it, with no cli key when there are no overrides', () => {
    expect(composeRequest(draft({ cli: '' }))).toEqual({
      file: 'config/real_pusht_image.yaml',
      after: 'name: real_image\n',
      author: { kind: 'human' },
    });
    expect(composeRequest(draft({ author: 'model', reference: 'log/x.log:41' }))).toEqual({
      file: 'config/real_pusht_image.yaml',
      after: 'name: real_image\n',
      author: { kind: 'model', reference: 'log/x.log:41' },
    });
  });

  it('says what it handed the resolver, and what effect it is looking for', () => {
    expect(composeLine(draft())).toBe('your edit of config/real_pusht_image.yaml · no command-line overrides');
    expect(effectPointsOf(draft())).toBe(6);
    expect(effectPointsOf(draft({ effectPoints: '' }))).toBeNull();
  });
});

describe('a design is eight fields, and a field is refused by name', () => {
  it('refuses what is not a design', () => {
    expect(designRefusal(design({ perArm: '0' }))).toBe(
      'episodes per arm says "0", and a design needs a whole number above zero: the interval depends on it',
    );
    expect(designRefusal(design({ resolvesPoints: '' }))).toBe(
      'the smallest difference says "", and a design has to state what it could resolve in points: a run that could not have seen the effect is not evidence either way',
    );
    expect(designRefusal(design({ statistic: ' ' }))).toBe(
      'a design names the statistic it will be read with, because a number without one cannot be checked by a reader',
    );
    expect(designRefusal(design({ strata: 'task four' }))).toBe(
      'the stratum "task four" is not a name and a whole number of levels, and a stratum nobody can count is not a design',
    );
    expect(designRefusal(design({ strata: '' }))).toBe(
      'a design names at least one stratum, because a number scored over one group of episodes has one',
    );
    expect(designRefusal(design({ unit: '' }))).toBe(
      'a design says what one independent observation is, because 200 episodes from one scene counted as 200 independent trials is how an interval comes out too narrow',
    );
    expect(designRefusal(design({ nesting: '' }))).toBe(
      'a design says what its unit is nested in, because a number whose rows are not independent has to say so before it is computed rather than after',
    );
    expect(designRefusal(design())).toBeNull();
  });

  it('builds the design the record freezes', () => {
    const sample = sampleRefFor('/lab/kepler-lab');
    expect(designFrom(design({ strata: 'task 4\nrig 2' }), sample)).toEqual({
      sample: { id: '/lab/kepler-lab', version: 'v1' },
      pairing: 'paired',
      perArm: 20,
      statistic: 'Wilson 95',
      strata: [
        { name: 'task', levels: 4 },
        { name: 'rig', levels: 2 },
      ],
      resolvesPoints: 5,
      unit: 'episode',
      nesting: 'training-seed',
    });
    expect(designFrom(design({ perArm: '' }), sample)).toBeNull();
    expect(designFrom(design({ unit: '' }), sample)).toBeNull();
  });

  it('states itself in one line a person checks', () => {
    expect(strataOf('task 4\nrig 2')).toEqual({ strata: [{ name: 'task', levels: 4 }, { name: 'rig', levels: 2 }] });
    expect(designDraftLine(design({ strata: 'task 4\nrig 2' }))).toBe(
      'paired, 20 an arm, Wilson 95, 2 strata, resolving 5 points, episodes nested in training seeds',
    );
  });
});
