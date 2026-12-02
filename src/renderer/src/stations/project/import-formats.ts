/**
 * The four things Kepler can import, what each one needs, and what it will claim afterwards.
 *
 * An import wizard is where a product is most tempted to promise. So each format declares the
 * fields it needs, states the result in the same words the Project surface will use later, and
 * carries the thing it cannot promise in a warning beside the confirm. A person should be able to
 * read the expected-result panel and know exactly what will be true when the import finishes.
 */
export type ImportFormatId = 'urdf' | 'mjcf' | 'lerobot' | 'rosbag2';

export interface ImportField {
  readonly key: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly required: boolean;
}

export interface ImportFormat {
  readonly id: ImportFormatId;
  readonly label: string;
  readonly fields: readonly ImportField[];
  /** What the import produces, in the words the capability report will use. */
  readonly expected: string;
  /** What it will not establish, said before the confirm rather than after. */
  readonly warning: string;
}

const path = (key: string, label: string, placeholder: string): ImportField => ({ key, label, placeholder, required: true });

export const IMPORT_FORMATS: readonly ImportFormat[] = [
  {
    id: 'urdf',
    label: 'URDF',
    fields: [path('path', 'URDF file', '/lab/arm/robot.urdf'), { key: 'base', label: 'Base link', placeholder: 'base_link', required: false }],
    expected: 'One embodiment with the joint tree, limits and conventions read statically. Joints appear in the inspector with their source line.',
    warning: 'Meshes are not loaded in this pass, so a link with no collision shape is reported rather than drawn.',
  },
  {
    id: 'mjcf',
    label: 'MJCF',
    fields: [path('path', 'MJCF file', '/lab/arm/robot.xml')],
    expected: 'One embodiment with the kinematic tree and the actuated joints read statically, plus the capability rows an MJCF can support.',
    warning: 'Plugins and custom actuators are reported as unsupported rather than guessed at.',
  },
  {
    id: 'lerobot',
    label: 'LeRobot v3 dataset',
    fields: [path('path', 'Dataset folder', '/lab/data/pusht'), { key: 'task', label: 'Task filter', placeholder: 'push the cube', required: false }],
    expected: 'An episode list with each episode\'s task, length and the revision it was read from. Nothing is copied or converted.',
    warning: 'A dataset with no per-episode success field leaves the outcome column unmeasured, not filled in.',
  },
  {
    id: 'rosbag2',
    label: 'rosbag2',
    fields: [path('path', 'Bag folder', '/lab/bags/take-3'), path('topics', 'Camera topics', '/camera/image_raw')],
    expected: 'A take table with one row per recorded take and the message counts the bag actually holds.',
    warning: 'This reads MCAP metadata only. A bag without metadata is reported, not indexed by hand.',
  },
];

export function formatById(id: ImportFormatId): ImportFormat {
  const format = IMPORT_FORMATS.find((candidate) => candidate.id === id);
  if (format === undefined) throw new Error(`Unknown import format: ${id}`);
  return format;
}

/** Whether the confirm may be pressed: every required field has something in it. */
export function importReady(format: ImportFormat, values: Readonly<Record<string, string>>): { readonly ready: boolean; readonly missing: readonly string[] } {
  const missing = format.fields.filter((field) => field.required && (values[field.key] ?? '').trim() === '').map((field) => field.label);
  return { ready: missing.length === 0, missing };
}

/** The sentence a finished import prints, naming the format and the path it read. */
export function importSummary(format: ImportFormat, values: Readonly<Record<string, string>>): string {
  const where = values['path'] ?? 'the chosen path';
  return `${format.label} imported from ${where}. ${format.expected}`;
}
