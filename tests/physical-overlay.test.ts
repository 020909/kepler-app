// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { applyOverlayFix, previewOverlayFix, undoOverlayFix, type OverlayFix } from '../src/main/overlay/index.ts';

let root: string;
const source = 'robot.urdf';

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-overlay-'));
  await writeFile(path.join(root, source), '<robot name="arm"/>\n');
});

afterEach(async () => rm(root, { recursive: true, force: true }));

describe('non-destructive physical overlays', () => {
  it('previews the exact overlay path and bytes without writing the project', async () => {
    const fix: OverlayFix = { kind: 'joint-angle-unit', file: source, joint: 'shoulder', unit: 'deg' };
    const preview = await previewOverlayFix(root, fix);
    expect(preview.path).toBe('overrides.joints.shoulder.angle_unit');
    expect(preview.before).toBeNull();
    expect(parse(preview.after)).toMatchObject({ overrides: { joints: { shoulder: { angle_unit: 'deg' } } } });
    await expect(readFile(path.join(root, '.kepler/overlay.v1.yaml'), 'utf8')).rejects.toThrow();
  });

  it('records a degree convention without changing the source and undo restores the previous overlay', async () => {
    const original = await readFile(path.join(root, source), 'utf8');
    const fix: OverlayFix = { kind: 'joint-angle-unit', file: source, joint: 'shoulder', unit: 'deg' };
    const applied = await applyOverlayFix(root, fix);
    const document = parse(applied.text) as Record<string, unknown>;
    expect(document['schema_version']).toBe('1.0.0');
    expect(document['overrides']).toMatchObject({ joints: { shoulder: { angle_unit: 'deg' } } });
    expect(await readFile(path.join(root, source), 'utf8')).toBe(original);
    await undoOverlayFix(root, applied.undo);
    await expect(readFile(path.join(root, '.kepler/overlay.v1.yaml'), 'utf8')).rejects.toThrow();
  });

  it('records a mesh scale override and restores an existing overlay byte-for-byte', async () => {
    const existing = 'schema_version: "1.0.0"\ntarget_embodiment: robot.urdf\noverrides:\n  notes: keep\n';
    await mkdir(path.join(root, '.kepler'), { recursive: true });
    await writeFile(path.join(root, '.kepler/overlay.v1.yaml'), existing);
    const fix: OverlayFix = { kind: 'mesh-scale', file: source, link: 'base', mesh: 'base.stl', scale: [0.001, 0.001, 0.001] };
    const applied = await applyOverlayFix(root, fix);
    expect(parse(applied.text)).toMatchObject({ overrides: { notes: 'keep', links: { base: { meshes: { 'base.stl': { scale: [0.001, 0.001, 0.001] } } } } } });
    await undoOverlayFix(root, applied.undo);
    expect(await readFile(path.join(root, '.kepler/overlay.v1.yaml'), 'utf8')).toBe(existing);
  });

  it('refuses a symlinked overlay directory before reading outside the project', async () => {
    const outside = await mkdtemp(path.join(tmpdir(), 'kepler-overlay-outside-'));
    const outsideFile = path.join(outside, 'overlay.v1.yaml');
    await writeFile(outsideFile, 'not an overlay');
    await symlink(outside, path.join(root, '.kepler'), 'dir');
    await expect(applyOverlayFix(root, { kind: 'joint-angle-unit', file: source, joint: 'shoulder', unit: 'deg' }))
      .rejects.toThrow('overlay directory must be a real directory inside the project');
    expect(await readFile(outsideFile, 'utf8')).toBe('not an overlay');
    await rm(outside, { recursive: true, force: true });
  });

  it('refuses a symlinked overlay file instead of reading through it', async () => {
    const outside = await mkdtemp(path.join(tmpdir(), 'kepler-overlay-outside-'));
    const outsideFile = path.join(outside, 'overlay.v1.yaml');
    await writeFile(outsideFile, 'not an overlay');
    await mkdir(path.join(root, '.kepler'));
    await symlink(outsideFile, path.join(root, '.kepler/overlay.v1.yaml'));
    await expect(applyOverlayFix(root, { kind: 'joint-angle-unit', file: source, joint: 'shoulder', unit: 'deg' }))
      .rejects.toThrow('existing physical overlay must be a regular file inside the project');
    expect(await readFile(outsideFile, 'utf8')).toBe('not an overlay');
    await rm(outside, { recursive: true, force: true });
  });

  it('refuses traversal in any source-relative target path', async () => {
    await expect(applyOverlayFix(root, { kind: 'joint-angle-unit', file: '../outside.urdf', joint: 'shoulder', unit: 'deg' })).rejects.toThrow(/inside the project/);
  });
});
