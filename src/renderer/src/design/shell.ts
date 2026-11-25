import { PLATFORMS, type KeplerBridge, type Platform, type ThemeName } from '../../../shared/theme';
import { DEFAULT_THEME, THEMES } from '@renderer/design/tokens';

export type StationId = 'code' | 'record' | 'train' | 'visualise' | 'replay' | 'evaluate';

export const STATION_IDS: readonly StationId[] = [
  'code',
  'record',
  'train',
  'visualise',
  'replay',
  'evaluate',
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
    action: 'Open an episode',
    arrivesAt: 'step 4 of 18',
  },
  {
    id: 'evaluate',
    title: 'Evaluate',
    statement: 'The number and its design, together, with the statistics to say when nothing happened.',
    action: 'Point Kepler at an evaluation output',
    arrivesAt: 'step 7 of 18',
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

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function isStationId(value: unknown): value is StationId {
  return typeof value === 'string' && (STATION_IDS as readonly string[]).includes(value);
}

export function isTempo(value: unknown): value is Tempo {
  return value === 'take' || value === 'fit';
}

export function isPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && (PLATFORMS as readonly string[]).includes(value);
}

export { DEFAULT_THEME };

export type { KeplerBridge, Platform, ThemeName };
