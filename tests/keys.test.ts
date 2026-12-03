import { describe, expect, it } from 'vitest';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import {
  commandFor,
  stationForDigit,
  stepFor,
  type Keystroke,
} from '../src/renderer/src/state/keys.ts';

const at = (station: Parameters<typeof commandFor>[1]['station']) => ({
  station,
  tempo: 'take' as const,
  typing: false,
});
const fit = (station: Parameters<typeof commandFor>[1]['station']) => ({
  station,
  tempo: 'fit' as const,
  typing: false,
});
const cmd = (key: string): Keystroke => ({ key, metaKey: true });

describe('the keys the demo is performed with', () => {
  it('opens a folder on Cmd O, or Ctrl O where that is the accelerator', () => {
    expect(commandFor(cmd('o'), at('evaluate'))).toEqual({
      kind: 'open-folder',
    });
    expect(commandFor({ key: 'O', ctrlKey: true }, at('code'))).toEqual({ kind: 'open-folder' });
    // No modifier is a letter being typed, not a command.
    expect(commandFor({ key: 'o' }, at('code'))).toBeNull();
  });

  it('reaches every station on a digit, in the order the rail shows them', () => {
    STATION_IDS.forEach((station, index) => {
      expect(commandFor(cmd(String(index + 1)), at('code'))).toEqual({ kind: 'station', station });
    });
    // One past the last station is not a shortcut: nine stations, nine digits, and the tenth key
    // is a digit a person types into a field rather than a command.
    expect(commandFor(cmd('0'), at('code'))).toBeNull();
    expect(stationForDigit('0')).toBeNull();
    expect(stationForDigit('12')).toBeNull();
  });

  it('opens the comparison on Enter from the brief, and leaves Enter alone elsewhere', () => {
    expect(commandFor({ key: 'Enter' }, at('evaluate'))).toEqual({ kind: 'compare' });
    // The audit strip owns Enter on its own station; a second handler would double-fire.
    for (const station of STATION_IDS) {
      if (station !== 'evaluate') {
        expect(commandFor({ key: 'Enter' }, at(station))).toBeNull();
      }
    }
  });

  it('turns the paired verdict on with P, from wherever a person is standing', () => {
    for (const station of STATION_IDS) {
      expect(commandFor({ key: 'p' }, at(station))).toEqual({ kind: 'paired' });
      expect(commandFor({ key: 'P' }, at(station))).toEqual({ kind: 'paired' });
    }
  });

  it('puts the recorded proposal on screen with A, since nothing proposes one offline', () => {
    for (const station of STATION_IDS) {
      expect(commandFor({ key: 'a' }, at(station))).toEqual({ kind: 'code-proposal' });
      expect(commandFor({ key: 'A' }, at(station))).toEqual({ kind: 'code-proposal' });
    }
    expect(commandFor({ key: 'a' }, { station: 'code', typing: true })).toBeNull();
  });

  it('opens the handoff on H and copies the card on Cmd C', () => {
    expect(commandFor({ key: 'h' }, at('visualise'))).toEqual({ kind: 'handoff' });
    expect(commandFor({ key: 'H' }, at('evaluate'))).toEqual({ kind: 'handoff' });
    expect(commandFor(cmd('c'), at('evaluate'))).toEqual({ kind: 'copy-card' });
  });

  it('steps one iteration at Fit tempo and one frame of the transport at Take tempo', () => {
    // One key, two meanings, decided in one place: the tempo is what changes, not the map.
    for (const station of STATION_IDS) {
      expect(commandFor({ key: ',' }, fit(station))).toEqual({ kind: 'step-iteration', direction: -1 });
      expect(commandFor({ key: '.' }, fit(station))).toEqual({ kind: 'step-iteration', direction: 1 });
      expect(commandFor({ key: ',' }, at(station))).toEqual({ kind: 'step-playhead', direction: -1 });
      expect(commandFor({ key: '.' }, at(station))).toEqual({ kind: 'step-playhead', direction: 1 });
      // The angle brackets are the shifted keys, and they must step the same way.
      expect(commandFor({ key: '<' }, fit(station))).toEqual({ kind: 'step-iteration', direction: -1 });
      expect(commandFor({ key: '>' }, fit(station))).toEqual({ kind: 'step-iteration', direction: 1 });
    }
    expect(stepFor(',')).toBe(-1);
    expect(stepFor('>')).toBe(1);
    expect(stepFor('x')).toBeNull();
  });

  it('opens the corpus on Cmd Shift F, and binds nothing to Cmd F alone', () => {
    for (const station of STATION_IDS) {
      expect(commandFor({ key: 'f', metaKey: true, shiftKey: true }, at(station))).toEqual({ kind: 'corpus' });
      // A plain Cmd F belongs to whatever wants to find something inside a surface.
      expect(commandFor({ key: 'f', metaKey: true }, at(station))).toBeNull();
      expect(commandFor({ key: 'f' }, at(station))).toBeNull();
    }
  });

  it('switches tempo on T, and leaves the key alone inside a field', () => {
    for (const station of STATION_IDS) {
      expect(commandFor({ key: 't' }, at(station))).toEqual({ kind: 'tempo' });
      expect(commandFor({ key: 'T' }, at(station))).toEqual({ kind: 'tempo' });
    }
    expect(commandFor({ key: 't' }, { station: 'evaluate', tempo: 'fit', typing: true })).toBeNull();
    expect(commandFor({ key: ',' }, { station: 'evaluate', tempo: 'fit', typing: true })).toBeNull();
  });

  it('binds nothing a surface cannot show, so no key is a promise the build breaks', () => {
    // Walk every letter, every stepping key and every station: the only commands that
    // exist are the ones above.
    const kinds = new Set<string>();
    for (const station of STATION_IDS) {
      // Both tempos, because comma and period are two commands wearing one key and each
      // of them has to be in the list rather than assumed.
      for (const tempo of ['take', 'fit'] as const) {
        for (const key of 'abcdefghijklmnopqrstuvwxyz0123456789,.<>'.split('')) {
          for (const stroke of [
            { key },
            { key, metaKey: true },
            { key, ctrlKey: true },
            // Shift is a key of its own here: Cmd Shift F is the corpus and Cmd F is nothing.
            { key, metaKey: true, shiftKey: true },
          ]) {
            const command = commandFor(stroke, { station, tempo, typing: false });
            if (command !== null) {
              kinds.add(command.kind);
            }
          }
        }
      }
    }
    expect([...kinds].sort()).toEqual([
      'actions',
      // Cmd Shift A: the agent pane, which is open by default and closed from the keyboard.
      'agent',
      // Cmd J: the operation surface, its calls and the gate's verdict on each answer.
      'operation',
      // Cmd Shift E: the consent surface, the bytes that would leave and the decision about them.
      'consent',
      // `B`: the bisect, one protocol across the members that bracket a change (spec 2.16).
      'bisect',
      'code-proposal',
      'copy-card',
      'handoff',
      'open-folder',
      'paired',
      // Cmd Shift R: the review queue, which is a surface of its own (spec 3.8).
      'review',
      // Cmd Shift D: the data diff, two pinned reference sets compared (spec 3.4).
      'data-diff',
      // `V`: the divergence ledger, two artefacts held as one and stepped by event (spec 2.14).
      'divergence',
      // `X`: the paired trial, two arms over the same states (spec 2.21).
      'trial',
      // Cmd Shift S: the sweep, one question asked N times with one knob moved (D3).
      'sweep',
      // Cmd Shift G: the registry, the policies this profile admitted (spec 3.10).
      'registry',
      // Cmd Shift L: the release ladder, a versioned task suite and its tag gate (spec 3.11).
      'ladder',
      // Cmd Shift I: the intake ladder, a foreign corpus read into the table the gates read (spec 3.2).
      'intake',
      'station',
      'corpus',
      'step-iteration',
      'step-playhead',
      'tempo',
    ].sort());
  });

  it('surrenders the letters to a field, but not the accelerators', () => {
    // A bare key belongs to whatever is being typed into.
    for (const stroke of [{ key: 'Enter' }, { key: 'p' }, { key: 'h' }, { key: 'a' }, { key: 't' }]) {
      expect(commandFor(stroke, { station: 'evaluate', typing: true })).toBeNull();
    }
    // An accelerator is the application's even with a field focused: a folder that cannot
    // be opened because a textarea has focus is a dead key, and that is how the restart
    // failed once. Copy is the exception, because inside a field Cmd C is the field's own.
    expect(commandFor(cmd('o'), { station: 'evaluate', typing: true })).toEqual({ kind: 'open-folder' });
    expect(commandFor(cmd('2'), { station: 'evaluate', typing: true })).toEqual({
      kind: 'station',
      station: STATION_IDS[1],
    });
    expect(commandFor(cmd('c'), { station: 'evaluate', typing: true })).toBeNull();
  });

  it('ignores Alt combinations rather than stealing a composed character', () => {
    expect(commandFor({ key: 'o', altKey: true }, at('code'))).toBeNull();
    expect(commandFor({ key: 'p', altKey: true }, at('code'))).toBeNull();
  });
});
