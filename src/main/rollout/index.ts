/**
 * The rollout's written evidence: the take files the runner leaves behind.
 *
 * The JSON lines say an episode finished; the take file says what the episode was. The launcher
 * keeps the last outcome so the record has something to show, and this reads the files, so a
 * screen can open an episode's states and actions without the runner still being alive.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export interface Take {
  readonly episode: number;
  readonly seed: number;
  readonly env: string;
  readonly policy: string;
  readonly success: boolean;
  /** The share of the goal region the episode ended covering. The loop's own number. */
  readonly coverage: number;
  /** The most of the goal it covered at any step, which the finish is read against. */
  readonly bestCoverage: number;
  /** The controller parameters the run actually used. */
  readonly params: Readonly<Record<string, number>>;
  readonly steps: number;
  readonly reward: number;
  readonly states: readonly (readonly number[])[];
  readonly actions: readonly (readonly number[])[];
  /** Where the file is, so a reader can say which take it is holding. */
  readonly path: string;
}

const isNumbers = (value: unknown): value is readonly number[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'number');

/**
 * One take, validated rather than trusted.
 *
 * A take written by a runner this application did not build is still a take, so every field a
 * screen draws is checked here. A file that does not carry them is a named refusal rather than a
 * blank row: the difference between "no episodes yet" and "an episode nobody can read" matters
 * when the number it feeds is the one being defended.
 */
export function parseTake(text: string, at: string): Take {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${path.basename(at)} is not JSON`);
  }
  const fields = parsed as Record<string, unknown>;
  const episode = fields['episode'];
  if (typeof episode !== 'number') throw new Error(`${path.basename(at)} names no episode`);
  const states = fields['states'];
  const actions = fields['actions'];
  if (!Array.isArray(states) || !states.every(isNumbers)) throw new Error(`${path.basename(at)} has no states`);
  if (!Array.isArray(actions) || !actions.every(isNumbers)) throw new Error(`${path.basename(at)} has no actions`);
  return {
    episode,
    seed: typeof fields['seed'] === 'number' ? fields['seed'] : 0,
    env: typeof fields['env'] === 'string' ? fields['env'] : '',
    policy: typeof fields['policy'] === 'string' ? fields['policy'] : '',
    success: fields['success'] === true,
    coverage: typeof fields['coverage'] === 'number' ? fields['coverage'] : 0,
    bestCoverage:
      typeof fields['bestCoverage'] === 'number'
        ? fields['bestCoverage']
        : typeof fields['coverage'] === 'number'
          ? fields['coverage']
          : 0,
    params: Object.fromEntries(
      Object.entries((fields['params'] ?? {}) as Record<string, unknown>).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    ),
    steps: typeof fields['steps'] === 'number' ? fields['steps'] : states.length,
    reward: typeof fields['reward'] === 'number' ? fields['reward'] : 0,
    states,
    actions,
    path: at,
  };
}

/** Every take in a directory, in episode order. A partially written file is not a take. */
export async function readTakes(directory: string): Promise<Take[]> {
  const names = await readdir(directory).catch(() => [] as string[]);
  const takes: Take[] = [];
  for (const name of names.filter((entry) => /^episode-\d+\.json$/.test(entry))) {
    const at = path.join(directory, name);
    takes.push(parseTake(await readFile(at, 'utf8'), at));
  }
  return takes.sort((left, right) => left.episode - right.episode);
}
