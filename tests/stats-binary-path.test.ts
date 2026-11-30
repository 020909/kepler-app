// @vitest-environment node
/**
 * The statistics binary is found beside the application's own code.
 *
 * A packaged Kepler keeps it at `Contents/Resources/app/out/sidecar/kepler-stats`, beside `out/main`
 * — which is `../sidecar` from the main bundle — and the working directory of an application opened
 * from Finder is `/`. When the resolver only knew the checkout and the working directory, every run
 * in the shipped dmg died at the evaluation with *"Kepler cannot find the statistics sidecar. Run
 * `pnpm stats:build`"*: a developer command, shown to somebody who has no repository.
 *
 * The test puts a file where the bundle would put it and asserts the resolver prefers it over the
 * checkout's own copy, which is what makes the order real rather than incidental.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { statsBinary } from '../src/main/stats/index.ts';

const BESIDE = path.join(process.cwd(), 'src', 'main', 'sidecar');

afterEach(() => {
  rmSync(BESIDE, { recursive: true, force: true });
});

describe('where the statistics sidecar is found', () => {
  it('prefers the copy beside the application code over the checkout', () => {
    expect(process.env['KEPLER_STATS_BIN'] ?? '').toBe('');
    mkdirSync(BESIDE, { recursive: true });
    const placed = path.join(BESIDE, process.platform === 'win32' ? 'kepler-stats.exe' : 'kepler-stats');
    writeFileSync(placed, '');

    expect(statsBinary()).toBe(placed);
    /** The checkout's own build is there and must not win: the bundle's path is checked first. */
    expect(statsBinary()).not.toBe(path.join(process.cwd(), 'sidecar', 'target', 'release', path.basename(placed)));
  });
});
