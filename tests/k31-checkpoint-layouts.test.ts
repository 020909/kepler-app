/**
 * K31: the watch's presets find checkpoints where each framework actually writes them, inside one
 * run's folder, and ignore the files beside them.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkpointsIn, patternRefusal } from '../src/main/watch/checkpoints.ts';
import { CHECKPOINT_LAYOUTS } from '../src/shared/checkpoint-layouts.ts';

/** Files as each framework writes them: three checkpoints, plus what else sits beside them. */
const LAYOUTS: Record<string, readonly string[]> = {
  lerobot: ['checkpoints/005000/pretrained_model/config.json', 'checkpoints/010000/pretrained_model/config.json', 'checkpoints/020000/pretrained_model/config.json', 'checkpoints/last'],
  'rsl-rl': ['model_500.pt', 'model_1000.pt', 'model_1500.pt', 'params/env.yaml', 'events.out.tfevents.1.host'],
  'diffusion-policy': ['checkpoints/epoch=0050-train_loss=0.041.ckpt', 'checkpoints/epoch=0100-train_loss=0.022.ckpt', 'checkpoints/epoch=0150-train_loss=0.019.ckpt', 'checkpoints/latest.ckpt'],
  openpi: ['1000/params/_METADATA', '2000/params/_METADATA', '29999/params/_METADATA', '2000/train_state/x', 'wandb_id.txt'],
  robomimic: ['models/model_epoch_50.pth', 'models/model_epoch_100_Lift_success_0.9.pth', 'models/model_epoch_150.pth', 'logs/log.txt'],
};

const STEPS: Record<string, string[]> = {
  lerobot: ['005000', '010000', '020000'],
  'rsl-rl': ['500', '1000', '1500'],
  'diffusion-policy': ['0050', '0100', '0150'],
  openpi: ['1000', '2000', '29999'],
  robomimic: ['50', '100', '150'],
};

describe('checkpoint layouts', () => {
  for (const layout of CHECKPOINT_LAYOUTS) {
    it(`finds ${layout.name} checkpoints and nothing else`, async () => {
      expect(patternRefusal(layout.pattern)).toBeNull();
      const run = mkdtempSync(path.join(tmpdir(), `kepler-layout-${layout.id}-`));
      for (const file of LAYOUTS[layout.id]!) {
        mkdirSync(path.dirname(path.join(run, file)), { recursive: true });
        writeFileSync(path.join(run, file), 'x');
      }
      const found = await checkpointsIn(run, { pattern: layout.pattern, requireConfig: false });
      expect(found.map((one) => one.step)).toEqual(STEPS[layout.id]);
    });
  }
});
