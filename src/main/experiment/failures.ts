/**
 * What the failures have in common, and where in the record to look at one.
 *
 * A failure count is not a finding. `58 of 200 failed` is a number a person can do nothing with; the
 * finding is that 41 of those 58 released the object past the container's edge in x, and that the
 * frame where it leaves the interior is 100, with the wrist roll already at its limit. So this file
 * groups the failures by the reason the predicate refused them, ranks the groups by how many they
 * hold, and for the largest group names the three things a person needs to see it for themselves:
 * the frame, the joint, and the view.
 *
 * Two honesty rules here. A group's `cause` is read from the geometry of the final frame rather than
 * from a label anyone chose. And a view this run never recorded says so — a simulated run with no
 * rendered pixels has no camera, and `cameraRecorded: false` with the reason printed is worth more
 * than a camera name that implies footage exists.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SO101_JOINTS } from '../../renderer/src/stations/spatial/so101.ts';
import { interiorInWorld, resolvedBodies } from '../../shared/scene-compile.ts';
import type { ScenePlan, Triple } from '../../shared/scene.ts';
import type { FailureGroup } from '../../shared/experiment.ts';
import type { HeldOutEpisode } from './evaluate.ts';

/** The joints that move, with the limits a limit-hugging joint is measured against. */
const JOINTS = SO101_JOINTS.map((joint) => ({ name: joint.name, limit: joint.limit }));

/**
 * The joint closest to one of its own limits at a pose.
 *
 * `at its limit` is the phrase a person acts on: a wrist roll pinned at −1.0 rad cannot rotate to a
 * different grasp, and the fix is a different release pose rather than a longer training run.
 */
export function tightestJoint(state: readonly number[]): { name: string; value: number; fraction: number } {
  let best = { name: 'none', value: 0, fraction: 0 };
  for (let index = 0; index < JOINTS.length; index += 1) {
    const joint = JOINTS[index];
    const value = state[index];
    const limit = joint?.limit ?? null;
    if (joint === undefined || value === undefined || limit === null) continue;
    const [low, high] = [limit.lower, limit.upper];
    const fraction = value >= 0 ? (high - value) / Math.max(1e-6, high - low) : (value - low) / Math.max(1e-6, high - low);
    const closeness = 1 - Math.min(1, Math.abs(fraction));
    if (closeness > best.fraction) best = { name: joint.name, value, fraction: closeness };
  }
  return best;
}

/** Where the goal is, and how far outside it the object ended, in the scene's own numbers. */
function outsideOf(
  plan: ScenePlan,
  episode: HeldOutEpisode,
): { centre: Triple; half: Triple; delta: Triple; worst: { axis: 'x' | 'y' | 'z'; amount: number; sign: 1 | -1 } } | null {
  const task = plan.task;
  if (task === null || task.success.kind !== 'inside') return null;
  const inside = interiorInWorld(plan, task.success.object, episode.drawerOpen);
  if (inside === null) return null;
  const delta: Triple = [
    episode.finalCup[0] - inside.centre[0],
    episode.finalCup[1] - inside.centre[1],
    episode.finalCup[2] - inside.centre[2],
  ];
  const over = (['x', 'y', 'z'] as const).map((axis, index) => {
    const amount = Math.abs(delta[index] as number) - (inside.half[index] as number);
    return { axis, amount, sign: (delta[index] as number) >= 0 ? (1 as const) : (-1 as const) };
  });
  const worst = over.reduce((left, right) => (right.amount > left.amount ? right : left));
  return { centre: inside.centre, half: inside.half, delta, worst };
}

/** The cause, in words a person can act on, from the geometry rather than from a chosen label. */
function causeOf(worst: { axis: 'x' | 'y' | 'z'; amount: number; sign: 1 | -1 }): string {
  if (worst.amount <= 0) return 'inside the container at the last frame, and the predicate still refused it';
  if (worst.axis === 'z') {
    return worst.sign > 0 ? 'released above the container, so the object never reached its floor' : 'released below the container floor, against it rather than into it';
  }
  const toward = worst.axis === 'x' ? 'in x' : 'in y';
  return worst.sign > 0 ? `released past the container's far edge ${toward}` : `released short of the container's near edge ${toward}`;
}

/**
 * The failures, grouped by cause and ranked.
 *
 * A group is only worth reporting when more than one failure shares it; a run whose every failure
 * has its own cause reports the failures and says they do not share one, which is a different and
 * equally useful finding.
 */
export function groupFailures(plan: ScenePlan, episodes: readonly HeldOutEpisode[]): readonly FailureGroup[] {
  const failed = episodes.filter((episode) => episode.notRun === null && !episode.success);
  if (failed.length === 0) return [];
  const groups = new Map<string, HeldOutEpisode[]>();
  for (const episode of failed) {
    const outside = outsideOf(plan, episode);
    const cause = outside === null ? 'the scene states no container, so the predicate could not be read' : causeOf(outside.worst);
    groups.set(cause, [...(groups.get(cause) ?? []), episode]);
  }
  return [...groups.entries()]
    .sort((left, right) => right[1].length - left[1].length)
    .map(([cause, members]) => {
      const example = members[0] as HeldOutEpisode;
      const outside = outsideOf(plan, example);
      const frames = example.frames ?? [];
      const half = outside?.half ?? ([0, 0, 0] as Triple);
      const centre = outside?.centre ?? ([0, 0, 0] as Triple);
      const frame = releaseFrameOf(frames, half, centre);
      const state = frames[frame]?.state ?? [];
      const joint = tightestJoint(state);
      const detail =
        outside === null
          ? 'no container in the scene'
          : `the object ended ${metres(outside.delta[0])} in x, ${metres(outside.delta[1])} in y and ${metres(outside.delta[2])} in z from the container's centre, and the inside is ${metres(outside.half[0])} by ${metres(outside.half[1])} by ${metres(outside.half[2])}`;
      return {
        cause,
        count: members.length,
        shareOfFailures: members.length / failed.length,
        example: {
          episode: example.index,
          frame,
          joint: joint.name,
          jointValue: joint.value,
          camera: 'the overhead view, 0.6 m above the table looking down the release',
          cameraRecorded: false,
          detail,
        },
      };
    });
}

/** `0.031 m`: three places, the formatter the reachability sentence already uses. */
function metres(value: number): string {
  return `${value.toFixed(3)} m`;
}

/**
 * The frame to look at: the last frame at which the object was over the container's mouth.
 *
 * When it never was, that is frame 0 and the sentence says the object never arrived — a different
 * failure from one that arrived and fell short, and the frame is what tells them apart.
 */
function releaseFrameOf(
  frames: readonly { readonly cup: readonly [number, number, number]; readonly state: readonly number[] }[],
  half: Triple,
  centre: Triple,
): number {
  let last = 0;
  for (let index = 0; index < frames.length; index += 1) {
    const cup = frames[index]?.cup;
    if (cup === undefined) continue;
    if (Math.abs(cup[0] - centre[0]) <= half[0] && Math.abs(cup[1] - centre[1]) <= half[1]) last = index;
  }
  return last;
}

/** The top-down view of the failure, drawn from the record rather than photographed. */
export function failureSvg(plan: ScenePlan, group: FailureGroup, episode: HeldOutEpisode): string | null {
  const table = plan.objects.find((object) => object.id === 'table');
  if (table === undefined || table.size === undefined) return null;
  const [width, depth] = [table.size[0], table.size[1]];
  const centre: [number, number] = [table.at[0], table.at[1]];
  const scale = 420;
  const toX = (x: number): number => scale / 2 + ((x - centre[0]) / width) * scale;
  const toY = (y: number): number => scale / 2 - ((y - centre[1]) / depth) * scale;
  const path = (episode.frames ?? []).map((frame) => `${toX(frame.cup[0]).toFixed(1)},${toY(frame.cup[1]).toFixed(1)}`).join(' ');
  const goal = plan.task?.success.kind === 'inside' ? interiorInWorld(plan, plan.task.success.object, episode.drawerOpen) : null;
  const goalBox =
    goal === null
      ? ''
      : `<rect x="${toX(goal.centre[0] - goal.half[0]).toFixed(1)}" y="${toY(goal.centre[1] + goal.half[1]).toFixed(1)}" width="${((goal.half[0] * 2) / width * scale).toFixed(1)}" height="${((goal.half[1] * 2) / depth * scale).toFixed(1)}" fill="none" stroke="var(--ok, #2f7d4f)" stroke-dasharray="4 3"/>`;
  const mark = episode.frames?.[group.example.frame];
  const markDot =
    mark === undefined ? '' : `<circle cx="${toX(mark.cup[0]).toFixed(1)}" cy="${toY(mark.cup[1]).toFixed(1)}" r="4" fill="#b3261e"/>`;
  const bodies = resolvedBodies(plan)
    .filter((body) => body.id !== 'table')
    .map((body) => `<circle cx="${toX(body.pos[0]).toFixed(1)}" cy="${toY(body.pos[1]).toFixed(1)}" r="3" fill="#555"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scale} ${scale}" width="${scale}" height="${scale}">
  <style>text{font:12px -apple-system,sans-serif;fill:#333}</style>
  <rect width="${scale}" height="${scale}" fill="#faf9f7"/>
  <rect x="0" y="0" width="${scale}" height="${scale}" fill="none" stroke="#ccc"/>
  ${goalBox}${bodies}
  <polyline points="${path}" fill="none" stroke="#7a7a7a" stroke-width="1.5"/>
  ${markDot}
  <text x="8" y="${scale - 10}">${escape(group.cause)} · episode ${group.example.episode} · frame ${group.example.frame} · drawn from the record, not photographed</text>
</svg>
`;
}

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The group's view, written beside the run's other evidence. */
export async function writeFailureViews(
  folder: string,
  plan: ScenePlan,
  groups: readonly FailureGroup[],
  episodes: readonly HeldOutEpisode[],
): Promise<readonly string[]> {
  const directory = path.join(folder, 'failures');
  await mkdir(directory, { recursive: true });
  const written: string[] = [];
  for (const [index, group] of groups.entries()) {
    const episode = episodes.find((candidate) => candidate.index === group.example.episode);
    if (episode === undefined) continue;
    const svg = failureSvg(plan, group, episode);
    if (svg === null) continue;
    const file = path.join(directory, `${index + 1}-${group.cause.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.svg`);
    await writeFile(file, svg);
    written.push(file);
  }
  return written;
}
