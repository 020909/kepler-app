/**
 * The four published models, read through the MJCF parser.
 *
 * They live in the conformance cache rather than in the bundle, because Menagerie is fetched at a
 * pin and its licence is tracked beside the code. This module is the one place that knows their
 * paths, their kind and their file, so a test, the import report and a later surface agree about
 * what "the Panda" means. A path that climbs out of the cache is refused before a read, and an
 * include that climbs out is reported rather than followed: the cache is data, not a trust root.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Embodiment } from '../../shared/embodiment/types.ts';
import { parseMjcf } from '../../shared/embodiment/from-mjcf.ts';

/** One model this build can open, with the file that defines it. */
export interface MjcfBuiltin {
  readonly id: string;
  readonly label: string;
  readonly directory: string;
  readonly file: string;
  readonly kind: Embodiment['kind'];
}

/** The four domains the plan promises, at the Menagerie pin the conformance cache holds. */
export const BUILTIN_MJCF: readonly MjcfBuiltin[] = Object.freeze([
  { id: 'panda', label: 'Franka Emika Panda', directory: 'franka_emika_panda', file: 'panda.xml', kind: 'arm' },
  { id: 'g1', label: 'Unitree G1', directory: 'unitree_g1', file: 'g1.xml', kind: 'humanoid' },
  { id: 'stretch', label: 'Hello Robot Stretch', directory: 'hello_robot_stretch', file: 'stretch.xml', kind: 'mobile-base' },
  { id: 'crazyflie', label: 'Bitcraze Crazyflie 2', directory: 'bitcraze_crazyflie_2', file: 'cf2.xml', kind: 'drone' },
]);

/** The four, for a surface that lists what can be opened. */
export function listMjcfBuiltins(): readonly MjcfBuiltin[] {
  return BUILTIN_MJCF;
}

/** Whether a resolved path is still inside its root, which is the only confinement this reader has. */
function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Parse one model under a root, or null when the path leaves the root or cannot be read.
 *
 * The include reader is confined to the model's own directory: a model that includes `../../etc`
 * gets an `include` finding, not a read. That is the same rule the executable-load path uses, and
 * it is the reason this is a module rather than a helper in a surface.
 */
export function loadMjcfFile(root: string, relative: string, kind: Embodiment['kind'] = 'other'): Embodiment | null {
  const base = path.resolve(root);
  const file = path.resolve(base, relative);
  if (!inside(base, file)) return null;
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const directory = path.dirname(file);
  const result = parseMjcf({
    file,
    text,
    kind,
    readInclude: (name: string) => {
      const include = path.resolve(directory, name);
      if (!inside(directory, include)) return null;
      try {
        return readFileSync(include, 'utf8');
      } catch {
        return null;
      }
    },
  });
  const missing = [];
  for (const link of result.embodiment.links) {
    for (const shape of [...link.visuals, ...link.collisions]) {
      if (shape.geometry.kind !== 'mesh') continue;
      const target = path.resolve(directory, shape.geometry.file);
      if (!inside(directory, target) || !existsSync(target)) {
        missing.push({
          feature: `missing mesh ${shape.geometry.file}`,
          reason: `link ${link.name} names ${shape.geometry.file}, which is not under ${directory}`,
          provenance: shape.provenance,
        });
      }
    }
  }
  return missing.length === 0
    ? result.embodiment
    : { ...result.embodiment, unsupported: [...result.embodiment.unsupported, ...missing] };
}

/** One of the four, by id, or null when the id is unknown or its file is not on disk. */
export function loadMjcfBuiltin(id: string, cacheRoot: string): Embodiment | null {
  const builtin = BUILTIN_MJCF.find((candidate) => candidate.id === id);
  if (builtin === undefined) return null;
  return loadMjcfFile(path.join(cacheRoot, builtin.directory), builtin.file, builtin.kind);
}