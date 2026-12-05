// @vitest-environment node
/**
 * Data quality, ranked worst first (K31, M2). Synthetic episodes with one known defect each, so
 * every flag is shown to fire on its defect and on nothing else; the FFT is checked against a
 * plain DFT; SPARC orders a smooth reach above a shaky one, as the paper's definition does.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fft, powerAbove, rankQuality, sparc, speedProfile, type EpisodeSignal } from '../src/main/data/quality.ts';
import { DATA_EXCLUDE, DATA_SAVE_SLICE, reasonFor, registerDataIpc } from '../src/main/ipc/data.ts';

const FPS = 10;

/** A smooth reach: a minimum-jerk position profile from 0 to 1 over n frames, on 2 dimensions. */
function reach(n: number, options: { noise?: number; idleHead?: number; idleTail?: number; frozen?: boolean; gapAt?: number; seed?: number } = {}): EpisodeSignal {
  let state = options.seed ?? 7;
  const random = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647 - 0.5;
  };
  const actions: number[][] = [];
  const states: number[][] = [];
  const timestamps: number[] = [];
  const head = options.idleHead ?? 0;
  const tail = options.idleTail ?? 0;
  for (let i = 0; i < head + n + tail; i += 1) {
    const t = Math.min(1, Math.max(0, (i - head) / (n - 1)));
    const x = 10 * t ** 3 - 15 * t ** 4 + 6 * t ** 5;
    const jitter = (options.noise ?? 0) * random();
    actions.push([x + jitter, 0.5 * x - jitter]);
    states.push([x, options.frozen ? 0.3 : 0.5 * x, 0.2 * x]);
    timestamps.push((i + (options.gapAt !== undefined && i >= options.gapAt ? 2 : 0)) / FPS);
  }
  return { episode: 0, timestamps, states, actions };
}

describe('the signal maths', () => {
  it('matches a plain DFT', () => {
    const signal = Array.from({ length: 16 }, (_, i) => Math.sin(i) + 0.3 * Math.cos(3 * i));
    const re = Float64Array.from(signal);
    const im = new Float64Array(16);
    fft(re, im);
    for (let k = 0; k < 16; k += 1) {
      let dr = 0;
      let di = 0;
      signal.forEach((value, n) => {
        dr += value * Math.cos((-2 * Math.PI * k * n) / 16);
        di += value * Math.sin((-2 * Math.PI * k * n) / 16);
      });
      expect(re[k]).toBeCloseTo(dr, 9);
      expect(im[k]).toBeCloseTo(di, 9);
    }
  });

  it('scores a smooth reach smoother than the same reach with tremor', () => {
    const smooth = sparc(speedProfile(reach(60).actions, FPS), FPS)!;
    const shaky = sparc(speedProfile(reach(60, { noise: 0.05 }).actions, FPS), FPS)!;
    expect(smooth).toBeLessThan(0);
    expect(shaky).toBeLessThan(smooth);
  });

  it('puts more power above a quarter of the frame rate in a shaky signal', () => {
    const smooth = powerAbove(speedProfile(reach(60).actions, FPS), FPS, FPS / 4)!;
    const shaky = powerAbove(speedProfile(reach(60, { noise: 0.05 }).actions, FPS), FPS, FPS / 4)!;
    expect(shaky).toBeGreaterThan(smooth);
  });

  // K31: found on MCAP recordings. Motion at a perfectly steady speed left only rounding noise in
  // the speed profile, and rounding noise is white, so it read as 88% "shaky".
  it('finds no high-frequency power in motion at a perfectly steady speed', () => {
    const steady = Array.from({ length: 120 }, (_, i) => [Math.sin(i / 120), Math.cos(i / 120)]);
    expect(powerAbove(speedProfile(steady, FPS), FPS, FPS / 4)).toBe(0);
    const wobble = steady.map(([x, y], i) => [x! + 0.02 * Math.sin(i * 2.7), y!]);
    expect(powerAbove(speedProfile(wobble, FPS), FPS, FPS / 4)!).toBeGreaterThan(0.1);
  });
});

describe('ranking a dataset worst first', () => {
  const clean = Array.from({ length: 8 }, (_, i) => ({ ...reach(50, { seed: i + 1, noise: 0.002 }), episode: i }));
  const defects: Record<string, EpisodeSignal> = {
    idle: { ...reach(50, { idleHead: 20, idleTail: 15 }), episode: 100 },
    frozen: { ...reach(50, { frozen: true }), episode: 101 },
    jerky: { ...reach(50, { noise: 0.2, seed: 3 }), episode: 102 },
    gaps: { ...reach(50, { gapAt: 20 }), episode: 103 },
    short: { ...reach(12), episode: 104 },
  };
  const ranked = rankQuality([...clean, ...Object.values(defects)], FPS);
  const flagsOf = (episode: number) => ranked.find((entry) => entry.episode === episode)!.flags.map((flag) => flag.code);

  it('flags each defect on its own episode', () => {
    expect(flagsOf(100)).toContain('idle');
    expect(flagsOf(101)).toContain('frozen');
    expect(flagsOf(102)).toEqual(expect.arrayContaining(['jerky']));
    expect(flagsOf(103)).toContain('gaps');
    expect(flagsOf(104)).toContain('short');
  });

  it('leaves the clean episodes unflagged and ranks every flagged one above them', () => {
    for (let i = 0; i < 8; i += 1) expect(flagsOf(i), `episode ${i}`).toEqual([]);
    const firstClean = ranked.findIndex((entry) => entry.flags.length === 0);
    expect(ranked.slice(0, firstClean).every((entry) => entry.episode >= 100)).toBe(true);
    expect(firstClean).toBe(5);
  });

  it('says what each flag measured in its sentence', () => {
    const idle = ranked.find((entry) => entry.episode === 100)!.flags.find((flag) => flag.code === 'idle')!;
    expect(idle.sentence).toMatch(/barely moves for 2\.\d s at the start and 1\.\d s at the end/);
  });
});

describe('exclusions and slices over IPC', () => {
  const handlers = new Map<string, (event: unknown, raw: unknown) => Promise<unknown>>();
  registerDataIpc({ handle: (channel: string, fn: (event: unknown, raw: unknown) => Promise<unknown>) => handlers.set(channel, fn), on: vi.fn() } as never);

  it('refuses an exclusion when no reference set is pinned, and says how to pin one', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-data-'));
    const answer = (await handlers.get(DATA_EXCLUDE)!({}, { root, episode: 3, flag: 'idle' })) as { excluded: boolean; sentence: string };
    expect(answer.excluded).toBe(false);
    expect(answer.sentence).toMatch(/Pin a reference set first/);
  });

  it('writes a slice file and names where it went', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-data-'));
    const answer = (await handlers.get(DATA_SAVE_SLICE)!({}, { root, episodes: [4, 1, 4, 9] })) as { path: string; sentence: string };
    expect(answer.path).toMatch(/\.kepler\/slices\/slice-[0-9a-f]{12}\.json$/);
    expect(answer.sentence).toMatch(/^3 episodes saved as slice-/);
  });

  it('files a quality exclusion under the closest reason in the closed list', () => {
    expect(reasonFor('short')).toBe('cut-short');
    expect(reasonFor('gaps')).toBe('camera-stall');
    expect(reasonFor('jerky')).toBe('low-quality');
  });
});

describe('a new version without some episodes', () => {
  it('builds LeRobot’s own delete_episodes command into a sibling folder, never the source', async () => {
    const { planNewVersion } = await import('../src/main/data/edit.ts');
    const plan = planNewVersion('/data/pusht', [9, 2, 2, 5]);
    expect(plan.target).toBe('/data/pusht-without-3');
    expect(plan.command).toBe(
      "lerobot-edit-dataset --repo_id=local/pusht --root=/data/pusht --new_repo_id=local/pusht-without-3 --new_root=/data/pusht-without-3 --operation.type=delete_episodes '--operation.episode_indices=[2, 5, 9]'",
    );
    expect(() => planNewVersion('/data/pusht', [])).toThrow(/at least one episode/);
  });

  it('hands the command over on an Intel Mac instead of pretending to write', async () => {
    const { planNewVersion, writeNewVersion } = await import('../src/main/data/edit.ts');
    const answer = await writeNewVersion('/nowhere', planNewVersion('/data/pusht', [1]), { platform: 'darwin-x64', python: null });
    expect(answer.written).toBe(false);
    expect(answer.sentence).toMatch(/^This Mac can't run current LeRobot \(needs PyTorch 2\.7\+\), so the new version is the command below/);
  });

  it('runs it with this machine’s LeRobot where there is one, and reports the folder', async () => {
    const { planNewVersion, writeNewVersion } = await import('../src/main/data/edit.ts');
    const answer = await writeNewVersion('/nowhere', planNewVersion('/data/pusht', [1, 4]), { platform: 'linux-x64', python: '/usr/bin/true' });
    expect(answer).toMatchObject({ written: true, folder: '/data/pusht-without-2' });
  });
});

describe('comparing two datasets', () => {
  it('matches re-indexed episodes by content, counts added and removed, and flags a shifted feature', async () => {
    const { diffSignals } = await import('../src/main/data/diff.ts');
    const left = Array.from({ length: 6 }, (_, i) => ({ ...reach(40 + i, { seed: i + 2, noise: 0.01 }), episode: i }));
    const shifted = { ...reach(70, { seed: 99 }), episode: 0 };
    const moved = { ...shifted, actions: shifted.actions.map(([a, b]) => [a! + 3, b!]) };
    const right = [...left.slice(2).map((signal, i) => ({ ...signal, episode: i })), moved];
    const diff = diffSignals('/a', left, '/b', right, FPS);
    expect([diff.shared, diff.onlyLeft, diff.onlyRight]).toEqual([4, 2, 1]);
    expect(diff.line).toMatch(/^1 added · 2 removed · \d+ features shifted$/);
    expect(diff.shifts[0]?.feature).toBe('action[0]');
    expect(diff.shifts[0]?.flagged).toBe(true);
  });
});
