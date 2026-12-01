// @vitest-environment node
/**
 * Stage-1 discovery: manifests, bounds and cancellation.
 *
 * The test builds a small project with every manifest family and a `node_modules` tree that must
 * not be entered. It checks the commands the manifests name, the bytes and files the walk reports,
 * a file-count bound, an already-aborted signal and a manifest that could only be read head-first.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverManifests } from '../src/main/discovery/manifests.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-manifests-'));
  await mkdir(path.join(root, 'launch'), { recursive: true });
  await mkdir(path.join(root, 'config'), { recursive: true });
  await mkdir(path.join(root, 'node_modules', 'hidden'), { recursive: true });
  const files: readonly [string, string][] = [
    ['package.xml', '<package><name>lab</name></package>\n'],
    ['pyproject.toml', '[project]\nname = "lab"\n'],
    ['setup.py', 'from setuptools import setup\n'],
    ['requirements.txt', 'mujoco==3.4.0\n'],
    ['CMakeLists.txt', 'add_executable(sim main.cpp)\n'],
    ['Dockerfile', 'FROM python:3.11\n'],
    ['Makefile', 'train:\n\tpython train.py\n\ncheck:\n\ttrue\n'],
    ['launch/bringup.launch.xml', '<launch/>\n'],
    ['config/train.yaml', 'seed: 7\n'],
    ['node_modules/hidden/package.xml', '<package><name>must-not-read</name></package>\n'],
  ];
  for (const [name, text] of files) await writeFile(path.join(root, name), text, 'utf8');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('stage-1 manifest discovery', () => {
  it('reads the manifest families and turns the command-bearing ones into commands', async () => {
    const report = await discoverManifests({ root });
    expect(report.schema).toBe('kepler.workspace.v0.1');
    expect(report.root).toBe(path.resolve(root));
    expect(report.commands).toHaveLength(4);
    expect(report.commands.find((entry) => entry.id.endsWith('#make:train'))?.argv.value).toEqual(['make', 'train']);
    expect(report.commands.find((entry) => entry.id.endsWith('#make:check'))?.argv.value).toEqual(['make', 'check']);
    expect(report.commands.find((entry) => entry.id.endsWith('#cmake:sim'))?.argv.value).toEqual([
      'cmake',
      '--build',
      '.',
      '--target',
      'sim',
    ]);
    expect(report.commands.find((entry) => entry.id.endsWith('#ros2-launch'))?.argv.value).toEqual([
      'ros2',
      'launch',
      'launch/bringup.launch.xml',
    ]);
    expect(report.commands.every((entry) => entry.argv.evidence.length === 1)).toBe(true);
    expect(report.bounds.filesScanned).toBeGreaterThanOrEqual(9);
    expect(report.bounds.bytesRead).toBeGreaterThan(100);
    expect(report.bounds.cancelled).toBe(false);
    expect(report.commands.some((entry) => entry.id.includes('node_modules'))).toBe(false);
  });

  it('stops at the file bound and says so', async () => {
    const report = await discoverManifests({ root, limits: { maxFiles: 2 } });
    expect(report.bounds.filesScanned).toBe(2);
    expect(report.bounds.cancelled).toBe(true);
    expect(report.bounds.skipped.join(' ')).toContain('2 files');
  });

  it('stops before reading when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const report = await discoverManifests({ root, signal: controller.signal });
    expect(report.bounds.filesScanned).toBe(0);
    expect(report.bounds.bytesRead).toBe(0);
    expect(report.bounds.cancelled).toBe(true);
    expect(report.bounds.skipped.join(' ')).toContain('cancelled');
  });

  it('reads a manifest head-first and records what it could not read', async () => {
    await writeFile(path.join(root, 'requirements-big.txt'), `${'numpy==1.26.4\n'.repeat(20)}`, 'utf8');
    const report = await discoverManifests({ root, limits: { maxBytes: 32 } });
    expect(report.bounds.filesSkipped).toBeGreaterThanOrEqual(1);
    expect(report.unknowns.some((entry) => entry.path === 'requirements-big.txt')).toBe(true);
    expect(report.bounds.skipped.join(' ')).toContain('first 32 bytes');
  });
});
