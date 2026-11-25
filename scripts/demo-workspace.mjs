#!/usr/bin/env node
/**
 * Build the lab the four minutes read.
 *
 * The brief and the comparison both read a folder of runs, and the comparison refuses
 * unless two evaluations share their seeds — that is the whole point of the beat. So the
 * demo needs a workspace where the files state that fact, and it has to be built from
 * nothing on a stranger's machine rather than copied from one developer's scratch folder.
 *
 * The two evaluations are the same checkpoint's fifty and five hundred initial states:
 * the second run's seeds are exactly the first run's fifty seeds plus four hundred and
 * fifty more. No video, no network, no claims beyond what the files say.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const DEFAULT_ROOT = path.join(homedir(), '.capy/work/kepler-demo-workspace/lab');

function flag(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : path.resolve(process.argv[at + 1] ?? '');
}

const root = flag('out', DEFAULT_ROOT);
const FIRST_SEED = 1000;

function evaluation(rollouts, successes) {
  const perEpisode = Array.from({ length: rollouts }, (_, index) => ({
    episode_ix: index,
    sum_reward: index < successes ? 1 : 0,
    max_reward: 1,
    success: index < successes,
    seed: FIRST_SEED + index,
  }));
  return `${JSON.stringify(
    {
      per_episode: perEpisode,
      aggregated: {
        pc_success: Number(((successes / rollouts) * 100).toFixed(1)),
        eval_s: rollouts * 0.25,
      },
      video_paths: [],
    },
    null,
    2,
  )}\n`;
}

const TRAIN_CONFIG = `${JSON.stringify(
  {
    dataset: { repo_id: 'lerobot/pusht', revision: 'v3.0' },
    policy: { type: 'diffusion' },
    batch_size: 64,
    steps: 50_000,
    seed: 1000,
    resume: false,
    output_dir: 'outputs/train',
    eval: { freq: 5_000 },
  },
  null,
  2,
)}\n`;

async function write(relative, contents) {
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents);
  return target;
}

await write('outputs/train/2025-11-25/13-04-11_pusht_1/train_config.json', TRAIN_CONFIG);
const five = await write(
  'outputs/eval/2025-11-25/14-02-11_pusht_1/eval_info.json',
  evaluation(500, 300),
);
const fifty = await write(
  'outputs/eval/2025-11-25/16-30-00_pusht_1/eval_info.json',
  evaluation(50, 33),
);

console.log(`demo-workspace: ${root}`);
console.log(`demo-workspace: the five hundred at ${five}`);
console.log(`demo-workspace: the fifty at ${fifty}`);
