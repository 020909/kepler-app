/**
 * A scene, as a plan rather than as XML.
 *
 * The converged design in the research is that a model writes a *plan* — intent, in JSON — and
 * deterministic code writes the MJCF. That split is why this file exists: a model that emits XML
 * can get an attribute wrong in a way nobody can see, while a plan can be checked, printed and
 * refused. Everything here is pure, so the same plan compiles in the main process, in a script and
 * in a test.
 *
 * Two rules are structural.
 *
 * **An assumption is a number with a sentence, not a footnote.** Every dimension nobody measured
 * is listed at the plan's own level and resolved against the object it belongs to, so a surface can
 * print `cup radius 0.022 m` rather than `assumed`. A plan whose assumption names a path that does
 * not resolve is refused, because an assumption nobody can read is the same as one nobody made.
 *
 * **A sentence resolves to a plan or to a refusal.** The vocabulary below is small on purpose:
 * table, drawer, cup, cube, tray. A model would produce the same plan object; this resolver is the
 * offline floor, and a sentence naming anything else gets a sentence back rather than a guess.
 */
import { DESK_V1 } from './embodiment/desk-v1.ts';

/** A point or a vector in metres, in the world frame: z up, the floor at z = 0. */
export type Triple = readonly [number, number, number];

/** What a number is measured in. A unit the resolver does not know is a refusal. */
export type AssumedUnit = 'm' | 'kg' | 'rad' | 'unitless';

/** A joint a scene object hangs on. A drawer is a slide joint with a range; success reads it. */
export interface SceneJoint {
  readonly type: 'slide' | 'hinge';
  readonly axis: Triple;
  /** Metres for a slide joint, radians for a hinge. */
  readonly range: readonly [number, number];
}

export type ScenePrim = 'box' | 'cylinder' | 'sphere' | 'tray' | 'cup';

/**
 * One object in the scene.
 *
 * `size` is the **full extent** of a box or a tray, not MuJoCo's half extent, because a person
 * writing "a table 1.20 by 0.60 by 0.04" means the table. `height` is the full height of a
 * cylinder or a cup for the same reason. The compiler halves what MuJoCo wants and says so where it
 * does it, so there is exactly one conversion in the build.
 */
export interface SceneObject {
  readonly id: string;
  /** What the sentence called it. */
  readonly label: string;
  readonly prim: ScenePrim;
  readonly size?: Triple;
  readonly radius?: number;
  readonly height?: number;
  /** Wall thickness of a tray or a cup: the one dimension that makes it a vessel. */
  readonly wall?: number;
  /** Centre of the body in the world. */
  readonly at: Triple;
  readonly static?: boolean;
  /** The body this one is attached to; its joint is relative to that body's frame. */
  readonly parent?: string | null;
  readonly joint?: SceneJoint | null;
  readonly massKg?: number | null;
  readonly rgba?: readonly [number, number, number, number] | null;
}

/**
 * A number in the scene that nobody measured.
 *
 * `at` is a path into this plan — `cup.radius`, `table.size[2]`, `robot.jawOpeningM` — resolved by
 * `resolveAssumption`. The path is the only link between the sentence and the number, so a value
 * that moves moves its own sentence with it.
 */
export interface Assumption {
  /** The object the number belongs to, or `robot` for the arm's own dimensions. */
  readonly object: string;
  /** The field inside that object, by name. */
  readonly field: string;
  readonly what: string;
  readonly because: string;
}

export interface AssumedNumber extends Assumption {
  /** `cup.radius`, so a surface can name the number without walking the plan again. */
  readonly at: string;
  readonly value: number;
  readonly unit: AssumedUnit;
}

/** What the demonstration generator is for. A scene may carry no task and still be a scene. */
export interface SceneTask {
  readonly instruction: string;
  /**
   * The environment's own success predicate, stated before anything runs. `inside` means the
   * object's centroid inside the named container's interior box; `at` means within `toleranceM` of
   * the named object's centre.
   */
  readonly success:
    | { readonly kind: 'inside'; readonly object: string; readonly andGripperOpen: boolean }
    | { readonly kind: 'at'; readonly object: string; readonly toleranceM: number; readonly andGripperOpen: boolean };
}

export interface ScenePlan {
  readonly version: 1;
  readonly units: 'm';
  readonly up: 'z';
  /** Coordinates are in the world; the robot's base is placed by `robot.base`. */
  readonly origin: 'world';
  readonly sentence: string;
  readonly robot: {
    /** The one arm this build has a published model for. */
    readonly ref: 'so101';
    readonly base: Triple;
    /**
     * How far the published gripper opens. The URDF states a joint angle, not a distance, so the
     * distance is an assumption like any other and the fitability check reads it from here.
     */
    readonly jawOpeningM: number;
  };
  readonly objects: readonly SceneObject[];
  readonly task: SceneTask | null;
  readonly assumed: readonly Assumption[];
}

/** Why a sentence or a plan could not become a scene, in the sentence a person reads. */
export interface SceneRefusal {
  readonly code: 'no-objects' | 'unknown-noun' | 'no-task-object' | 'not-a-container' | 'bad-plan' | 'unresolved-assumption';
  readonly sentence: string;
}

export interface SceneReading {
  readonly plan: ScenePlan | null;
  readonly sentence: string;
  /** The nouns the sentence named that this resolver knows. */
  readonly found: readonly string[];
  /** The nouns it named that this resolver cannot build. */
  readonly missing: readonly string[];
  readonly refusal: SceneRefusal | null;
}

/** A colour, as the plan and the plan compiler both write it: red, green, blue and alpha. */
export type Rgba = readonly [number, number, number, number];

/** What a builder is given when a sentence names its noun. */
export interface SceneBuildContext {
  /** The sentence being resolved, after aliases were read. */
  readonly text: string;
  /** The colour the sentence named, or the vocabulary's neutral default. */
  readonly colour: Rgba;
  /** The cup radius the sentence's size word asked for, or the noun's default. */
  readonly radiusM: number;
  /** The cup height the noun's default names, in metres. */
  readonly heightM: number;
}

/** A builder, keyed by the name a noun carries. */
export type SceneObjectBuilder = (context: SceneBuildContext) => SceneObject;

/** One noun a vocabulary builds, and the words a sentence can use to name it. */
export interface SceneNoun {
  /** The canonical id the plan uses, such as cube. */
  readonly id: string;
  /** Every word that names this noun, the canonical one included. */
  readonly words: readonly string[];
  /** The key into the vocabulary's builders that turns this noun into a plan object. */
  readonly builder: string;
  /** Whether the planner can pick this noun up. */
  readonly pickable: boolean;
  /** Whether this noun can be the goal container of a place task. */
  readonly container: boolean;
  /** Whether this noun can stand under another object, as the table does. */
  readonly support: boolean;
  /** Whether naming this noun implies the scene needs a support under it. */
  readonly needsSupport: boolean;
}

/** A word a sentence may use for a noun the vocabulary does not have. */
export interface SceneAlias {
  /** The pattern to replace, with the flags the replacement needs. */
  readonly pattern: RegExp;
  /** The canonical noun the alias is read as. */
  readonly noun: string;
  /** The word the sentence actually said, for the reading it is given. */
  readonly said: string;
}

/** A size word and the radius it asks the cup to have. */
export interface SceneSizeWord {
  /** The pattern that recognises the word. */
  readonly pattern: RegExp;
  /** The cup radius the word asks for, in metres. */
  readonly radiusM: number;
  /** The word the sentence said, for the reading it is given. */
  readonly word: string;
}

/** The builders a vocabulary declares, keyed by the name each noun carries. */
export type SceneBuilders = Readonly<Record<string, SceneObjectBuilder>>;

/**
 * A scene vocabulary: the words a resolver knows and the builders that make them objects.
 *
 * A7 moves the desk's words here from the resolver and the parser. A8 gives the two functions this
 * object as a parameter, so a second vocabulary can be tested without branching inside the resolver.
 */
export interface SceneVocabulary {
  /** The vocabulary's name, such as desk-v1. */
  readonly id: string;
  /** The robot the scene is built for. */
  readonly robotRef: ScenePlan['robot']['ref'];
  /** Every noun this vocabulary can build. */
  readonly nouns: readonly SceneNoun[];
  /** Words that stand in for a noun the vocabulary does not have. */
  readonly aliases: readonly SceneAlias[];
  /** Size words and the cup radius each asks for. */
  readonly sizeWords: readonly SceneSizeWord[];
  /** One builder per key a noun names. A builder may use the context or ignore it. */
  readonly builders: SceneBuilders;
  /** The table's top height in metres, which the builders and the assumptions share. */
  readonly tableHeightM: number;
  /** The table top's thickness in metres. */
  readonly tableThicknessM: number;
  /** Where the arm stands, in the world. */
  readonly robotBase: Triple;
  /** How far the jaw opens, in metres. */
  readonly jawOpeningM: number;
  /** The wall thickness a vessel is built with, in metres. */
  readonly wallM: number;
}

/** Which unit a path's leaf is measured in. A leaf the table does not know is a refusal. */
const UNITS: Readonly<Record<string, AssumedUnit>> = {
  size: 'm',
  radius: 'm',
  height: 'm',
  wall: 'm',
  at: 'm',
  base: 'm',
  jawOpeningM: 'm',
  massKg: 'kg',
  range: 'm',
  toleranceM: 'm',
};

function leafOf(path: string): string {
  const bracket = path.lastIndexOf('.');
  const base = bracket === -1 ? path : path.slice(bracket + 1);
  return base.replace(/\[\d+\]$/, '');
}

/** A value out of the plan by a dotted path with optional `[index]` segments. */
export function valueAt(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const segment of path.split('.')) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)((\[\d+\])*)$/.exec(segment);
    if (match === null || current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[match[1] as string];
    const indices = match[2] ?? '';
    for (const index of indices.matchAll(/\[(\d+)\]/g)) {
      if (!Array.isArray(current)) return undefined;
      current = current[Number(index[1])];
    }
  }
  return current;
}

/**
 * Every assumption in a plan, with the number it names and the unit that number is in.
 *
 * The value comes from the plan, never from the assumption, so there is one copy of every number
 * and editing the scene edits the sentence about it. A path that resolves to anything but a finite
 * number has no unit and is refused by `validatePlan`.
 */
/** The body an assumption is about: one of the plan's objects, or the robot itself. */
function subject(plan: ScenePlan, object: string): unknown {
  if (object === 'robot') return plan.robot;
  return plan.objects.find((candidate) => candidate.id === object);
}

export function resolveAssumptions(plan: ScenePlan): readonly AssumedNumber[] {
  return plan.assumed.map((assumption) => {
    const value = valueAt(subject(plan, assumption.object), assumption.field);
    const unit = UNITS[leafOf(assumption.field)];
    return {
      ...assumption,
      at: `${assumption.object}.${assumption.field}`,
      value: typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN,
      unit: unit ?? 'unitless',
    };
  });
}

/** `cup radius 0.022 m`, `cup mass 0.12 kg`, `a number nobody could resolve`. */
export function assumptionLine(assumption: AssumedNumber): string {
  if (!Number.isFinite(assumption.value)) {
    return `${assumption.what}: the plan has no number at ${assumption.at}`;
  }
  const value = Number.isInteger(assumption.value) ? String(assumption.value) : assumption.value.toFixed(3);
  return `${assumption.what} ${value}${assumption.unit === 'unitless' ? '' : ` ${assumption.unit}`}`;
}

/**
 * `three assumed numbers are in this scene: cup radius 0.022 m, cup mass 0.12 kg, …`
 *
 * The count leads because it is the thing a person needs to know before trusting the rest, and the
 * three named values follow because a count with no numbers behind it is a footnote after all.
 */
export function assumptionsLine(assumed: readonly AssumedNumber[]): string {
  if (assumed.length === 0) {
    return 'every dimension in this scene was measured';
  }
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const count = words[assumed.length] ?? String(assumed.length);
  const label = assumed.length === 1 ? 'assumed number is' : 'assumed numbers are';
  // Every one is named, not the first three with a count for the rest: a line that says "and five
  // more" is a footnote with better manners, and the numbers are what the person is being asked to
  // accept. Eight assumed dims are one wrapped line under the table, which is where they belong.
  return `${count} ${label} in this scene: ${assumed.map(assumptionLine).join(', ')}`;
}

// --- the sentence resolver -------------------------------------------------------------------

const COLOURS: Readonly<Record<string, Rgba>> = {
  red: [0.80, 0.06, 0.05, 1],
  blue: [0.08, 0.20, 0.75, 1],
  green: [0.10, 0.55, 0.18, 1],
  yellow: [0.90, 0.75, 0.08, 1],
  white: [0.92, 0.92, 0.90, 1],
  black: [0.06, 0.06, 0.07, 1],
};

function colourOf(text: string): Rgba {
  for (const [name, rgba] of Object.entries(COLOURS)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return rgba;
  }
  return [0.55, 0.55, 0.58, 1];
}

function colourName(text: string): string | null {
  for (const name of Object.keys(COLOURS)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return name;
  }
  return null;
}


/** The task clause: `pick up the red cup and put it in the drawer`, or nothing. */
interface TaskClause {
  readonly pickup: string;
  readonly goal: string | null;
}

function taskClauseOf(sentence: string): TaskClause | null {
  const pickup = /\b(?:pick(?:s)?\s+up|pick|grasp|lift)\s+(?:the\s+)?([a-z]+(?:\s+[a-z]+)?)/i.exec(sentence);
  if (pickup === null) return null;
  const goal = /\b(?:put|puts|place|places|drop|drops)\b[^.]*?\b(?:in|into|on)\s+(?:the\s+)?([a-z]+(?:\s+[a-z]+)?)/i.exec(sentence);
  return { pickup: pickup[1] ?? '', goal: goal?.[1] ?? null };
}

function knownNounIn(text: string): string | null {
  for (const noun of DESK_V1.nouns) {
    if (noun.words.some((word) => new RegExp(`\\b${word}\\b`, 'i').test(text))) return noun.id;
  }
  return null;
}

/**
 * A sentence, resolved to a scene plan.
 *
 * The grammar is deliberately shallow: the objects are a table, a drawer, a cup, a cube and a tray,
 * each optionally coloured; the task is `pick up <object>` and optionally `put it in <object>`. A
 * sentence naming a noun outside the list is refused by name rather than approximated — the model's
 * job is to map a richer sentence onto this plan, and this resolver is what runs when there is no
 * model, which is the state of this build.
 */
export function planFromSentence(sentence: string): SceneReading {
  const text = sentence.trim();
  if (text === '') {
    return {
      plan: null,
      sentence,
      found: [],
      missing: [],
      refusal: { code: 'no-objects', sentence: 'this sentence is empty, so there is no scene in it' },
    };
  }

  const objects: SceneObject[] = [];
  const found: string[] = [];
  const missing: string[] = [];
  const assumed: Assumption[] = [];
  const colour = colourOf(text);

  /** Build a noun through the vocabulary, so a builder and its noun cannot be chosen apart. */
  const build = (id: string, radiusM = 0, heightM = 0): SceneObject => {
    const noun = DESK_V1.nouns.find((candidate) => candidate.id === id);
    const builder = noun === undefined ? undefined : DESK_V1.builders[noun.builder];
    if (builder === undefined) {
      throw new Error(`the desk vocabulary has no builder for ${id}`);
    }
    return builder({ text, colour, radiusM, heightM });
  };

  const has = (id: string): boolean => {
    const noun = DESK_V1.nouns.find((candidate) => candidate.id === id);
    return noun !== undefined && noun.words.some((word) => new RegExp(`\\b${word}\\b`, 'i').test(text));
  };

  const mentionsTable = has('table');
  const mentionsDrawer = has('drawer');
  const mentionsCup = has('cup');
  const mentionsCube = has('cube');
  const mentionsTray = has('tray');

  if (!mentionsTable && !mentionsDrawer && !mentionsCup && !mentionsCube && !mentionsTray) {
    const capitalised = /\bthe\s+([a-z]+)\b/i.exec(text)?.[1] ?? /\b([a-z]{3,})\b/i.exec(text)?.[1] ?? 'that';
    return {
      plan: null,
      sentence,
      found,
      missing: [capitalised],
      refusal: {
        code: 'unknown-noun',
        sentence: `this sentence names no object I can build: I know a table, a drawer, a cup, a cube and a tray, and "${capitalised}" is not one of them`,
      },
    };
  }

  // A cup or a cube needs something to stand on, so naming either one places the table under it.
  if ((mentionsCup || mentionsCube) && !mentionsTable) {
    objects.push(build('table'));
    found.push('table (under what is being picked up)');
  }
  if (mentionsTable) {
    objects.push(build('table'));
    found.push('table');
    assumed.push({
      object: 'table',
      field: 'at[2]',
      what: 'table height',
      because: 'a desk is 0.75 m high; nothing in the sentence measured this one',
    });
    assumed.push({
      object: 'table',
      field: 'size[2]',
      what: 'table thickness',
      because: 'a desk top is 40 mm thick; the sentence did not say',
    });
  }
  if (mentionsDrawer) {
    objects.push(build('drawer'));
    found.push('drawer');
    assumed.push({
      object: 'drawer',
      field: 'joint.range[1]',
      what: 'drawer travel',
      because: 'a desk drawer runs 80 mm on this table; the sentence did not say',
    });
  }
  if (mentionsCup) {
    // The published SO-101 gripper opens 50 mm, so a cup has to be smaller than that across.
    const radius = 0.022;
    const height = 0.06;
    objects.push(build('cup', radius, height));
    const colour = colourName(text);
    found.push(colour === null ? 'cup' : `${colour} cup`);
    assumed.push({
      object: 'cup',
      field: 'radius',
      what: 'cup radius',
      because: 'a 44 mm cup fits a 50 mm jaw; a cup of the 40 mm radius in the research plan does not, and the fitability check says so',
    });
    assumed.push({
      object: 'cup',
      field: 'height',
      what: 'cup height',
      because: 'a cup 60 mm tall is what this jaw can reach past; the sentence did not say',
    });
    assumed.push({
      object: 'cup',
      field: 'massKg',
      what: 'cup mass',
      because: 'no scale was used: 120 g is what a paper cup of this size weighs',
    });
  }
  if (mentionsCube) {
    objects.push(build('cube'));
    found.push(/\bblock\b/i.test(text) ? 'block' : 'cube');
    assumed.push({
      object: 'cube',
      field: 'massKg',
      what: 'cube mass',
      because: 'no scale was used: a 40 mm printed cube weighs about 50 g',
    });
  }
  if (mentionsTray) {
    objects.push(build('tray'));
    found.push('tray');
  }

  if (!objects.some((object) => object.prim === 'box' || object.prim === 'tray')) {
    objects.push(build('table'));
  }

  assumed.push({
    object: 'robot',
    field: 'base[2]',
    what: 'robot base height',
    because: 'the arm stands on the table, so its base is the table top',
  });
  assumed.push({
    object: 'robot',
    field: 'jawOpeningM',
    what: 'jaw opening',
    because: 'the URDF gives the gripper joint an angle, not a distance; 50 mm is the published opening',
  });

  const clause = taskClauseOf(text);
  let task: SceneTask | null = null;
  if (clause !== null) {
    const pickup = knownNounIn(clause.pickup);
    const goal = clause.goal === null ? null : knownNounIn(clause.goal);
    if (pickup === null) {
      return {
        plan: null,
        sentence,
        found,
        missing: [clause.pickup],
        refusal: {
          code: 'no-task-object',
          sentence: `this sentence asks to pick up "${clause.pickup}", and that is not an object in it`,
        },
      };
    }
    const target = objects.find((object) => object.id === 'cup' && pickup === 'cup')
      ?? objects.find((object) => object.id === 'cube' && (pickup === 'cube' || pickup === 'block'))
      ?? objects.find((object) => object.id === pickup);
    if (target === undefined) {
      return {
        plan: null,
        sentence,
        found,
        missing: [pickup],
        refusal: {
          code: 'no-task-object',
          sentence: `this sentence asks to pick up "${pickup}", and no such object is in the scene it describes`,
        },
      };
    }
    if (goal !== null) {
      const container = objects.find((object) => object.prim === 'tray' && (goal === 'drawer' || goal === 'tray'));
      if (container === undefined) {
        return {
          plan: null,
          sentence,
          found,
          missing: [goal],
          refusal: {
            code: 'not-a-container',
            sentence: `this sentence asks to put something in "${goal}", and nothing in this scene is an open container`,
          },
        };
      }
      task = {
        instruction: text,
        success: { kind: 'inside', object: container.id, andGripperOpen: true },
      };
    } else {
      task = { instruction: text, success: { kind: 'at', object: target.id, toleranceM: 0.03, andGripperOpen: false } };
    }
  }

  const plan: ScenePlan = {
    version: 1,
    units: 'm',
    up: 'z',
    origin: 'world',
    sentence: text,
    robot: { ref: DESK_V1.robotRef, base: DESK_V1.robotBase, jawOpeningM: DESK_V1.jawOpeningM },
    objects,
    task,
    assumed,
  };

  const refusal = validatePlan(plan);
  return refusal === null
    ? { plan, sentence, found, missing, refusal: null }
    : { plan: null, sentence, found, missing, refusal };
}

// --- validation ------------------------------------------------------------------------------

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function triple(value: unknown): value is Triple {
  return Array.isArray(value) && value.length === 3 && value.every(finite);
}

function refuse(code: SceneRefusal['code'], sentence: string): SceneRefusal {
  return { code, sentence };
}

/**
 * A plan that cannot become a scene, named.
 *
 * Every rule here is one a compiler would otherwise enforce silently by producing a file that
 * loads: two objects with one name, a joint with no parent, a tray whose wall is thicker than its
 * floor, an assumption that resolves to nothing. The last is the one this build cares about most —
 * an assumption that cannot be printed is a number baked into a scene with no sentence about it.
 */
export function validatePlan(plan: ScenePlan): SceneRefusal | null {
  const ids = new Set<string>();
  for (const object of plan.objects) {
    if (ids.has(object.id)) {
      return refuse('bad-plan', `two objects in this scene are both called "${object.id}"`);
    }
    ids.add(object.id);
  }
  if (!triple(plan.robot.base)) {
    return refuse('bad-plan', "the robot's base is not three numbers, so the arm has no place to stand");
  }
  for (const object of plan.objects) {
    if (!triple(object.at) || !object.at.every(finite)) {
      return refuse('bad-plan', `"${object.id}" has no position`);
    }
    if (object.prim === 'box' && !triple(object.size)) {
      return refuse('bad-plan', `"${object.id}" is a box with no size`);
    }
    if ((object.prim === 'cup' || object.prim === 'cylinder') && (!finite(object.radius) || !finite(object.height))) {
      return refuse('bad-plan', `"${object.id}" is a cylinder with no radius or height`);
    }
    if ((object.prim === 'cup' || object.prim === 'tray') && (!finite(object.wall) || !(object.wall > 0))) {
      return refuse('bad-plan', `"${object.id}" is a vessel with no wall thickness, so it is a solid`);
    }
    if (object.prim === 'cup' && finite(object.radius) && finite(object.wall) && object.wall * 2 >= object.radius) {
      return refuse('bad-plan', `"${object.id}" has a wall ${object.wall} m thick and a radius ${object.radius} m, so its inside is smaller than nothing`);
    }
    if (object.prim === 'tray' && triple(object.size) && finite(object.wall)) {
      const smallest = Math.min(object.size[0], object.size[1], object.size[2]);
      if (object.wall * 2 >= smallest) {
        return refuse('bad-plan', `"${object.id}" is a tray whose walls are ${object.wall} m thick and whose smallest extent is ${smallest} m, so it has no inside`);
      }
    }
    if (object.parent !== null && object.parent !== undefined && !ids.has(object.parent)) {
      return refuse('bad-plan', `"${object.id}" hangs off "${object.parent}", which is not in this scene`);
    }
    if (object.joint !== null && object.joint !== undefined) {
      if (!triple(object.joint.axis) || object.joint.axis.every((value) => value === 0)) {
        return refuse('bad-plan', `"${object.id}" has a joint with no axis`);
      }
      const [low, high] = object.joint.range;
      if (!finite(low) || !finite(high) || high <= low) {
        return refuse('bad-plan', `"${object.id}" has a joint whose range ${low}..${high} is not a range`);
      }
    }
  }
  if (plan.task !== null) {
    const target = plan.objects.find((object) => object.id === plan.task?.success.object);
    if (target === undefined) {
      return refuse('bad-plan', `the task names "${plan.task.success.object}", which is not in this scene`);
    }
    if (plan.task.success.kind === 'inside' && target.prim !== 'tray' && target.prim !== 'cup') {
      return refuse('not-a-container', `the task puts something inside "${target.id}", and "${target.label}" is not an open container`);
    }
  }
  const assumed = resolveAssumptions(plan);
  for (const assumption of assumed) {
    if (subject(plan, assumption.object) === undefined) {
      return refuse('unresolved-assumption', `this scene assumes "${assumption.what}" about "${assumption.object}", which is not in it`);
    }
    if (!Number.isFinite(assumption.value)) {
      return refuse(
        'unresolved-assumption',
        `this scene assumes "${assumption.what}" at ${assumption.at}, and the plan has no number there, so the assumption could never be printed`,
      );
    }
    if (assumption.unit === 'unitless') {
      return refuse('unresolved-assumption', `this scene assumes "${assumption.what}" at ${assumption.at}, and nothing says what it is measured in`);
    }
  }
  return null;
}

/** The bodies a plan declares, in the order a worldbody should hold them: parents first. */
export function orderedObjects(plan: ScenePlan): readonly SceneObject[] {
  const byId = new Map(plan.objects.map((object) => [object.id, object]));
  const placed: SceneObject[] = [];
  const visiting = new Set<string>();
  const add = (object: SceneObject): void => {
    if (placed.includes(object) || visiting.has(object.id)) return;
    visiting.add(object.id);
    const parent = object.parent === null || object.parent === undefined ? undefined : byId.get(object.parent);
    if (parent !== undefined) add(parent);
    visiting.delete(object.id);
    placed.push(object);
  };
  for (const object of plan.objects) add(object);
  return placed;
}

/**
 * Whether a parallel jaw can hold a cylinder this size: two fingers close on the outside, so the
 * cup's diameter plus a millimetre of clearance has to fit in the opening. The warning names both
 * numbers because "it will not fit" without them is a sentence a person cannot act on.
 */
export interface FitWarning {
  readonly object: string;
  readonly sentence: string;
}

export function fitWarnings(plan: ScenePlan): readonly FitWarning[] {
  const warnings: FitWarning[] = [];
  for (const object of plan.objects) {
    if (object.prim !== 'cup' && object.prim !== 'cylinder') continue;
    if (!finite(object.radius)) continue;
    const across = object.radius * 2;
    if (across + 0.001 > plan.robot.jawOpeningM) {
      warnings.push({
        object: object.id,
        sentence: `${object.label} is ${(across * 1000).toFixed(0)} mm across and this gripper opens ${(plan.robot.jawOpeningM * 1000).toFixed(0)} mm, so it will not fit`,
      });
    }
  }
  return warnings;
}

/**
 * The plan as bytes that do not depend on key order.
 *
 * A scene's hash is how a claim names it, so two plans that differ only in the order a person
 * typed their keys must hash the same. Sorting at every level is enough for this shape; there are
 * no dates, cycles or class instances in a plan.
 */
export function stableJson(value: unknown): string {
  const walk = (node: unknown): string => {
    if (node === null || typeof node !== 'object') return JSON.stringify(node) ?? 'null';
    if (Array.isArray(node)) return `[${node.map(walk).join(',')}]`;
    const entries = Object.entries(node as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort((a, b) => a[0].localeCompare(b[0]));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${walk(entry)}`).join(',')}}`;
  };
  return walk(value);
}
