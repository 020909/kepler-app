import { describe, expect, it } from 'vitest';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { commandFor, stationForDigit, type Keystroke } from '../src/renderer/src/state/keys.ts';

const at = (station: Parameters<typeof commandFor>[1]['station']) => ({ station, typing: false });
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
    expect(commandFor(cmd('7'), at('code'))).toBeNull();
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

  it('binds nothing a surface cannot show, so no key is a promise the build breaks', () => {
    // Walk every letter and every station: the only commands that exist are the six above.
    const kinds = new Set<string>();
    for (const station of STATION_IDS) {
      for (const key of 'abcdefghijklmnopqrstuvwxyz0123456789'.split('')) {
        for (const stroke of [{ key }, { key, metaKey: true }, { key, ctrlKey: true }]) {
          const command = commandFor(stroke, at(station));
          if (command !== null) {
            kinds.add(command.kind);
          }
        }
      }
    }
    expect([...kinds].sort()).toEqual([
      'actions',
      'code-proposal',
      'copy-card',
      'handoff',
      'open-folder',
      'paired',
      'station',
    ]);
  });

  it('surrenders the letters to a field, but not the accelerators', () => {
    // A bare key belongs to whatever is being typed into.
    for (const stroke of [{ key: 'Enter' }, { key: 'p' }, { key: 'h' }, { key: 'a' }]) {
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
