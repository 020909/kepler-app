/**
 * Dataset surgery that stays inside LeRobot's own writer.
 *
 * Deleting episodes already has a LeRobot operation, and `edit.ts` builds exactly that command.
 * Trimming frames does not, so this module does **not** rewrite parquet itself: it generates a
 * standalone Python program that imports LeRobot's dataset API, reads the chosen episodes, writes a
 * derivative folder, and lets LeRobot's own `save_episode`/`finalize` do the rewriting. The source is
 * opened read-only and is never the target.
 *
 * A plan is a preview, not an action. It carries the command, the generated script, the exact
 * episode numbers and trims, and a provenance record a receipt can be filed beside the derivative.
 * The script refuses to write without `--apply`, and its dry run is a JSON plan on stdout with exit
 * code 3, so a caller can inspect exactly what would happen without LeRobot installed.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { LEROBOT_PIN } from '../../shared/model-test.ts';
import { planNewVersion } from './edit.ts';

export interface TrimPlanInput {
  readonly source: string;
  readonly target: string;
  /** The episodes to copy, by LeRobot episode index. */
  readonly episodes: readonly number[];
  /** Frames dropped from the start of each copied episode. */
  readonly trimStart: number;
  /** Frames dropped from the end of each copied episode. */
  readonly trimEnd: number;
}

export interface TrimScriptPlan extends TrimPlanInput {
  /** The file name a person should write the script to, beside the derivative. */
  readonly scriptName: string;
  readonly script: string;
  /** The command that runs the script, after it has been written and reviewed. */
  readonly command: string;
  readonly undo: string;
}

export interface SurgeryProvenance {
  readonly format: 'kepler-surgery-v1';
  readonly source: string;
  readonly target: string;
  readonly episodes: readonly number[];
  readonly trimStart: number;
  readonly trimEnd: number;
  readonly lerobot: string;
  readonly createdAt: string;
  /** Null when the plan deletes episodes through LeRobot's editor instead of trimming. */
  readonly scriptSha256: string | null;
  /** Null when the plan only trims. */
  readonly deleteCommand: string | null;
}

export interface SurgeryReceipt {
  readonly format: 'kepler-surgery-receipt-v1';
  readonly source: string;
  readonly target: string;
  readonly episodes: readonly number[];
  readonly trimStart: number;
  readonly trimEnd: number;
  readonly at: string;
  readonly undo: string;
}

export interface SurgeryPlan {
  readonly source: string;
  readonly target: string;
  readonly episodes: readonly number[];
  readonly trimStart: number;
  readonly trimEnd: number;
  /** The command a person runs: LeRobot's editor for deletion, the generated script for trimming. */
  readonly command: string;
  /** Empty for a deletion-only plan; the generated program for a trim plan. */
  readonly script: string;
  readonly provenance: SurgeryProvenance;
  readonly receipt: SurgeryReceipt;
  readonly sentence: string;
  /** One sentence a person can act on to remove the derivative and keep the source. */
  readonly undo: string;
}

export interface SurgeryRequest {
  readonly source: string;
  /** Leave these episodes out, using LeRobot's own `delete_episodes` operation. */
  readonly episodes?: readonly number[];
  readonly trimStart?: number;
  readonly trimEnd?: number;
  /** The derivative folder. Defaults to a sibling, never the source. */
  readonly target?: string;
  /** Injectable for a deterministic receipt. */
  readonly now?: Date;
}

function wholeFrames(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a whole number of frames, zero or more.`);
  return value;
}

function cleanEpisodes(episodes: readonly number[]): number[] {
  for (const episode of episodes) {
    if (!Number.isInteger(episode) || episode < 0) {
      throw new Error(`Episode ${String(episode)} is not a whole episode index; use zero or more.`);
    }
  }
  const unique = [...new Set(episodes)].sort((a, b) => a - b);
  if (unique.length === 0) throw new Error('Name at least one episode to copy.');
  return unique;
}

/** Refuse a target that is the source, inside it, or contains it. */
function separateFolders(source: string, target: string): void {
  const from = path.resolve(source);
  const to = path.resolve(target);
  if (from === to) throw new Error('The derivative folder cannot be the source folder; the source is never written.');
  const inside = path.relative(from, to);
  if (inside !== '' && !inside.startsWith('..') && !path.isAbsolute(inside)) {
    throw new Error('The derivative folder cannot be inside the source folder; the source is never written.');
  }
  const contains = path.relative(to, from);
  if (contains !== '' && !contains.startsWith('..') && !path.isAbsolute(contains)) {
    throw new Error('The source folder cannot be inside the derivative folder; choose a sibling target.');
  }
}

function pythonString(value: string): string {
  /** JSON string syntax is Python's for every path this plan accepts, including quotes and backslashes. */
  return JSON.stringify(value);
}

function undoFor(target: string): string {
  return `The source is untouched. To undo, delete the derivative folder ${target}.`;
}

/**
 * The generated program.
 *
 * LeRobot imports are inside `apply`, so `--help` and the dry-run work on a machine with no LeRobot
 * installed. The dry-run exits 3, which is a refusal: nothing was written and nothing will be until
 * the same script is run with `--apply` after a person has read the plan.
 */
function trimScript(input: TrimPlanInput, scriptName: string): string {
  const plan = {
    source: input.source,
    target: input.target,
    episodes: input.episodes,
    trim_start: input.trimStart,
    trim_end: input.trimEnd,
    lerobot: LEROBOT_PIN,
  };
  const undo = undoFor(input.target);
  return [
    '#!/usr/bin/env python3',
    '# Generated by Kepler. The source folder is read-only to this script: it is never deleted or',
    '# rewritten. LeRobot writes the derivative; Kepler does not touch parquet or video itself.',
    `# Script: ${scriptName}`,
    `# UNDO: ${undo}`,
    'import argparse',
    'import json',
    'import sys',
    'from pathlib import Path',
    '',
    /** A JSON object is a Python dict literal here: only strings, integers and lists appear. */
    `PLAN = ${JSON.stringify(plan, null, 2)}`,
    `UNDO = ${pythonString(undo)}`,
    '',
    '',
    'def apply(plan):',
    '    """Copy the chosen episodes through LeRobot, trimming frames from each end."""',
    '    source = Path(plan["source"]).resolve()',
    '    target = Path(plan["target"]).resolve()',
    '    if source == target:',
    '        raise SystemExit("refusing: the derivative folder is the source folder")',
    '    if target.exists():',
    '        raise SystemExit(f"refusing: {target} already exists; choose a new derivative folder")',
    '    try:',
    '        source.relative_to(target)',
    '    except ValueError:',
    '        pass',
    '    else:',
    '        raise SystemExit("refusing: the source is inside the target; choose a sibling folder")',
    '    try:',
    '        target.relative_to(source)',
    '    except ValueError:',
    '        pass',
    '    else:',
    '        raise SystemExit("refusing: the target is inside the source; choose a sibling folder")',
    '',
    '    # Imported here so --help and the dry run need no LeRobot environment.',
    '    from lerobot.datasets.lerobot_dataset import LeRobotDataset',
    '',
    '    dataset = LeRobotDataset(repo_id=f"local/{source.name}", root=str(source))',
    '    destination = LeRobotDataset.create(',
    '        repo_id=f"local/{target.name}",',
    '        root=str(target),',
    '        fps=dataset.fps,',
    '        features=dataset.features,',
    '        robot_type=getattr(dataset.meta, "robot_type", None),',
    '        use_videos=bool(getattr(dataset.meta, "video", True)),',
    '    )',
    '    copied = 0',
    '    for episode in plan["episodes"]:',
    '        start = int(dataset.episode_data_index["from"][episode]) + int(plan["trim_start"])',
    '        end = int(dataset.episode_data_index["to"][episode]) - int(plan["trim_end"])',
    '        if end <= start:',
    '            raise SystemExit(f"refusing: episode {episode} has no frames left after trimming")',
    '        for index in range(start, end):',
    '            frame = dict(dataset[index])',
    '            # LeRobot owns these indices; add_frame assigns them in the derivative.',
    '            for key in ("episode_index", "frame_index", "index", "timestamp"):',
    '                frame.pop(key, None)',
    '            destination.add_frame(frame)',
    '            copied += 1',
    '        destination.save_episode()',
    '    destination.finalize()',
    '    print(json.dumps({"written": True, "target": str(target), "frames": copied, "episodes": plan["episodes"], "undo": UNDO}, indent=2))',
    '    return 0',
    '',
    '',
    'def main():',
    '    parser = argparse.ArgumentParser(description="Copy LeRobot episodes into a trimmed derivative folder. The source is never modified.")',
    '    parser.add_argument("--apply", action="store_true", help="write the derivative; without this the script only prints the plan")',
    '    parser.add_argument("--json", action="store_true", help="print the plan as JSON")',
    '    args = parser.parse_args()',
    '    if not args.apply:',
    '        print(json.dumps({"applied": False, "plan": PLAN, "undo": UNDO}, indent=2))',
    '        print("refusing to write without --apply", file=sys.stderr)',
    '        return 3',
    '    return apply(PLAN)',
    '',
    '',
    'if __name__ == "__main__":',
    '    sys.exit(main())',
    '',
  ].join('\n');
  // The plan is embedded as data (JSON's strings are Python's), so a path with a quote cannot become code.
}

/** Build the trimming script after validating every number and both folders. */
export function planTrimScript(input: TrimPlanInput): TrimScriptPlan {
  if (input.source.trim() === '' || input.target.trim() === '') throw new Error('Name both the source folder and the derivative folder.');
  separateFolders(input.source, input.target);
  const episodes = cleanEpisodes(input.episodes);
  const trimStart = wholeFrames(input.trimStart, 'trimStart');
  const trimEnd = wholeFrames(input.trimEnd, 'trimEnd');
  if (trimStart === 0 && trimEnd === 0) throw new Error('A trim needs at least one frame to drop from the start or the end.');
  const scriptName = `${path.basename(input.target)}-trim.py`;
  const cleaned: TrimPlanInput = { source: input.source, target: input.target, episodes, trimStart, trimEnd };
  const shellName = /^[\w./-]+$/.test(scriptName) ? scriptName : `'${scriptName.replace(/'/g, `'\\''`)}'`;
  return {
    ...cleaned,
    scriptName,
    script: trimScript(cleaned, scriptName),
    command: `python3 ${shellName} --apply`,
    undo: undoFor(input.target),
  };
}

/**
 * One preview for either editor. The episode list is the selection for both operations; the trims
 * decide which writer is used. A plan with no trims deletes the selected episodes through LeRobot's
 * editor, and a plan with trims copies exactly those episodes through the generated script.
 */
export function planSurgery(request: SurgeryRequest): SurgeryPlan {
  const episodes = request.episodes === undefined ? [] : cleanEpisodes(request.episodes);
  const trimStart = wholeFrames(request.trimStart ?? 0, 'trimStart');
  const trimEnd = wholeFrames(request.trimEnd ?? 0, 'trimEnd');
  if (episodes.length === 0 && trimStart === 0 && trimEnd === 0) {
    throw new Error('Name episodes to delete, or at least one frame to trim.');
  }
  const now = request.now ?? new Date();
  const at = now.toISOString();
  if (episodes.length > 0 && trimStart === 0 && trimEnd === 0) {
    const deletion = planNewVersion(request.source, episodes);
    const target = request.target ?? deletion.target;
    if (target !== deletion.target) {
      throw new Error(`A deletion writes LeRobot's own version folder (${deletion.target}); leave the target unset instead of naming a different folder.`);
    }
    separateFolders(request.source, target);
    const undo = undoFor(target);
    const provenance: SurgeryProvenance = {
      format: 'kepler-surgery-v1',
      source: request.source,
      target,
      episodes,
      trimStart: 0,
      trimEnd: 0,
      lerobot: LEROBOT_PIN,
      createdAt: at,
      scriptSha256: null,
      deleteCommand: deletion.command,
    };
    return {
      source: request.source,
      target,
      episodes,
      trimStart: 0,
      trimEnd: 0,
      command: deletion.command,
      script: '',
      provenance,
      receipt: { format: 'kepler-surgery-receipt-v1', source: request.source, target, episodes, trimStart: 0, trimEnd: 0, at, undo },
      sentence: `A preview only: LeRobot's own editor will write ${target} without ${String(episodes.length)} episodes; the source is untouched.`,
      undo,
    };
  }
  if (episodes.length === 0) {
    throw new Error('A trim names the episodes to copy: Kepler will not guess that every episode should be rewritten.');
  }
  const target = request.target ?? `${request.source.replace(/[\\/]+$/, '')}-trimmed`;
  const plan = planTrimScript({ source: request.source, target, episodes, trimStart, trimEnd });
  const provenance: SurgeryProvenance = {
    format: 'kepler-surgery-v1',
    source: request.source,
    target,
    episodes: plan.episodes,
    trimStart,
    trimEnd,
    lerobot: LEROBOT_PIN,
    createdAt: at,
    scriptSha256: createHash('sha256').update(plan.script).digest('hex'),
    deleteCommand: null,
  };
  return {
    source: request.source,
    target,
    episodes: plan.episodes,
    trimStart,
    trimEnd,
    command: plan.command,
    script: plan.script,
    provenance,
    receipt: {
      format: 'kepler-surgery-receipt-v1',
      source: request.source,
      target,
      episodes: plan.episodes,
      trimStart,
      trimEnd,
      at,
      undo: plan.undo,
    },
    sentence: `A preview only: ${plan.scriptName} copies ${String(plan.episodes.length)} episode(s) into ${target} through LeRobot, dropping ${String(trimStart)} start and ${String(trimEnd)} end frames; the source is untouched.`,
    undo: plan.undo,
  };
}

/** The receipt to file beside the derivative after it was written. */
export function surgeryReceipt(plan: SurgeryPlan, at: Date = new Date()): SurgeryReceipt {
  return {
    format: 'kepler-surgery-receipt-v1',
    source: plan.source,
    target: plan.target,
    episodes: plan.episodes,
    trimStart: plan.trimStart,
    trimEnd: plan.trimEnd,
    at: at.toISOString(),
    undo: plan.undo,
  };
}
