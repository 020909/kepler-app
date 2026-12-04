/**
 * Every state each surface can be met in, as data.
 *
 * The rule the product makes is small: an empty surface offers one action, a loading surface says
 * what it is doing and can be cancelled when cancelling is real, and an error names a code and a next
 * step. What drifts is not the rule but the inventory — a surface grows a state nobody wrote down, or
 * a documented state stops existing, and the first person to meet it is a stranger.
 *
 * So the inventory is here, one row per surface and state, and `tests/stations-state-matrix.test.tsx`
 * holds it from both sides: every surface appears, every row has the words the rule requires, and the
 * rows that describe an empty state are compared with what the surface actually renders.
 *
 * `owner` is the honest half. A surface that has its own error state says `surface`. A surface whose
 * failures are drawn by the panel boundary says `panel-boundary`, with the sentence naming why, rather
 * than claiming a state it does not have.
 */
export type SurfaceStateKind = 'empty' | 'error' | 'loading' | 'partial';

export interface SurfaceStateRow {
  /** The surface's name in the product, which is the name a person would use for it. */
  readonly surface: string;
  readonly kind: SurfaceStateKind;
  /** What the surface says first. */
  readonly title: string;
  /** The one sentence under it. */
  readonly sentence: string;
  /** The one action, or the code, this state offers. */
  readonly action: string;
  readonly owner: 'surface' | 'panel-boundary';
}

const EMPTY: readonly SurfaceStateRow[] = [
  {
    surface: 'Project',
    kind: 'empty',
    title: 'No project',
    sentence: 'Open a folder to see what it is, what it can run and what the checks found.',
    action: 'Open a folder',
    owner: 'surface',
  },
  {
    surface: 'Code',
    kind: 'empty',
    title: 'Open a project',
    sentence: 'Browse your policy code and see every config value in one place.',
    action: 'Open folder',
    owner: 'surface',
  },
  {
    surface: 'Data',
    kind: 'empty',
    title: 'No dataset is open, so nothing here has been audited',
    sentence: 'Read a LeRobot, RLDS, rosbag2 or MCAP folder that is already on this machine',
    action: 'Open a folder',
    owner: 'surface',
  },
  {
    surface: 'Worlds',
    kind: 'empty',
    title: 'No scene has been read',
    sentence: 'A folder holding a URDF or an MJCF is what fills this: the report names the file it would read.',
    action: 'Open a folder',
    owner: 'surface',
  },
  {
    surface: 'Train',
    kind: 'empty',
    title: 'Nothing to run yet',
    sentence: 'Paste a command first',
    action: 'Rehearse',
    owner: 'surface',
  },
  {
    surface: 'Inspect',
    kind: 'empty',
    title: 'No episode to inspect',
    sentence: 'Record an episode to inspect it. Inspect reads its frames, joint positions and the clock they arrived on.',
    action: 'Open a dataset',
    owner: 'surface',
  },
  {
    surface: 'Evaluate',
    kind: 'empty',
    title: 'Open a project',
    sentence: 'Open a project to read its sealed comparisons, or test a Hugging Face model.',
    action: 'Open a folder',
    owner: 'surface',
  },
  {
    surface: 'Deploy',
    kind: 'empty',
    title: 'Deploy',
    sentence: 'simulated deployment · no robot, no fleet, no customer',
    action: 'Acknowledge this is simulated',
    owner: 'surface',
  },
];

const ERROR: readonly SurfaceStateRow[] = [
  {
    surface: 'Project',
    kind: 'error',
    title: 'SCAN_FAILED',
    sentence: 'The folder could not be read, so nothing here is a measurement.',
    action: 'Choose another folder',
    owner: 'panel-boundary',
  },
  {
    surface: 'Code',
    kind: 'error',
    title: 'READ_FAILED',
    sentence: 'The file could not be read, so no change can be composed over it.',
    action: 'Open another file',
    owner: 'panel-boundary',
  },
  {
    surface: 'Data',
    kind: 'error',
    title: 'EPISODE_INDEX_UNREADABLE',
    sentence: 'did not read as an episode index: the rest of the dataset is readable and this one episode is not',
    action: 'Exclude',
    owner: 'surface',
  },
  {
    surface: 'Worlds',
    kind: 'error',
    title: 'MODEL_UNREADABLE',
    sentence: 'The model was found and could not be parsed, so no tree, envelope or run can be derived from it.',
    action: 'Open another folder',
    owner: 'panel-boundary',
  },
  {
    surface: 'Train',
    kind: 'error',
    title: 'PREFLIGHT_FAILED',
    sentence: 'preflight names the row that failed and the field behind it; a submit is refused until it passes',
    action: 'Rehearse',
    owner: 'surface',
  },
  {
    surface: 'Inspect',
    kind: 'error',
    title: 'STREAM_MISSING',
    sentence: 'The episode names a camera with no frames on disk, so the timeline can show gaps but not video.',
    action: 'Open another episode',
    owner: 'panel-boundary',
  },
  {
    surface: 'Evaluate',
    kind: 'error',
    title: 'EVALUATION_UNSEALED',
    sentence: 'The comparison was not sealed, so no number from it is claim-eligible.',
    action: 'Choose a sealed pair',
    owner: 'panel-boundary',
  },
  {
    surface: 'Deploy',
    kind: 'error',
    title: 'ENVELOPE_WIDER_THAN_MODEL',
    sentence: 'The envelope declares a range the model does not have, so arming is refused.',
    action: 'Validate against the model',
    owner: 'surface',
  },
];

/** The four surfaces that do work: only they can be loading or part-way through it. */
const BUSY: readonly SurfaceStateRow[] = [
  {
    surface: 'Project',
    kind: 'loading',
    title: 'Reading the folder',
    sentence: 'Counting what is here: robot, dataset, runs and the checks over them.',
    action: 'Stop',
    owner: 'surface',
  },
  {
    surface: 'Data',
    kind: 'partial',
    title: 'Reading the dataset',
    sentence: 'Counting episodes in two files.',
    action: 'Stop',
    owner: 'surface',
  },
  {
    surface: 'Train',
    kind: 'loading',
    title: 'Rehearsing the fit',
    sentence: 'Seven rows, read inside a thirty second budget.',
    action: 'Stop',
    owner: 'surface',
  },
  {
    surface: 'Evaluate',
    kind: 'partial',
    title: 'Reading the evaluations',
    sentence: 'Three of nine sealed comparisons read.',
    action: 'Stop',
    owner: 'surface',
  },
];

export const SURFACE_STATES: readonly SurfaceStateRow[] = [...EMPTY, ...ERROR, ...BUSY];

/** Every surface the product claims, in the order the contract table names them. */
export const SURFACES: readonly string[] = ['Project', 'Code', 'Data', 'Worlds', 'Train', 'Inspect', 'Evaluate', 'Deploy'];

export function rowsOfKind(kind: SurfaceStateKind): readonly SurfaceStateRow[] {
  return SURFACE_STATES.filter((row) => row.kind === kind);
}
