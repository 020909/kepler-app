import { PLATFORMS, type KeplerBridge, type Platform } from '../../../shared/bridge.ts';

export type StationId = 'project' | 'code' | 'record' | 'train' | 'data' | 'visualise' | 'replay' | 'evaluate' | 'loop';

export const STATION_IDS: readonly StationId[] = [
  'project',
  'code',
  'record',
  'train',
  'data',
  'visualise',
  'replay',
  'evaluate',
  'loop',
];

export interface Station {
  readonly id: StationId;
  readonly title: string;
  /** What the station is, in one line. */
  readonly statement: string;
  /** What would put something in the station. Stated even when it cannot run yet. */
  readonly action: string;
  /** Where the action becomes live, so an empty station gives a reason and a date. */
  readonly arrivesAt: string;
}

export const STATIONS: readonly Station[] = [
  {
    id: 'project',
    title: 'Project',
    statement: 'What this repository is, what it can open, and what the physical checks found.',
    action: 'Open a project',
    arrivesAt: 'now',
  },
  {
    id: 'code',
    title: 'Code',
    statement: 'The policy source, the config, and the join between them.',
    action: 'Open a policy repository',
    arrivesAt: 'step 14 of 18',
  },
  {
    id: 'record',
    title: 'Record',
    statement: 'The take, the task card, the rig, and the judgement at the moment of release.',
    action: 'Attach a rig',
    arrivesAt: 'the robot agent, after step 18',
  },
  {
    id: 'train',
    title: 'Train',
    statement: 'The fit as a process Kepler owns, not a curve a library reports.',
    action: 'Paste a training command',
    arrivesAt: 'step 14 of 18',
  },
  {
    id: 'data',
    title: 'Data',
    statement: 'What this dataset is, what the checks found in it, and exactly what a fit would read.',
    action: 'Open a dataset',
    arrivesAt: 'now',
  },
  {
    id: 'visualise',
    title: 'Visualise',
    statement: 'Cameras, joints and path, preselected by evidence rather than at episode zero.',
    action: 'Open an episode',
    arrivesAt: 'step 4 of 18',
  },
  {
    id: 'replay',
    title: 'Replay',
    statement: 'One episode at either tempo, and the difference between playback and reconstruction.',
    action: 'Put two evaluations on one axis',
    arrivesAt: 'step 4 of 18',
  },
  {
    id: 'evaluate',
    title: 'Evaluate',
    statement: 'The number and its design, together, with the statistics to say when nothing happened.',
    action: 'Point Kepler at an evaluation output',
    arrivesAt: 'step 7 of 18',
  },
  // The last glyph is the call that composes the other six: it is here rather than first because
  // the rail's order is the argument the product makes about its own parts, and because moving a
  // station named by a digit would move six keys, every demo and every render with them.
  {
    id: 'loop',
    title: 'Home',
    statement: 'One sentence in, nine steps watched, and a claim a stranger can check without Kepler.',
    action: 'Type what the arm should do',
    arrivesAt: 'now, on this machine',
  },
];

export function stationById(id: StationId): Station {
  const station = STATIONS.find((candidate) => candidate.id === id);
  if (!station) {
    throw new Error(`Unknown station: ${id}`);
  }
  return station;
}

export type Tempo = 'take' | 'fit';

export const TEMPOS: readonly Tempo[] = ['take', 'fit'];

export const TEMPO_LABELS: Readonly<Record<Tempo, string>> = { take: 'Take', fit: 'Fit' };

export function isStationId(value: unknown): value is StationId {
  return typeof value === 'string' && (STATION_IDS as readonly string[]).includes(value);
}

export function isTempo(value: unknown): value is Tempo {
  return value === 'take' || value === 'fit';
}

export function isPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && (PLATFORMS as readonly string[]).includes(value);
}

export type { KeplerBridge, Platform };
/**
 * Beta: the robot / scene / run bar and the bottom dock appear only when there is something for them
 * to be about. With no project and no runs read, Record, Visualise, Replay and Train showed
 * `so101 / Local · MuJoCo / No runs yet` and a dock of empty jobs, which tells a ROS 2 or HDF5 team
 * the product is for someone else.
 */
export interface ShellChromeInput {
  readonly station: StationId;
  readonly project: string | null;
  readonly runsRead: boolean;
  readonly jobRunning: boolean;
}

const RUN_PAGES: ReadonlySet<StationId> = new Set<StationId>(['record', 'visualise', 'replay', 'train']);
const DOCK_PAGES: ReadonlySet<StationId> = new Set<StationId>(['code', 'train']);

export function shellChrome(input: ShellChromeInput): { readonly fullBar: boolean; readonly dock: boolean } {
  const context = input.project !== null || input.runsRead;
  return {
    fullBar: RUN_PAGES.has(input.station) && context,
    dock: input.jobRunning || (DOCK_PAGES.has(input.station) && input.project !== null),
  };
}
