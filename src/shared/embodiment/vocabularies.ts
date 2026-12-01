/**
 * The four domain vocabularies, minimal by design.
 *
 * `desk-v1` is the arm's desk: table, drawer, cup, cube, tray. The other domains need a floor and
 * one object to name, not a copy of the desk. So each vocabulary here is deliberately small, and its
 * job is to let a sentence resolve to a plan in that domain without a desk noun leaking into it.
 * A vocabulary that grows a noun also grows an assumption and a builder; nothing is implicit.
 */
import type { Rgba, SceneObject, SceneVocabulary, Triple } from '../scene.ts';

const FLOOR: Rgba = [0.32, 0.32, 0.34, 1];
const MARKER: Rgba = [0.95, 0.55, 0.20, 1];

/** A four-metre floor with its top at z = 0, so every builder can stand on the same plane. */
function floorObject(): SceneObject {
  return { id: 'floor', label: 'floor', prim: 'box', size: [4, 4, 0.04], at: [0, 0, -0.02], static: true, rgba: FLOOR };
}

function tableObject(): SceneObject {
  return { id: 'table', label: 'table', prim: 'box', size: [1.2, 0.8, 0.04], at: [0, 0, 0.7], static: true, rgba: [0.45, 0.36, 0.28, 1] };
}

function cubeObject(): SceneObject {
  return { id: 'cube', label: 'cube', prim: 'box', size: [0.04, 0.04, 0.04], at: [0.25, 0, 0.74], massKg: 0.05, rgba: [0.80, 0.10, 0.08, 1] };
}

function wallObject(): SceneObject {
  return { id: 'wall', label: 'wall', prim: 'box', size: [0.05, 2, 1], at: [1.5, 0, 0.5], static: true, rgba: [0.5, 0.5, 0.52, 1] };
}

function gateObject(): SceneObject {
  return { id: 'gate', label: 'gate', prim: 'box', size: [0.6, 0.1, 0.6], at: [0, 0, 1], static: true, rgba: [0.4, 0.6, 0.9, 1] };
}

function markerObject(): SceneObject {
  return { id: 'marker', label: 'marker', prim: 'sphere', radius: 0.05, at: [0, 0, 1], static: true, rgba: MARKER };
}

function noun(input: { id: string; words: string[]; label: string; builder: string; support?: boolean; pickable?: boolean; needsSupport?: boolean }) {
  return {
    id: input.id,
    words: input.words,
    label: input.label,
    radiusM: null,
    heightM: null,
    colorable: false,
    builder: input.builder,
    pickable: input.pickable ?? false,
    container: false,
    support: input.support ?? false,
    needsSupport: input.needsSupport ?? false,
    assumptions: [],
  };
}

const FLOOR_NOUN = noun({ id: 'floor', words: ['floor', 'ground'], label: 'floor', builder: 'floor', support: true });

/** The arm on a table, with one cube. */
export const FLAT_V1: SceneVocabulary = {
  id: 'flat-v1',
  robotRef: 'panda',
  nouns: [
    { ...noun({ id: 'table', words: ['table'], label: 'table', builder: 'table', support: true }), assumptions: [
      { object: 'table', field: 'at[2]', what: 'table height', because: 'a bench is 0.70 m high; nothing in the sentence measured this one' },
    ] },
    { ...noun({ id: 'cube', words: ['cube', 'block'], label: 'cube', builder: 'cube', pickable: true, needsSupport: true }), assumptions: [
      { object: 'cube', field: 'massKg', what: 'cube mass', because: 'a 40 mm printed cube weighs about 50 g' },
    ] },
  ],
  aliases: [],
  sizeWords: [],
  builders: { table: tableObject, cube: cubeObject },
  robotAssumptions: [],
  tableHeightM: 0.7,
  tableThicknessM: 0.04,
  robotBase: [0, -0.25, 0.72] as Triple,
  jawOpeningM: 0.08,
  wallM: 0.004,
};

/** A humanoid on a floor, with a marker to face. */
export const STAND_V1: SceneVocabulary = {
  id: 'stand-v1',
  robotRef: 'g1',
  nouns: [FLOOR_NOUN, noun({ id: 'marker', words: ['marker', 'target'], label: 'marker', builder: 'marker' })],
  aliases: [],
  sizeWords: [],
  builders: { floor: floorObject, marker: markerObject },
  robotAssumptions: [],
  tableHeightM: 0,
  tableThicknessM: 0.04,
  robotBase: [0, 0, 0] as Triple,
  jawOpeningM: 0,
  wallM: 0.004,
};

/** A wheeled base on a floor, with a wall to stop at. */
export const DRIVE_V1: SceneVocabulary = {
  id: 'drive-v1',
  robotRef: 'stretch',
  nouns: [FLOOR_NOUN, noun({ id: 'wall', words: ['wall'], label: 'wall', builder: 'wall' })],
  aliases: [],
  sizeWords: [],
  builders: { floor: floorObject, wall: wallObject },
  robotAssumptions: [],
  tableHeightM: 0,
  tableThicknessM: 0.04,
  robotBase: [0, 0, 0] as Triple,
  jawOpeningM: 0,
  wallM: 0.004,
};

/** A drone over a floor, with a gate and a marker to hover over. */
export const HOVER_V1: SceneVocabulary = {
  id: 'hover-v1',
  robotRef: 'crazyflie',
  nouns: [FLOOR_NOUN, noun({ id: 'gate', words: ['gate'], label: 'gate', builder: 'gate' }), noun({ id: 'marker', words: ['marker', 'target'], label: 'marker', builder: 'marker' })],
  aliases: [],
  sizeWords: [],
  builders: { floor: floorObject, gate: gateObject, marker: markerObject },
  robotAssumptions: [],
  tableHeightM: 0,
  tableThicknessM: 0.04,
  robotBase: [0, 0, 1] as Triple,
  jawOpeningM: 0,
  wallM: 0.004,
};

export const DOMAIN_VOCABULARIES = Object.freeze([FLAT_V1, STAND_V1, DRIVE_V1, HOVER_V1]);