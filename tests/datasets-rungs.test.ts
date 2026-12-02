// @vitest-environment node
/**
 * The two intake rungs, tested on the thing that is actually missing from them: a clock.
 *
 * An RLDS shard as DROID publishes it has no timestamp per step, and a rosbag2 recording with a
 * `/clock` topic has two clocks and no mapping. Both used to be papered over — a default of ten
 * frames a second in one place, the receipt time in the other — and both are refusals here.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { reportClocks, rldsRate } from '../src/main/data/rungs.ts';

const ROOT = path.resolve(__dirname, '..');
const scratch = mkdtempSync(path.join(tmpdir(), 'kepler-rungs-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('K11.11 the RLDS rung refuses a shard with no rate', () => {
  it('names fps when the shard declares none and none was declared for it', () => {
    const reading = rldsRate({ shard: 'droid/shard-00000.tfrecord' });
    expect(reading.ok).toBe(false);
    if (reading.ok) return;
    expect(reading.field).toBe('fps');
    expect(reading.sentence).toContain('fps');
    expect(reading.sentence).toContain('refuses it rather than assuming a rate');
  });

  it('takes the rate the metadata declares, and marks a declared one as declared', () => {
    const stated = rldsRate({ shard: 'rt1/shard-0', metadata: { fps: 12.5 } });
    expect(stated).toMatchObject({ ok: true, fps: 12.5, source: 'metadata' });
    const declared = rldsRate({ shard: 'oxe/shard-0', metadata: { fps: null }, declaredFps: 3 });
    expect(declared).toMatchObject({ ok: true, fps: 3, source: 'declared' });
    if (declared.ok) expect(declared.sentence).toContain('frame_index / 3');
    /** A rate of zero or a negative one is not a rate and does not become one. */
    expect(rldsRate({ shard: 'x', declaredFps: 0 }).ok).toBe(false);
    expect(rldsRate({ shard: 'x', metadata: { fps: -4 } }).ok).toBe(false);
  });

  it('the converter refuses to run without one rather than defaulting it', () => {
    const script = path.join(ROOT, 'scripts', 'rlds-convert.py');
    expect(existsSync(script)).toBe(true);
    const python = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
    if (!existsSync(python)) {
      console.log(`not judged: no interpreter at ${python}`);
      return;
    }
    let failure: string | null = null;
    try {
      execFileSync(python, [script, '--input', scratch, '--out', path.join(scratch, 'out')], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      const caught = error as { stderr?: string; stdout?: string };
      failure = `${caught.stderr ?? ''}${caught.stdout ?? ''}`;
    }
    expect(failure).not.toBeNull();
    expect(failure ?? '').toContain('no --fps was declared');
  });
});

describe('K11.12 rosbag2 reports every clock it recorded', () => {
  const jointStates = { name: '/joint_states', type: 'sensor_msgs/msg/JointState', count: 900 };

  it('reports two domains and the missing mapping when the bag recorded /clock', () => {
    const report = reportClocks([jointStates, { name: '/clock', type: 'rosgraph_msgs/msg/Clock', count: 1800 }]);
    expect(report.domains.map((domain) => domain.id)).toEqual(['system', 'sim']);
    /** The receipt column covers every message in the bag, the clock's own included. */
    expect(report.domains[0]!.messages).toBe(2700);
    expect(report.domains[1]!.messages).toBe(1800);
    expect(report.mapping).toBe('missing');
    expect(report.episodeClock).toBe('unmapped');
    expect(report.sentence).toContain('two clocks');
    expect(report.sentence).toContain('no mapping');
  });

  it('reports one domain when the bag has only the machine’s clock', () => {
    const report = reportClocks([jointStates]);
    expect(report.domains).toHaveLength(1);
    expect(report.mapping).toBe('single');
    expect(report.episodeClock).toBe('system');
    expect(report.sentence).toContain('one clock');
  });

  it('reports a declared mapping when one is declared, and which clock the episodes use', () => {
    const report = reportClocks([jointStates, { name: '/clock', type: 'rosgraph_msgs/msg/Clock', count: 1800 }], {
      mapping: { episodeClock: 'sim' },
    });
    expect(report.mapping).toBe('declared');
    expect(report.episodeClock).toBe('sim');
    expect(report.sentence).toContain('mapped by declaration');
  });
});
