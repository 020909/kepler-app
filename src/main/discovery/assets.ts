import { open, readdir, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { dataFilePath, readInfo } from '../lerobot/index.ts';
import { parquetColumns } from '../lerobot/parquet.ts';
import { parseUrdf } from '../../shared/embodiment/urdf-parse.ts';
import { embodimentFromUrdf } from '../../shared/embodiment/from-urdf.ts';
import { parseMjcf } from '../../shared/embodiment/from-mjcf.ts';
import type { Embodiment } from '../../shared/embodiment/types.ts';
import {
  WORKSPACE_SCHEMA,
  type WorkspaceDataset,
  type WorkspaceDiagnostic,
  type WorkspaceField,
  type WorkspaceReport,
  type WorkspaceRobot,
  type WorkspaceSimulator,
  type WorkspaceUnknown,
  type WorkspaceWorld,
} from '../../shared/workspace.ts';

/**
 * Discovery stage 2: the static assets a project holds.
 *
 * A URDF is read as XML and becomes a shared `Embodiment`; an MJCF is read as XML for its model,
 * body and joint counts and never compiled; Xacro and USD are reported as `needs executable-load`;
 * a LeRobot `meta/info.json` is read through the existing reader, and a Parquet data file's columns
 * through the existing parquet reader. An MCAP is listed, not indexed here: Data opens a folder of
 * them with its own reader (src/main/data/mcap.ts).
 *
 * Nothing is executed and nothing is written into the project. The walk is asynchronous and bounded,
 * with the same four limits as stage 1.
 */

export interface AssetLimits {
  /** Files examined before the walk stops. */
  readonly maxFiles?: number;
  /** Directory depth below the root. */
  readonly maxDepth?: number;
  /** Bytes read from any one asset. */
  readonly maxBytes?: number;
  /** Wall-clock milliseconds. */
  readonly maxMilliseconds?: number;
}

export interface AssetRequest {
  /** The project root. */
  readonly root: string;
  /** Cancellation. */
  readonly signal?: AbortSignal;
  /** Bounds. */
  readonly limits?: AssetLimits;
}

export interface AssetDiscovery {
  /** The partial workspace report: assets, unknowns, diagnostics and bounds. */
  readonly report: WorkspaceReport;
  /** Every URDF that parsed, as the shared contract, so a later surface can use it without re-reading. */
  readonly embodiments: readonly Embodiment[];
}

const DEFAULT_MAX_FILES = 800;
const DEFAULT_MAX_DEPTH = 8;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_MILLISECONDS = 5_000;
const IGNORED = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.cache']);

function found<T>(value: T, file: string, line: number, reason: string): WorkspaceField<T> {
  return { value, status: 'found', evidence: [{ file, line }], reason };
}

function unknownField<T>(reason: string, file: string, line = 1): WorkspaceField<T> {
  return { value: null, status: 'unknown', evidence: [{ file, line }], reason };
}

function unknown(input: { readonly id: string; readonly path: string; readonly file: string; readonly needed: WorkspaceUnknown['needed']; readonly reason: string }): WorkspaceUnknown {
  return {
    id: input.id,
    status: 'unknown',
    evidence: [{ file: input.file, line: 1 }],
    reason: input.reason,
    path: input.path,
    needed: input.needed,
  };
}

function diagnostic(input: { readonly id: string; readonly code: string; readonly message: string; readonly file: string; readonly severity?: WorkspaceDiagnostic['severity'] }): WorkspaceDiagnostic {
  return {
    id: input.id,
    status: 'found',
    evidence: [{ file: input.file, line: 1 }],
    reason: input.message,
    code: input.code,
    severity: input.severity ?? 'warning',
    message: input.message,
  };
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function readHead(file: string, maxBytes: number): Promise<{ readonly text: string; readonly bytes: number; readonly truncated: boolean }> {
  const info = await stat(file);
  const bytes = Math.min(info.size, maxBytes);
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const read = await handle.read(buffer, 0, bytes, 0);
    return { text: buffer.subarray(0, read.bytesRead).toString('utf8'), bytes: read.bytesRead, truncated: info.size > maxBytes };
  } finally {
    await handle.close();
  }
}

function mjcfSummary(text: string): { readonly model: string | null; readonly bodies: number; readonly joints: number } {
  const model = /<mujoco\b[^>]*\bmodel\s*=\s*"([^"]*)"/.exec(text)?.[1] ?? null;
  const bodies = [...text.matchAll(/<body\b/g)].length;
  const joints = [...text.matchAll(/<joint\b/g)].length;
  return { model, bodies, joints };
}

function robotOf(relative: string, model: ReturnType<typeof parseUrdf>): WorkspaceRobot {
  const links = new Set(model.joints.flatMap((joint) => [joint.parent, joint.child])).size;
  return {
    id: `robot:${relative}`,
    status: 'found',
    evidence: [{ file: relative, line: 1 }],
    reason: 'a static URDF read produced the kinematic tree',
    name: found(model.name, relative, 1, 'the URDF robot name'),
    source: found(relative, relative, 1, 'the file the tree was read from'),
    links: found(links, relative, 1, 'links named by the parsed joints'),
    joints: found(model.joints.length, relative, 1, 'joints the URDF declares'),
  };
}

function datasetOf(relative: string, info: Awaited<ReturnType<typeof readInfo>>, columns: number | null): WorkspaceDataset {
  const reason =
    columns === null
      ? 'meta/info.json names a v3 dataset; no data parquet was read'
      : `meta/info.json names a v3 dataset; the first data parquet carries ${columns} columns`;
  const dataset = path.dirname(path.dirname(relative));
  return {
    id: `dataset:${dataset || '.'}`,
    status: 'found',
    evidence: [{ file: relative, line: 1 }],
    reason,
    format: found('lerobot', relative, 1, 'codebase_version begins with v3'),
    episodes: found(info.totalEpisodes, relative, 1, 'total_episodes in meta/info.json'),
    fps: found(info.fps, relative, 1, 'fps in meta/info.json'),
  };
}

/** Walk one project for stage-2 assets. */
export async function discoverAssets(request: AssetRequest): Promise<AssetDiscovery> {
  const started = performance.now();
  const root = path.resolve(request.root);
  const maxFiles = request.limits?.maxFiles ?? DEFAULT_MAX_FILES;
  const maxDepth = request.limits?.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxBytes = request.limits?.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxMilliseconds = request.limits?.maxMilliseconds ?? DEFAULT_MAX_MILLISECONDS;
  const generatedAt = new Date().toISOString();
  const robots: WorkspaceRobot[] = [];
  const worlds: WorkspaceWorld[] = [];
  const datasets: WorkspaceDataset[] = [];
  const simulators: WorkspaceSimulator[] = [];
  const unknowns: WorkspaceUnknown[] = [];
  const diagnostics: WorkspaceDiagnostic[] = [];
  const embodiments: Embodiment[] = [];
  const seenEmbodiments = new Set<string>();
  const skipped: string[] = [];
  const seen = new Set<string>();
  const seenDatasets = new Set<string>();
  const seenSimulators = new Set<string>();
  const queue: { readonly directory: string; readonly depth: number }[] = [{ directory: root, depth: 0 }];
  let files = 0;
  let bytes = 0;
  let filesSkipped = 0;
  let stop: string | null = null;

  const stopFor = (reason: string): void => {
    if (stop === null) stop = reason;
  };

  while (queue.length > 0) {
    if (request.signal?.aborted === true) {
      stopFor('the scan was cancelled before it finished');
      break;
    }
    if (performance.now() - started > maxMilliseconds) {
      stopFor(`stopped after ${maxMilliseconds} ms, so this report covers what was read by then`);
      break;
    }
    const next = queue.shift();
    if (next === undefined) break;
    let entries;
    try {
      entries = await readdir(next.directory, { withFileTypes: true });
    } catch (error) {
      const file = path.relative(root, next.directory) || '.';
      diagnostics.push(diagnostic({ id: `diagnostic:${file}#unreadable-asset`, code: 'ASSET_UNREADABLE', message: `could not list ${file}: ${(error as Error).message}`, file }));
      continue;
    }
    for (const entry of entries) {
      if (stop !== null) break;
      if (entry.name.startsWith('.') || IGNORED.has(entry.name)) continue;
      const full = path.join(next.directory, entry.name);
      if (entry.isDirectory()) {
        if (next.depth >= maxDepth) {
          if (!skipped.includes(`stopped below depth ${maxDepth}`)) skipped.push(`stopped below depth ${maxDepth}`);
          continue;
        }
        queue.push({ directory: full, depth: next.depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      if (files >= maxFiles) {
        stopFor(`stopped after ${maxFiles} files, so this report covers what was read by then`);
        break;
      }
      files += 1;
      const relative = path.relative(root, full);
      const lower = entry.name.toLowerCase();
      const isUrdf = lower.endsWith('.urdf');
      const isXacro = lower.endsWith('.xacro');
      const isUsd = lower.endsWith('.usd') || lower.endsWith('.usda') || lower.endsWith('.usdc');
      const isMcap = lower.endsWith('.mcap');
      const isMetadata = entry.name === 'metadata.yaml';
      const isInfo = relative.endsWith(path.join('meta', 'info.json'));
      const isMjcf = lower.endsWith('.mjcf') || (lower.endsWith('.xml') && entry.name !== 'package.xml');
      if (!isUrdf && !isXacro && !isUsd && !isMcap && !isMetadata && !isInfo && !isMjcf) continue;
      let reading;
      try {
        reading = await readHead(full, maxBytes);
      } catch (error) {
        diagnostics.push(diagnostic({ id: `diagnostic:${relative}#unreadable`, code: 'ASSET_UNREADABLE', message: `could not read ${relative}: ${(error as Error).message}`, file: relative }));
        continue;
      }
      bytes += reading.bytes;
      if (reading.truncated) {
        filesSkipped += 1;
        const reason = `read the first ${maxBytes} bytes of ${relative}`;
        if (!skipped.includes(reason)) skipped.push(reason);
        const id = `unknown:${relative}#truncated`;
        if (!seen.has(id)) {
          seen.add(id);
          unknowns.push(unknown({ id, path: relative, file: relative, needed: 'user', reason }));
        }
      }
      if (isXacro || isUsd) {
        const id = `unknown:${relative}#executable-load`;
        if (!seen.has(id)) {
          seen.add(id);
          unknowns.push(unknown({ id, path: relative, file: relative, needed: 'executable-load', reason: `${isXacro ? 'Xacro' : 'USD'} needs an approved executable load; this walk read the file only` }));
        }
        continue;
      }
      if (isMcap) {
        const id = `unknown:${relative}#mcap`;
        if (!seen.has(id)) {
          seen.add(id);
          unknowns.push(unknown({ id, path: relative, file: relative, needed: 'adapter', reason: 'an MCAP recording: this walk does not index it; open its folder in Data, which reads MCAP and ranks every recording' }));
        }
        continue;
      }
      if (isInfo) {
        const datasetRoot = path.dirname(path.dirname(full));
        const id = `dataset:${path.relative(root, datasetRoot)}`;
        if (seenDatasets.has(id)) continue;
        try {
          const info = await readInfo(datasetRoot);
          let columns: number | null = null;
          const firstData = dataFilePath(info, 0, 0);
          if (await exists(firstData)) {
            try {
              columns = (await parquetColumns(firstData)).size;
            } catch (error) {
              diagnostics.push(diagnostic({ id: `diagnostic:${relative}#parquet`, code: 'PARQUET_UNREADABLE', message: `could not read the Parquet schema beside ${relative}: ${(error as Error).message}`, file: relative }));
            }
          }
          seenDatasets.add(id);
          datasets.push(datasetOf(relative, info, columns));
        } catch (error) {
          diagnostics.push(diagnostic({ id: `diagnostic:${relative}#info`, code: 'DATASET_INFO_UNREADABLE', message: `could not read ${relative}: ${(error as Error).message}`, file: relative }));
        }
        continue;
      }
      if (isMetadata) {
        try {
          const parsed = parseYaml(reading.text) as unknown;
          const information =
            typeof parsed === 'object' && parsed !== null && 'rosbag2_bagfile_information' in parsed
              ? (parsed as Record<string, unknown>)['rosbag2_bagfile_information']
              : null;
          if (information !== null && typeof information === 'object') {
            const datasetRoot = path.dirname(full);
            const id = `dataset:${path.relative(root, datasetRoot)}`;
            if (!seenDatasets.has(id)) {
              seenDatasets.add(id);
              datasets.push({
                id,
                status: 'inferred',
                evidence: [{ file: relative, line: 1 }],
                reason: 'metadata.yaml declares a rosbag2 bag',
                format: found('rosbag2', relative, 1, 'rosbag2_bagfile_information is present'),
                episodes: unknownField<number>('the bag metadata counts messages, not episodes', relative),
                fps: unknownField<number>('the bag metadata does not state a frame rate', relative),
              });
            }
          }
        } catch (error) {
          diagnostics.push(diagnostic({ id: `diagnostic:${relative}#metadata`, code: 'ASSET_METADATA_UNREADABLE', message: `could not parse ${relative}: ${(error as Error).message}`, file: relative }));
        }
        continue;
      }
      if (isUrdf) {
        try {
          const model = parseUrdf(reading.text);
          const embodiment = embodimentFromUrdf({ source: relative, model });
          embodiments.push(embodiment);
          const id = `robot:${relative}`;
          if (!seen.has(id)) {
            seen.add(id);
            robots.push(robotOf(relative, model));
          }
        } catch (error) {
          diagnostics.push(diagnostic({ id: `diagnostic:${relative}#urdf`, code: 'URDF_PARSE_ERROR', message: `could not parse ${relative}: ${(error as Error).message}`, file: relative, severity: 'error' }));
        }
        continue;
      }
      if (isMjcf && reading.text.includes('<mujoco')) {
        const summary = mjcfSummary(reading.text);
        // A discovered MJCF is also an embodiment, so the physical checks see the same file the
        // world viewer does. Includes are resolved statically from the model's own directory.
        if (!seenEmbodiments.has(relative)) {
          seenEmbodiments.add(relative);
          try {
            const parsed = parseMjcf({
              file: relative,
              text: reading.text,
              kind: 'other',
              readInclude: (name: string) => {
                try {
                  return readFileSync(path.resolve(path.dirname(full), name), 'utf8');
                } catch {
                  return null;
                }
              },
            });
            embodiments.push(parsed.embodiment);
          } catch (error) {
            diagnostics.push(diagnostic({ id: `diagnostic:${relative}#mjcf`, code: 'MJCF_PARSE_ERROR', message: `could not read ${relative} as an embodiment: ${(error as Error).message}`, file: relative, severity: 'warning' }));
          }
        }
        const id = `world:${relative}`;
        if (!seen.has(id)) {
          seen.add(id);
          worlds.push({
            id,
            status: 'found',
            evidence: [{ file: relative, line: 1 }],
            reason: `static MJCF read: ${summary.model ?? 'an unnamed model'} · ${summary.bodies} bodies · ${summary.joints} joints`,
            format: found('mjcf', relative, 1, 'the XML root is a mujoco element'),
            path: found(relative, relative, 1, 'the scene file on disk'),
          });
        }
        const simulatorId = 'simulator:mujoco';
        if (!seenSimulators.has(simulatorId)) {
          seenSimulators.add(simulatorId);
          simulators.push({
            id: simulatorId,
            status: 'inferred',
            evidence: [{ file: relative, line: 1 }],
            reason: 'an MJCF names MuJoCo; the file does not name its version',
            engine: found('mujoco', relative, 1, 'the scene is an MJCF document'),
            version: unknownField<string>('the MJCF does not state the MuJoCo version', relative),
          });
        }
      }
    }
  }

  if (stop !== null) skipped.push(stop);
  const cancelled = request.signal?.aborted === true || files >= maxFiles || (stop !== null && String(stop).includes(' ms'));
  return {
    report: {
      schema: WORKSPACE_SCHEMA,
      root,
      generatedAt,
      robots,
      sensors: [],
      datasets,
      worlds,
      simulators,
      policies: [],
      commands: [],
      compute: [],
      unknowns,
      diagnostics,
      bounds: {
        filesScanned: files,
        filesSkipped,
        bytesRead: bytes,
        seconds: Math.round((performance.now() - started) / 10) / 100,
        skipped,
        cancelled,
      },
    },
    embodiments,
  };
}