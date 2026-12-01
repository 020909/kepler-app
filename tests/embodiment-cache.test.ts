// @vitest-environment node
/**
 * The parsed-embodiment cache, keyed by bytes.
 *
 * The two failure modes worth a test are a stale hit and a corrupt entry. The first is excluded by
 * the key: editing the file is a new hash, so the test proves the key moves. The second is a miss
 * that re-parses, so a half-written JSON file cannot take the window down.
 */
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EmbodimentCache, loadMjcfCached, sourceHash } from '../src/main/embodiment/cache.ts';

const MODEL = '<mujoco model="cache-test"><worldbody><body name="base"><geom type="box" size="0.1 0.1 0.1"/><joint name="j" type="hinge" range="-1 1"/></body></worldbody></mujoco>';

function fixture(): { root: string; cacheDir: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'kepler-cache-'));
  writeFileSync(path.join(root, 'robot.xml'), MODEL);
  return { root, cacheDir: path.join(root, '.cache') };
}

describe('the embodiment cache', () => {
  it('writes and reads by the hash of the bytes, not the path', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-cache-'));
    const cache = new EmbodimentCache(root);
    const hash = sourceHash(MODEL);
    const parsed = loadMjcfCached({ root: fixture().root, relative: 'robot.xml', cacheDir: root });
    expect(parsed).not.toBeNull();
    expect(cache.read(hash)?.name).toBe('cache-test');
    expect(sourceHash(`${MODEL} `)).not.toBe(hash);
  });

  it('re-parses a corrupt entry instead of returning it', () => {
    const { root, cacheDir } = fixture();
    const first = loadMjcfCached({ root, relative: 'robot.xml', cacheDir });
    const hash = sourceHash(MODEL);
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(path.join(cacheDir, `embodiment-${hash}.json`), '{ not json');
    const second = loadMjcfCached({ root, relative: 'robot.xml', cacheDir });
    expect(first?.name).toBe(second?.name);
  });

  it('returns null for a path outside the root', () => {
    const { root, cacheDir } = fixture();
    expect(loadMjcfCached({ root, relative: '../robot.xml', cacheDir })).toBeNull();
    rmSync(root, { recursive: true, force: true });
  });
});
