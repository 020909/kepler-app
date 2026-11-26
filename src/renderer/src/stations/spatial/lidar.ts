import type { Segment } from './kinematics';

/**
 * A lidar, simulated.
 *
 * There is no lidar on this machine and no recording of one: every point this
 * module returns was cast by arithmetic a moment ago, from a sensor this build
 * placed in a cell this build described. The viewport says exactly that in
 * words, because a synthetic cloud presented as a measurement is the one failure
 * a spatial view cannot afford.
 *
 * Two numbers are the point of the module. `POINT_CAP` is the hard budget, and it
 * does not move: no pose, no window size and no machine changes it. And `thin`
 * returns the count it kept beside the count it was given, so the surface can
 * print `885k/913k` rather than a number that looks complete and is a fifth of
 * the sweep.
 */

/** The hard cap on rendered points. Spec 3.7. It is a constant, not a setting. */
export const POINT_CAP = 900_000;

export interface SensorSpec {
  /** Vertical channels in one revolution. */
  readonly beams: number;
  /** Azimuth steps in one revolution: the sensor's horizontal resolution. */
  readonly azimuth: number;
  /** The vertical field of view, radians, low to high. */
  readonly elevation: readonly [number, number];
  /** Where the sensor sits, in the cell's frame (metres, +z up). */
  readonly origin: readonly [number, number, number];
  /** What it is pointed at, which fixes its yaw. */
  readonly aim: readonly [number, number, number];
  /** Past this range a return is not a return. */
  readonly maxRange: number;
}

/**
 * One revolution of a 128 channel sensor at a forty-fourth of a degree of
 * azimuth: 128 x 16,384 = 2,097,152 rays. That is a real instrument's
 * resolution, and it is the case the budget exists for, because a cap of 900,000
 * cannot be said to hold unless the sweep it holds over is bigger.
 */
export const SENSOR: SensorSpec = {
  beams: 128,
  azimuth: 16_384,
  elevation: [-0.52, 0.17],
  origin: [0.44, -0.3, 0.34],
  aim: [0.05, 0.02, 0.15],
  maxRange: 4,
};

/** The surfaces a ray can hit besides the arm: a tabletop and a backboard. */
export interface Cell {
  readonly arm: readonly Segment[];
  /** The table's plane, and the extents a return is inside it for. */
  readonly table: { readonly z: number; readonly halfX: number; readonly halfY: number };
  /** A vertical board behind the arm, at this y, spanning this height. */
  readonly board: { readonly y: number; readonly halfZ: number; readonly centreZ: number };
}

export function cellFor(arm: readonly Segment[]): Cell {
  return {
    arm,
    table: { z: 0, halfX: 0.45, halfY: 0.35 },
    board: { y: 0.55, halfZ: 0.75, centreZ: 0.3 },
  };
}

/** Intensity is a reflectance and a falloff, which is all a picture needs of it. */
function intensityFor(range: number, reflectance: number): number {
  const falloff = 1 / (1 + (range / 0.6) ** 2);
  return Math.max(0, Math.min(255, Math.round(255 * reflectance * falloff)));
}

const ARM_REFLECTANCE = 0.62;
const TABLE_REFLECTANCE = 0.85;
const BOARD_REFLECTANCE = 0.35;
/** Slots per flat primitive: ax, ay, az, bx, by, bz, radius, reflectance. */
const PRIMITIVE = 8;

export interface Sweep {
  /** Rays in one revolution: what the instrument emits. */
  readonly rays: number;
  /** Rays that came back off a surface. Filled in as the sweep is cast. */
  returns: number;
  /** Rays cast so far. */
  cast: number;
  readonly sensor: SensorSpec;
  /** World position per ray; a miss is left at the origin with an infinite range. */
  readonly positions: Float32Array;
  readonly intensity: Uint8Array;
  readonly ranges: Float32Array;
  /** Casts the next `count` rays. Returns the cumulative count cast. */
  step(count: number): number;
  /** Points the sweep at a new arm, discarding what it cast before. */
  reset(cell: Cell): void;
}

interface RayAngles {
  readonly azimuthCos: Float64Array;
  readonly azimuthSin: Float64Array;
  readonly beamCos: Float64Array;
  readonly beamSin: Float64Array;
}

/** Where the sweep looks, from the sensor's aim. */
interface Frame {
  readonly f: readonly [number, number, number];
  readonly r: readonly [number, number, number];
  readonly u: readonly [number, number, number];
}

function frameFor(sensor: SensorSpec): Frame {
  const fake = [sensor.aim[0] - sensor.origin[0], sensor.aim[1] - sensor.origin[1], sensor.aim[2] - sensor.origin[2]];
  const length = Math.hypot(fake[0] as number, fake[1] as number, fake[2] as number) || 1;
  const f: [number, number, number] = [
    (fake[0] as number) / length,
    (fake[1] as number) / length,
    (fake[2] as number) / length,
  ];
  // Right is forward crossed with world up, which is how a spinning sensor's ring
  // is oriented unless it is pointed straight up, and it is not.
  const rLength = Math.hypot(f[1], f[0], 0) || 1;
  const r: [number, number, number] = [f[1] / rLength, -f[0] / rLength, 0];
  const u: [number, number, number] = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  return { f, r, u };
}

/**
 * The sweep as something that can be advanced a slice at a time. Two million
 * rays are not a frame's work, so the viewport fills the cloud the way a spinning
 * sensor does: a slice per animation frame, with the count on screen saying how
 * much of the revolution is in.
 *
 * The arm is flattened into one array of doubles before the first ray, because
 * the loop below runs two million times and a property access on an object graph
 * is most of the cost of a ray.
 */
export function createSweep(cell: Cell, sensor: SensorSpec = SENSOR): Sweep {
  let cellState = cell;
  const rays = sensor.beams * sensor.azimuth;
  // The two rotations a ray is built from are the same for every revolution, so
  // they are tabulated once: eight million trigonometry calls is most of what a
  // sweep would otherwise cost, and none of them would be new.
  const azimuthCos = new Float64Array(sensor.azimuth);
  const azimuthSin = new Float64Array(sensor.azimuth);
  for (let step = 0; step < sensor.azimuth; step += 1) {
    const angle = (step / sensor.azimuth) * Math.PI * 2;
    azimuthCos[step] = Math.cos(angle);
    azimuthSin[step] = Math.sin(angle);
  }
  const beamCos = new Float64Array(sensor.beams);
  const beamSin = new Float64Array(sensor.beams);
  for (let beam = 0; beam < sensor.beams; beam += 1) {
    const share = sensor.beams === 1 ? 0 : beam / (sensor.beams - 1);
    const elevation = sensor.elevation[0] + (sensor.elevation[1] - sensor.elevation[0]) * share;
    beamCos[beam] = Math.cos(elevation);
    beamSin[beam] = Math.sin(elevation);
  }
  const angles: RayAngles = { azimuthCos, azimuthSin, beamCos, beamSin };
  let primitives = new Float64Array(cellState.arm.length * PRIMITIVE);
  /** Per primitive: midpoint from the sensor, and the sphere that contains it. */
  let bounds = new Float64Array(cellState.arm.length * 4);
  let frame = frameFor(sensor);
  flatten(primitives, bounds, cellState.arm, sensor);
  const ranges = new Float32Array(rays).fill(Number.POSITIVE_INFINITY);

  const sweep: Sweep = {
    rays,
    returns: 0,
    cast: 0,
    sensor,
    positions: new Float32Array(rays * 3),
    intensity: new Uint8Array(rays),
    ranges,
    step(count: number): number {
      const from = sweep.cast;
      const to = Math.min(rays, from + Math.max(1, Math.floor(count)));
      sweep.returns += castSlice(sweep, cellState, primitives, bounds, angles, frame, from, to);
      sweep.cast = to;
      return to;
    },
    reset(next: Cell): void {
      // The buffers are two million entries wide and are reused rather than
      // reallocated: scrubbing a playhead rebuilds a sweep every frame, and a
      // fresh 25 megabyte buffer per frame is a garbage collector in the loop.
      if (next.arm.length * PRIMITIVE !== primitives.length) {
        primitives = new Float64Array(next.arm.length * PRIMITIVE);
        bounds = new Float64Array(next.arm.length * 4);
      }
      flatten(primitives, bounds, next.arm, sensor);
      // The cell is read by `step`, so a reset that only rebuilt the primitives
      // would leave the old arm's planes where the last pose put them.
      cellState = next;
      frame = frameFor(sensor);
      sweep.ranges.fill(Number.POSITIVE_INFINITY);
      sweep.intensity.fill(0);
      sweep.returns = 0;
      sweep.cast = 0;
    },
  };
  return sweep;
}

/** The arm into flat doubles: what the hot loop reads, and nothing else it must chase. */
function flatten(
  primitives: Float64Array,
  bounds: Float64Array,
  arm: readonly Segment[],
  sensor: SensorSpec,
): void {
  arm.forEach((segment, index) => {
    const at = index * PRIMITIVE;
    primitives[at] = segment.from[0];
    primitives[at + 1] = segment.from[1];
    primitives[at + 2] = segment.from[2];
    primitives[at + 3] = segment.to[0];
    primitives[at + 4] = segment.to[1];
    primitives[at + 5] = segment.to[2];
    primitives[at + 6] = segment.radius;
    primitives[at + 7] = ARM_REFLECTANCE;
    bounds[index * 4] = (segment.from[0] + segment.to[0]) / 2 - sensor.origin[0];
    bounds[index * 4 + 1] = (segment.from[1] + segment.to[1]) / 2 - sensor.origin[1];
    bounds[index * 4 + 2] = (segment.from[2] + segment.to[2]) / 2 - sensor.origin[2];
    bounds[index * 4 + 3] =
      Math.sqrt(
        (segment.to[0] - segment.from[0]) ** 2 +
          (segment.to[1] - segment.from[1]) ** 2 +
          (segment.to[2] - segment.from[2]) ** 2,
      ) /
        2 +
      segment.radius;
  });
}

/**
 * Ray against a capsule, closed form rather than by marching: the field is one
 * sensor against a handful of shapes, and a marching solver would make the cost
 * of a sweep depend on how close its rays came to an end cap. Returns the
 * distance along the ray, or -1 for a miss.
 */
function rayCapsule(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  radius: number,
): number {
  const bax = bx - ax;
  const bay = by - ay;
  const baz = bz - az;
  const oax = ox - ax;
  const oay = oy - ay;
  const oaz = oz - az;
  const baba = bax * bax + bay * bay + baz * baz;
  if (baba === 0) {
    return -1;
  }
  const bard = bax * dx + bay * dy + baz * dz;
  const baoc = bax * oax + bay * oay + baz * oaz;
  const k2 = baba - bard * bard;
  if (k2 < 1e-12) {
    return -1;
  }
  const k1 = baba * (oax * dx + oay * dy + oaz * dz) - baoc * bard;
  const k0 = baba * (oax * oax + oay * oay + oaz * oaz) - baoc * baoc - radius * radius * baba;
  const h = k1 * k1 - k2 * k0;
  if (h < 0) {
    return -1;
  }
  let t = (-k1 - Math.sqrt(h)) / k2;
  const y = baoc + t * bard;
  if (y > 0 && y < baba) {
    return t > 0 ? t : -1;
  }
  if (Math.abs(bard) < 1e-12) {
    return -1;
  }
  t = (y < 0 ? -baoc : baba - baoc) / bard;
  const d2 = oax * oax + oay * oay + oaz * oaz + baba - 2 * baoc + t * t - radius * radius;
  return t > 0 && d2 < 0 ? t : -1;
}

/**
 * Cast rays `from` to `to`. The ray for an index is generated from its two
 * integers rather than from a running angle, so ray n is the same ray whatever
 * slice it lands in and a sweep resumed after a pause continues its revolution.
 */
function castSlice(
  sweep: Sweep,
  cell: Cell,
  primitives: Float64Array,
  bounds: Float64Array,
  angles: RayAngles,
  frame: Frame,
  from: number,
  to: number,
): number {
  const sensor = sweep.sensor;
  const beams = sensor.beams;
  const maxRange = sensor.maxRange;
  const ox = sensor.origin[0];
  const oy = sensor.origin[1];
  const oz = sensor.origin[2];
  const { f, r, u } = frame;
  const positions = sweep.positions;
  const ranges = sweep.ranges;
  const intensities = sweep.intensity;
  const tableZ = cell.table.z;
  const tableHalfX = cell.table.halfX;
  const tableHalfY = cell.table.halfY;
  const boardY = cell.board.y;
  const boardLow = cell.board.centreZ - cell.board.halfZ;
  const boardHigh = cell.board.centreZ + cell.board.halfZ;
  const primitiveCount = primitives.length / PRIMITIVE;
  let hits = 0;

  let beam = beams === 1 ? 0 : from % beams;
  let step = beams === 1 ? from : Math.floor(from / beams);
  for (let index = from; index < to; index += 1) {
    const ce = angles.beamCos[beam] as number;
    const se = angles.beamSin[beam] as number;
    const ca = angles.azimuthCos[step] as number;
    const sa = angles.azimuthSin[step] as number;
    const dx = f[0] * ce * ca + r[0] * ce * sa + u[0] * se;
    const dy = f[1] * ce * ca + r[1] * ce * sa + u[1] * se;
    const dz = f[2] * ce * ca + r[2] * ce * sa + u[2] * se;

    let best = maxRange;
    let reflectance = 0;

    if (dz < -1e-9) {
      const t = (tableZ - oz) / dz;
      if (t > 0 && t < best) {
        const hx = ox + dx * t;
        const hy = oy + dy * t;
        if (hx > -tableHalfX && hx < tableHalfX && hy > -tableHalfY && hy < tableHalfY) {
          best = t;
          reflectance = TABLE_REFLECTANCE;
        }
      }
    }
    if (dy > 1e-9) {
      const t = (boardY - oy) / dy;
      if (t > 0 && t < best) {
        const hz = oz + dz * t;
        if (hz > boardLow && hz < boardHigh) {
          best = t;
          reflectance = BOARD_REFLECTANCE;
        }
      }
    }
    for (let primitive = 0; primitive < primitiveCount; primitive += 1) {
      const at = primitive * PRIMITIVE;
      const within = primitive * 4;
      // The cheap reject first: most rays miss most of the arm, and the sphere
      // that contains a capsule answers that in a dozen flops against the solve's
      // forty. The midpoint and radius are measured from the sensor once, so the
      // loop reads four numbers instead of six and computes no square root.
      const mx = bounds[within] as number;
      const my = bounds[within + 1] as number;
      const mz = bounds[within + 2] as number;
      const reach = bounds[within + 3] as number;
      const along = mx * dx + my * dy + mz * dz;
      if (along <= 0) {
        continue;
      }
      const offX = mx - dx * along;
      const offY = my - dy * along;
      const offZ = mz - dz * along;
      if (offX * offX + offY * offY + offZ * offZ > reach * reach) {
        continue;
      }
      const t = rayCapsule(
        ox, oy, oz, dx, dy, dz,
        primitives[at] as number, primitives[at + 1] as number, primitives[at + 2] as number,
        primitives[at + 3] as number, primitives[at + 4] as number, primitives[at + 5] as number,
        primitives[at + 6] as number,
      );
      if (t > 0 && t < best) {
        best = t;
        reflectance = primitives[at + 7] as number;
      }
    }

    if (beams === 1) {
      step += 1;
    } else {
      beam += 1;
      if (beam === beams) {
        beam = 0;
        step += 1;
      }
    }

    const slot = index * 3;
    if (reflectance === 0) {
      // A miss is not a point: a return at the ceiling of the range would be a wall
      // this cell does not have.
      ranges[index] = Number.POSITIVE_INFINITY;
      intensities[index] = 0;
      continue;
    }
    hits += 1;
    positions[slot] = ox + dx * best;
    positions[slot + 1] = oy + dy * best;
    positions[slot + 2] = oz + dz * best;
    ranges[index] = best;
    intensities[index] = intensityFor(best, reflectance);
  }
  return hits;
}

/** Every band edge in metres: the rings distance thinning is decided in. */
export const RANGE_BANDS: readonly number[] = [0.4, 0.6, 0.85, 1.2, 1.7, 2.4, 3.4, Number.POSITIVE_INFINITY];

export interface ThinResult {
  /** Rays the instrument emitted. */
  readonly rays: number;
  /** Returns the sweep produced, which is what thinning is decided over. */
  readonly raw: number;
  readonly kept: number;
  readonly cap: number;
  /** The indices of the returns that survive, in sweep order. */
  readonly indices: Uint32Array;
  /** One stride per range band; 1 means every return in that band was kept. */
  readonly strides: readonly number[];
  /** True when the sweep had more returns than the cap and thinning happened. */
  readonly thinned: boolean;
}

/** How many returns a band keeps at a stride; an infinite stride keeps none. */
function keptAt(count: number, stride: number): number {
  return stride === Number.POSITIVE_INFINITY ? 0 : Math.ceil(count / stride);
}

/**
 * The stride each band can afford, given a budget for the whole sweep.
 *
 * Allotted from the nearest band outward, because that is what distance thinning
 * means: the arm is the subject and the board behind it is context, so the near
 * band is the last thing to lose a return and the far band is the first. A band is
 * allowed what is left after every further band has been reserved a single return,
 * so the total cannot pass the cap and a far band cannot be starved to nothing
 * while a nearer one keeps everything. The strides come out non-decreasing, which
 * is the rule: a farther band is never denser than a nearer one.
 */
function stridesFor(counts: readonly number[], cap: number): number[] {
  const strides = counts.map(() => 1);
  let remaining = cap;
  for (let band = 0; band < counts.length; band += 1) {
    const count = counts[band] as number;
    if (count === 0) {
      continue;
    }
    const later = counts.slice(band + 1).filter((value) => value > 0).length;
    if (later >= remaining) {
      // The budget is spent: these returns are not drawn, and the count says so.
      strides[band] = Number.POSITIVE_INFINITY;
      continue;
    }
    const allowance = Math.max(1, remaining - later);
    let stride = 1;
    while (stride < 1 << 24 && keptAt(count, stride) > allowance) {
      stride *= 2;
    }
    strides[band] = stride;
    remaining -= keptAt(count, stride);
  }
  // A band with no returns in it keeps nothing whatever its stride says, and a
  // stray 1 after a strided band would read as a farther band kept denser than a
  // nearer one. It carries its neighbour's stride so the sequence still means
  // what a reader reads into it.
  for (let band = 0; band < counts.length; band += 1) {
    if ((counts[band] as number) === 0) {
      strides[band] = band === 0 ? 1 : (strides[band - 1] as number);
    }
  }

  /**
   * Doubling leaves budget on the table — a band keeping five of ten has spent
   * half its allowance — so the largest stride that still fits is halved while the
   * order survives. Points come back first where the cloud is sparsest, and never
   * into a band the budget cannot hold.
   */
  let total = counts.reduce((sum, count, band) => sum + keptAt(count, strides[band] as number), 0);
  for (let again = 0; again < 256; again += 1) {
    let widest = -1;
    for (let band = 0; band < counts.length; band += 1) {
      const stride = strides[band] as number;
      if (stride <= 1 || stride === Number.POSITIVE_INFINITY) {
        continue;
      }
      // Halving must not reorder the bands: a farther band is never denser than a
      // nearer one, and the refinement is the one place that could break it.
      const nearer = band === 0 ? 1 : (strides[band - 1] as number);
      const farther = band === strides.length - 1 ? Number.POSITIVE_INFINITY : (strides[band + 1] as number);
      if (stride / 2 < nearer || stride / 2 > farther) {
        continue;
      }
      if (widest < 0 || stride > (strides[widest] as number)) {
        widest = band;
      }
    }
    if (widest < 0) {
      break;
    }
    const count = counts[widest] as number;
    const stride = strides[widest] as number;
    const gain = keptAt(count, stride / 2) - keptAt(count, stride);
    if (total + gain > cap) {
      break;
    }
    strides[widest] = stride / 2;
    total += gain;
  }
  return strides;
}

/**
 * Distance thinning: whole returns are kept or dropped, nearest bands first, and
 * the answer says how many of each. A return is never moved or averaged into a
 * neighbouring one, because a point that is a blend of two surfaces is a point
 * that is on neither.
 */
export function thin(sweep: Sweep, cap: number = POINT_CAP): ThinResult {
  const rays = sweep.rays;
  const band = new Int8Array(rays).fill(-1);
  const counts = new Array<number>(RANGE_BANDS.length).fill(0);
  let raw = 0;
  for (let index = 0; index < rays; index += 1) {
    const range = sweep.ranges[index] as number;
    if (!Number.isFinite(range)) {
      continue;
    }
    let which = RANGE_BANDS.length - 1;
    for (let edge = 0; edge < RANGE_BANDS.length; edge += 1) {
      if (range <= (RANGE_BANDS[edge] as number)) {
        which = edge;
        break;
      }
    }
    band[index] = which;
    counts[which] = (counts[which] as number) + 1;
    raw += 1;
  }

  const strides = raw <= cap ? counts.map(() => 1) : stridesFor(counts, cap);
  const keptTotal = counts.reduce((sum, count, index) => sum + keptAt(count, strides[index] as number), 0);
  const indices = new Uint32Array(keptTotal);
  const seen = new Array<number>(counts.length).fill(0);
  let at = 0;
  for (let index = 0; index < rays; index += 1) {
    const which = band[index] as number;
    if (which < 0) {
      continue;
    }
    const stride = strides[which] as number;
    if (stride === Number.POSITIVE_INFINITY) {
      continue;
    }
    const ordinal = seen[which] as number;
    seen[which] = ordinal + 1;
    if (ordinal % stride === 0) {
      indices[at] = index;
      at += 1;
    }
  }
  return {
    rays,
    raw,
    kept: at,
    cap,
    indices: indices.subarray(0, at),
    strides,
    thinned: raw > cap,
  };
}

/** `900k`, `2.1M`: the two ways this product writes a count. */
export function formatCount(count: number): string {
  if (!Number.isFinite(count) || count < 0) {
    return '0';
  }
  if (count < 1000) {
    return String(Math.round(count));
  }
  if (count < 1_000_000) {
    return `${Math.round(count / 1000)}k`;
  }
  return `${(count / 1_000_000).toFixed(1)}M`;
}

/** The readout in the corner: what is drawn, over what came back. */
export function budgetReadout(kept: number, raw: number): string {
  return `${formatCount(kept)}/${formatCount(raw)}`;
}

/**
 * The sentence under the count. It names the cap and the band the thinning
 * reached. Never a bare number: a count with no denominator is the thing this
 * station exists to stop.
 */
export function budgetSentence(result: ThinResult): string {
  if (!result.thinned) {
    return `every return drawn \u00b7 cap ${formatCount(result.cap)}`;
  }
  const firstThinned = result.strides.findIndex((stride) => stride > 1);
  if (firstThinned <= 0) {
    return `every band thinned \u00b7 cap ${formatCount(result.cap)}`;
  }
  const edge = RANGE_BANDS[firstThinned - 1] as number;
  return `thinned past ${Number.isFinite(edge) ? `${edge.toFixed(2)} m` : 'the far band'} \u00b7 cap ${formatCount(result.cap)}`;
}
