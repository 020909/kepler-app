#!/usr/bin/env node
/**
 * kepler check: one command for the three questions a CI job asks about a recording.
 *
 *   node --experimental-strip-types bin/kepler-check.mjs check audit   --root episodes.json --json
 *   node --experimental-strip-types bin/kepler-check.mjs check physics --root step-log.jsonl --json
 *   node --experimental-strip-types bin/kepler-check.mjs check diff    baseline.json candidate.json --json
 *   node --experimental-strip-types bin/kepler-check.mjs check surgery --root surgery.json --json
 *   node --experimental-strip-types bin/kepler-check.mjs check cluster --root cluster.json --json
 *
 * `surgery` and `cluster` print a plan: what would be written, what command a person would run.
 * Neither writes a file or starts a process.
 *
 * `audit` reads a small JSON document:
 *   {"episodes":[{"fps":30,"timestamps":[…],"states":[[…]],"actions":[[…]]}],
 *    "jointLimits":{"lower":[…],"upper":[…]}}
 *
 * `physics` reads a JSONL step log (one PhysicsLogRow per line, optional episode headers) from a
 * file or every `.jsonl` under a folder.
 *
 * `diff` compares two score documents: {"successes":n,"episodes":m}.
 *
 * Exit codes are the contract: 0 no findings (or no regression for diff), 1 findings/regression,
 * 3 usage or input error. With --json stdout is one JSON object; nothing else is ever printed to
 * stdout, and a clean run writes nothing to stderr. This file imports TypeScript only when Node is
 * run with type stripping; without it the audit command says how to run it instead of throwing a
 * loader error at the top of the program.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const USAGE = [
  'kepler check audit --root <episodes.json> [--json]',
  'kepler check physics --root <step-log.jsonl|folder> [--json]',
  'kepler check diff <baseline.json> <candidate.json> [--json]',
  'kepler check surgery --root <surgery.json> [--json]',
  'kepler check cluster --root <cluster.json> [--json]',
].join('\n');

class UsageError extends Error {}

/** Strip an optional `check` and parse the shared flags. Unknown flags are usage errors. */
function parse(argv) {
  const args = [...argv];
  if (args[0] === 'check') args.shift();
  const command = args.shift();
  if (command !== 'audit' && command !== 'physics' && command !== 'diff' && command !== 'surgery' && command !== 'cluster') {
    throw new UsageError(command === undefined ? 'name a command: audit, physics or diff, surgery or cluster' : `unknown command ${command}`);
  }
  let json = false;
  let root = null;
  let baseline = null;
  let candidate = null;
  const positional = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg === '--root') {
      root = args[index + 1] ?? null;
      if (root === null) throw new UsageError('--root needs a file or folder');
      index += 1;
      continue;
    }
    if (arg === '--baseline' || arg === '--candidate') {
      const value = args[index + 1] ?? null;
      if (value === null) throw new UsageError(`${arg} needs a file`);
      if (arg === '--baseline') baseline = value;
      else candidate = value;
      index += 1;
      continue;
    }
    if (arg.startsWith('-')) throw new UsageError(`unknown flag ${arg}`);
    positional.push(arg);
  }
  if (command === 'diff') {
    if (positional.length === 2) {
      if (baseline !== null || candidate !== null) throw new UsageError('give two positional files or --baseline/--candidate, not both');
      baseline = positional[0];
      candidate = positional[1];
    } else if (positional.length !== 0 || baseline === null || candidate === null) {
      throw new UsageError('diff needs a baseline and a candidate');
    }
  } else {
    if (positional.length > 1) throw new UsageError(`${command} takes one file; use --root`);
    if (root !== null && positional.length === 1) throw new UsageError('give --root or one positional file, not both');
    root = root ?? positional[0] ?? null;
    if (root === null) throw new UsageError(`${command} needs --root <file>`);
  }
  return { command, json, root, baseline, candidate };
}

async function readJson(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new UsageError(`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function record(value, label) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new UsageError(`${label} must be an object`);
  return value;
}

function numberList(value, label) {
  if (!Array.isArray(value) || value.some((one) => typeof one !== 'number' || !Number.isFinite(one))) {
    throw new UsageError(`${label} must be an array of finite numbers`);
  }
  return value;
}

function episodeFrames(raw, index) {
  const value = record(raw, `episodes[${index}]`);
  const fps = typeof value.fps === 'number' && Number.isFinite(value.fps) ? value.fps : 0;
  const timestamps = numberList(value.timestamps, `episodes[${index}].timestamps`);
  const states = Array.isArray(value.states) ? value.states.map((row, at) => numberList(row, `episodes[${index}].states[${at}]`)) : null;
  const actions = Array.isArray(value.actions) ? value.actions.map((row, at) => numberList(row, `episodes[${index}].actions[${at}]`)) : null;
  if (states === null || actions === null) throw new UsageError(`episodes[${index}] needs states and actions arrays`);
  return {
    episode: typeof value.episode === 'number' ? value.episode : index,
    fps,
    timestamps,
    frameIndices: Array.isArray(value.frameIndices) ? numberList(value.frameIndices, `episodes[${index}].frameIndices`) : timestamps.map((_unused, at) => at),
    states,
    actions,
    ...(Array.isArray(value.jointNames) ? { jointNames: value.jointNames.map(String) } : {}),
  };
}

/**
 * The same six rules as `src/main/audit/checks.ts`, kept here so `node bin/kepler-check.mjs` works
 * without a type-stripping flag. When the flag is present the real module is loaded instead; this
 * fallback exists for the plain invocation, not as a second definition of the product.
 */
function localAudit(frames) {
  const flags = [];
  const push = (kind, episode, frame, detail, evidence) => flags.push({ kind, episode, frame, detail, evidence });
  const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
  if (frames.timestamps.length >= 2 && frames.fps > 0) {
    const expected = 1 / frames.fps;
    for (let index = 1; index < frames.timestamps.length; index += 1) {
      const delta = frames.timestamps[index] - frames.timestamps[index - 1];
      if (Math.abs(delta - expected) / expected > 0.2) {
        push('cadence', frames.episode, index, `frame ${index} arrives ${delta.toFixed(4)} s after the one before it, and the declared rate is ${frames.fps} fps (${expected.toFixed(4)} s)`, { delta, expected, fps: frames.fps });
        break;
      }
    }
  }
  if (frames.states.length !== frames.timestamps.length || frames.actions.length !== frames.timestamps.length) {
    push('skew', frames.episode, null, `the episode has ${frames.timestamps.length} timestamps, ${frames.states.length} states and ${frames.actions.length} actions, so one column is a frame off the others`, { timestamps: frames.timestamps.length, states: frames.states.length, actions: frames.actions.length });
  }
  for (let index = 1; index < frames.frameIndices.length; index += 1) {
    if (frames.frameIndices[index] !== frames.frameIndices[0] + index) {
      push('skew', frames.episode, index, `frame_index is ${frames.frameIndices[index]} where the run implies ${frames.frameIndices[0] + index}`, { frameIndex: frames.frameIndices[index], expected: frames.frameIndices[0] + index });
      break;
    }
  }
  const states = frames.states;
  if (states.length > 0) {
    for (let frame = 0; frame < states.length; frame += 1) {
      for (let joint = 0; joint < states[frame].length; joint += 1) {
        if (!Number.isFinite(states[frame][joint])) {
          push('joint-range', frames.episode, frame, `${frames.jointNames?.[joint] ?? `joint ${joint}`} is ${String(states[frame][joint])} at frame ${frame}`, { joint, value: String(states[frame][joint]) });
          frame = states.length;
          break;
        }
      }
    }
    for (let joint = 0; joint < states[0].length; joint += 1) {
      let still = true;
      for (let frame = 1; frame < states.length && still; frame += 1) if (states[frame][joint] !== states[0][joint]) still = false;
      if (!still) continue;
      const moving = states.some((state) => state.some((value, index) => index !== joint && value !== states[0][index]));
      if (!moving) continue;
      push('joint-range', frames.episode, null, `${frames.jointNames?.[joint] ?? `joint ${joint}`} holds ${states[0][joint]} for all ${states.length} frames while another joint moves, so the channel is probably not wired`, { joint, value: states[0][joint], frames: states.length });
    }
  }
  if (frames.imageSizes && frames.declaredImageSize) {
    for (let frame = 0; frame < frames.imageSizes.length; frame += 1) {
      const size = frames.imageSizes[frame];
      if (size.width !== frames.declaredImageSize.width || size.height !== frames.declaredImageSize.height) {
        push('resolution', frames.episode, frame, `frame ${frame} is ${size.width}x${size.height} and info.json declares ${frames.declaredImageSize.width}x${frames.declaredImageSize.height}`, { width: size.width, height: size.height, declaredWidth: frames.declaredImageSize.width, declaredHeight: frames.declaredImageSize.height });
        break;
      }
    }
  }
  const length = Math.min(states.length, frames.actions.length);
  let runStart = 0;
  for (let frame = 1; frame <= length; frame += 1) {
    const frozen = frame < length && same(states[frame], states[runStart]) && same(frames.actions[frame], frames.actions[runStart]);
    if (frozen) continue;
    if (frame - runStart >= 3) push('stall', frames.episode, runStart, `nothing moves from frame ${runStart} to frame ${frame - 1}: the same state and the same action for ${frame - runStart} frames`, { frames: frame - runStart, from: runStart, to: frame - 1 });
    runStart = frame;
  }
  return flags;
}

async function audit(root) {
  let auditEpisode = null;
  /** Only load TypeScript when this invocation asked Node to strip it; a plain run uses the rules above. */
  const stripsTypes = process.execArgv.some((arg) => arg.startsWith('--experimental-strip-types')) || (process.env.NODE_OPTIONS ?? '').includes('--experimental-strip-types');
  if (stripsTypes) {
    try {
      ({ auditEpisode } = await import('../src/main/audit/checks.ts'));
    } catch {
      /** The local rules above are the same checks, so a missing loader is not a reason to fail. */
    }
  }
  const document = record(await readJson(root), 'the audit input');
  if (!Array.isArray(document.episodes)) throw new UsageError('the audit input needs an episodes array');
  const episodes = document.episodes.map((one, index) => episodeFrames(one, index));
  const findings = [];
  for (const frames of episodes) findings.push(...(auditEpisode === null ? localAudit(frames) : auditEpisode(frames)));
  /** Duplicate initial states are a relationship across episodes, so both paths check them once. */
  const seen = new Map();
  for (const frames of episodes) {
    const first = frames.states[0];
    if (!first || first.length === 0) continue;
    const key = first.join(',');
    if (!seen.has(key)) seen.set(key, frames.episode);
    else findings.push({ kind: 'duplicate-initial-state', episode: frames.episode, frame: 0, detail: `episode ${frames.episode} starts from the same observation as episode ${seen.get(key)}`, evidence: { duplicateOf: seen.get(key), state: first.join(', ') } });
  }
  const limits = document.jointLimits === undefined ? null : record(document.jointLimits, 'jointLimits');
  if (limits !== null) {
    const lower = numberList(limits.lower, 'jointLimits.lower');
    const upper = numberList(limits.upper, 'jointLimits.upper');
    if (lower.length !== upper.length) throw new UsageError('jointLimits.lower and .upper must be the same length');
    for (const frames of episodes) {
      const joints = Math.min(lower.length, frames.states[0]?.length ?? 0);
      outer: for (let frame = 0; frame < frames.states.length; frame += 1) {
        for (let joint = 0; joint < joints; joint += 1) {
          const value = frames.states[frame][joint];
          if (value < lower[joint] || value > upper[joint]) {
            findings.push({
              kind: 'joint-limit',
              episode: frames.episode,
              frame,
              detail: `${frames.jointNames?.[joint] ?? `joint ${joint}`} is ${String(value)} at frame ${frame}, outside its declared range ${String(lower[joint])} to ${String(upper[joint])}`,
              evidence: { joint, value, lower: lower[joint], upper: upper[joint] },
            });
            break outer;
          }
        }
      }
    }
  }
  const frames = episodes.reduce((total, one) => total + one.timestamps.length, 0);
  return {
    kind: 'audit',
    root,
    episodes: episodes.length,
    frames,
    findings,
    sentence:
      findings.length === 0
        ? `no findings in ${episodes.length} episodes (${frames} frames)`
        : `${findings.length} finding${findings.length === 1 ? '' : 's'} in ${episodes.length} episodes (${frames} frames); the first is ${findings[0].detail}`,
  };
}

async function stepFiles(root) {
  const names = await readdir(root).catch(() => null);
  if (names === null) return [root];
  return names.filter((name) => name.endsWith('.jsonl')).sort().map((name) => path.join(root, name));
}

function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function triple(value, label) {
  const list = numberList(value, label);
  if (list.length < 3) throw new UsageError(`${label} must hold three numbers`);
  return list.slice(0, 3);
}

const TELEPORT_M = 0.2;
const SPEED_LIMIT = 3;
const JERK_LIMIT = 60;

async function physics(root) {
  const files = await stepFiles(root);
  const rows = [];
  for (const file of files) {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      throw new UsageError(`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
    for (const [index, line] of text.split('\n').entries()) {
      if (line.trim() === '') continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        throw new UsageError(`${file}:${index + 1} is not JSON`);
      }
      if (parsed.kind === 'episode') continue;
      rows.push({ ...record(parsed, `${file}:${index + 1}`), file, line: index + 1 });
    }
  }
  if (rows.length === 0) throw new UsageError(`no step rows were found in ${root}`);
  const grouped = new Map();
  for (const row of rows) {
    const phase = String(row.phase ?? 'demonstration');
    const episode = Number(row.episode ?? 0);
    const frame = Number(row.frame ?? 0);
    if (!Number.isFinite(episode) || !Number.isFinite(frame)) throw new UsageError(`a step row has no episode or frame (${row.file}:${row.line})`);
    const key = `${phase}:${episode}`;
    const list = grouped.get(key) ?? [];
    list.push({ phase, episode, frame, time: Number(row.time ?? 0), cup: triple(row.cup, 'cup'), tool: triple(row.tool, 'tool'), row });
    grouped.set(key, list);
  }
  const findings = [];
  for (const list of grouped.values()) {
    list.sort((a, b) => a.frame - b.frame);
    let previous = null;
    let previousSpeed = null;
    for (const row of list) {
      if (row.frame < 0) {
        previous = row;
        continue;
      }
      if (previous !== null && previous.frame >= 0) {
        const dt = row.time - previous.time;
        const moved = distance(row.cup, previous.cup);
        if (moved >= TELEPORT_M) {
          findings.push({
            check: 'teleport',
            phase: row.phase,
            episode: row.episode,
            frame: row.frame,
            detail: `${row.phase} episode ${row.episode}, frame ${row.frame}: the cup moved ${(moved * 1000).toFixed(0)} mm in one frame, which is a jump rather than a trajectory`,
            evidence: { movedM: moved, fromFrame: previous.frame },
          });
        }
        if (dt > 0) {
          const speed = moved / dt;
          if (speed > SPEED_LIMIT) {
            findings.push({
              check: 'velocity-spike',
              phase: row.phase,
              episode: row.episode,
              frame: row.frame,
              detail: `${row.phase} episode ${row.episode}, frame ${row.frame}: the cup moved at ${speed.toFixed(1)} m/s, above the ${String(SPEED_LIMIT)} m/s motion budget`,
              evidence: { speedMps: speed, dtS: dt, movedM: moved },
            });
          }
          if (previousSpeed !== null) {
            const jerk = Math.abs(speed - previousSpeed) / dt;
            if (jerk > JERK_LIMIT) {
              findings.push({
                check: 'jerk-spike',
                phase: row.phase,
                episode: row.episode,
                frame: row.frame,
                detail: `${row.phase} episode ${row.episode}, frame ${row.frame}: speed changed by ${jerk.toFixed(0)} m/s² in one frame, above the ${String(JERK_LIMIT)} budget`,
                evidence: { jerkMps2: jerk, dtS: dt, speedMps: speed },
              });
            }
          }
          previousSpeed = speed;
        }
        const events = Array.isArray(row.row.events) ? row.row.events : [];
        for (const event of events) {
          findings.push({
            check: 'solver-ejection',
            phase: row.phase,
            episode: row.episode,
            frame: row.frame,
            detail: `${row.phase} episode ${row.episode}, frame ${row.frame}: the solver moved ${String(event.body ?? 'a body')} ${((Number(event.distanceM ?? 0) * 1000)).toFixed(1)} mm out of another body`,
            evidence: { body: event.body ?? null, distanceM: Number(event.distanceM ?? 0) },
          });
        }
      }
      previous = row;
    }
  }
  return {
    kind: 'physics',
    root,
    files: files.length,
    rows: rows.length,
    findings,
    sentence:
      findings.length === 0
        ? `no physics findings in ${String(rows.length)} step rows from ${String(files.length)} file${files.length === 1 ? '' : 's'}`
        : `${findings.length} physics finding${findings.length === 1 ? '' : 's'} in ${String(rows.length)} step rows; the first is ${findings[0].detail}`,
  };
}

function wilson(successes, episodes) {
  if (episodes <= 0) return { low: 0, high: 0 };
  const z = 1.96;
  const p = successes / episodes;
  const denominator = 1 + (z * z) / episodes;
  const centre = (p + (z * z) / (2 * episodes)) / denominator;
  const spread = (z * Math.sqrt((p * (1 - p)) / episodes + (z * z) / (4 * episodes * episodes))) / denominator;
  return { low: Math.max(0, centre - spread), high: Math.min(1, centre + spread) };
}

async function diff(baselineFile, candidateFile) {
  const readScore = async (file, label) => {
    const value = record(await readJson(file), label);
    const successes = value.successes;
    const episodes = value.episodes;
    if (!Number.isInteger(successes) || !Number.isInteger(episodes) || successes < 0 || episodes <= 0 || successes > episodes) {
      throw new UsageError(`${label} needs whole-number successes and episodes with 0 <= successes <= episodes`);
    }
    const interval = wilson(successes, episodes);
    return { label: file, successes, episodes, rate: successes / episodes, ...interval };
  };
  const baseline = await readScore(baselineFile, 'baseline');
  const candidate = await readScore(candidateFile, 'candidate');
  const deltaPoints = (candidate.rate - baseline.rate) * 100;
  return {
    kind: 'diff',
    baseline,
    candidate,
    deltaPoints,
    improved: deltaPoints > 0,
    sentence: `${candidate.label} is ${deltaPoints >= 0 ? '+' : ''}${deltaPoints.toFixed(1)} points against ${baseline.label} (${(baseline.rate * 100).toFixed(0)}% to ${(candidate.rate * 100).toFixed(0)}%)`,
  };
}

function stripsTypes() {
  return process.execArgv.some((arg) => arg.startsWith('--experimental-strip-types')) || (process.env.NODE_OPTIONS ?? '').includes('--experimental-strip-types');
}

/**
 * A plan, printed and nothing else. Both planners are pure: the surgery plan names the script and
 * command it would use, and the cluster plan names two files and three SSH commands; this command
 * does not write either, which is why it is safe to run against a real folder or host name.
 */
async function plan(command, root) {
  if (!stripsTypes()) {
    throw new UsageError(`${command} needs Node's type stripping: run node --experimental-strip-types bin/kepler-check.mjs check ${command} --root ${root}`);
  }
  const document = record(await readJson(root), 'the plan input');
  if (command === 'surgery') {
    const { planSurgery } = await import('../src/main/data/surgery.ts');
    if (typeof document.source !== 'string' || document.source.trim() === '') throw new UsageError('surgery needs a source folder');
    const episodes = document.episodes === undefined ? [] : numberList(document.episodes, 'episodes').map((one) => {
      if (!Number.isInteger(one) || one < 0) throw new UsageError('episodes must be whole, non-negative numbers');
      return one;
    });
    const whole = (value, label) => {
      if (value === undefined) return 0;
      if (!Number.isInteger(value) || value < 0) throw new UsageError(`${label} must be a whole, non-negative number`);
      return value;
    };
    let result;
    try {
      result = planSurgery({
        source: document.source,
        episodes,
        trimStart: whole(document.trimStart, 'trimStart'),
        trimEnd: whole(document.trimEnd, 'trimEnd'),
        ...(typeof document.target === 'string' ? { target: document.target } : {}),
      });
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
    return { kind: 'surgery', root, ...result };
  }
  const { dryRunPlan } = await import('../src/main/remote/cluster.ts');
  const result = dryRunPlan(document);
  return { kind: 'cluster', root, refused: result.files.length === 0, ...result };
}

function print(result, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  process.stdout.write(`${result.sentence}\n`);
}

const argv = process.argv.slice(2);
let options;
try {
  options = parse(argv);
  if (options.command === 'audit') {
    const result = await audit(options.root);
    print(result, options.json);
    process.exitCode = result.findings.length === 0 ? 0 : 1;
  } else if (options.command === 'physics') {
    const result = await physics(options.root);
    print(result, options.json);
    process.exitCode = result.findings.length === 0 ? 0 : 1;
  } else if (options.command === 'diff') {
    const result = await diff(options.baseline, options.candidate);
    print(result, options.json);
    process.exitCode = result.candidate.rate < result.baseline.rate ? 1 : 0;
  } else {
    const result = await plan(options.command, options.root);
    print(result, options.json);
    process.exitCode = result.refused === true ? 1 : 0;
  }
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`kepler check: ${error.message}\n${USAGE}\n`);
  } else {
    process.stderr.write(`kepler check: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  }
  process.exitCode = 3;
}
