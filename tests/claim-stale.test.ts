// @vitest-environment node
/**
 * One friction value, edited after the fact, and the sealed result that stops being about this robot.
 *
 * The overlay is the file that changes a body without touching the model. So the test writes a real
 * `.kepler/overlay.v1.yaml`, pins the embodiment, and edits exactly one friction value in it — the
 * smallest physical change this build can make — and requires the pinned result to be refused as
 * `STALE_EMBODIMENT` rather than compared against a number measured on a different machine.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { OVERLAY_FILE, checkEmbodiment, embodimentAbsence, pinEmbodiment } from '../src/main/evaluation/stale.ts';

const overlay = (friction: number) => ({
  schema_version: '1.0.0',
  target_embodiment: 'models/panda.xml',
  overrides: {
    joints: {
      panda_joint1: { friction: friction, damping: 0.1 },
      panda_joint2: { friction: 0.02 },
    },
  },
});

let project: string;

beforeEach(async () => {
  project = await mkdtemp(path.join(tmpdir(), 'kepler-embodiment-'));
  await mkdir(path.join(project, '.kepler'), { recursive: true });
});

afterEach(async () => {
  await rm(project, { recursive: true, force: true });
});

async function write(document: unknown): Promise<void> {
  await writeFile(path.join(project, OVERLAY_FILE), stringify(document));
}

describe('a pinned embodiment', () => {
  it('stays current while the overlay is unchanged', async () => {
    await write(overlay(0.04));
    const pin = await pinEmbodiment(project, 'panda');
    expect(pin.id).toBe('panda');
    expect(pin.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(await checkEmbodiment(pin, project)).toEqual([]);
  });

  it('flips to STALE_EMBODIMENT when one friction value is edited', async () => {
    await write(overlay(0.04));
    const pin = await pinEmbodiment(project, 'panda');
    await write(overlay(0.08));

    const refusals = await checkEmbodiment(pin, project);
    expect(refusals.map((refusal) => refusal.code)).toEqual(['STALE_EMBODIMENT']);
    expect(refusals[0]?.sentence).toContain('panda');
    expect(refusals[0]?.sentence).toContain(pin.digest);
  });

  it('treats an overlay that appears where there was none as a change to the body', async () => {
    const pin = await pinEmbodiment(project, 'panda');
    await write(overlay(0.04));
    expect((await checkEmbodiment(pin, project)).map((refusal) => refusal.code)).toEqual(['STALE_EMBODIMENT']);
  });

  it('says a result that pinned no embodiment cannot go stale, instead of passing quietly', async () => {
    expect(await checkEmbodiment(null, project)).toEqual([]);
    expect(embodimentAbsence(null)).toContain('cannot make it stale');
    expect(embodimentAbsence({ id: 'panda', digest: 'blake3-x' })).toBeNull();
  });
});
