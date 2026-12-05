/**
 * Launch plan (5 Dec 2026): what a person works with, asked once on first launch.
 *
 * Kepler is for all of physical AI; LeRobot is one adapter. Teams mix stacks (ROS 2 on the robot,
 * Isaac for simulation, LeRobot or openpi for policies), so this is a set, not a mode: it changes what
 * Home shows first and nothing is hidden. Until a person answers, Home stays as it was.
 */
export type StackId = 'ros2' | 'isaac' | 'lerobot' | 'robomimic' | 'diffusion' | 'rlds' | 'openpi' | 'gr00t' | 'own';

export const STACKS: readonly { readonly id: StackId; readonly label: string; readonly hint: string }[] = [
  { id: 'ros2', label: 'ROS 2', hint: 'rosbag2 / MCAP recordings from a real or simulated robot' },
  { id: 'isaac', label: 'Isaac Lab / Sim', hint: "NVIDIA Isaac Lab, Isaac Sim or Isaac Lab-Arena evaluations" },
  { id: 'lerobot', label: 'LeRobot', hint: 'Hugging Face LeRobot datasets and policies' },
  { id: 'robomimic', label: 'robomimic / LIBERO', hint: 'HDF5 demonstrations (robomimic, LIBERO, ALOHA, DROID)' },
  { id: 'diffusion', label: 'Diffusion Policy / UMI', hint: 'Zarr replay buffers' },
  { id: 'rlds', label: 'Open X-Embodiment', hint: 'RLDS / TFDS shards' },
  { id: 'openpi', label: 'openpi', hint: "Physical Intelligence's pi0 / pi05 policy servers" },
  { id: 'gr00t', label: 'GR00T', hint: "NVIDIA Isaac GR00T's policy server" },
  { id: 'own', label: 'My own stack', hint: 'your own logs, simulator or eval script' },
];

const KEY = 'kepler:stacks';
const IDS = new Set<string>(STACKS.map((stack) => stack.id));

/** The saved answer, or null when the question has not been answered. */
export function readStacks(storage: Pick<Storage, 'getItem'> | undefined): readonly StackId[] | null {
  try {
    const raw = storage?.getItem(KEY);
    if (raw === null || raw === undefined) return null;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed.filter((one): one is StackId => typeof one === 'string' && IDS.has(one))) : null;
  } catch {
    return null;
  }
}

export function saveStacks(storage: Pick<Storage, 'setItem'> | undefined, stacks: readonly StackId[]): void {
  try {
    storage?.setItem(KEY, JSON.stringify([...new Set(stacks)].filter((one) => IDS.has(one))));
  } catch {
    // A refused store keeps the answer for this window only.
  }
}

/** What the first-launch scan found, as stacks to tick for the person. */
export function stacksFromScan(sources: readonly string[], labels: readonly string[]): StackId[] {
  const found = new Set<StackId>();
  const text = labels.join(' ').toLowerCase();
  if (/\bmcap\b|ros ?2|rosbag/.test(text)) found.add('ros2');
  if (/hdf5|robomimic|libero/.test(text)) found.add('robomimic');
  if (/zarr/.test(text)) found.add('diffusion');
  if (/rlds|tfrecord|open x/.test(text)) found.add('rlds');
  if (/lerobot/.test(text) || sources.some((one) => /lerobot/i.test(one))) found.add('lerobot');
  if (/isaac|arena|rsl_rl/.test(text)) found.add('isaac');
  return [...found];
}

export type HomeCard = 'real-model-test' | 'ros2-recording' | 'bad-episodes' | 'served-model' | 'import-results' | 'watch-run';

/** Per stack, the cards that show it something of its own first. */
const CARDS_FOR: Readonly<Record<StackId, readonly HomeCard[]>> = {
  ros2: ['ros2-recording', 'bad-episodes'],
  isaac: ['import-results', 'served-model'],
  lerobot: ['real-model-test', 'watch-run'],
  robomimic: ['bad-episodes', 'watch-run'],
  diffusion: ['bad-episodes', 'watch-run'],
  rlds: ['bad-episodes', 'served-model'],
  openpi: ['served-model', 'real-model-test'],
  gr00t: ['served-model', 'import-results'],
  own: ['import-results', 'bad-episodes'],
};

/**
 * Home's example cards for an answer: four, the real model test first (a real result one click
 * away), then each ticked stack's own cards in the order STACKS lists them. The SO-101 sentence demos
 * stay on Home only for LeRobot; for everyone else they are reachable from the composer, not shown.
 */
export function homeCards(stacks: readonly StackId[]): { readonly cards: readonly HomeCard[]; readonly simDemos: boolean } {
  const ordered = STACKS.map((stack) => stack.id).filter((id) => stacks.includes(id));
  const cards: HomeCard[] = ['real-model-test'];
  for (const id of ordered) for (const card of CARDS_FOR[id]) if (!cards.includes(card)) cards.push(card);
  for (const fallback of ['bad-episodes', 'watch-run', 'import-results', 'served-model'] as const) if (!cards.includes(fallback)) cards.push(fallback);
  return { cards: cards.slice(0, 4), simDemos: stacks.includes('lerobot') };
}
