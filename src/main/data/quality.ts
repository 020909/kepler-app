/**
 * Data quality, ranked worst first (K31, M2).
 *
 * Every number here is signal maths over a LeRobot v3 dataset's own parquet, on the CPU, with no
 * model: the cheap checks the 2025–2026 curation papers and the community's small tools agree on
 * (RINSE's smoothness, a spectral score, idle time, frozen joints, sync gaps, saturation, length).
 * Each episode gets its numbers and a list of flags, each flag naming the metric and the threshold
 * it crossed, so a row's place in the ranking can always be explained in one sentence.
 *
 *   idle         seconds the action barely moves at the start or the end (trim candidates)
 *   frozen       state dimensions that never change while others do (a dead joint or a dead encoder)
 *   smoothness   SPARC of the action speed profile (Balasubramanian 2015): more negative is jerkier
 *   high-freq    share of action-velocity power above a quarter of the frame rate (shaky teleop)
 *   gaps         frames whose timestamp step is over 1.5 frame periods (dropped frames)
 *   saturated    share of frames with an action at the dataset's own min or max (clipping)
 *   short        under 40% of the dataset's median length (an aborted take)
 *
 * Thresholds are relative to the dataset where that is the honest reading (smoothness and
 * high-frequency use robust z-scores against the dataset's own median), and absolute where the
 * quantity is physical (seconds, frame periods).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readDatasetIndex } from '../lerobot/index.ts';
import { hasColumn, parquetColumns, readParquetRows, toNumber } from '../lerobot/parquet.ts';

export interface EpisodeSignal {
  readonly episode: number;
  readonly timestamps: readonly number[];
  readonly states: readonly (readonly number[])[];
  readonly actions: readonly (readonly number[])[];
}

export type QualityFlagCode = 'idle' | 'frozen' | 'jerky' | 'high-freq' | 'gaps' | 'saturated' | 'short' | 'camera';

export interface QualityFlag {
  readonly code: QualityFlagCode;
  /** One line for the table. */
  readonly line: string;
  /** The sentence for the hover: the number, the threshold and what it usually means. */
  readonly sentence: string;
  /** How bad, 0 to 1, so flags of one kind can be ranked against each other. */
  readonly weight: number;
  /** Launch: seconds into the episode where the problem is first seen, so a click opens it there. */
  readonly at?: number;
}

export interface EpisodeQuality {
  readonly episode: number;
  readonly frames: number;
  readonly seconds: number;
  readonly idleHeadSeconds: number;
  readonly idleTailSeconds: number;
  readonly frozenJoints: readonly number[];
  readonly sparc: number | null;
  readonly highFreqShare: number | null;
  readonly gaps: number;
  readonly saturatedShare: number;
  /** The sharpest frame-to-frame change in action speed, in action units per second squared. */
  readonly peakJerk: number;
  /** Share of the episode the action spends still at either end (0 to 1). */
  readonly deadShare: number;
  readonly flags: readonly QualityFlag[];
  /**
   * 100 is clean and 0 is unusable: 100 minus the penalties in `components`, clamped and rounded.
   * Higher is better, so the ranking sorts ascending and the worst episode is first.
   */
  readonly score: number;
  /** The points each kind of problem took off the score; the components add up to 100 - score. */
  readonly components: Readonly<Record<QualityComponent, number>>;
  /** The three largest penalties, worst first, each with the sentence that explains it. */
  readonly reasons: readonly { readonly code: QualityFlagCode; readonly points: number; readonly sentence: string }[];
}

export type QualityComponent = 'idle' | 'motion' | 'frozen' | 'gaps' | 'saturated' | 'short' | 'camera';

export interface DatasetQuality {
  readonly root: string;
  readonly fps: number;
  readonly episodes: readonly EpisodeQuality[];
  /** Episodes the budget did not reach, so a partial ranking says it is partial. */
  readonly unread: number;
  readonly line: string;
  readonly sentence: string;
}

// Signal maths ------------------------------------------------------------------------------------

/** In-place radix-2 FFT over real and imaginary arrays whose length is a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k += 1) {
        const wr = Math.cos(angle * k);
        const wi = Math.sin(angle * k);
        const a = start + k;
        const b = a + size / 2;
        const tr = re[b]! * wr - im[b]! * wi;
        const ti = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
}

function magnitudes(signal: readonly number[], padTo: number): Float64Array {
  let n = 1;
  while (n < padTo) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  signal.forEach((value, index) => {
    re[index] = value;
  });
  fft(re, im);
  const out = new Float64Array(n / 2 + 1);
  for (let k = 0; k <= n / 2; k += 1) out[k] = Math.hypot(re[k]!, im[k]!);
  return out;
}

/** Per-frame speed of a vector signal: the norm of the first difference, times the frame rate. */
export function speedProfile(vectors: readonly (readonly number[])[], fps: number): number[] {
  const speeds: number[] = [];
  for (let i = 1; i < vectors.length; i += 1) {
    const a = vectors[i - 1]!;
    const b = vectors[i]!;
    let sum = 0;
    for (let d = 0; d < Math.min(a.length, b.length); d += 1) sum += (b[d]! - a[d]!) ** 2;
    speeds.push(Math.sqrt(sum) * fps);
  }
  return speeds;
}

/**
 * SPARC, the spectral arc length of a speed profile (Balasubramanian et al. 2015): the length of the
 * normalised magnitude spectrum up to an adaptive cutoff (amplitude above 5%, at most 10 Hz). A
 * smooth movement has a compact spectrum and a value near -1.5; tremor and corrections push it more
 * negative. Null for a profile too short or too still to have a spectrum.
 */
export function sparc(speeds: readonly number[], fps: number, cutoffHz = 10, threshold = 0.05): number | null {
  if (speeds.length < 8 || Math.max(...speeds) <= 1e-9) return null;
  const spectrum = magnitudes(speeds, speeds.length * 4);
  const peak = Math.max(...spectrum);
  if (peak <= 0) return null;
  const bins = spectrum.length;
  const hzPerBin = fps / 2 / (bins - 1);
  const maxBin = Math.min(bins - 1, Math.floor(cutoffHz / hzPerBin));
  let last = 0;
  for (let k = 0; k <= maxBin; k += 1) if (spectrum[k]! / peak >= threshold) last = k;
  if (last < 1) return 0;
  const span = last * hzPerBin;
  let length = 0;
  for (let k = 1; k <= last; k += 1) {
    const df = hzPerBin / span;
    const dm = (spectrum[k]! - spectrum[k - 1]!) / peak;
    length += Math.sqrt(df * df + dm * dm);
  }
  return -length;
}

/** Share of the power of a signal above a frequency, from its magnitude spectrum. */
export function powerAbove(signal: readonly number[], fps: number, hz: number): number | null {
  if (signal.length < 8) return null;
  const mean = signal.reduce((a, b) => a + b, 0) / signal.length;
  /**
   * K31: a signal with no real variation (motion at a perfectly steady speed) leaves only rounding
   * noise after the mean is removed, and rounding noise is white, so it read as all high-frequency
   * ("shaky"). Variation below a millionth of the signal's own size is no variation.
   */
  const scale = Math.max(...signal.map((value) => Math.abs(value)), 1e-12);
  const spread = Math.sqrt(signal.reduce((sum, value) => sum + (value - mean) ** 2, 0) / signal.length);
  if (spread <= scale * 1e-6) return 0;
  const spectrum = magnitudes(
    signal.map((value) => value - mean),
    signal.length,
  );
  const hzPerBin = fps / 2 / (spectrum.length - 1);
  let total = 0;
  let high = 0;
  for (let k = 1; k < spectrum.length; k += 1) {
    const power = spectrum[k]! ** 2;
    total += power;
    if (k * hzPerBin > hz) high += power;
  }
  return total <= 0 ? null : high / total;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Robust z: distance from the median in units of 1.4826 × the median absolute deviation. */
function robustZ(value: number, values: readonly number[]): number {
  const centre = median(values);
  const mad = median(values.map((entry) => Math.abs(entry - centre))) * 1.4826;
  return mad <= 1e-12 ? 0 : (value - centre) / mad;
}

// Per-episode metrics ----------------------------------------------------------------------------

interface RawMetrics {
  episode: number;
  frames: number;
  seconds: number;
  idleHeadSeconds: number;
  idleTailSeconds: number;
  frozenJoints: number[];
  sparc: number | null;
  highFreqShare: number | null;
  gaps: number;
  saturatedShare: number;
  peakJerk: number;
  deadShare: number;
  /** Launch: when each problem is first seen, in seconds from the episode's start. */
  idleTailStart: number;
  roughestAt: number | null;
  gapAt: number | null;
  saturatedAt: number | null;
}

function rawMetrics(signal: EpisodeSignal, fps: number, bounds: { min: number[]; max: number[] } | null): RawMetrics {
  const frames = signal.actions.length;
  const speeds = speedProfile(signal.actions, fps);
  /** Idle: speed under 5% of the episode's own 95th percentile speed, counted from each end. */
  const sorted = [...speeds].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const still = (speed: number): boolean => speed <= 0.05 * p95;
  let head = 0;
  while (head < speeds.length && still(speeds[head]!)) head += 1;
  let tail = 0;
  while (tail < speeds.length - head && still(speeds[speeds.length - 1 - tail]!)) tail += 1;

  const width = signal.states[0]?.length ?? 0;
  const ranges: number[] = [];
  for (let d = 0; d < width; d += 1) {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const state of signal.states) {
      const value = state[d] ?? 0;
      if (value < low) low = value;
      if (value > high) high = value;
    }
    ranges.push(high - low);
  }
  const moving = ranges.some((range) => range > 1e-6);
  const frozenJoints = moving ? ranges.map((range, index) => (range <= 1e-9 ? index : -1)).filter((index) => index >= 0) : [];

  let gaps = 0;
  let gapAt: number | null = null;
  const t0 = signal.timestamps[0] ?? 0;
  for (let i = 1; i < signal.timestamps.length; i += 1) {
    if (gapAt === null && fps > 0 && signal.timestamps[i]! - signal.timestamps[i - 1]! > Math.max(1.5 / fps, 0.05)) gapAt = signal.timestamps[i - 1]! - t0;
    // Beta (Isaac ROS r2b, 476 Hz joint states): a few milliseconds of jitter at a high rate is not a
    // dropped frame. A gap also has to outlast one camera frame at 30 fps (50 ms).
    if (fps > 0 && signal.timestamps[i]! - signal.timestamps[i - 1]! > Math.max(1.5 / fps, 0.05)) gaps += 1;
  }

  let saturated = 0;
  let saturatedAt: number | null = null;
  if (bounds !== null) {
    signal.actions.forEach((action, i) => {
      if (action.some((value, d) => Math.abs(value - bounds.min[d]!) < 1e-9 || Math.abs(value - bounds.max[d]!) < 1e-9)) {
        saturated += 1;
        if (saturatedAt === null && fps > 0) saturatedAt = i / fps;
      }
    });
  }
  /** The roughest moment: where the speed changes fastest (a jerk or a correction). */
  let roughestAt: number | null = null;
  let roughest = 0;
  for (let i = 1; i < speeds.length; i += 1) {
    const change = Math.abs(speeds[i]! - speeds[i - 1]!);
    if (change > roughest && fps > 0) {
      roughest = change;
      roughestAt = i / fps;
    }
  }
  const velocity = speeds;
  return {
    episode: signal.episode,
    frames,
    seconds: fps > 0 ? frames / fps : 0,
    idleHeadSeconds: fps > 0 ? head / fps : 0,
    idleTailSeconds: fps > 0 ? tail / fps : 0,
    frozenJoints,
    sparc: sparc(speeds, fps),
    highFreqShare: powerAbove(velocity, fps, fps / 4),
    gaps,
    saturatedShare: frames === 0 ? 0 : saturated / frames,
    peakJerk: speeds.length < 2 || fps <= 0 ? 0 : roughest * fps,
    deadShare: frames === 0 ? 0 : (head + tail) / frames,
    idleTailStart: fps > 0 ? Math.max(0, speeds.length - tail) / fps : 0,
    roughestAt,
    gapAt,
    saturatedAt,
  };
}

/** The flags for one episode, against the dataset it belongs to. */
function flagsFor(metrics: RawMetrics, all: readonly RawMetrics[]): QualityFlag[] {
  const flags: QualityFlag[] = [];
  const idle = metrics.idleHeadSeconds + metrics.idleTailSeconds;
  if (idle >= 2 || (metrics.seconds > 0 && idle / metrics.seconds >= 0.25)) {
    flags.push({
      code: 'idle',
      line: `${idle.toFixed(1)} s idle`,
      sentence: `The action barely moves for ${metrics.idleHeadSeconds.toFixed(1)} s at the start and ${metrics.idleTailSeconds.toFixed(1)} s at the end (${Math.round((idle / Math.max(metrics.seconds, 1e-9)) * 100)}% of the episode); trimming it removes frames that teach the policy to wait.`,
      weight: Math.min(1, idle / Math.max(metrics.seconds, 1e-9)),
      at: metrics.idleHeadSeconds >= metrics.idleTailSeconds ? 0 : metrics.idleTailStart,
    });
  }
  if (metrics.frozenJoints.length > 0) {
    flags.push({
      code: 'frozen',
      line: `${metrics.frozenJoints.length} frozen joint${metrics.frozenJoints.length === 1 ? '' : 's'}`,
      sentence: `State dimension${metrics.frozenJoints.length === 1 ? '' : 's'} ${metrics.frozenJoints.join(', ')} never change in this episode while others do: usually a dead encoder or an unplugged motor.`,
      weight: 1,
      at: 0,
    });
  }
  const sparcs = all.map((entry) => entry.sparc).filter((value): value is number => value !== null);
  if (metrics.sparc !== null && sparcs.length >= 5) {
    const z = robustZ(metrics.sparc, sparcs);
    if (z <= -2.5) {
      flags.push({
        code: 'jerky',
        line: 'Jerky',
        sentence: `The action's smoothness (SPARC ${metrics.sparc.toFixed(2)}) is ${Math.abs(z).toFixed(1)} robust deviations worse than this dataset's median (${median(sparcs).toFixed(2)}): corrections and tremor the policy will copy.`,
        weight: Math.min(1, Math.abs(z) / 6),
        ...(metrics.roughestAt === null ? {} : { at: metrics.roughestAt }),
      });
    }
  }
  const shares = all.map((entry) => entry.highFreqShare).filter((value): value is number => value !== null);
  if (metrics.highFreqShare !== null && shares.length >= 5) {
    const z = robustZ(metrics.highFreqShare, shares);
    if (z >= 2.5 && metrics.highFreqShare > 0.1) {
      flags.push({
        code: 'high-freq',
        line: 'Shaky',
        sentence: `${Math.round(metrics.highFreqShare * 100)}% of the action's motion is above a quarter of the frame rate, ${z.toFixed(1)} robust deviations over this dataset's median: shaky teleoperation.`,
        weight: Math.min(1, z / 6),
        ...(metrics.roughestAt === null ? {} : { at: metrics.roughestAt }),
      });
    }
  }
  if (metrics.gaps > 0) {
    flags.push({
      code: 'gaps',
      line: `${metrics.gaps} dropped frame${metrics.gaps === 1 ? '' : 's'}`,
      sentence: `${metrics.gaps} timestamp step${metrics.gaps === 1 ? ' is' : 's are'} longer than 1.5 frame periods: frames were dropped while recording, so the action and the cameras are out of step there.`,
      weight: Math.min(1, metrics.gaps / 10),
      ...(metrics.gapAt === null ? {} : { at: metrics.gapAt }),
    });
  }
  if (metrics.saturatedShare >= 0.05) {
    flags.push({
      code: 'saturated',
      line: `${Math.round(metrics.saturatedShare * 100)}% at the limit`,
      sentence: `${Math.round(metrics.saturatedShare * 100)}% of frames have an action at this dataset's own minimum or maximum: the command was clipped, so the recorded action is not what the operator asked for.`,
      weight: Math.min(1, metrics.saturatedShare),
      ...(metrics.saturatedAt === null ? {} : { at: metrics.saturatedAt }),
    });
  }
  const lengths = all.map((entry) => entry.frames);
  const typical = median(lengths);
  if (typical > 0 && metrics.frames < 0.4 * typical) {
    flags.push({
      code: 'short',
      line: 'Short',
      sentence: `${metrics.frames} frames against a median of ${Math.round(typical)}: usually an aborted take.`,
      weight: 1 - metrics.frames / typical,
      at: 0,
    });
  }
  return flags;
}

// Reading the dataset -----------------------------------------------------------------------------

function vector(value: unknown): number[] {
  if (Array.isArray(value)) return value.map((entry) => toNumber(entry));
  if (ArrayBuffer.isView(value)) return Array.from(value as unknown as ArrayLike<number>, (entry) => Number(entry));
  return [];
}

/** Every episode's timestamps, states and actions, across every data file, within a time budget. */
export async function readEpisodeSignals(root: string, budgetMs = 20_000): Promise<{ signals: EpisodeSignal[]; fps: number; total: number }> {
  const started = Date.now();
  const index = await readDatasetIndex(root);
  const info = JSON.parse(await readFile(path.join(root, 'meta/info.json'), 'utf8')) as { fps?: number; total_episodes?: number };
  const fps = typeof info.fps === 'number' ? info.fps : 0;
  const byEpisode = new Map<number, { timestamps: number[]; states: number[][]; actions: number[][] }>();
  for (const file of index.dataFiles.map((entry) => path.join(root, entry))) {
    if (Date.now() - started > budgetMs) break;
    const columns = await parquetColumns(file);
    const wanted = ['episode_index', 'timestamp', 'observation.state', 'action'].filter((name) => hasColumn(columns, name));
    if (!wanted.includes('episode_index') || !wanted.includes('action')) continue;
    for (const row of await readParquetRows(file, wanted)) {
      const episode = toNumber(row['episode_index']);
      let entry = byEpisode.get(episode);
      if (entry === undefined) {
        entry = { timestamps: [], states: [], actions: [] };
        byEpisode.set(episode, entry);
      }
      entry.timestamps.push(toNumber(row['timestamp']));
      entry.states.push(vector(row['observation.state']));
      entry.actions.push(vector(row['action']));
    }
  }
  const signals = [...byEpisode.entries()].sort((a, b) => a[0] - b[0]).map(([episode, entry]) => ({ episode, ...entry }));
  return { signals, fps, total: typeof info.total_episodes === 'number' ? info.total_episodes : signals.length };
}

/**
 * How far an episode's declared camera span is from its own frame count, and whether that span is
 * shared with another episode. LeRobot v3 stores a from/to timestamp per camera per episode; a span
 * that is longer or shorter than frames / fps means the camera file and the joints disagree, and a
 * span reused by two episodes means one of them is showing the wrong footage.
 */
export interface CameraSpanDrift {
  readonly key: string;
  readonly driftSeconds: number;
  readonly expectedSeconds: number;
  readonly actualSeconds: number;
  readonly reused: boolean;
  readonly missing: boolean;
}

interface SpanRow {
  readonly index: number;
  readonly videos: Readonly<Record<string, { readonly fromTimestamp: number; readonly toTimestamp: number; readonly fileIndex: number; readonly chunkIndex: number }>>;
}

/** The camera span problem for each episode, keyed by episode index. Exported for its own tests. */
export function cameraSpanDrift(
  videoKeys: readonly string[],
  rows: readonly SpanRow[],
  framesOf: ReadonlyMap<number, number>,
  fps: number,
): Map<number, CameraSpanDrift> {
  const out = new Map<number, CameraSpanDrift>();
  if (videoKeys.length === 0 || fps <= 0) return out;
  const seen = new Map<string, number>();
  for (const row of rows) {
    for (const key of videoKeys) {
      const span = row.videos[key];
      if (span === undefined || (span.fromTimestamp <= 0 && span.toTimestamp <= 0)) continue;
      const signature = `${key}:${String(span.chunkIndex)}:${String(span.fileIndex)}:${span.fromTimestamp.toFixed(3)}:${span.toTimestamp.toFixed(3)}`;
      seen.set(signature, (seen.get(signature) ?? 0) + 1);
    }
  }
  for (const row of rows) {
    const frames = framesOf.get(row.index);
    if (frames === undefined) continue;
    const expected = frames / fps;
    let worst: CameraSpanDrift | null = null;
    for (const key of videoKeys) {
      const span = row.videos[key];
      const missing = span === undefined || (span.fromTimestamp <= 0 && span.toTimestamp <= 0);
      const actual = missing ? 0 : span.toTimestamp - span.fromTimestamp;
      const drift = missing ? expected : Math.abs(actual - expected);
      const signature = missing
        ? ''
        : `${key}:${String(span.chunkIndex)}:${String(span.fileIndex)}:${span.fromTimestamp.toFixed(3)}:${span.toTimestamp.toFixed(3)}`;
      const reused = signature !== '' && (seen.get(signature) ?? 0) > 1;
      const entry: CameraSpanDrift = { key, driftSeconds: drift, expectedSeconds: expected, actualSeconds: actual, reused, missing };
      /** Only a real disagreement counts: under half a second or 5 % of the episode is rounding. */
      const material = missing || reused || drift > Math.max(0.5, expected * 0.05);
      if (material && (worst === null || entry.driftSeconds > worst.driftSeconds || (missing && !worst.missing))) worst = entry;
    }
    if (worst !== null) out.set(row.index, worst);
  }
  return out;
}

/** The points each flag takes off the 0–100 score. Documented so a score is reproducible by hand. */
const PENALTIES: Readonly<Record<QualityFlagCode, number>> = {
  idle: 18,
  frozen: 20,
  jerky: 20,
  'high-freq': 14,
  gaps: 15,
  saturated: 12,
  short: 12,
  camera: 12,
};

function cameraFlag(drift: CameraSpanDrift): QualityFlag {
  const sentence = drift.missing
    ? `Camera ${drift.key} has no frame span recorded for this episode, so its footage cannot be matched to the joints.`
    : drift.reused
      ? `Camera ${drift.key} reuses another episode's exact frame span (${drift.actualSeconds.toFixed(1)} s), so one of the two episodes is showing the wrong footage.`
      : `Camera ${drift.key} spans ${drift.actualSeconds.toFixed(1)} s against ${drift.expectedSeconds.toFixed(1)} s of frames at this dataset's frame rate, so the footage and the joints drift apart.`;
  return { code: 'camera', line: 'Camera span mismatch', sentence, weight: drift.missing || drift.reused ? 1 : 0.6, at: 0 };
}

/** Rank already-read episodes. Exported so tests can drive it with synthetic signals. */
export function rankQuality(signals: readonly EpisodeSignal[], fps: number, camera: ReadonlyMap<number, CameraSpanDrift> = new Map()): EpisodeQuality[] {
  const width = signals[0]?.actions[0]?.length ?? 0;
  const min = new Array<number>(width).fill(Number.POSITIVE_INFINITY);
  const max = new Array<number>(width).fill(Number.NEGATIVE_INFINITY);
  for (const signal of signals) {
    for (const action of signal.actions) {
      for (let d = 0; d < width; d += 1) {
        const value = action[d] ?? 0;
        if (value < min[d]!) min[d] = value;
        if (value > max[d]!) max[d] = value;
      }
    }
  }
  /**
   * Beta (DROID, measured): a gripper that is open or closed sits at its own minimum or maximum on
   * most frames, which is its normal state, not clipping; robomimic's actions are normalised to ±1
   * and touch it routinely. A channel with three or fewer distinct values, or one the dataset as a
   * whole sits at a bound of on 2 % of frames or more, is its operating range rather than a clip, and
   * is not checked: a flag then means an episode clips unusually often for this dataset.
   */
  if (width > 0) {
    let frames = 0;
    const atBound = new Array<number>(width).fill(0);
    const seen = Array.from({ length: width }, () => new Set<number>());
    for (const signal of signals) {
      for (const action of signal.actions) {
        frames += 1;
        for (let d = 0; d < width; d += 1) {
          const value = action[d] ?? 0;
          if (seen[d]!.size <= 3) seen[d]!.add(value);
          if (Math.abs(value - min[d]!) < 1e-9 || Math.abs(value - max[d]!) < 1e-9) atBound[d]! += 1;
        }
      }
    }
    for (let d = 0; d < width; d += 1) {
      if (seen[d]!.size <= 3 || (frames > 0 && atBound[d]! / frames >= 0.02)) {
        min[d] = Number.NEGATIVE_INFINITY;
        max[d] = Number.POSITIVE_INFINITY;
      }
    }
  }
  const bounds = width > 0 ? { min, max } : null;
  const raw = signals.map((signal) => rawMetrics(signal, fps, bounds));
  /**
   * Severity curves, so a score is a measurement rather than a flag count. Peak jerk and dead time are
   * continuous: a jerk measured against the folder's own peak jerk (robust z, median/MAD) and the share
   * of the episode spent still. Both feed the motion and idle penalties even when the flag's own
   * threshold is what put the episode in the list.
   */
  const jerkValues = raw.map((metrics) => metrics.peakJerk);
  const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
  const severity = (code: QualityFlagCode, metrics: RawMetrics, weight: number): number => {
    const curve =
      code === 'jerky'
        ? clamp01(robustZ(metrics.peakJerk, jerkValues) / 4)
        : code === 'idle'
          ? clamp01(metrics.deadShare / 0.25)
          : code === 'gaps'
            ? clamp01(0.5 + metrics.gaps / 20)
            : weight;
    return Math.max(0.15, Math.min(1, Math.max(weight, curve)));
  };
  return raw
    .map((metrics) => {
      const flags = flagsFor(metrics, raw);
      const drift = camera.get(metrics.episode);
      if (drift !== undefined) flags.push(cameraFlag(drift));
      const components: Record<QualityComponent, number> = {
        idle: 0,
        motion: 0,
        frozen: 0,
        gaps: 0,
        saturated: 0,
        short: 0,
        camera: 0,
      };
      const penalties = flags.map((flag) => {
        const points = Math.round(PENALTIES[flag.code] * severity(flag.code, metrics, flag.weight) * 10) / 10;
        if (flag.code === 'jerky' || flag.code === 'high-freq') components.motion += points;
        else if (flag.code === 'camera') components.camera += points;
        else components[flag.code] += points;
        return { code: flag.code, points, sentence: flag.sentence };
      });
      const total = Object.values(components).reduce((sum, value) => sum + value, 0);
      const score = Math.max(0, Math.min(100, Math.round(100 - total)));
      const reasons = [...penalties].sort((a, b) => b.points - a.points || a.code.localeCompare(b.code)).slice(0, 3);
      return { ...metrics, flags, score, components, reasons };
    })
    .sort((a, b) => a.score - b.score || a.episode - b.episode);
}

export async function datasetQuality(root: string, budgetMs = 20_000): Promise<DatasetQuality> {
  const { signals, fps, total } = await readEpisodeSignals(root, budgetMs);
  let camera = new Map<number, CameraSpanDrift>();
  try {
    const layout = await readDatasetIndex(root);
    const framesOf = new Map(signals.map((signal) => [signal.episode, signal.actions.length]));
    camera = cameraSpanDrift(layout.info.videoKeys, layout.episodes, framesOf, fps);
  } catch {
    /** A dataset whose index cannot be re-read still gets every signal-based check. */
  }
  const episodes = rankQuality(signals, fps, camera);
  const flagged = episodes.filter((episode) => episode.flags.length > 0).length;
  const unread = Math.max(0, total - episodes.length);
  return {
    root,
    fps,
    episodes,
    unread,
    line: flagged === 0 ? `No quality flags in ${episodes.length} episodes` : `${flagged} of ${episodes.length} episodes flagged`,
    sentence: `Kepler measured ${episodes.length} episodes for idle time, frozen joints, smoothness, shaky motion, dropped frames, clipped actions, camera span and length, and scored each 0 to 100 (100 is clean); ${flagged} have at least one flag and are listed worst first.${unread > 0 ? ` ${unread} episodes were not read within the time budget.` : ''}`,
  };
}
