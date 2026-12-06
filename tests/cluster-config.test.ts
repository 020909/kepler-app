// @vitest-environment node
/**
 * A cluster config is a command waiting to run on another machine, so the tests are about the
 * boundary: validated fields only, no credential ever, deterministic text, and a dry run that
 * really is dry.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { clusterConfig, dryRunPlan, validateClusterSpec, type ClusterSpec } from '../src/main/remote/cluster.ts';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const isaac: ClusterSpec = {
  kind: 'isaac-lab',
  host: 'lab-gpu',
  workspace: '/srv/lab/kepler',
  jobName: 'reach-isaac',
  image: 'nvcr.io/nvidia/isaac-lab:2.3.0',
  datasets: ['/srv/data/b', '/srv/data/a'],
};

const newton: ClusterSpec = {
  kind: 'newton',
  host: 'alex@cluster.example.edu',
  workspace: '/home/alex/jobs/newton',
  jobName: 'newton-reach',
  module: 'newton.train',
};

describe('a cluster spec', () => {
  it('accepts two different kinds and canonicalises the dataset order', () => {
    const first = validateClusterSpec(isaac);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.spec.datasets).toEqual(['/srv/data/a', '/srv/data/b']);

    const second = validateClusterSpec(newton);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.spec.module).toBe('newton.train');
  });

  it('rejects a missing kind, image, module and job name by field', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ ...isaac, kind: undefined }, 'kind'],
      [{ ...isaac, image: undefined }, 'image'],
      [{ ...newton, module: undefined }, 'module'],
      [{ ...isaac, jobName: 'Bad Name' }, 'jobName'],
      [{ ...isaac, host: '' }, 'host'],
    ];
    for (const [value, field] of cases) {
      const answer = validateClusterSpec(value);
      expect(answer.ok).toBe(false);
      if (answer.ok) continue;
      expect(answer.field).toBe(field);
      expect(answer.sentence.length).toBeGreaterThan(10);
    }
  });

  it('rejects a token or secret rather than redacting it', () => {
    for (const value of [
      { ...isaac, token: 'hf_abcdefgh12345' },
      { ...isaac, image: 'nvcr.io/nvidia/isaac-lab:2.3.0?token=abc123' },
      { ...newton, module: 'newton.train', apiKey: 'sk-live-abcdefgh' },
      { ...newton, workspace: '/home/alex/api-key' },
    ]) {
      const answer = validateClusterSpec(value);
      expect(answer.ok, JSON.stringify(value)).toBe(false);
      if (answer.ok) continue;
      expect(answer.sentence).toMatch(/credential|not a cluster-spec field|syntax/);
    }
  });

  it('rejects paths that escape, are relative, or contain shell syntax', () => {
    for (const workspace of ['relative/jobs', '/srv/../../etc', '/srv/job; rm -rf /', '/srv/$(whoami)', '/srv/job`x`']) {
      const answer = validateClusterSpec({ ...newton, workspace });
      expect(answer.ok, workspace).toBe(false);
    }
  });

  it('generates deterministic JSON and a script with the launch command', () => {
    const first = clusterConfig(isaac);
    const second = clusterConfig({ ...isaac, datasets: ['/srv/data/a', '/srv/data/b'] });
    expect(first.json).toBe(second.json);
    expect(first.script).toBe(second.script);
    expect(first.json).toContain('"schema": "kepler.cluster/1"');
    expect(first.json).toContain('"isaac-lab"');
    expect(first.script).toContain("'apptainer' 'exec' '--nv'");
    expect(first.script).toContain('isaaclab.sh');
    expect(first.script).toContain('test -e');
  });

  it('never writes a credential into generated text', () => {
    const config = clusterConfig(isaac);
    const plan = dryRunPlan(isaac);
    const all = [config.json, config.script, ...plan.files.map((file) => file.text), ...plan.commands].join('\n');
    expect(all).not.toMatch(/hf_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{8,}/);
    expect(all).toContain('credentials');
    expect(all).toContain('none');
  });

  it('plans files and commands without writing or spawning anything', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-cluster-dry-'));
    made.push(dir);
    process.chdir(dir);
    try {
      const plan = dryRunPlan(newton);
      expect(plan.files.map((file) => file.name)).toEqual(['kepler-newton-reach/cluster.json', 'kepler-newton-reach/launch.sh']);
      expect(plan.commands[0]).toContain('ssh alex@cluster.example.edu');
      expect(plan.commands[0]).toContain('mkdir -p');
      expect(plan.sentence).toContain('nothing started');
      expect(readdirSync(dir)).toEqual([]);
      expect(existsSync(path.join(dir, 'kepler-newton-reach'))).toBe(false);
    } finally {
      process.chdir(path.resolve(import.meta.dirname, '..'));
    }
  });

  it('refuses an invalid spec in the dry run with no files and a sentence', () => {
    const plan = dryRunPlan({ ...newton, workspace: '../escape' });
    expect(plan.files).toEqual([]);
    expect(plan.commands).toEqual([]);
    expect(plan.sentence).toContain('absolute path');
  });
});
