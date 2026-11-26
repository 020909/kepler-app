// @vitest-environment node
/**
 * The panel asks about a project, not about three paths: a person should not have to hand a
 * surface a URDF and a dataset root before it can say whether their vocabularies agree. So the
 * reader finds them, bounded, and says what it refused to walk.
 *
 * The fixture is a real project on disk (`fixtures/vocabulary`) with a model and a dataset that
 * genuinely disagree, so a discovery that finds nothing fails here rather than on screen.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverVocabulary, joinProjectVocabulary } from '../src/main/vocabulary/index.ts';

const PROJECT = path.resolve(import.meta.dirname, '../fixtures/vocabulary');

describe('discovering a project vocabulary', () => {
  it('finds the model, the dataset and that dataset’s modality file', async () => {
    const found = await discoverVocabulary(PROJECT);
    expect(found.model).toBe(path.join(PROJECT, 'robot/arm.urdf'));
    expect(found.dataset).toBe(path.join(PROJECT, 'data/pusht_vocab'));
    expect(found.modality).toBe(path.join(PROJECT, 'data/pusht_vocab/meta/modality.json'));
  });

  it('joins the discovered files and names the position that disagrees', async () => {
    const reading = await joinProjectVocabulary({ project: PROJECT });
    expect(reading.model?.joints).toHaveLength(7);
    expect(reading.dataset?.names).toHaveLength(6);
    expect(reading.agrees).toBe(false);
    const said = reading.sentences.join(' ');
    expect(said).toContain('one position disagrees between the model and the dataset: position 2 is `shoulder_pitch` in the dataset and `shoulder_lift` in the model');
    expect(said).toContain('aux_rail');
    const diverged = reading.rows.filter((row) => !row.agrees).map((row) => row.index);
    expect(diverged).toEqual([2]);
  });

  it('lets an explicit path win over what the walk would have chosen', async () => {
    const reading = await joinProjectVocabulary({
      project: PROJECT,
      model: path.join(PROJECT, 'robot/arm.urdf'),
      dataset: path.join(PROJECT, 'data/pusht_vocab'),
    });
    expect(reading.sources.map((source) => source.kind).sort()).toEqual(['dataset', 'modality', 'model']);
  });

  it('walks nothing it was told to skip, and says so', async () => {
    const found = await discoverVocabulary(path.resolve(import.meta.dirname, '..'), 1);
    expect(found.skipped).toContain(path.resolve(import.meta.dirname, '../node_modules'));
  });
});
