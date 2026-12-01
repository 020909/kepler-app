import type { Rgba, SceneBuildContext, SceneObject, SceneVocabulary, Triple } from '../scene.ts';

/**
 * The desk this build has always built, as a vocabulary rather than a branch in the resolver.
 *
 * A7 moves the nouns, aliases, size words and builders here so the SO-101 scene owns its words. A8
 * gives `planFromSentence` and `parseSentence` a vocabulary parameter; until then this is the one
 * vocabulary both call, and the plans it emits are the plans the build emitted before the move.
 */

const TABLE_HEIGHT = 0.75;
const TABLE_THICKNESS = 0.04;
const TABLE_SIZE: Triple = [1.2, 0.6, TABLE_THICKNESS];
const TABLE_TOP = TABLE_HEIGHT + TABLE_THICKNESS / 2;

const WALL = 0.004;

/**
 * The table, as a box, at a desk's height.
 *
 * The plan names the box by its centre, so the top is `height + thickness / 2`; the robot stands on
 * that top, which is the one place the compiler and the sentence must agree about "the table".
 */
function tableObject(): SceneObject {
  return {
    id: 'table',
    label: 'table',
    prim: 'box',
    size: TABLE_SIZE,
    at: [0, 0, TABLE_HEIGHT],
    static: true,
    rgba: [0.45, 0.36, 0.28, 1],
  };
}

/**
 * A drawer: an open tray on a slide joint, near the table's right side.
 *
 * It sits on the table rather than under it because the arm is a desk arm: a drawer under the top
 * is not reachable from above, and a scene whose goal is outside the workspace is a scene that
 * generates no demonstrations. The slide is `+y`, so the tray moves away from the robot, and its
 * interior travels with the joint — which is why success reads the joint and not the body's pose.
 */
function drawerObject(): SceneObject {
  return {
    id: 'drawer',
    label: 'drawer',
    prim: 'tray',
    size: [0.20, 0.16, 0.10],
    wall: WALL,
    at: [0.10, 0.06, TABLE_TOP + 0.05],
    parent: 'table',
    joint: { type: 'slide', axis: [0, 1, 0], range: [0, 0.08] },
    massKg: 0.4,
    rgba: [0.62, 0.56, 0.48, 1],
  };
}

/**
 * The cup: a cylindrical vessel.
 *
 * A primitive cylinder in MJCF is a **capped surface**, so two coaxial cylinders make a solid
 * plug — the failure the research's "a cup is two cylinders" note exists to prevent. The honest
 * primitive construction is a base disc plus a ring of wall segments: open at the mouth, hollow
 * inside, and graspable. The segment count and the wall are assumptions and are printed.
 */
function cupObject(input: { readonly radius: number; readonly height: number; readonly rgba: Rgba }): SceneObject {
  return {
    id: 'cup',
    label: 'cup',
    prim: 'cup',
    radius: input.radius,
    height: input.height,
    wall: WALL,
    at: [0.22, -0.09, TABLE_TOP + input.height / 2],
    massKg: 0.12,
    rgba: input.rgba,
    // A cup is picked up, so it is a free body; the generator carries it and the scene can step it.
  };
}

function cubeObject(): SceneObject {
  return {
    id: 'cube',
    label: 'cube',
    prim: 'box',
    size: [0.04, 0.04, 0.04],
    at: [0.22, -0.09, TABLE_TOP + 0.02],
    massKg: 0.05,
    rgba: [0.80, 0.10, 0.08, 1],
  };
}

function trayObject(): SceneObject {
  return {
    id: 'tray',
    label: 'tray',
    prim: 'tray',
    size: [0.22, 0.16, 0.08],
    wall: WALL,
    at: [0.16, 0.10, TABLE_TOP + 0.04],
    parent: null,
    joint: null,
    massKg: 0.25,
    rgba: [0.55, 0.55, 0.58, 1],
  };
}

/**
 * Where the arm stands: on the table, at the edge nearest the person.
 *
 * The base is at `[0, -0.20]` rather than the table's centre so the cup and the drawer are both in
 * front of it, and its z is the table's own top — the plan does not invent a second height.
 */
const ROBOT_BASE: Triple = [0, -0.20, TABLE_TOP];
const JAW_OPENING = 0.05;

/**
 * The desk vocabulary: the five nouns, the words that stand in for them, the two size words the
 * resolver understands, and the builders that turn each noun into a plan object.
 */
export const DESK_V1: SceneVocabulary = {
  id: 'desk-v1',
  robotRef: 'so101',
  nouns: [
    {
      id: 'table',
      words: ['table'],
      label: 'table',
      radiusM: null,
      heightM: null,
      colorable: false,
      builder: 'table',
      pickable: false,
      container: false,
      support: true,
      needsSupport: false,
      assumptions: [
        { object: 'table', field: 'at[2]', what: 'table height', because: 'a desk is 0.75 m high; nothing in the sentence measured this one' },
        { object: 'table', field: 'size[2]', what: 'table thickness', because: 'a desk top is 40 mm thick; the sentence did not say' },
      ],
    },
    {
      id: 'drawer',
      words: ['drawer'],
      label: 'drawer',
      radiusM: null,
      heightM: null,
      colorable: false,
      builder: 'drawer',
      pickable: false,
      container: true,
      support: false,
      needsSupport: false,
      assumptions: [
        { object: 'drawer', field: 'joint.range[1]', what: 'drawer travel', because: 'a desk drawer runs 80 mm on this table; the sentence did not say' },
      ],
    },
    {
      id: 'cup',
      words: ['cup'],
      label: 'cup',
      radiusM: 0.022,
      heightM: 0.06,
      colorable: true,
      builder: 'cup',
      pickable: true,
      container: false,
      support: false,
      needsSupport: true,
      assumptions: [
        { object: 'cup', field: 'radius', what: 'cup radius', because: 'a 44 mm cup fits a 50 mm jaw; a cup of the 40 mm radius in the research plan does not, and the fitability check says so' },
        { object: 'cup', field: 'height', what: 'cup height', because: 'a cup 60 mm tall is what this jaw can reach past; the sentence did not say' },
        { object: 'cup', field: 'massKg', what: 'cup mass', because: 'no scale was used: 120 g is what a paper cup of this size weighs' },
      ],
    },
    {
      id: 'cube',
      words: ['cube', 'block'],
      label: 'cube',
      radiusM: null,
      heightM: null,
      colorable: false,
      builder: 'cube',
      pickable: true,
      container: false,
      support: false,
      needsSupport: true,
      assumptions: [
        { object: 'cube', field: 'massKg', what: 'cube mass', because: 'no scale was used: a 40 mm printed cube weighs about 50 g' },
      ],
    },
    {
      id: 'tray',
      words: ['tray'],
      label: 'tray',
      radiusM: null,
      heightM: null,
      colorable: false,
      builder: 'tray',
      pickable: false,
      container: true,
      support: false,
      needsSupport: false,
      assumptions: [],
    },
  ],
  aliases: [
    { pattern: /\bbox\b/gi, noun: 'tray', said: 'box' },
    { pattern: /\bbin\b/gi, noun: 'tray', said: 'bin' },
    { pattern: /\bbasket\b/gi, noun: 'tray', said: 'basket' },
  ],
  sizeWords: [
    { pattern: /\b(wide|large|big|broad|fat)\b/i, noun: 'cup', radiusM: 0.04, word: 'wide' },
    { pattern: /\b(small|narrow|thin|little)\b/i, noun: 'cup', radiusM: 0.018, word: 'small' },
  ],
  builders: {
    table: tableObject,
    drawer: drawerObject,
    cup: (context: SceneBuildContext) =>
      cupObject({ radius: context.radiusM, height: context.heightM, rgba: context.colour }),
    cube: cubeObject,
    tray: trayObject,
  },
  robotAssumptions: [
    { object: 'robot', field: 'base[2]', what: 'robot base height', because: 'the arm stands on the table, so its base is the table top' },
    { object: 'robot', field: 'jawOpeningM', what: 'jaw opening', because: 'the URDF gives the gripper joint an angle, not a distance; 50 mm is the published opening' },
  ],
  tableHeightM: TABLE_HEIGHT,
  tableThicknessM: TABLE_THICKNESS,
  robotBase: ROBOT_BASE,
  jawOpeningM: JAW_OPENING,
  wallM: WALL,
};
