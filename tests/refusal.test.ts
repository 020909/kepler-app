import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { refusalSentence } from '../src/shared/refusal.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const RENDERER = path.join(REPO, 'src/renderer/src');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

describe('a refusal reaches a person as the sentence that was thrown', () => {
  it('unwraps the channel and the class, and nothing else', () => {
    expect(
      refusalSentence(
        new Error(
          "Error invoking remote method 'kepler:change:compose': ChangeRefusal: this change came from a model with no reference behind it",
        ),
      ),
    ).toBe('this change came from a model with no reference behind it');

    expect(refusalSentence(new Error('a scan is running; wait for it to finish'))).toBe(
      'a scan is running; wait for it to finish',
    );
    expect(refusalSentence('a plain string')).toBe('a plain string');
    expect(refusalSentence(undefined)).toBe('undefined');
    // A sentence that merely starts with a word ending in 'Refusal' keeps its words.
    expect(refusalSentence(new Error('Refusal: kept'))).toBe('kept');

    // A book that refuses in plain words: the class is Electron's, the sentence is not the word
    // `Error`, and the design card read `Error: sample/... already has a design` before this.
    expect(
      refusalSentence(
        new Error(
          "Error invoking remote method 'kepler:designs:record': Error: sample/v1@v1 already has a design written at 2026-11-26T17:29:41.872Z, and this one changes the number per arm",
        ),
      ),
    ).toBe('sample/v1@v1 already has a design written at 2026-11-26T17:29:41.872Z, and this one changes the number per arm');
  });

  it('is the only place the renderer turns an error into a sentence', () => {
    const offenders = sources(RENDERER)
      .filter((file) => /instanceof Error \? error\.message|String\(error\)/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(REPO, file));
    expect(offenders).toEqual([]);
  });
});
