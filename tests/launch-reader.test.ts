// @vitest-environment node
/**
 * The launch reader: a config with a worse dialect, checked against the workspace it lives in.
 *
 * Three questions, and each is a failure `roslaunch` reports late and vaguely: does `$(find pkg)` name a
 * package this workspace has, does `$(arg x)` name something anything supplies, and does every
 * `<include>` exist with its argument handoff intact. The tests below are one workspace with two
 * packages and a set of launch files that break each rule on purpose, because a checker is only worth
 * having if it names the file a person did not open.
 *
 * What this cannot do is stated rather than discovered: it is a scanner for `<arg>`, `<include>` and
 * substitutions — the subset it validates — not a general XML validator.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readLaunchFile } from '../src/shared/launch-file.ts';
import { discoverPackages, readLaunch } from '../src/main/launch-file/index.ts';

let workspace: string;
let launchFolder: string;

const LAUNCH_MAIN = `<?xml version="1.0"?>
<!-- a comment with $(find nope) inside it is not a substitution -->
<launch>
  <arg name="use_sim" default="true"/>
  <arg name="robot_name"/>
  <node pkg="$(find nav2_bringup)" exec="bringup" name="bringup">
    <param name="sim" value="$(arg use_sim)"/>
  </node>
  <include file="layouts/robot.launch.xml">
    <arg name="motion" value="$(arg use_sim)"/>
  </include>
</launch>
`;

const LAUNCH_INCLUDED = `<launch>
  <arg name="motion" default="false"/>
  <arg name="required_one"/>
  <arg name="extra" default="1"/>
</launch>
`;

beforeAll(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-launch-'));
  const pkg = async (name: string): Promise<string> => {
    const folder = path.join(workspace, 'src', name);
    await mkdir(folder, { recursive: true });
    await writeFile(
      path.join(folder, 'package.xml'),
      `<package format="3"><name>${name}</name><version>0.0.0</version></package>`,
    );
    return folder;
  };
  await pkg('nav2_bringup');
  await pkg('robot_description');
  launchFolder = path.join(workspace, 'src', 'nav2_bringup', 'launch');
  await mkdir(path.join(launchFolder, 'layouts'), { recursive: true });
  await writeFile(path.join(launchFolder, 'main.launch.xml'), LAUNCH_MAIN);
  await writeFile(path.join(launchFolder, 'layouts', 'robot.launch.xml'), LAUNCH_INCLUDED);
});

afterAll(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('reading the file itself', () => {
  it('finds the arguments, the includes, and the substitutions in order', () => {
    const launch = readLaunchFile(LAUNCH_MAIN, 'main.launch.xml');
    expect(launch.args.map((arg) => [arg.name, arg.defaultValue])).toEqual([
      ['use_sim', 'true'],
      ['robot_name', null],
    ]);
    expect(launch.includes).toHaveLength(1);
    expect(launch.includes[0]?.file).toBe('layouts/robot.launch.xml');
    expect(launch.includes[0]?.args).toEqual({ motion: '$(arg use_sim)' });
    expect(launch.substitutions.map((one) => [one.kind, one.value])).toEqual([
      ['find', 'nav2_bringup'],
      ['arg', 'use_sim'],
      ['arg', 'use_sim'],
    ]);
  });

  it('does not read a substitution inside a comment', () => {
    const launch = readLaunchFile('<!-- $(find nope) -->\n<launch><arg name="a" default="1"/></launch>', 'x.launch.xml');
    expect(launch.substitutions).toHaveLength(0);
  });
});

describe('the workspace', () => {
  it('finds the packages a workspace declares, and nothing else', async () => {
    const packages = await discoverPackages(workspace);
    expect([...packages.keys()].sort()).toEqual(['nav2_bringup', 'robot_description']);
  });
});

describe('checking against the workspace', () => {
  it('passes a launch file whose packages, arguments and includes all resolve', async () => {
    const reading = await readLaunch({ file: path.join(launchFolder, 'main.launch.xml'), workspace, supplied: ['robot_name'] });
    expect(reading.args).toEqual(['use_sim', 'robot_name']);
    expect(reading.includes).toEqual(['layouts/robot.launch.xml']);
    /** The included file needs `required_one` and nothing passes it, which is the one real error here. */
    expect(reading.diagnostics.map((one) => one.severity)).toEqual(['error']);
    expect(reading.diagnostics[0]?.message).toContain('requires required_one and this include passes nothing for it');
  });

  it('names a package the workspace does not contain', async () => {
    const file = path.join(launchFolder, 'missing-pkg.launch.xml');
    await writeFile(file, `<launch><node pkg="$(find nav2_not_here)" exec="x" name="x"/></launch>`);
    const reading = await readLaunch({ file, workspace });
    expect(reading.diagnostics).toEqual([
      {
        line: 1,
        severity: 'error',
        message: `$(find nav2_not_here) names a package that no package.xml under ${workspace} declares, so this substitution cannot resolve`,
      },
    ]);
  });

  it('names an argument nothing supplies, in the words of the failure it predicts', async () => {
    const file = path.join(launchFolder, 'unbound.launch.xml');
    await writeFile(file, `<launch>\n  <node pkg="robot_description" exec="x" name="x" args="$(arg never_declared)"/>\n</launch>`);
    const reading = await readLaunch({ file, workspace });
    expect(reading.diagnostics[0]?.line).toBe(2);
    expect(reading.diagnostics[0]?.message).toContain('$(arg never_declared) is used and this file declares no');
    expect(reading.diagnostics[0]?.message).toContain('the argument roslaunch fails on a file you did not open');

    /** Supplied by the caller, it is supplied — the check is about sourcing, not about declarations. */
    const supplied = await readLaunch({ file, workspace, supplied: ['never_declared'] });
    expect(supplied.diagnostics).toHaveLength(0);
  });

  it('names an include that is not a file', async () => {
    const file = path.join(launchFolder, 'nowhere.launch.xml');
    await writeFile(file, `<launch>\n  <include file="layouts/absent.launch.xml"/>\n</launch>`);
    const reading = await readLaunch({ file, workspace });
    expect(reading.diagnostics[0]?.message).toContain('names');
    expect(reading.diagnostics[0]?.message).toContain('which is not a file');
  });

  it('reads the arguments an include passes as child tags, and warns on one the file does not declare', async () => {
    const file = path.join(launchFolder, 'overreach.launch.xml');
    await writeFile(
      file,
      `<launch>\n  <include file="layouts/robot.launch.xml">\n    <arg name="required_one" value="1"/>\n    <arg name="invented" value="2"/>\n  </include>\n</launch>`,
    );
    const reading = await readLaunch({ file, workspace });
    expect(reading.diagnostics).toEqual([
      {
        line: 2,
        severity: 'warning',
        message: 'this include passes invented, and robot.launch.xml declares no such argument, so it is dropped silently',
      },
    ]);
  });

  it('refuses a file that is not there', async () => {
    await expect(readLaunch({ file: path.join(launchFolder, 'absent.launch.xml'), workspace })).rejects.toThrow(
      /there is no launch file at .*so there is nothing to read/,
    );
  });
});
