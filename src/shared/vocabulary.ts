/**
 * The vocabulary join: what the robot's model has, what the dataset records, what a
 * `modality.json` carves out of it, and what a policy is configured to read — held against
 * each other, because nothing else does.
 *
 * The failure this prevents is silent by construction. Six names in the dataset, seven
 * joints in the model, a policy configured for seven inputs: the mismatch completes, the
 * loss curve looks plausible, and nothing raises. So the join never prints "mismatch". It
 * says which component owns no position, and where in the two lists a name diverges, with
 * the position named.
 *
 * Nothing here touches a file. `src/main/vocabulary` reads the model, the dataset's
 * `meta/info.json` and the `modality.json`, and this module is the arithmetic and the
 * sentences over what those files say, so the join is testable without a folder on disk.
 *
 * Indices are the files' own: a component is `[start, end)` exactly as `modality.json`
 * writes it, and a sentence that names a position names the number a person would find in
 * the file rather than the one a program counts from zero.
 */

export interface RobotVocabulary {
  readonly source: 'urdf' | 'mjcf';
  /** The joints a policy commands, in the model's own order: fixed and free joints are not commands. */
  readonly joints: readonly string[];
}

export interface DatasetVocabulary {
  /** `observation.state`'s names, when the dataset states them. */
  readonly names: readonly string[] | null;
  /** How many numbers `observation.state` holds, from its shape. */
  readonly width: number | null;
}

export interface ModalityComponent {
  readonly name: string;
  /** Inclusive, as in the file. */
  readonly start: number;
  /** Exclusive, as in the file. */
  readonly end: number;
}

export interface VocabularyRow {
  /** One based, so it is the position a person counting in the file would say. */
  readonly index: number;
  readonly joint: string | null;
  readonly name: string | null;
  readonly component: string | null;
  /** True when the two names are the same, or when only one of them exists. */
  readonly agrees: boolean;
}

export interface VocabularyJoin {
  readonly rows: readonly VocabularyRow[];
  readonly width: number;
  /** True when there is nothing to say: `sentences` is empty. */
  readonly agrees: boolean;
  readonly sentences: readonly string[];
}

export interface VocabularyJoinInputs {
  readonly model: RobotVocabulary | null;
  readonly dataset: DatasetVocabulary | null;
  readonly modality: readonly ModalityComponent[] | null;
  readonly policyInputs: number | null;
}

const WORDS = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
] as const;

function count(n: number): string {
  return WORDS[n] ?? String(n);
}

function list(names: readonly string[]): string {
  const quoted = names.map((name) => `\`${name}\``);
  if (quoted.length <= 1) return quoted.join('');
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

/** The component that owns a zero based position, or null when none does. */
function owner(components: readonly ModalityComponent[], index: number): string | null {
  return components.find((component) => component.start <= index && index < component.end)?.name ?? null;
}

/**
 * The join itself. Every sentence it prints is a thing a person can act on: a joint no
 * component carries, a name that diverges at a position, a width the policy reads past the
 * end of. Silence means the four lists are the same list.
 */
export function joinVocabulary(inputs: VocabularyJoinInputs): VocabularyJoin {
  const { model, dataset, modality, policyInputs } = inputs;
  const joints = model?.joints ?? [];
  const names = dataset?.names ?? [];
  const components = modality ?? [];
  const sliced = components.length > 0 ? Math.max(...components.map((component) => component.end)) : null;
  const stateWidth = sliced ?? dataset?.width ?? null;
  const width = Math.max(joints.length, names.length, dataset?.width ?? 0, sliced ?? 0, policyInputs ?? 0);
  const sentences: string[] = [];

  const rows: VocabularyRow[] = [];
  for (let index = 0; index < width; index += 1) {
    const joint = joints[index] ?? null;
    const name = names[index] ?? null;
    rows.push({
      index: index + 1,
      joint,
      name,
      component: owner(components, index),
      agrees: joint === null || name === null || joint === name,
    });
  }

  if (!model) {
    sentences.push('there is no robot model in this project, so the dataset names are held against nothing');
  } else if (joints.length === 0) {
    sentences.push(`the ${model.source === 'urdf' ? 'URDF' : 'MJCF'} declares no joint a policy commands, so the model states no vocabulary`);
  }
  if (!dataset) {
    sentences.push('there is no dataset here, so no names are held against the model');
  } else if (names.length === 0) {
    sentenceForUnnamedDataset(dataset, sentences);
  }

  if (components.length > 0) {
    const gap = firstUncovered(components);
    if (gap !== null) {
      sentences.push(`no component covers position ${gap}: the slices before it end at ${gap} and the next starts at ${nextStart(components, gap)}`);
    }
  } else if (dataset && model) {
    sentences.push('there is no modality.json, so positions are compared by index and no component is named');
  }

  if (sliced !== null && joints.length > sliced) {
    const unowned = joints.slice(sliced);
    sentences.push(
      `the slices describe ${count(sliced)} position${sliced === 1 ? '' : 's'} and the model has ${count(joints.length)} joints, so ${list(unowned)} ${unowned.length === 1 ? 'is' : 'are'} in no component and a policy reading the sliced vector never sees ${unowned.length === 1 ? 'it' : 'them'}`,
    );
  } else if (sliced !== null && model !== null && sliced > joints.length) {
    sentences.push(
      `the slices describe ${count(sliced)} positions and the model has ${count(joints.length)} joints, so position ${joints.length + 1} is a column no joint writes`,
    );
  }

  if (sliced !== null && dataset && dataset.width !== null && dataset.width !== sliced) {
    sentences.push(
      `the dataset records ${count(dataset.width)} number${dataset.width === 1 ? '' : 's'} in observation.state and the slices describe ${count(sliced)}`,
    );
  }

  if (policyInputs !== null && stateWidth !== null && policyInputs !== stateWidth) {
    sentences.push(
      policyInputs > stateWidth
        ? `the policy is configured for ${count(policyInputs)} inputs and the state vector holds ${count(stateWidth)}, so training reads ${count(policyInputs - stateWidth)} column${policyInputs - stateWidth === 1 ? '' : 's'} that neither the dataset nor the model has`
        : `the policy is configured for ${count(policyInputs)} inputs and the state vector holds ${count(stateWidth)}, so position ${policyInputs + 1} and past it reach nothing`,
    );
  }

  const divergent = rows.filter((row) => !row.agrees);
  if (divergent.length > 0) {
    const named = divergent.slice(0, 3).map((row) => `position ${row.index} is \`${row.name}\` in the dataset and \`${row.joint}\` in the model`);
    const rest = divergent.length > named.length ? `, and ${count(divergent.length - named.length)} more` : '';
    sentences.push(
      `${count(divergent.length)} position${divergent.length === 1 ? '' : 's'} ${divergent.length === 1 ? 'disagrees' : 'disagree'} between the model and the dataset: ${named.join('; ')}${rest}`,
    );
  }

  return { rows, width, agrees: sentences.length === 0, sentences };
}

function sentenceForUnnamedDataset(dataset: DatasetVocabulary, sentences: string[]): void {
  if (dataset.width === null) {
    sentences.push('the dataset states neither names nor a width for observation.state, so its vocabulary is unknown rather than empty');
    return;
  }
  sentences.push(
    `the dataset states no names for its ${count(dataset.width)} positions, so only widths can be compared and a renamed joint stays invisible`,
  );
}

/** The first position no component covers, scanning from zero. */
function firstUncovered(components: readonly ModalityComponent[]): number | null {
  const sorted = [...components].sort((a, b) => a.start - b.start);
  let at = 0;
  for (const component of sorted) {
    if (component.start > at) return at;
    at = Math.max(at, component.end);
  }
  return null;
}

function nextStart(components: readonly ModalityComponent[], gap: number): number {
  return [...components].sort((a, b) => a.start - b.start).find((component) => component.start > gap)?.start ?? gap;
}

/**
 * The joints of a URDF that a policy commands, in the order the file declares them. A
 * fixed joint is structure and a floating joint is a free body, so neither is a command —
 * and the names still matter, which is why this reads names rather than building a chain:
 * a model whose kinematic tree this reader would refuse still states a vocabulary.
 */
export function jointsFromUrdf(xml: string): string[] {
  const joints: string[] = [];
  for (const match of xml.matchAll(/<joint\b([^>]*)>/g)) {
    const attributes = match[1] ?? '';
    const name = attribute(attributes, 'name');
    const type = attribute(attributes, 'type');
    if (name === null || type === null) continue;
    if (type === 'fixed' || type === 'floating' || type === 'planar') continue;
    joints.push(name);
  }
  return joints;
}

/**
 * The joints an MJCF model actuates, in actuator order. MuJoCo's own compiler is what says
 * exactly what the simulator sees, and it is a Python package this build may not assume, so
 * the honest subset is `<actuator>`'s references — the joints a controller writes to. A
 * model with no actuator block falls back to its named joints, and a `freejoint`, which has
 * no name and no command, is never one of them.
 */
export function jointsFromMjcf(xml: string): string[] {
  const actuator = /<actuator\b[^>]*>([\s\S]*?)<\/actuator>/.exec(xml);
  if (actuator) {
    const joints: string[] = [];
    for (const match of (actuator[1] ?? '').matchAll(/<(motor|position|velocity|general|intvelocity)\b([^>]*)>/g)) {
      const name = attribute(match[2] ?? '', 'joint');
      if (name !== null) joints.push(name);
    }
    if (joints.length > 0) return joints;
  }
  const joints: string[] = [];
  for (const match of xml.matchAll(/<joint\b([^>]*)>/g)) {
    const attributes = match[1] ?? '';
    if (attribute(attributes, 'type') === 'free') continue;
    const name = attribute(attributes, 'name');
    if (name !== null) joints.push(name);
  }
  return joints;
}

function attribute(attributes: string, key: string): string | null {
  return new RegExp(`\\b${key}\\s*=\\s*"([^"]*)"`).exec(attributes)?.[1] ?? null;
}

/**
 * The components a `modality.json` declares, as `start` and `end` pairs in the file's own
 * numbering. Anything that is not an object with two numbers is not a slice, and is left
 * out rather than read as zero — a slice invented from silence is a position claimed by a
 * component nobody wrote.
 */
export function readModality(text: string): ModalityComponent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`modality.json is not valid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  const state = isRecord(parsed) ? parsed['state'] : undefined;
  if (!isRecord(state)) return [];
  const components: ModalityComponent[] = [];
  for (const [name, value] of Object.entries(state)) {
    if (!isRecord(value)) continue;
    const start = value['start'];
    const end = value['end'];
    if (typeof start !== 'number' || typeof end !== 'number' || end <= start) continue;
    components.push({ name, start, end });
  }
  return components.sort((a, b) => a.start - b.start);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
