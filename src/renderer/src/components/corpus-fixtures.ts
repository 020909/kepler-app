/**
 * What a capture shows in the corpus, and why it is a fixture.
 *
 * A hidden window has no history of its own, so a render of this drawer would be an empty frame
 * that proves nothing about how a row reads. Every row here is the shape the reader produces —
 * a launched attempt with takes, a lab training that was evaluated, one that was never evaluated,
 * and one whose takes folder is gone — and it is reachable only when the hash asks for it.
 */
import type { CorpusRow } from '../../../shared/corpus.ts';
import { emptyDevice, type RigRecord } from '../../../shared/rig.ts';

/**
 * The machine a row ran on, as the record under the row carries it.
 *
 * Two hosts are here so the column is visibly a column, and the first two rows share one so the
 * diff has a pair that ran on the same machine rather than a line invented to look varied.
 */
function rig(overrides: Partial<RigRecord> = {}): RigRecord {
  return {
    version: 2,
    rigId: 'sim-Alys-MacBook-Pro-2.local',
    kind: 'simulated',
    attemptId: '413',
    hostname: 'Alys-MacBook-Pro-2.local',
    platform: 'darwin 25.0.0',
    arch: 'x64',
    cpu: 'Intel(R) Core(TM) i5-1038NG7 CPU @ 2.00GHz',
    cores: 8,
    memoryGb: 16,
    python: '3.11.9',
    pythonPath: '/Users/alymaknojiya/.capy/env/bin/python',
    torch: null,
    gpu: null,
    device: emptyDevice(),
    facts: [],
    root: '',
    recordedAt: '2026-11-25T14:01:38.000Z',
    ...overrides,
  };
}

const ROWS: readonly CorpusRow[] = [
  {
    id: 'fit-pusht-fit-m9x4',
    source: 'book',
    service: 'kaggle',
    state: 'running',
    dataset: null,
    config: 'fit.json',
    configFile: '/lab/fit.json',
    checkpoint: null,
    recordedAt: '2026-11-25T14:01:40.000Z',
    note: 'the record names no dataset for an attempt it launched',
    takes: null,
    takesAbsence: 'the service holds the folder',
    evaluations: 0,
    rate: null,
    rig: rig({ attemptId: 'fit-pusht-fit-m9x4' }),
    rigAbsence: null,
  },
  {
    id: '413',
    source: 'book',
    service: 'this machine',
    state: 'exited',
    dataset: null,
    config: 'rollout.json',
    configFile: '/lab/rollout.json',
    checkpoint: null,
    recordedAt: '2026-11-25T13:58:11.000Z',
    note: null,
    takes: 10,
    takesAbsence: null,
    evaluations: 0,
    rate: null,
    // The rollout ran under the system interpreter while the fit ran under the venv, which is the
    // kind of difference that explains two results from one laptop.
    rig: rig({ python: '3.9.6', pythonPath: '/usr/bin/python3' }),
    rigAbsence: null,
  },
  {
    id: '412',
    source: 'book',
    service: 'this machine',
    state: 'unknown',
    dataset: null,
    config: 'rollout.json',
    configFile: '/lab/rollout.json',
    checkpoint: null,
    recordedAt: '2026-11-25T13:40:02.000Z',
    note: 'Kepler cannot see its process, so it cannot say whether the fit is still alive',
    takes: null,
    takesAbsence: 'the takes folder for 412 is gone: /tmp/takes/412',
    evaluations: 0,
    rate: null,
    rig: null,
    rigAbsence: 'no rig was written for this attempt',
  },
  {
    id: '#412',
    source: 'fossil',
    service: 'lab',
    state: 'evaluated',
    dataset: 'lerobot/pusht',
    config: 'train_config.json',
    configFile: '/lab/train_config.json',
    checkpoint: null,
    recordedAt: '2025-01-20T13:04:11.000Z',
    note: '1 evaluation scored it',
    takes: null,
    takesAbsence: 'read from a lab folder, which holds evaluations rather than take files',
    evaluations: 1,
    rate: { value: 0.654, low: 0.611, high: 0.694, confidence: 0.95, method: 'wilson-score' },
    rig: null,
    rigAbsence: 'no rig was written for this attempt',
  },
  {
    id: '#413',
    source: 'fossil',
    service: 'lab',
    state: 'unevaluated',
    dataset: 'lerobot/pusht',
    config: 'train_config.json',
    configFile: '/lab/train_config.json',
    checkpoint: null,
    recordedAt: '2025-01-21T09:12:03.000Z',
    note: 'this training was never evaluated, so it has a folder and no number',
    takes: null,
    takesAbsence: 'read from a lab folder, which holds evaluations rather than take files',
    evaluations: 0,
    rate: null,
    rig: rig({
      attemptId: '#413',
      hostname: 'lab-02',
      platform: 'linux 6.8.0-45-generic',
      arch: 'x64',
      cpu: 'AMD EPYC 7B13 64-Core Processor',
      cores: 64,
      memoryGb: 512,
      python: '3.10.14',
      pythonPath: '/opt/conda/bin/python',
      torch: '2.4.1+cu121',
      gpu: 'NVIDIA A100-SXM4-80GB \u00b7 driver 550.90.07',
      recordedAt: '2025-01-21T09:11:59.000Z',
    }),
    rigAbsence: null,
  },
];

/**
 * `corpus=fixture`, or null when the hash says nothing about this drawer.
 *
 * `corpusconfig=<path>|<path>` points the first two rows at real config files, so a capture of the
 * diff is composed from files rather than from strings typed for the picture.
 */
export function corpusFromHash(hash: string): readonly CorpusRow[] | null {
  const spec = new URLSearchParams(hash.replace(/^#/, ''));
  if (spec.get('corpus') !== 'fixture') return null;
  const configs = (spec.get('corpusconfig') ?? '')
    .split('|')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (configs.length === 0) return ROWS;
  return ROWS.map((row, index) => {
    const file = configs[index];
    return file === undefined
      ? row
      : { ...row, configFile: file, config: file.split('/').slice(-1)[0] ?? file };
  });
}
