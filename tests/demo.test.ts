// @vitest-environment node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDiagnostic } from '../src/main/ai/diagnostic.ts';
import { judgeChange, parseChange } from '../src/main/ai/repair.ts';
import { keysReadFrom } from '../src/main/ai/schema.ts';
import { runDemoPass } from '../src/main/demo/index.ts';

const FIXTURE = 'fixtures/demo';
const SOURCE = path.join(FIXTURE, 'source/train_diffusion_unet_image_workspace.py');

describe('the demo fixture', () => {
  it('is a real diffusion_policy config with a real CUDA diagnostic and no network', async () => {
    const config = await readFile(path.join(FIXTURE, 'config/train_diffusion_unet_real_image_workspace.yaml'), 'utf8');
    expect(config).toContain('_target_: diffusion_policy.workspace.train_diffusion_unet_image_workspace');
    expect(config).toContain('policy:');

    const log = await readFile(path.join(FIXTURE, 'log/2025-11-25/14-02-11_pusht_image.log'), 'utf8');
    expect(log).toContain('Expected all tensors to be on the same device');
    expect(log).toContain('train_diffusion_unet_image_workspace.py');
    expect(parseDiagnostic(log).kind).toBe('device-mismatch');
  });

  it('ships the workspace class, so the schema comes from the code and not from a guess', async () => {
    const source = await readFile(SOURCE, 'utf8');
    const keys = keysReadFrom(source);
    expect(keys.has('training.device')).toBe(true);
    const line = source.split('\n').findIndex((text) => text.includes('cfg.training.device')) + 1;
    expect(line).toBe(132);
  });

  it('makes its first canned proposal wrong on purpose, and the product refuses it', async () => {
    const keys = keysReadFrom(await readFile(SOURCE, 'utf8'));
    const wrong = parseChange(await readFile(path.join(FIXTURE, 'proposals/wrong-key.json'), 'utf8'));
    expect(wrong.change?.key).toBe('training.devcie');
    expect(keys.has(wrong.change!.key)).toBe(false);

    const outcome = judgeChange(wrong.change!, keys);
    expect(outcome.renders).toBe(false);
    expect(outcome.refusal).toMatch(/it reads training\.device/);
  });

  it('retargets to the key the code reads, and that one closes the diagnostic', async () => {
    const keys = keysReadFrom(await readFile(SOURCE, 'utf8'));
    const right = parseChange(await readFile(path.join(FIXTURE, 'proposals/retargeted.json'), 'utf8'));
    const outcome = judgeChange(right.change!, keys);
    expect(outcome.renders).toBe(true);
    expect(outcome.changes[0]?.key).toBe('training.device');
    expect(outcome.changes[0]?.to).toBe('cuda');
  });
});

describe('the demo pass', () => {
  it('refuses, retargets, closes, and writes no egress row', async () => {
    const report = await runDemoPass(FIXTURE);
    expect(report.wrongKey.refused).toBe(true);
    expect(report.wrongKey.reason).toMatch(/refused before the card rendered/);
    expect(report.retargeted.renders).toBe(true);
    expect(report.retargeted.closes).toBe(true);
    expect(report.egressRows).toBe(0);
    expect(report.diagnostic).toBe('device-mismatch');
  });

  it('is deterministic: two passes give the same report', async () => {
    const first = await runDemoPass(FIXTURE);
    const second = await runDemoPass(FIXTURE);
    expect(second).toEqual(first);
  });
});
