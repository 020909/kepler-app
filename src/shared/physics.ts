/**
 * The numbers a physical demonstration depends on, declared before anything is stepped.
 *
 * The kinematic generator's job was to prove the loop end to end, and it did: the cup rode at the
 * tool because the plan put it there, so every held-out episode passed and the pass said nothing
 * about a grasp. This file is what replaces that: friction, mass, a servo gain, a solver and a
 * timestep, each with a value, and each value printed beside the run that used it — because an
 * assumption that changes the outcome is more important to print than one that does not.
 *
 * Three of these are ranges rather than numbers, and that is the point of a training set: a
 * demonstration recorded under one lucky friction is a recording, and 200 episodes drawn across the
 * range are coverage. The ranges are drawn by a Latin hypercube, reported per episode, and summarised
 * in the dataset's own provenance, so a reader can see what the set covers rather than being told it
 * is varied.
 */

/** How a joint is driven: a position servo, its gain, and the damping that goes with it. */
export interface ServoModel {
  /** Stiffness, newton-metres per radian. Drawn per episode inside `gainRange`. */
  readonly gainRange: { readonly low: number; readonly high: number };
  /** Damping as a fraction of stiffness, which is the ratio that keeps the servo from ringing. */
  readonly dampingRatio: number;
}

/** Everything the physics scene declares, in SI, with the sentence each number needs. */
export const PHYSICS = {
  /** The simulated clock. 1/600 s is a third of the kinematic plan's own 30 Hz frame. */
  timestepS: 1 / 600,
  /** Steps per written frame, so a frame is exactly 1/30 s of simulated time. */
  substepsPerFrame: 20,
  /** Newton, 100 iterations: the default solver with its default iterations stated rather than implied. */
  solver: 'Newton',
  solverIterations: 100,
  /**
   * Sliding friction of the cup's shell and the jaw faces.
   *
   * This is the number the whole mode turns on: at 1.0 the fingers hold a 120 g cup, and at 0.15
   * they close on it and it slides straight back out. It is not measured from a real cup; it is the
   * axis the draw covers, which is why a failure rate is the honest output of the range rather than
   * a defect in the arm.
   */
  frictionRange: { low: 0.35, high: 1.4 },
  /** The cup's mass as a multiple of the scene's assumed mass, so the scene still states the base. */
  cupMassScaleRange: { low: 0.6, high: 1.8 },
  /** The position servo's stiffness range, newton-metres per radian. */
  gainRange: { low: 90, high: 280 },
  servo: { dampingRatio: 0.04 } as ServoModel,
  /**
   * How far above the plan's own grasp point the jaws close.
   *
   * The kinematic plan aims its tool point at the cup's centroid. Physically that is inside the
   * hand: at the centroid of a 60 mm cup this arm's wrist sits level with the rim. Three centimetres
   * up puts the wrist clear of the cup and the fingers around its upper half, and the place targets
   * are left where the container is so the cup is still released inside the drawer.
   */
  graspLiftM: 0.03,
  /**
   * How far above the cup's own resting height the place pose is aimed.
   *
   * **This is the tool's height over the cup's resting centre, not the cup's height over the floor,
   * and the two differ by `graspLiftM`.** The hand holds the cup that far below the tool, so the cup
   * is released `graspLiftM − placeLiftM` = 5 mm *into* the tray floor. Adding the grasp offset back
   * would make the number mean what it says and puts the retreat pose out of the arm's reach for 38
   * of 200 sealed scenes at seed 3 (measured), so it is left as it is, printed in the run's line, and
   * recorded in `KNOWN-DEFECTS.md`.
   */
  placeLiftM: 0.025,
  /** Friction of the table and the drawer's own surfaces, which the cup slides against. */
  surfaceFriction: 0.9,
  /**
   * The drawer rail is held at the opening the episode drew.
   *
   * Unactuated, a sliding tray is a body the first contact shoves across the table, and the success
   * predicate would then be reading an accident. The hold is a position servo at this stiffness: a
   * drawer with a brake, which is what the plan assumed and what the scene states.
   */
  drawerHoldKp: 4000,
  /** Stiffness of the fingertip servo, newton-metres per radian, converted through the jaw's travel. */
  jawServoKp: 60,
  /**
   * How far inside the object's own width each jaw face closes.
   *
   * The closed gap is `width - 2 × this`, measured against the object's real outline rather than its
   * radius, so the close is a press on the shell. Too small and the faces meet air: at a gap 1.35 mm
   * wider than the cup, 32 of 200 episodes closed on nothing and the cup was carried only when it
   * happened to sit off-centre.
   */
  jawSqueezeM: 0.002,
  /** How far each face clears the object with the jaw open, so the descent around it does not scrape. */
  jawClearanceM: 0.015,
  /**
   * How far the cup may sit below the tool between the close and the end of the lift before the
   * grasp is called failed.
   *
   * A fist that closed on air and a fist that closed on the cup and lost it are the same event to a
   * success predicate — both leave the cup on the table — so the count of failures that got this far
   * is recorded separately, as the evidence that contact happened at all.
   */
  slipM: 0.02,
} as const;

/** One episode's drawn physics, carried on the episode and printed in the report. */
export interface PhysicsDraw {
  /** Sliding friction on the cup's shell and the jaws. */
  readonly friction: number;
  /** The cup's mass in kilograms, the scene's assumed mass scaled by the draw. */
  readonly cupMassKg: number;
  /** The position servo's stiffness, newton-metres per radian. */
  readonly gain: number;
}

/** The three axes the physics draw stratifies, in the order the Latin hypercube fills them. */
export const PHYSICS_AXES = [
  { name: 'sliding friction', unit: 'friction', low: PHYSICS.frictionRange.low, high: PHYSICS.frictionRange.high },
  { name: 'cup mass scale', unit: 'scale', low: PHYSICS.cupMassScaleRange.low, high: PHYSICS.cupMassScaleRange.high },
  { name: 'servo gain', unit: 'N m/rad', low: PHYSICS.gainRange.low, high: PHYSICS.gainRange.high },
] as const;

/** The sentence a run prints beside the load, naming every number the simulator was given. */
export function physicsLine(): string {
  return [
    `MuJoCo physics · dt ${(PHYSICS.timestepS * 1000).toFixed(2)} ms · ${PHYSICS.substepsPerFrame} steps per ${(1 / 30).toFixed(4)} s frame`,
    `${PHYSICS.solver} ${PHYSICS.solverIterations} iterations`,
    `friction ${PHYSICS.frictionRange.low}–${PHYSICS.frictionRange.high}`,
    `cup mass ×${PHYSICS.cupMassScaleRange.low}–${PHYSICS.cupMassScaleRange.high}`,
    `servo gain ${PHYSICS.gainRange.low}–${PHYSICS.gainRange.high} N m/rad`,
    `jaw closed ${(PHYSICS.jawSqueezeM * 1000).toFixed(1)} mm inside the object's width a side`,
    `grasp ${(PHYSICS.graspLiftM * 1000).toFixed(0)} mm above the plan's tool point`,
    `place ${(PHYSICS.placeLiftM * 1000).toFixed(0)} mm over the cup's resting centre, so the cup is released ${((PHYSICS.graspLiftM - PHYSICS.placeLiftM) * 1000).toFixed(0)} mm inside the tray floor`,
  ].join(' · ');
}
