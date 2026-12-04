/**
 * A new dataset version without some episodes (K31, M2), written by LeRobot's own editor.
 *
 * LeRobot 0.7.0 ships `lerobot-edit-dataset --operation.type delete_episodes`, which rewrites the
 * parquet, the episode metadata, the video offsets and the statistics consistently. Kepler does not
 * re-implement that: it builds the exact command, runs it with the local LeRobot environment where
 * one exists (Apple Silicon, Linux), and otherwise hands the command over to run elsewhere. The
 * source folder is never edited; the new version is a sibling folder.
 *
 * Trimming idle frames off an episode's ends has no LeRobot operation in 0.7.0, so it is not offered
 * here: a Kepler-written v3 rewrite that LeRobot has never loaded would be a dataset nobody checked.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { usableEnvironment } from '../env/index.ts';
import { LEROBOT_ENV_FOLDER, localLerobotSupport } from '../../shared/environment.ts';

export interface NewVersionPlan {
  readonly source: string;
  readonly target: string;
  readonly episodes: readonly number[];
  /** The command as a person would type it. */
  readonly command: string;
  readonly argv: readonly string[];
}

/** The sibling folder a version is written to: `<name>-without-<n>`, never the source itself. */
export function versionFolder(source: string, dropped: number): string {
  const clean = source.replace(/[\\/]+$/, '');
  return path.join(path.dirname(clean), `${path.basename(clean)}-without-${String(dropped)}`);
}

export function planNewVersion(source: string, episodes: readonly number[]): NewVersionPlan {
  const unique = [...new Set(episodes.filter((value) => Number.isInteger(value) && value >= 0))].sort((a, b) => a - b);
  if (unique.length === 0) throw new Error('Name at least one episode to leave out.');
  const target = versionFolder(source, unique.length);
  const repo = `local/${path.basename(source.replace(/[\\/]+$/, ''))}`;
  const argv = [
    '-m',
    'lerobot.scripts.lerobot_edit_dataset',
    `--repo_id=${repo}`,
    `--root=${source}`,
    `--new_repo_id=${repo}-without-${String(unique.length)}`,
    `--new_root=${target}`,
    '--operation.type=delete_episodes',
    `--operation.episode_indices=[${unique.join(', ')}]`,
  ];
  const quote = (value: string): string => (/^[\w./=:-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`);
  return { source, target, episodes: unique, argv, command: ['lerobot-edit-dataset', ...argv.slice(2).map(quote)].join(' ') };
}

export interface NewVersionAnswer {
  readonly written: boolean;
  readonly folder: string | null;
  readonly command: string;
  readonly sentence: string;
}

/** Run the plan with this machine's LeRobot, or say where it can run and give the command. */
export async function writeNewVersion(
  userData: string,
  plan: NewVersionPlan,
  options: { readonly platform?: string; readonly python?: string | null } = {},
): Promise<NewVersionAnswer> {
  const support = localLerobotSupport(options.platform ?? `${process.platform}-${process.arch}`);
  const python = options.python !== undefined ? options.python : await usableEnvironment(userData, LEROBOT_ENV_FOLDER);
  if (!support.ok || python === null) {
    return {
      written: false,
      folder: null,
      command: plan.command,
      sentence: !support.ok
        ? `${support.sentence.replace(/; use Kaggle\.$/, '')}, so the new version is the command below: run it where LeRobot 0.7.0 is installed.`
        : 'LeRobot is not set up on this machine yet (it is installed by the first local model test); run the command below where it is.',
    };
  }
  const code = await new Promise<number>((resolve) => {
    const child = spawn(python, [...plan.argv], { stdio: 'ignore' });
    child.on('error', () => resolve(127));
    child.on('close', (exit) => resolve(exit ?? 1));
  });
  return code === 0
    ? {
        written: true,
        folder: plan.target,
        command: plan.command,
        sentence: `A new version without ${String(plan.episodes.length)} episodes is at ${plan.target}; the original is untouched.`,
      }
    : { written: false, folder: null, command: plan.command, sentence: `LeRobot's editor exited ${String(code)}; the original is untouched and nothing was written.` };
}
