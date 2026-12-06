/**
 * Stack-adaptive examples (B8).
 *
 * The chips are copy, so the tests are about honesty and shape rather than behaviour: each stack
 * gets its own concrete requests, LeRobot keeps the two chips Home already resolved, an unknown or
 * unanswered stack falls back rather than showing an empty row, and no example smuggles in a path,
 * a URL or a result it cannot know.
 */
import { describe, expect, it } from 'vitest';
import { exampleStack, examplesFor } from '../src/shared/stack-examples.ts';

const ALL = ['lerobot', 'ros2', 'isaac', 'robomimic', 'openpi', 'own'] as const;

describe('examples for a stack', () => {
  it('keeps LeRobot s own chips', () => {
    const chips = examplesFor(['lerobot']);
    expect(chips.map((chip) => chip.id)).toEqual(['wide', 'place']);
    expect(chips[0]!.sentence).toBe('pick up the wide cup');
    expect(chips.every((chip) => chip.stack === 'lerobot')).toBe(true);
  });

  it('gives ROS 2 a bag, a topic and a bring-up', () => {
    const chips = examplesFor(['ros2']);
    expect(chips.map((chip) => chip.id)).toEqual(['ros2-bag', 'ros2-topic', 'ros2-bringup']);
    expect(chips.some((chip) => /rosbag2/.test(chip.sentence))).toBe(true);
    expect(chips.some((chip) => /bring up/.test(chip.sentence))).toBe(true);
    expect(chips.every((chip) => chip.stack === 'ros2')).toBe(true);
  });

  it('gives Isaac an Isaac Lab task, a Newton job and a Cosmos job', () => {
    const chips = examplesFor(['isaac']);
    expect(chips.map((chip) => chip.id)).toEqual(['isaac-task', 'isaac-newton', 'isaac-cosmos']);
    expect(chips.every((chip) => /Isaac|Newton|Cosmos/.test(chip.sentence))).toBe(true);
  });

  it('prefers LeRobot when it is one of several stacks, then ROS 2 over Isaac', () => {
    expect(exampleStack(['isaac', 'lerobot'])).toBe('lerobot');
    expect(exampleStack(['isaac', 'ros2'])).toBe('ros2');
    expect(exampleStack(['isaac'])).toBe('isaac');
  });

  it('falls back to LeRobot for an unanswered or unknown stack', () => {
    for (const stacks of [null, undefined, [], ['robomimic'], ['own']] as const) {
      expect(examplesFor(stacks).map((chip) => chip.id)).toEqual(['wide', 'place']);
    }
  });

  it('is deterministic and every chip has a title, a sentence and a known glyph', () => {
    for (const stack of ALL) {
      const first = examplesFor([stack]);
      expect(examplesFor([stack])).toEqual(first);
      for (const chip of first) {
        expect(chip.title.length).toBeGreaterThan(0);
        expect(chip.sentence.length).toBeGreaterThan(12);
        expect(['hand', 'package', 'search', 'radio', 'server', 'database', 'gauge']).toContain(chip.glyph);
        expect(chip.sentence).not.toMatch(/https?:\/\/|\/Users\/|\/home\//);
      }
    }
  });
});
