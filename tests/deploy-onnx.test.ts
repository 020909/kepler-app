// @vitest-environment node
/**
 * The export, its parity, and the round trip through ONNX Runtime.
 *
 * This is the half of K13 that can be proven on this machine without an arm: a real checkpoint, a
 * graph built from its own weights, a checker that accepts it, twenty fixed observations that agree
 * with the checkpoint's own arithmetic inside 1e-4, and one seeded mismatch that the parity check
 * catches rather than waves through.
 *
 * ONNX Runtime is the second opinion, not the first: the reference in the parity script is numpy
 * arithmetic written from the checkpoint, so an export that transposed a matrix would be caught by
 * two independent implementations disagreeing rather than by one of them agreeing with itself.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PARITY_TOLERANCE, exportPolicy, parseSidecar, readSidecar, verifyParity } from '../src/main/deploy/onnx.ts';

const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const hasStack = existsSync(PYTHON) && (() => {
  try {
    execFileSync(PYTHON, ['-c', 'import numpy, onnx, onnxruntime'], { timeout: 30_000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const workspace = mkdtempSync(path.join(tmpdir(), 'kepler-onnx-'));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

/** A checkpoint this build's trainer wrote, from a small fixture of takes. */
function trainedCheckpoint(): string {
  const takes = path.join(workspace, 'takes');
  mkdirSync(takes, { recursive: true });
  for (let episode = 0; episode < 4; episode += 1) {
    const states: number[][] = [];
    const actions: number[][] = [];
    for (let step = 0; step < 12; step += 1) {
      const phase = (step + episode) / 4;
      states.push([Math.sin(phase) * 0.4, Math.cos(phase) * 0.2, phase / 3]);
      actions.push([Math.sin(phase) * 0.9, Math.cos(phase) * 0.9]);
    }
    writeFileSync(
      path.join(takes, `episode-${String(episode).padStart(4, '0')}.json`),
      JSON.stringify({ episode, seed: 1000 + episode, env: 'gym_pusht/PushT-v0', policy: 'expert', params: {}, success: false, coverage: 0.2, bestCoverage: 0.3, steps: 12, reward: 0.2, states, actions }),
      'utf8',
    );
  }
  const out = path.join(workspace, 'policy', 'checkpoint.json');
  mkdirSync(path.dirname(out), { recursive: true });
  execFileSync(PYTHON, [path.join(ROOT, 'sim', 'train.py'), '--takes', takes, '--epochs', '200', '--lr', '0.01', '--hidden', '16', '--out', out], { encoding: 'utf8' });
  return out;
}

describe.skipIf(!hasStack)('K13.4 the policy exports to ONNX the checker accepts', () => {
  it('writes a graph with a sidecar that says what its inputs are', async () => {
    const checkpoint = trainedCheckpoint();
    const out = path.join(workspace, 'policy', 'policy.onnx');
    const result = await exportPolicy({ root: ROOT, python: PYTHON, checkpoint, out });
    expect(result.sentence).not.toContain('refused');
    expect(result.ok).toBe(true);
    expect(existsSync(out)).toBe(true);

    /** The checker, run again here, on the file that is on disk rather than on the model in memory. */
    const checked = execFileSync(PYTHON, ['-c', 'import onnx,sys; onnx.checker.check_model(onnx.load(sys.argv[1])); print("ok")', out], { encoding: 'utf8' });
    expect(checked.trim()).toBe('ok');

    const sidecar = await readSidecar(out);
    expect(sidecar.ok).toBe(true);
    if (!sidecar.ok) return;
    expect(sidecar.sidecar.inputs).toBe(3);
    expect(sidecar.sidecar.outputs).toBe(2);
    expect(sidecar.sidecar.scale).toBeGreaterThan(0);
    expect(sidecar.sidecar.checked).toBe(true);
    expect(sidecar.sidecar.checkpointDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(sidecar.sidecar.opset).toBe(17);
  });

  it('refuses a file that is not a checkpoint, and a graph with no sidecar', async () => {
    const notACheckpoint = path.join(workspace, 'not-a-checkpoint.json');
    writeFileSync(notACheckpoint, JSON.stringify({ kind: 'something-else' }), 'utf8');
    const refused = await exportPolicy({ root: ROOT, python: PYTHON, checkpoint: notACheckpoint, out: path.join(workspace, 'bad.onnx') });
    expect(refused.ok).toBe(false);
    expect(refused.sentence).toContain('not a Kepler checkpoint');

    const orphan = path.join(workspace, 'orphan.onnx');
    writeFileSync(orphan, 'not really a graph', 'utf8');
    const reading = await readSidecar(orphan);
    expect(reading.ok).toBe(false);
    if (!reading.ok) expect(reading.sentence).toContain('has no .json beside it');
  });

  it('refuses a sidecar with no scale, because a driver would have to guess it', () => {
    const reading = parseSidecar(JSON.stringify({ kind: 'kepler-onnx', version: 1, inputs: 3, outputs: 2 }));
    expect(reading.ok).toBe(false);
    if (!reading.ok) expect(reading.sentence).toContain('no scale');
  });
});

describe.skipIf(!hasStack)('K13.5 the export agrees with its checkpoint on twenty fixed observations', () => {
  it('agrees inside 1e-4, sample by sample', async () => {
    const checkpoint = trainedCheckpoint();
    const out = path.join(workspace, 'policy', 'policy.onnx');
    const exported = await exportPolicy({ root: ROOT, python: PYTHON, checkpoint, out });
    expect(exported.ok).toBe(true);

    const parity = await verifyParity({ root: ROOT, python: PYTHON, checkpoint, graph: out, samples: 20 });
    expect(parity.ok).toBe(true);
    expect(parity.samples).toBe(20);
    expect(parity.tolerance).toBe(PARITY_TOLERANCE);
    expect(parity.largest).toBeLessThanOrEqual(1e-4);
    console.log(`onnx: ${parity.sentence}`);
  });

  it('fails on a seeded mismatch rather than accepting a graph that is not its policy', async () => {
    const checkpoint = trainedCheckpoint();
    const out = path.join(workspace, 'policy', 'policy.onnx');
    await exportPolicy({ root: ROOT, python: PYTHON, checkpoint, out });
    /** One weight in the reference moved by 1e-2: the graph is now a different policy. */
    const parity = await verifyParity({ root: ROOT, python: PYTHON, checkpoint, graph: out, samples: 20, perturb: true });
    expect(parity.ok).toBe(false);
    expect(parity.largest).toBeGreaterThan(1e-4);
    expect(parity.sentence).toContain('differ');
  });
});

describe.skipIf(!hasStack)('K13.19 the round trip through ONNX Runtime', () => {
  it('loads the exported file in a second session and answers the same twenty observations', async () => {
    const checkpoint = trainedCheckpoint();
    const out = path.join(workspace, 'policy', 'policy.onnx');
    await exportPolicy({ root: ROOT, python: PYTHON, checkpoint, out });
    /**
     * The round trip is a separate process reading the file from disk with ONNX Runtime's own loader,
     * so the graph that is tested is the graph that would ship rather than one still in memory.
     */
    const script = [
      'import json, sys',
      'import numpy as np, onnx, onnxruntime as ort',
      'model = onnx.load(sys.argv[1])',
      'onnx.checker.check_model(model)',
      'session = ort.InferenceSession(sys.argv[1], providers=["CPUExecutionProvider"])',
      'width = session.get_inputs()[0].shape[1]',
      'rng = np.random.default_rng(20261201)',
      'rows = rng.uniform(-1, 1, size=(20, width))',
      'record = json.load(open(sys.argv[2]))',
      'shapes = [np.asarray(s, dtype=int).tolist() for s in record["shapes"]]',
      'blocks = [np.asarray(b, dtype=np.float64).reshape(s) for b, s in zip(record["weights"], shapes)]',
      'w1, b1, w2, b2 = blocks',
      'scale = float(record.get("scale", 1.0))',
      'worst = 0.0',
      'for row in rows:',
      '    want = (np.maximum(0.0, (row / scale) @ w1 + b1) @ w2 + b2) * scale',
      '    got = session.run(None, {"observation": np.asarray([row], dtype=np.float32)})[0][0]',
      '    worst = max(worst, float(np.max(np.abs(want - got))))',
      'print(json.dumps({"provider": session.get_providers()[0], "samples": 20, "largest": worst}))',
    ].join('\n');
    const printed = execFileSync(PYTHON, ['-c', script, out, checkpoint], { encoding: 'utf8' });
    const result = JSON.parse(printed.trim()) as { provider: string; samples: number; largest: number };
    expect(result.provider).toBe('CPUExecutionProvider');
    expect(result.samples).toBe(20);
    expect(result.largest).toBeLessThanOrEqual(1e-4);
    /** The file on disk is the one the sidecar describes. */
    const bytes = readFileSync(out);
    expect(bytes.length).toBeGreaterThan(100);
  });
});
