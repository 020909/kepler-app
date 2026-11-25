import type { AdoptionReport, SourceProgress } from '../../../../shared/adoption';

/**
 * What a scan reports, in the shape the surface reads.
 *
 * The rows are the ones a small lab machine actually produces: a shell history with
 * LeRobot invocations in it, a cache with datasets, eleven attempts reconstructed from
 * `outputs/`, a project with configs. The counts are the specification's own example
 * because they are the case the surface was designed against, and the numbers are
 * formatted by the same function the reader uses rather than written into the strings.
 */
const PROGRESS_DONE: readonly SourceProgress[] = [
  { id: 'repository', label: 'reading the repository', detail: 'a LeRobot project', state: 'done', skipped: null },
  { id: 'shell-history', label: 'reading shell history', detail: '4,102 lines', state: 'done', skipped: null },
  { id: 'model-cache', label: 'reading the model cache', detail: '14 models', state: 'done', skipped: null },
  { id: 'outputs', label: 'reading outputs', detail: '11 attempts', state: 'skipped', skipped: 'stopped after 2,000 folders; deeper folders were not read' },
  { id: 'datasets', label: 'looking for datasets', detail: '2 datasets', state: 'done', skipped: null },
  { id: 'keybindings', label: 'reading your keys', detail: 'nothing bound yet', state: 'done', skipped: null },
];

export const PROGRESS_READING: readonly SourceProgress[] = [
  { id: 'repository', label: 'reading the repository', detail: null, state: 'pending', skipped: null },
  { id: 'shell-history', label: 'reading shell history', detail: '4,102 lines', state: 'reading', skipped: null },
  { id: 'model-cache', label: 'reading the model cache', detail: null, state: 'pending', skipped: null },
  { id: 'outputs', label: 'reading outputs', detail: null, state: 'pending', skipped: null },
  { id: 'datasets', label: 'looking for datasets', detail: null, state: 'pending', skipped: null },
  { id: 'keybindings', label: 'reading your keys', detail: null, state: 'pending', skipped: null },
];

export const ADOPTION_FIXTURES = {
  found: {
    version: 1,
    scannedAt: '2026-11-25T09:12:00Z',
    rows: [
      {
        id: 'shell-history/lerobot-train',
        source: 'shell-history',
        label: '137 invocations of lerobot-train',
        detail: '.zsh_history',
        inference: 'your fits, as commands Kepler can read and start again',
      },
      {
        id: 'shell-history/lerobot-record',
        source: 'shell-history',
        label: '48 invocations of lerobot-record',
        detail: '.zsh_history',
        inference: 'your takes, as the corpus they were recorded into',
      },
      {
        id: 'outputs/attempts',
        source: 'outputs',
        label: '11 attempts reconstructed from outputs/',
        detail: '~/lerobot/outputs/train',
        inference: 'your finished fits, as attempts with their config, their timing and their exit codes',
      },
      {
        id: 'model-cache/datasets',
        source: 'model-cache',
        label: '9 datasets in the Hugging Face cache',
        detail: '~/.cache/huggingface/hub',
        inference: 'the datasets your fits name, resolved from the cache instead of downloaded twice',
      },
      {
        id: 'datasets/~/work/pusht',
        source: 'datasets',
        label: '206 episodes · 1 task · pusht',
        detail: '~/work/pusht',
        inference: 'open it here and the episodes, the tasks and the config are read from your own disk',
        openRoot: '~/work/pusht',
      },
      {
        id: 'repository/project',
        source: 'repository',
        label: 'a LeRobot project, with its configs',
        detail: '~/lerobot',
        inference: 'the configs a change is composed against, read from the repository you already have',
      },
    ],
    progress: PROGRESS_DONE,
    skipped: ['stopped after 2,000 folders; deeper folders were not read'],
    historyLines: 4102,
  },
  empty: {
    version: 1,
    scannedAt: '2026-11-25T09:12:00Z',
    rows: [],
    progress: PROGRESS_DONE.map((entry) => ({ ...entry, detail: 'nothing found', state: 'done' as const })),
    skipped: [],
    historyLines: 0,
  },
} as const satisfies Record<string, AdoptionReport>;

export type AdoptionFixtureName = keyof typeof ADOPTION_FIXTURES;

/** `#adopt=found`, `#adopt=empty`, `#adopt=reading`. Null when the hash names nothing. */
export function adoptionFromHash(hash: string): { readonly report: AdoptionReport | null; readonly reading: boolean } | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('adopt');
  if (name === 'reading') return { report: null, reading: true };
  if (name === 'found' || name === 'empty') return { report: ADOPTION_FIXTURES[name], reading: false };
  return null;
}
