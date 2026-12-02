import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import type { OverlayApplyResult, OverlayDiff, OverlayFix, OverlaySnapshot } from '../../shared/overlay.ts';
export type { OverlayApplyResult, OverlayDiff, OverlayFix, OverlaySnapshot } from '../../shared/overlay.ts';

type OverlayDocument = {
  schema_version: '1.0.0';
  target_embodiment: string;
  overrides: Record<string, unknown>;
};

function safeSegment(value: string, label: string): void {
  if (value.trim() === '' || value.includes('/') || value.includes('\\') || value === '.' || value === '..') {
    throw new Error(`${label} must be one non-empty name`);
  }
}

async function projectFile(root: string, file: string): Promise<string> {
  if (path.isAbsolute(file)) throw new Error('overlay target must be a project-relative path');
  const base = await realpath(root);
  const target = path.resolve(base, file);
  const relative = path.relative(base, target);
  if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('overlay target must stay inside the project');
  }
  const actual = await realpath(target);
  const fromRoot = path.relative(base, actual);
  if (fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) {
    throw new Error('overlay target must stay inside the project');
  }
  return actual;
}

function emptyOverlay(target: string): OverlayDocument {
  return { schema_version: '1.0.0', target_embodiment: target, overrides: {} };
}

function readOverlay(text: string, target: string): OverlayDocument {
  const parsed = parse(text) as Partial<OverlayDocument> | null;
  if (parsed === null || typeof parsed !== 'object' || parsed.schema_version !== '1.0.0' || typeof parsed.target_embodiment !== 'string' || typeof parsed.overrides !== 'object' || parsed.overrides === null || Array.isArray(parsed.overrides)) {
    throw new Error('the existing physical overlay is not a supported 1.0.0 document');
  }
  if (path.normalize(parsed.target_embodiment) !== path.normalize(target)) {
    throw new Error(`the existing overlay targets ${parsed.target_embodiment}, not ${target}`);
  }
  validateOverlay(parsed);
  return parsed as OverlayDocument;
}

function validateOverlay(document: Partial<OverlayDocument>): void {
  const joints = document.overrides?.['joints'];
  if (joints !== undefined && (joints === null || typeof joints !== 'object' || Array.isArray(joints))) {
    throw new Error('the existing physical overlay has invalid joints overrides');
  }
  for (const [name, value] of Object.entries((joints ?? {}) as Record<string, unknown>)) {
    safeSegment(name, 'joint');
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`the existing physical overlay has an invalid joint override for ${name}`);
  }
  const links = document.overrides?.['links'];
  if (links !== undefined && (links === null || typeof links !== 'object' || Array.isArray(links))) {
    throw new Error('the existing physical overlay has invalid links overrides');
  }
  for (const [name, value] of Object.entries((links ?? {}) as Record<string, unknown>)) {
    safeSegment(name, 'link');
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`the existing physical overlay has an invalid link override for ${name}`);
    const meshes = (value as Record<string, unknown>)['meshes'];
    if (meshes !== undefined && (meshes === null || typeof meshes !== 'object' || Array.isArray(meshes))) throw new Error(`the existing physical overlay has invalid meshes for ${name}`);
    for (const [mesh, override] of Object.entries((meshes ?? {}) as Record<string, unknown>)) {
      safeSegment(mesh, 'mesh');
      if (override === null || typeof override !== 'object' || Array.isArray(override)) throw new Error(`the existing physical overlay has an invalid mesh override for ${mesh}`);
    }
  }
}

async function overlayLocation(root: string, createDirectory = false): Promise<{ readonly file: string; readonly directory: string }> {
  const base = await realpath(root);
  const directory = path.join(base, '.kepler');
  try {
    const info = await lstat(directory);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('overlay directory must be a real directory inside the project');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (!createDirectory) return { directory, file: path.join(directory, 'overlay.v1.yaml') };
    await mkdir(directory, { mode: 0o700 });
    const info = await lstat(directory);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('overlay directory must be a real directory inside the project');
  }
  const actualDirectory = await realpath(directory);
  const relative = path.relative(base, actualDirectory);
  if (relative !== '.kepler' || path.isAbsolute(relative)) throw new Error('overlay directory must be a real directory inside the project');
  const file = path.join(actualDirectory, 'overlay.v1.yaml');
  try {
    const info = await lstat(file);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error('existing physical overlay must be a regular file inside the project');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return { directory: actualDirectory, file };
}

async function atomicWrite(root: string, text: string): Promise<void> {
  const { directory: actualDirectory, file } = await overlayLocation(root, true);
  const temp = path.join(actualDirectory, `.overlay-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

async function overlayChange(root: string, fix: OverlayFix): Promise<{ readonly previous: string | null; readonly text: string; readonly path: string }> {
  const target = await projectFile(root, fix.file);
  const projectRoot = await realpath(root);
  const targetFile = path.relative(projectRoot, target).split(path.sep).join('/');
  const { file: overlayFile } = await overlayLocation(root);
  const previous = await readFile(overlayFile, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  let document = previous === null ? emptyOverlay(targetFile) : readOverlay(previous, targetFile);
  validateOverlay(document);
  let overridePath: string;
  if (fix.kind === 'joint-angle-unit') {
    safeSegment(fix.joint, 'joint');
    const joints = (document.overrides['joints'] ?? {}) as Record<string, Record<string, unknown>>;
    document = { ...document, overrides: { ...document.overrides, joints: { ...joints, [fix.joint]: { ...joints[fix.joint], angle_unit: fix.unit } } } };
    overridePath = `overrides.joints.${fix.joint}.angle_unit`;
  } else {
    safeSegment(fix.link, 'link');
    if (fix.mesh.startsWith('/') || fix.mesh.split(/[\\/]/).some((part) => part === '' || part === '.' || part === '..')) throw new Error('mesh must be a safe project-relative path');
    if (fix.scale.some((value) => !Number.isFinite(value) || value <= 0)) throw new Error('mesh scale values must be finite and greater than zero');
    const links = (document.overrides['links'] ?? {}) as Record<string, Record<string, unknown>>;
    const link = links[fix.link] ?? {};
    const meshes = (link['meshes'] ?? {}) as Record<string, Record<string, unknown>>;
    document = { ...document, overrides: { ...document.overrides, links: { ...links, [fix.link]: { ...link, meshes: { ...meshes, [fix.mesh]: { ...meshes[fix.mesh], scale: [...fix.scale] } } } } } };
    overridePath = `overrides.links.${fix.link}.meshes.${fix.mesh}.scale`;
  }
  return { previous, text: stringify(document), path: overridePath };
}

export async function previewOverlayFix(root: string, fix: OverlayFix): Promise<OverlayDiff> {
  const change = await overlayChange(root, fix);
  return { path: change.path, before: change.previous, after: change.text };
}

export async function applyOverlayFix(root: string, fix: OverlayFix): Promise<OverlayApplyResult> {
  const change = await overlayChange(root, fix);
  await atomicWrite(root, change.text);
  return { text: change.text, undo: { previous: change.previous, written: change.text } };
}

export async function undoOverlayFix(root: string, snapshot: OverlaySnapshot | null): Promise<void> {
  const { file } = await overlayLocation(root);
  const current = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (snapshot === null) {
    if (current !== null) throw new Error('the overlay changed after this fix; refusing to overwrite the newer edit');
    return;
  }
  if (current !== snapshot.written) throw new Error('the overlay changed after this fix; refusing to overwrite the newer edit');
  if (snapshot.previous === null) {
    await rm(file, { force: true });
    return;
  }
  await atomicWrite(root, snapshot.previous);
}
