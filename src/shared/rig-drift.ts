/**
 * Rig equivalence: whether two machines are close enough that an evaluation on one means something
 * on the other, and what has drifted between them since the last calibration.
 *
 * The market for this is one sentence — the same arm model has scored 98% on one unit and 18% on
 * another, and nothing in the field tells you whether your two rigs are comparable before you spend
 * a week finding out. So the comparison is per field, in two columns, with the fields that change
 * what a score *means* separated from the fields that are only a fact about the machine.
 *
 * A row that is the same in both is quiet. A row that differs and matters is the finding. A row that
 * differs and does not matter — a hostname, a core count, a Python version — is printed and marked
 * harmless, because hiding it would be a second kind of dishonesty: the reader would not know it was
 * checked.
 */
import { upgradeRig, type AnyRigRecord, type RigRecord } from './rig';

/** How a field's difference should be read. */
export type RowVerdict = 'same' | 'differs' | 'unknown';

export interface EquivalenceRow {
  /** The record's own field name, so a reader can find it in the 24 hashed rows. */
  readonly key: string;
  readonly label: string;
  readonly left: string | null;
  readonly right: string | null;
  readonly verdict: RowVerdict;
  /** True when a difference in this field changes what a score measured on either rig means. */
  readonly matters: boolean;
}

export interface Equivalence {
  readonly rows: readonly EquivalenceRow[];
  /** How many rows are the same, and how many differ in a way that matters. */
  readonly same: number;
  readonly divergent: number;
  readonly verdict: 'equivalent' | 'apart' | 'unknown';
  readonly sentence: string;
  /** The newest calibration stamp on either rig, which dates the drift line. */
  readonly recalibrated: string | null;
}

const CAMERA_SHAPE = (record: RigRecord): string | null =>
  record.device.cameras.length === 0
    ? null
    : record.device.cameras.map((camera) => `${camera.id} ${camera.width}x${camera.height}@${camera.fps}`).join(', ');

const INTRINSICS = (record: RigRecord): string | null => {
  const camera = record.device.cameras[0] ?? null;
  if (camera === null || camera.intrinsics === null) return null;
  const { fx, fy, cx, cy } = camera.intrinsics;
  return `fx ${fx} fy ${fy} cx ${cx} cy ${cy}`;
};

const LIMITS = (record: RigRecord): string | null => {
  const limits = record.device.declaredLimits ?? null;
  return limits === null || limits.length === 0
    ? null
    : limits.map((limit) => `${limit.joint} ${limit.declared[0]}..${limit.declared[1]}`).join(', ');
};

/**
 * The body a calibration belongs to.
 *
 * The record carries the camera's serial because that is what an intrinsics set is measured on, and
 * nothing read it: two cameras of one model are two calibrations, which is the same reason the arm
 * serial is compared.
 */
const CAMERA_SERIAL = (record: RigRecord): string | null => record.device.cameras[0]?.serial ?? null;

/** Where the camera sits in the arm's frame, to four places, because a pixel's meaning depends on it. */
const EXTRINSICS = (record: RigRecord): string | null => {
  const camera = record.device.cameras[0] ?? null;
  if (camera === null || camera.extrinsic === null) return null;
  return camera.extrinsic
    .map((value) => Math.round(value * 10000) / 10000)
    .join(' ');
};

/**
 * The exposure each camera was holding.
 *
 * `exposureMs` was read only to answer whether one existed. It is a field a take is only comparable
 * within: a camera that came back at a different exposure is a different picture of the same
 * behaviour, so two records that differ here are not the same rig for a score's purposes.
 */
const EXPOSURE = (record: RigRecord): string | null => {
  const cameras = record.device.cameras.filter((camera) => camera.exposureMs !== null);
  return cameras.length === 0 ? null : cameras.map((camera) => `${camera.id} ${camera.exposureMs} ms`).join(', ');
};

const FIRMWARE = (record: RigRecord): string | null =>
  record.device.firmware.length === 0
    ? null
    : record.device.firmware.map((part) => `${part.part} ${part.version ?? 'unknown'}`).join(', ');

/**
 * The fields, in the order a person reads them: what the rig is, what it can see, how it is driven,
 * and only then what machine it happens to be running on.
 */
const FIELDS: readonly {
  readonly key: string;
  readonly label: string;
  readonly read: (record: RigRecord) => string | null;
  readonly matters: boolean;
}[] = [
  { key: 'kind', label: 'simulated or real', read: (record) => record.kind, matters: true },
  { key: 'cameras', label: 'cameras', read: CAMERA_SHAPE, matters: true },
  { key: 'intrinsics', label: 'camera intrinsics', read: INTRINSICS, matters: true },
  { key: 'controlLoopPeriodMs', label: 'control loop period', read: (record) => (record.device.controlLoopPeriodMs === null ? null : `${record.device.controlLoopPeriodMs} ms`), matters: true },
  { key: 'controlLoopTailMs', label: 'control loop p99', read: (record) => (record.device.controlLoopTailMs === null ? null : `${record.device.controlLoopTailMs} ms`), matters: true },
  { key: 'declaredLimits', label: 'declared limits', read: LIMITS, matters: true },
  { key: 'jointZeroOffsets', label: 'joint zero offsets', read: (record) => (record.device.jointZeroOffsets === null ? null : record.device.jointZeroOffsets.join(', ')), matters: true },
  { key: 'encoderResolution', label: 'encoder resolution', read: (record) => (record.device.encoderResolution === null ? null : String(record.device.encoderResolution)), matters: true },
  { key: 'gearRatios', label: 'gear ratios', read: (record) => (record.device.gearRatios === null ? null : record.device.gearRatios.join(', ')), matters: true },
  { key: 'clockDomain', label: 'clock domain', read: (record) => record.device.clockDomain, matters: true },
  { key: 'realtimePosture', label: 'real-time posture', read: (record) => record.device.realtimePosture, matters: true },
  { key: 'firmware', label: 'firmware', read: FIRMWARE, matters: true },
  { key: 'cameraSerial', label: 'camera serial', read: CAMERA_SERIAL, matters: true },
  { key: 'exposure', label: 'camera exposure', read: EXPOSURE, matters: true },
  { key: 'extrinsics', label: 'camera extrinsics', read: EXTRINSICS, matters: true },
  { key: 'armSerial', label: 'arm serial', read: (record) => record.device.serials.arm, matters: false },
  { key: 'leaderSerial', label: 'leader serial', read: (record) => record.device.serials.leader, matters: false },
  { key: 'gripperSerial', label: 'gripper serial', read: (record) => record.device.serials.gripper, matters: false },
  { key: 'platform', label: 'platform', read: (record) => `${record.platform} ${record.arch}`, matters: false },
  { key: 'cpu', label: 'cpu', read: (record) => record.cpu, matters: false },
  { key: 'cores', label: 'cores', read: (record) => String(record.cores), matters: false },
  { key: 'memoryGb', label: 'memory', read: (record) => `${record.memoryGb} GB`, matters: false },
  { key: 'python', label: 'python', read: (record) => record.python, matters: false },
  { key: 'torch', label: 'torch', read: (record) => record.torch, matters: false },
  { key: 'gpu', label: 'gpu', read: (record) => record.gpu, matters: false },
];

/**
 * Two records, side by side, and what their differences mean.
 *
 * `unknown` is not `same`: a field neither rig declares cannot make the pair equivalent, because the
 * comparison could not run. That distinction is the whole reason this returns a row verdict and not
 * a boolean.
 */
export function rigEquivalence(leftInput: AnyRigRecord, rightInput: AnyRigRecord): Equivalence {
  const left = upgradeRig(leftInput);
  const right = upgradeRig(rightInput);
  const rows = FIELDS.map((field): EquivalenceRow => {
    const first = field.read(left);
    const second = field.read(right);
    const verdict: RowVerdict = first === null && second === null ? 'unknown' : first === second ? 'same' : 'differs';
    return { key: field.key, label: field.label, left: first, right: second, verdict, matters: field.matters };
  });
  const same = rows.filter((row) => row.verdict === 'same').length;
  const divergent = rows.filter((row) => row.verdict === 'differs' && row.matters).length;
  const unknown = rows.filter((row) => row.verdict === 'unknown').length;
  const recalibrated = [left.device.cameras[0]?.intrinsicsAt ?? null, right.device.cameras[0]?.intrinsicsAt ?? null]
    .filter((stamp): stamp is string => stamp !== null)
    .sort()
    .pop() ?? null;

  const verdict: Equivalence['verdict'] = divergent > 0 ? 'apart' : unknown === rows.length ? 'unknown' : 'equivalent';
  const firstDivergent = rows.find((row) => row.verdict === 'differs' && row.matters) ?? null;
  const sentence =
    verdict === 'apart'
      ? `${divergent} field${divergent === 1 ? '' : 's'} that change what a score means differ, ${firstDivergent?.label ?? ''} first: a number measured on one of these rigs does not carry to the other until that is explained`
      : verdict === 'unknown'
        ? 'neither record declares any of the fields this comparison needs, so the pair cannot be judged rather than being equivalent'
        : `every field that changes what a score means is the same on both, and ${rows.length - same} differ only in facts about the machine`;

  return { rows, same, divergent, verdict, sentence, recalibrated };
}

/** The drift line: when the pair was last calibrated, and what that means for the comparison. */
export function driftSentence(equivalence: Equivalence, now: number): string {
  const stamp = equivalence.recalibrated;
  if (stamp === null) return 'neither rig carries a calibration stamp, so the drift between them has no date';
  const at = Date.parse(stamp);
  if (Number.isNaN(at)) return `a calibration stamp of \`${stamp}\` is not a date this build can read`;
  const days = Math.max(0, Math.round((now - at) / 86_400_000));
  return `last calibration on either rig ${days === 0 ? 'today' : `${days} days ago`} (${stamp.slice(0, 10)})`;
}
