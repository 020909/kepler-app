/**
 * The rig: the machine an attempt actually ran on, and the device it ran with.
 *
 * A rig is not a preference, it is provenance. Two attempts that differ in a config and also in
 * the machine are two changes at once, and a diff that names only the config claims more than it
 * knows. So a rig is recorded as its own file beside the attempt rather than as a column in
 * somebody else's table: nothing that already writes the record has to change, and a rig can be
 * read, copied or missing on its own.
 *
 * **A field the machine cannot answer is null and says why.** This build runs the simulation on
 * the CPU in an environment with no torch in it, so `gpu` and `torch` are null here with a
 * sentence rather than a version nobody installed. A rig with an invented field is worse than no
 * rig, because the invented one gets compared.
 *
 * **Version two is the device shape.** Version one held the host that ran a fit. The
 * specification's 2.1 asks for more: serials and firmware, joint zero offsets, encoder resolution,
 * gear ratios, declared limits against observed ranges, camera intrinsics and extrinsics with the
 * date they were taken, the control-loop period and its tail, the host kernel and real-time
 * posture, and the clock domain every channel was stamped in. Those fields exist on every record
 * now. On a machine with no arm attached they are null with a reason that says the arm is
 * simulated, which is a fact about the record rather than a gap in it.
 *
 * A version one record is still readable: `upgradeRig` fills the device half with nulls and says
 * in the kind that the record predates the shape, so an older attempt compares instead of
 * disappearing.
 */

export const RIG_VERSION = 2;
export const RIG_VERSION_HOST_ONLY = 1;

/**
 * What wrote the record.
 *
 * `simulated` is the simulator's own rig: it has a control loop, cameras and joint state, and
 * none of them are hardware. `device` is a real arm. `host` is a version one record, which held
 * host facts only, upgraded on read so an older attempt still compares.
 */
export type RigKind = 'simulated' | 'device' | 'host';

export interface RigIntrinsics {
  /** Focal length in pixels and the principal point, both in the camera's own frame. */
  readonly fx: number;
  readonly fy: number;
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  /** Radial and tangential terms in OpenCV's order, or empty when none were measured. */
  readonly distortion: readonly number[];
}

/** One camera, as the rig records it. */
export interface RigCamera {
  readonly id: string;
  /** The camera body's serial, which is what a calibration actually belongs to. */
  readonly serial: string | null;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly exposureMs: number | null;
  /** The pinhole model, or null when nothing measured one. */
  readonly intrinsics: RigIntrinsics | null;
  /**
   * When the intrinsics were measured, never when they were written.
   *
   * The age is the point: a calibration from eight months ago is a fact about the number a policy
   * produced on this rig, and a record that only carries `calibrated: true` hides it.
   */
  readonly intrinsicsAt: string | null;
  /** Camera-to-base transform as sixteen row-major numbers, or null when nobody measured it. */
  readonly extrinsic: readonly number[] | null;
}

export interface RigFirmware {
  readonly part: string;
  /** Null when the part answered with nothing: a string nobody read is not a version. */
  readonly version: string | null;
}

export interface RigLimit {
  readonly joint: string;
  /** What the device declares it can do. */
  readonly declared: readonly [number, number];
  /** What this rig was seen doing, or null when nothing observed it. */
  readonly observed: readonly [number, number] | null;
}

/**
 * The device half of a rig record.
 *
 * Every field is either a measurement the machine gave or null with a sentence in the row it
 * belongs to. There is no default that reads like a measurement.
 */
export interface RigDevice {
  readonly serials: {
    readonly arm: string | null;
    readonly leader: string | null;
    readonly gripper: string | null;
  };
  readonly firmware: readonly RigFirmware[];
  /** Radians subtracted from each joint's encoder to put it at zero, or null when unmeasured. */
  readonly jointZeroOffsets: readonly number[] | null;
  /** Counts per revolution of the encoder, or null when the device does not report one. */
  readonly encoderResolution: number | null;
  readonly gearRatios: readonly number[] | null;
  readonly declaredLimits: readonly RigLimit[] | null;
  readonly cameras: readonly RigCamera[];
  /** The median period the control loop actually kept, in milliseconds. */
  readonly controlLoopPeriodMs: number | null;
  /** The ninety ninth percentile of that period: the tail a control loop is judged on. */
  readonly controlLoopTailMs: number | null;
  /** The clock the channels are stamped against, in the words of whoever owns it. */
  readonly clockDomain: string | null;
  readonly realtimePosture: string | null;
  /** The host kernel and its release, which is what a real-time claim is made about. */
  readonly kernel: string | null;
}

/** One fact row: a label, a value or the reason there is none, and nothing in between. */
export interface RigFact {
  readonly key: string;
  readonly label: string;
  /** The value as a person reads it, or null when the machine could not answer. */
  readonly value: string | null;
  /** Why there is no value. Never present beside a value that exists. */
  readonly reason: string | null;
}

export interface RigFactRow extends RigFact {
  /** BLAKE3 of `rig\u0000<key>\u0000<value>`, or of `rig\u0000<key>\u0000?` for an absence. */
  readonly hash: string;
}

export interface RigRecord {
  readonly version: typeof RIG_VERSION;
  /** Stable within a machine: the serial when there is one, `sim-<hostname>` for the simulator. */
  readonly rigId: string;
  readonly kind: RigKind;
  /** The attempt this record was taken for, or null when it was taken at connect. */
  readonly attemptId: string | null;
  readonly hostname: string;
  /** `darwin 25.0.0`, `linux 6.8.0`: the operating system and its release in one word pair. */
  readonly platform: string;
  readonly arch: string;
  /** The CPU model the kernel reports, in its own words. */
  readonly cpu: string;
  readonly cores: number;
  readonly memoryGb: number;
  /** The interpreter's version, `3.11.9`, or null when nothing answered for it. */
  readonly python: string | null;
  readonly pythonPath: string | null;
  /** Null here and true: this build's simulation environment holds no torch at all. */
  readonly torch: string | null;
  /** Null here: no GPU is queried, because the simulation runs on the CPU. */
  readonly gpu: string | null;
  readonly device: RigDevice;
  /** Every fact, hashed, in the order the panel draws them. */
  readonly facts: readonly RigFactRow[];
  /** BLAKE3 over the rows' hashes: the record's own identity. */
  readonly root: string;
  readonly recordedAt: string;
}

/** A version one record: the host facts, and nothing about a device. Read, never written. */
export interface RigRecordV1 {
  readonly version: typeof RIG_VERSION_HOST_ONLY;
  readonly attemptId: string;
  readonly hostname: string;
  readonly platform: string;
  readonly arch: string;
  readonly cpu: string;
  readonly cores: number;
  readonly memoryGb: number;
  readonly python: string | null;
  readonly pythonPath: string | null;
  readonly torch: string | null;
  readonly gpu: string | null;
  readonly recordedAt: string;
}

export type AnyRigRecord = RigRecord | RigRecordV1;

/** An empty device half: every field the machine could not answer is null, never zero. */
export function emptyDevice(): RigDevice {
  return {
    serials: { arm: null, leader: null, gripper: null },
    firmware: [],
    jointZeroOffsets: null,
    encoderResolution: null,
    gearRatios: null,
    declaredLimits: null,
    cameras: [],
    controlLoopPeriodMs: null,
    controlLoopTailMs: null,
    clockDomain: null,
    realtimePosture: null,
    kernel: null,
  };
}

/**
 * A version one record, read as version two.
 *
 * The upgrade does not invent a device: it adds the empty one and says in the kind that the
 * record was written before a device could be described. A record that does not parse is the
 * caller's refusal, not this function's.
 */
export function upgradeRig(record: AnyRigRecord): RigRecord {
  if (record.version === RIG_VERSION) return record;
  return {
    version: RIG_VERSION,
    rigId: `host:${record.hostname}`,
    kind: 'host',
    attemptId: record.attemptId,
    hostname: record.hostname,
    platform: record.platform,
    arch: record.arch,
    cpu: record.cpu,
    cores: record.cores,
    memoryGb: record.memoryGb,
    python: record.python,
    pythonPath: record.pythonPath,
    torch: record.torch,
    gpu: record.gpu,
    device: emptyDevice(),
    facts: [],
    root: '',
    recordedAt: record.recordedAt,
  };
}

/** The kind, in the words the panel and the corpus print. */
export function kindWords(kind: RigKind): string {
  if (kind === 'simulated') return 'simulated';
  if (kind === 'device') return 'device';
  return 'host facts only';
}

/** The reason no device answered, in the words this kind of rig can honestly give. */
export function deviceAbsence(kind: RigKind, part: string): string {
  if (kind === 'simulated') return `${part}: the arm is simulated, so no device answered for it`;
  if (kind === 'host') {
    return `${part}: this record predates the device shape, so it holds the host and nothing about an arm`;
  }
  return `${part}: the device was asked and did not answer`;
}

function round(value: number, places = 2): number {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

/** `-1.200, 0.310, 2.900`, or null when the measurement does not exist. */
function numbers(values: readonly number[] | null, places = 3): string | null {
  if (values === null) return null;
  return values.map((value) => round(value, places).toFixed(places)).join(', ');
}

function cameraLine(camera: RigCamera): string {
  const size = `${camera.width}x${camera.height} at ${camera.fps} Hz`;
  const where = camera.serial === null ? 'no serial' : `serial ${camera.serial}`;
  return `${camera.id} ${size}, ${where}`;
}

function intrinsicsLine(camera: RigCamera): string | null {
  const intrinsics = camera.intrinsics;
  if (intrinsics === null) return null;
  const model = `fx ${round(intrinsics.fx, 1)} fy ${round(intrinsics.fy, 1)} cx ${round(intrinsics.cx, 1)} cy ${round(intrinsics.cy, 1)}`;
  const taken = camera.intrinsicsAt === null ? 'taken never' : `taken ${camera.intrinsicsAt}`;
  return `${camera.id} ${model}, ${taken}`;
}

function extrinsicsLine(camera: RigCamera): string | null {
  if (camera.extrinsic === null) return null;
  return `${camera.id} ${camera.extrinsic.map((value) => round(value, 4)).join(' ')}`;
}

function firmwareLine(firmware: readonly RigFirmware[]): string | null {
  if (firmware.length === 0) return null;
  return firmware
    .map((part) => (part.version === null ? `${part.part} (no version answered)` : `${part.part} ${part.version}`))
    .join(', ');
}

function limitsLine(limits: readonly RigLimit[] | null): string | null {
  if (limits === null) return null;
  return limits
    .map((limit) => {
      const declared = `${limit.declared[0].toFixed(2)}..${limit.declared[1].toFixed(2)}`;
      const observed =
        limit.observed === null
          ? 'never observed'
          : `saw ${limit.observed[0].toFixed(2)}..${limit.observed[1].toFixed(2)}`;
      return `${limit.joint} ${declared} (${observed})`;
    })
    .join(', ');
}

/**
 * The twenty four rows, in the order the panel draws them.
 *
 * Host facts first because they are what the record always held, then who the device is, then
 * what was measured about it, then the clock every channel was stamped against. A row whose value
 * is null carries the sentence saying why, and a row that has a value carries no reason at all:
 * the two are different claims and a person reads them differently.
 */
export function factRows(record: RigRecord): readonly RigFact[] {
  const device = record.device;
  const cameras = device.cameras;
  const intrinsicLines = cameras.flatMap((camera) => {
    const line = intrinsicsLine(camera);
    return line === null ? [] : [line];
  });
  const extrinsicLines = cameras.flatMap((camera) => {
    const line = extrinsicsLine(camera);
    return line === null ? [] : [line];
  });
  const loop =
    device.controlLoopPeriodMs === null
      ? null
      : `${round(device.controlLoopPeriodMs).toFixed(2)} ms median, ${
          device.controlLoopTailMs === null ? 'tail not measured' : `${round(device.controlLoopTailMs).toFixed(2)} ms p99`
        }, ${device.controlLoopPeriodMs > 0 ? `${round(1000 / device.controlLoopPeriodMs, 1)} Hz` : 'rate unknown'}`;

  return [
    { key: 'rigId', label: 'rig', value: record.rigId, reason: null },
    { key: 'kind', label: 'kind', value: kindWords(record.kind), reason: null },
    { key: 'hostname', label: 'hostname', value: record.hostname, reason: null },
    { key: 'platform', label: 'platform', value: `${record.platform} ${record.arch}`, reason: null },
    { key: 'cpu', label: 'cpu', value: record.cpu, reason: null },
    { key: 'cores', label: 'cores', value: String(record.cores), reason: null },
    { key: 'memoryGb', label: 'memory (GB)', value: String(record.memoryGb), reason: null },
    {
      key: 'python',
      label: 'python',
      value: record.python,
      reason: record.python === null ? HOST_ABSENCES.python : null,
    },
    { key: 'gpu', label: 'gpu', value: record.gpu, reason: record.gpu === null ? HOST_ABSENCES.gpu : null },
    { key: 'torch', label: 'torch', value: record.torch, reason: record.torch === null ? HOST_ABSENCES.torch : null },
    {
      key: 'kernel',
      label: 'kernel',
      value: device.kernel,
      reason: device.kernel === null ? deviceAbsence(record.kind, 'kernel') : null,
    },
    {
      key: 'realtimePosture',
      label: 'real-time posture',
      value: device.realtimePosture,
      reason: device.realtimePosture === null ? deviceAbsence(record.kind, 'real-time posture') : null,
    },
    {
      key: 'clockDomain',
      label: 'clock domain',
      value: device.clockDomain,
      reason: device.clockDomain === null ? deviceAbsence(record.kind, 'clock domain') : null,
    },
    {
      key: 'armSerial',
      label: 'arm serial',
      value: device.serials.arm,
      reason: device.serials.arm === null ? deviceAbsence(record.kind, 'arm serial') : null,
    },
    {
      key: 'leaderSerial',
      label: 'leader serial',
      value: device.serials.leader,
      reason: device.serials.leader === null ? deviceAbsence(record.kind, 'leader serial') : null,
    },
    {
      key: 'firmware',
      label: 'firmware',
      value: firmwareLine(device.firmware),
      reason: device.firmware.length === 0 ? deviceAbsence(record.kind, 'firmware') : null,
    },
    {
      key: 'jointZeroOffsets',
      label: 'joint zero offsets',
      value: numbers(device.jointZeroOffsets),
      reason: device.jointZeroOffsets === null ? deviceAbsence(record.kind, 'joint zero offsets') : null,
    },
    {
      key: 'encoderResolution',
      label: 'encoder resolution',
      value: device.encoderResolution === null ? null : `${device.encoderResolution} counts/rev`,
      reason: device.encoderResolution === null ? deviceAbsence(record.kind, 'encoder resolution') : null,
    },
    {
      key: 'gearRatios',
      label: 'gear ratios',
      value: numbers(device.gearRatios, 2),
      reason: device.gearRatios === null ? deviceAbsence(record.kind, 'gear ratios') : null,
    },
    {
      key: 'declaredLimits',
      label: 'limits, declared against observed',
      value: limitsLine(device.declaredLimits),
      reason: device.declaredLimits === null ? deviceAbsence(record.kind, 'declared limits') : null,
    },
    {
      key: 'cameras',
      label: 'cameras',
      value: cameras.length === 0 ? null : cameras.map(cameraLine).join(', '),
      reason: cameras.length === 0 ? deviceAbsence(record.kind, 'cameras') : null,
    },
    {
      key: 'cameraIntrinsics',
      label: 'camera intrinsics',
      value: intrinsicLines.length === 0 ? null : intrinsicLines.join('; '),
      reason: intrinsicLines.length === 0 ? deviceAbsence(record.kind, 'camera intrinsics') : null,
    },
    {
      key: 'cameraExtrinsics',
      label: 'camera extrinsics',
      value: extrinsicLines.length === 0 ? null : extrinsicLines.join('; '),
      reason: extrinsicLines.length === 0 ? deviceAbsence(record.kind, 'camera extrinsics') : null,
    },
    {
      key: 'controlLoop',
      label: 'control loop',
      value: loop,
      reason: loop === null ? deviceAbsence(record.kind, 'control-loop period') : null,
    },
  ];
}

/** The canonical line a row hashes: the domain, the key, and the value or its absence. */
export function factLine(row: Pick<RigFact, 'key' | 'value'>): string {
  return `rig\u0000${row.key}\u0000${row.value === null ? '?' : row.value}`;
}

/**
 * `alys-macbook-pro · darwin 25.0.0 x64 · 8 cores · 16 GB · python 3.11.9 · simulated`
 *
 * The hostname comes first because it is what tells two rigs apart when everything else matches,
 * and the kind comes last because it is the one thing about every record that a reader must not
 * have to infer.
 */
export function rigLine(record: AnyRigRecord): string {
  const kind = record.version === RIG_VERSION ? record.kind : 'host';
  const parts = [record.hostname, `${record.platform} ${record.arch}`, `${record.cores} cores`, `${record.memoryGb} GB`];
  if (record.python !== null) parts.push(`python ${record.python}`);
  if (record.torch !== null) parts.push(`torch ${record.torch}`);
  if (record.gpu !== null) parts.push(record.gpu);
  parts.push(kindWords(kind));
  return parts.join(' \u00b7 ');
}

/** The sentences for the three host facts this build cannot answer, kept where they were. */
export const HOST_ABSENCES = {
  torch: 'torch: this environment holds none, so this run was not a torch fit',
  gpu: 'gpu: none was queried, because the simulation runs on the CPU',
  python: 'python: nothing answered for the interpreter this run used',
} as const;

/**
 * What this rig cannot say, in the sentences a person reads.
 *
 * Printed beside the row rather than collected into a footnote: the absence of a GPU is a fact
 * about what the number means, not a caveat about the record.
 */
export function rigAbsences(record: AnyRigRecord): readonly string[] {
  const absences: string[] = [];
  if (record.torch === null) absences.push(HOST_ABSENCES.torch);
  if (record.gpu === null) absences.push(HOST_ABSENCES.gpu);
  if (record.python === null) absences.push(HOST_ABSENCES.python);
  return absences;
}

/** The fields a diff walks, in the order a person reads a record. */
const DIFF_FIELDS: ReadonlyArray<readonly [string, (record: RigRecord) => string | null]> = [
  ['hostname', (rig) => rig.hostname],
  ['platform', (rig) => `${rig.platform} ${rig.arch}`],
  ['cpu', (rig) => rig.cpu],
  ['cores', (rig) => String(rig.cores)],
  ['memoryGb', (rig) => String(rig.memoryGb)],
  ['python', (rig) => rig.python],
  ['torch', (rig) => rig.torch],
  ['gpu', (rig) => rig.gpu],
  ['rigId', (rig) => rig.rigId],
  ['kind', (rig) => rig.kind],
  ['armSerial', (rig) => rig.device.serials.arm],
  ['leaderSerial', (rig) => rig.device.serials.leader],
  ['firmware', (rig) => firmwareLine(rig.device.firmware)],
  ['jointZeroOffsets', (rig) => numbers(rig.device.jointZeroOffsets)],
  ['encoderResolution', (rig) => (rig.device.encoderResolution === null ? null : String(rig.device.encoderResolution))],
  ['gearRatios', (rig) => numbers(rig.device.gearRatios, 2)],
  ['declaredLimits', (rig) => limitsLine(rig.device.declaredLimits)],
  ['cameras', (rig) => (rig.device.cameras.length === 0 ? null : rig.device.cameras.map(cameraLine).join(', '))],
  ['cameraIntrinsics', (rig) =>
    rig.device.cameras.flatMap((camera) => {
      const line = intrinsicsLine(camera);
      return line === null ? [] : [line];
    }).join('; ') || null],
  ['clockDomain', (rig) => rig.device.clockDomain],
  ['realtimePosture', (rig) => rig.device.realtimePosture],
  ['kernel', (rig) => rig.device.kernel],
  ['controlLoop', (rig) =>
    rig.device.controlLoopPeriodMs === null ? null : round(rig.device.controlLoopPeriodMs).toFixed(2)],
];

export interface RigDifference {
  readonly field: string;
  readonly left: string | null;
  readonly right: string | null;
  /** True when the two records disagree only because neither of them measured the field. */
  readonly bothAbsent: boolean;
}

/**
 * How two rigs differ, field by field, or the sentence saying which side cannot answer.
 *
 * A field both sides leave null is *not* a difference: two records that both say `unknown` agree
 * about what they do not know, and printing that as a change would bury the differences that
 * matter under absences that are the same on both sides.
 */
export function compareRigs(
  left: AnyRigRecord | null,
  right: AnyRigRecord | null,
  names = { left: 'the first attempt', right: 'the second attempt' },
): { readonly differences: readonly RigDifference[]; readonly absence: string | null } {
  if (left === null && right === null) {
    return { differences: [], absence: 'rig: neither attempt names one, so there is nothing to compare' };
  }
  if (left === null || right === null) {
    return {
      differences: [],
      // The side that has a rig is the one worth naming: the other side's absence is the point.
      absence: `rig: only ${left === null ? names.right : names.left} names one, so the difference is an absence rather than a change`,
    };
  }
  const first = upgradeRig(left);
  const second = upgradeRig(right);
  const differences = DIFF_FIELDS.flatMap(([field, read]) => {
    const before = read(first);
    const after = read(second);
    if (before === after) return [];
    return [{ field, left: before, right: after, bothAbsent: before === null && after === null }];
  }).filter((difference) => !difference.bothAbsent);
  return { differences, absence: null };
}

/**
 * The same comparison as one line per field: `rig.hostname  a → b`.
 *
 * Kept as its own function because the corpus prints differences and the equivalence panel prints
 * rows; one sentence shape shared by both is how the two surfaces stay true to each other.
 */
export function diffRigs(
  left: AnyRigRecord | null,
  right: AnyRigRecord | null,
  names = { left: 'the first attempt', right: 'the second attempt' },
): { readonly differences: readonly string[]; readonly absence: string | null } {
  const compared = compareRigs(left, right, names);
  return {
    differences: compared.differences.map(
      (difference) => `rig.${difference.field}  ${difference.left ?? 'unknown'} \u2192 ${difference.right ?? 'unknown'}`,
    ),
    absence: compared.absence,
  };
}
