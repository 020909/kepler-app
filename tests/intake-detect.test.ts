// @vitest-environment node
/**
 * The first rung: what a folder is, from what is on disk.
 *
 * The cases here are the ones a person's disk actually contains. A folder that is none of the known
 * formats has to say what it looked for, because "unknown" alone sends somebody back to a shell. A
 * folder that is two things at once has to take one and name the other. And a folder that this
 * ladder already converted into `.kepler/intake` must not become LeRobot on the second look — that
 * failure is invisible in a test that never reads the same folder twice.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectIntake } from '../src/main/intake/detect.ts';
import { convertIntake } from '../src/main/intake/index.ts';

let workspace: string;

async function folder(): Promise<string> {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-intake-detect-'));
  return workspace;
}

afterEach(async () => {
  if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
});

async function leRobotDescriptor(root: string): Promise<void> {
  await mkdir(path.join(root, 'meta'), { recursive: true });
  await writeFile(
    path.join(root, 'meta', 'info.json'),
    JSON.stringify({ codebase_version: 'v3.0', total_episodes: 0, total_frames: 0, total_tasks: 0, fps: 10 }),
    'utf8',
  );
}

describe('the first rung', () => {
  it('says what it looked for when the folder is none of them', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'notes.txt'), 'a folder of nothing in particular', 'utf8');
    const detection = await detectIntake(root);
    expect(detection.format).toBe('unknown');
    expect(detection.refusal).toContain('no format this build knows');
    expect(detection.refusal).toContain('meta/info.json');
    expect(detection.refusal).toContain('episode_*.hdf5');
    expect(detection.native).toBe(false);
  });

  it('reports LeRobot as native and converts nothing', async () => {
    const root = await folder();
    await leRobotDescriptor(root);
    const detection = await detectIntake(root);
    expect(detection.format).toBe('lerobot');
    expect(detection.native).toBe(true);
    const report = await convertIntake({ root, userData: path.join(root, 'profile') });
    expect(report.converted).toBe(false);
    expect(report.refusal).toContain('native format');
  });

  it('takes the first rung when a folder is two things at once, and names the one it walked past', async () => {
    const root = await folder();
    await leRobotDescriptor(root);
    await writeFile(path.join(root, 'episode_0.hdf5'), Buffer.from([0x89, 0x48, 0x44, 0x46]));
    const detection = await detectIntake(root);
    expect(detection.format).toBe('lerobot');
    expect(detection.also.some((marker) => marker.startsWith('aloha:'))).toBe(true);
  });

  it('does not mistake its own converted table for the native format', async () => {
    const root = await folder();
    await mkdir(path.join(root, '.kepler', 'intake', 'meta'), { recursive: true });
    await writeFile(path.join(root, '.kepler', 'intake', 'meta', 'info.json'), '{"codebase_version":"v3.0"}', 'utf8');
    await writeFile(path.join(root, 'episode_0.hdf5'), Buffer.from([0x89, 0x48, 0x44, 0x46]));
    const detection = await detectIntake(root);
    expect(detection.format).toBe('aloha');
  });

  it('refuses a ROS 1 bag by name', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'recording.bag'), Buffer.from('#ROSBAG V2.0\n', 'utf8'));
    const detection = await detectIntake(root);
    expect(detection.format).toBe('rosbag1');
    expect(detection.refusal).toContain('ROS 1 bag');
    expect(detection.refusal).toContain('sqlite3');
  });

  it('refuses a folder that is not there with a sentence rather than an empty answer', async () => {
    await expect(detectIntake('/nonexistent/kepler/intake/folder')).rejects.toThrow('there is no folder at');
  });
});
