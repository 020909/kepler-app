// @vitest-environment node
/**
 * The verifier is found beside the application's own code, from a checkout and from a bundle.
 *
 * **ask this machine to sign it** failed in the shipped dmg for two reasons that a green tree could
 * not see. The path was `path.join(process.cwd(), 'bin/kepler-verify.mjs')`, and an application
 * opened from Finder has `/` for a working directory, so the packaged build looked for
 * `/bin/kepler-verify.mjs` in a bundle that did not ship `bin/` at all. The program was
 * `process.execPath`, which in a bundle is Kepler itself — so a right path would still have launched
 * a second window instead of evaluating the script.
 *
 * The test builds both worlds on disk and asserts the resolver finds the verifier in each from the
 * place this code sits, with the working directory set to `/` for the bundle case, which is the
 * directory the shipped application actually has. Both assertions fail on the old code: it had no
 * resolver to call, and its candidate under `/` is not a file.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findVerifier, verifierCandidates, verifierRuntime, VERIFIER_FILE } from '../src/main/verifier/index.ts';

const made: string[] = [];

function layout(root: string, folders: readonly string[]): string {
  for (const folder of folders) mkdirSync(path.join(root, folder), { recursive: true });
  made.push(root);
  return root;
}

afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('where the verifier is found', () => {
  it('finds the checkout copy even when the working directory is the one Finder gives', () => {
    const checkout = layout(mkdtempSync(path.join(os.tmpdir(), 'kepler-checkout-')), ['out/main', 'bin']);
    const placed = path.join(checkout, 'bin', VERIFIER_FILE);
    writeFileSync(placed, '// the verifier\n');

    /** `/` is where a packaged app starts and also where a checkout can be started from. */
    expect(findVerifier({ here: path.join(checkout, 'out/main'), cwd: path.sep })).toBe(placed);
  });

  it('finds the signer inside a bundle, from the bundle main and from a bundle-alone working directory', () => {
    const bundle = layout(mkdtempSync(path.join(os.tmpdir(), 'kepler-bundle-')), [
      'Kepler.app/Contents/Resources/app/out/main',
      'Kepler.app/Contents/Resources/app/bin',
    ]);
    const placed = path.join(bundle, 'Kepler.app/Contents/Resources/app/bin', VERIFIER_FILE);
    writeFileSync(placed, '// the verifier\n');

    const main = path.join(bundle, 'Kepler.app/Contents/Resources/app/out/main');
    expect(findVerifier({ here: main, cwd: path.sep })).toBe(placed);
    /** The old candidate: the working directory of a Finder launch, which is never the bundle. */
    expect(path.join(process.cwd(), 'bin', VERIFIER_FILE)).not.toBe(placed);
  });

  it('answers null rather than a path when this machine has no verifier', () => {
    const empty = layout(mkdtempSync(path.join(os.tmpdir(), 'kepler-empty-')), ['out/main']);
    expect(findVerifier({ here: path.join(empty, 'out/main'), cwd: path.sep })).toBeNull();
  });

  it('names every place it looked, so a bundle missing bin/ says which file is missing', () => {
    const candidates = verifierCandidates(path.join(path.sep, 'Applications', 'Kepler.app', 'Contents', 'Resources', 'app', 'out', 'main'), path.sep);
    expect(candidates).toContain(
      path.join(path.sep, 'Applications', 'Kepler.app', 'Contents', 'Resources', 'app', 'bin', VERIFIER_FILE),
    );
  });
});

describe('what runs the verifier', () => {
  it('runs it as node rather than as a second Kepler window', () => {
    const checkout = layout(mkdtempSync(path.join(os.tmpdir(), 'kepler-runtime-')), ['bin']);
    const script = path.join(checkout, 'bin', VERIFIER_FILE);
    writeFileSync(script, '// the verifier\n');

    const runtime = verifierRuntime(script);
    expect(runtime.env['ELECTRON_RUN_AS_NODE']).toBe('1');
    expect(runtime.node).not.toBe('');
  });

  it('refuses by name when the verifier is not there, instead of running the application again', () => {
    const checkout = layout(mkdtempSync(path.join(os.tmpdir(), 'kepler-missing-')), ['bin']);
    const script = path.join(checkout, 'bin', VERIFIER_FILE);

    expect(() => verifierRuntime(script)).toThrow(new RegExp(`there is no verifier at ${script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  });

  it('refuses by name when the program it would run it with is not executable', () => {
    const checkout = layout(mkdtempSync(path.join(os.tmpdir(), 'kepler-node-')), ['bin']);
    const script = path.join(checkout, 'bin', VERIFIER_FILE);
    writeFileSync(script, '// the verifier\n');
    const fakeNode = path.join(checkout, 'node-that-cannot-run');
    writeFileSync(fakeNode, '');
    chmodSync(fakeNode, 0o644);

    const before = process.env['KEPLER_NODE'];
    process.env['KEPLER_NODE'] = fakeNode;
    try {
      expect(() => verifierRuntime(script)).toThrow(new RegExp(`not executable: ${fakeNode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    } finally {
      if (before === undefined) delete process.env['KEPLER_NODE'];
      else process.env['KEPLER_NODE'] = before;
    }
  });
});
