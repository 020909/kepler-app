/**
 * Two rungs of the intake ladder, read for what they **do not** say.
 *
 * Both of these formats are used by real robot corpora and both leave the same hole in the same
 * place: the frame clock. RLDS as DROID publishes it carries no timestamp per step, and a rosbag2
 * recording carries two clocks at once — the machine's receipt time and, when it records `/clock`,
 * the simulator's own time — with nothing in the file that maps one to the other.
 *
 * The rule this module enforces is that a rate is **read or declared, never assumed**. A converted
 * dataset whose `fps` was a default is a dataset whose timestamps are a guess with a number attached,
 * and a policy trained on it learns a speed nobody chose. So the rate arrives either from the shard's
 * own metadata or from a person saying which rate it is, and its absence is a refusal that names the
 * field rather than a default that names nothing.
 */

export interface RldsMetadata {
  /** The rate the shard's metadata declares, when the producer wrote one. */
  readonly fps?: unknown;
  /** tfds' own description of the features, which is where a timestamp rate would appear if it did. */
  readonly features?: Readonly<Record<string, unknown>> | unknown;
}

export type RldsRate =
  | { readonly ok: true; readonly fps: number; readonly source: 'metadata' | 'declared'; readonly sentence: string }
  | { readonly ok: false; readonly field: 'fps'; readonly sentence: string };

/** The rate as a number this build can use, or null when it is not one. */
function rateOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

/**
 * The rate an RLDS shard is read at.
 *
 * The metadata wins when it has one, because the producer's own statement beats a person's memory of
 * the corpus. A declaration is the second route and is **recorded as declared**: a converted dataset
 * whose timestamps came from a declared rate says so in its own metadata, so a reader cannot mistake
 * a declared clock for a measured one.
 */
export function rldsRate(input: { readonly shard: string; readonly metadata?: RldsMetadata | null; readonly declaredFps?: number | null }): RldsRate {
  const declared = rateOf(input.declaredFps);
  const meta = input.metadata ?? null;
  const stated = meta === null ? null : rateOf(meta.fps);
  if (stated !== null) {
    return { ok: true, fps: stated, source: 'metadata', sentence: `${input.shard} declares ${stated} fps in its own metadata` };
  }
  if (declared !== null) {
    return {
      ok: true,
      fps: declared,
      source: 'declared',
      sentence: `${input.shard} declares no rate, so ${declared} fps was declared for it and every timestamp is frame_index / ${declared}`,
    };
  }
  return {
    ok: false,
    field: 'fps',
    sentence: `${input.shard} carries no fps in its metadata and none was declared, so this build refuses it rather than assuming a rate: RT-1, DROID and Open X-Embodiment shards do not always agree and a guessed clock is a policy trained at a speed nobody chose`,
  };
}

/** What a clock domain is, and what in the bag proves it exists. */
export interface ClockDomain {
  readonly id: 'system' | 'sim';
  /** The field or topic the domain was read from, so the claim has a source. */
  readonly evidence: string;
  /** How many messages the domain covers, when the bag counted them. */
  readonly messages: number;
}

export interface BagTopicLike {
  readonly name: string;
  readonly type: string;
  readonly count?: number;
}

export type ClockMapping = 'declared' | 'missing' | 'single';

export interface ClockReport {
  readonly domains: readonly ClockDomain[];
  readonly mapping: ClockMapping;
  /** What the episode timestamps are, given the mapping: one domain, or one per episode and unknown. */
  readonly episodeClock: 'system' | 'sim' | 'unmapped';
  readonly sentence: string;
}

const CLOCK_TOPIC = 'rosgraph_msgs/msg/Clock';

/**
 * Every clock a bag carries, and whether anything maps them.
 *
 * `metadata.yaml` summarises a bag and the SQLite tables are the bag, so the topics come from the
 * summary: a `/clock` topic is the simulator's time and its absence is the machine's own. A bag with
 * both has two clocks and **no mapping** unless one was declared, because rosbag2 records the receipt
 * time in its own column and the simulated time in a message payload, and nothing in the format says
 * which one a joint state belongs to.
 */
export function reportClocks(topics: readonly BagTopicLike[], options: { readonly mapping?: Readonly<Record<string, string>> | null } = {}): ClockReport {
  const system: ClockDomain = { id: 'system', evidence: 'the bag’s receipt time column, which every message has', messages: countOf(topics) };
  const clock = topics.find((topic) => topic.type === CLOCK_TOPIC || topic.name === '/clock');
  if (clock === undefined) {
    return {
      domains: [system],
      mapping: 'single',
      episodeClock: 'system',
      sentence: 'one clock: the bag’s receipt time. The recording holds no /clock, so its stamps are the machine’s',
    };
  }
  const sim: ClockDomain = { id: 'sim', evidence: `${clock.name} (${clock.type}) carrying the simulator’s time`, messages: clock.count ?? 0 };
  const declared = options.mapping ?? null;
  if (declared !== null && Object.keys(declared).length > 0) {
    const target = declared['episodeClock'];
    return {
      domains: [system, sim],
      mapping: 'declared',
      episodeClock: target === 'sim' ? 'sim' : 'system',
      sentence: `two clocks, mapped by declaration: episode stamps are ${target === 'sim' ? 'the simulator’s' : 'the machine’s'} time and the other is ${target === 'sim' ? 'the machine’s' : 'the simulator’s'}`,
    };
  }
  return {
    domains: [system, sim],
    mapping: 'missing',
    episodeClock: 'unmapped',
    sentence: 'two clocks — the bag’s receipt time and the simulator’s /clock — and no mapping between them, so this build reports both and refuses to pick one',
  };
}

function countOf(topics: readonly BagTopicLike[]): number {
  return topics.reduce((sum, topic) => sum + (topic.count ?? 0), 0);
}
