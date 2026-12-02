/**
 * The verifier a stranger runs, and the program that can evaluate it.
 *
 * `bin/kepler-verify.mjs` is not a developer convenience: it is the program that answers whether the
 * claim a run just signed is the claim the bundle carries, and the loop's **ask this machine to sign
 * it** button calls it. Two things about it were wrong in the bundle and only one of them was a path.
 *
 * The path came from `process.cwd()`, which is `/` for an application opened from Finder, so the
 * packaged app looked for `/bin/kepler-verify.mjs`. The program came from `process.execPath`, which
 * in a bundle is Kepler itself — so even with the path right, the child would have launched a second
 * window rather than evaluating the script and the button would have opened the application.
 *
 * Both are resolved here, in one place, from where this code sits rather than from where the process
 * was started: `../../bin` from `out/main` is `<checkout>/bin` in a checkout and
 * `<bundle>/Contents/Resources/app/bin` in a dmg, which is the same candidate for both worlds and
 * needs no `app.isPackaged` in either caller. Packaging puts `bin/` beside `out/` and `sim/` because
 * the verifier imports `hash-wasm` from the runtime modules the bundle carries, and node resolves a
 * bare import by walking up the folders above the script.
 *
 * The signing key is not part of this and does not move: a signature still needs a person at the
 * machine, and `KEPLER_PRESENCE=absent` can only ever refuse one — from a packaged build too, where
 * it is honoured for a hidden launch because a hidden window is one nobody can answer a dialog on.
 * This module answers *where the signer is*, never *who may run it*.
 */
import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The verifier's file name, which is the same in a checkout and in a bundle. */
export const VERIFIER_FILE = 'kepler-verify.mjs';

/** Where to look for the verifier, most specific first. */
export function verifierCandidates(here: string, cwd: string): string[] {
  return [
    process.env['KEPLER_VERIFIER'],
    path.join(here, '../../bin', VERIFIER_FILE),
    path.join(here, '../bin', VERIFIER_FILE),
    path.join(cwd, 'bin', VERIFIER_FILE),
  ].filter((candidate): candidate is string => typeof candidate === 'string' && candidate !== '');
}

/**
 * The verifier, or null when this machine has none.
 *
 * Null is an answer and the callers already have a sentence for it; a path that exists but cannot be
 * run is a different answer and throws, naming the file, because a bundle that ships the script and
 * not the runtime would otherwise report a verifier and then fail to check anything.
 */
export function findVerifier(options: { readonly here?: string; readonly cwd?: string } = {}): string | null {
  const here = options.here ?? (typeof __dirname === 'string' ? __dirname : '');
  const cwd = options.cwd ?? process.cwd();
  const found = verifierCandidates(here, cwd).find((candidate) => isFile(candidate));
  return found ?? null;
}

function isFile(target: string): boolean {
  const found = statSync(target, { throwIfNoEntry: false });
  return found !== undefined && found.isFile();
}

/**
 * The program that evaluates the verifier, refused by name when it is not there.
 *
 * There is no `node` on disk inside a dmg, so the application's own binary is the only runtime that
 * can run a script — started with `ELECTRON_RUN_AS_NODE=1`, which is what makes it node instead of
 * Kepler. Without that variable the child boots a second window, which is the defect this replaces:
 * a person who pressed **ask this machine to sign it** watched the app open again and nothing sign.
 * A real `node` ignores the variable, so a checkout takes the same path.
 */
export function verifierRuntime(script: string): { readonly node: string; readonly env: NodeJS.ProcessEnv } {
  if (!isFile(script)) {
    throw new Error(`there is no verifier at ${script}: a packaged Kepler ships bin/ beside out/, so this is a packaging defect rather than a missing dependency`);
  }
  const node = process.env['KEPLER_NODE'] ?? process.execPath;
  try {
    accessSync(node, constants.X_OK);
  } catch {
    throw new Error(
      `the program that would run the verifier is not executable: ${node}. Kepler runs it with this application's own binary as node, so a bundle that cannot execute it is a packaging defect rather than a missing dependency`,
    );
  }
  return { node, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
}

/**
 * What the verifier said about one bundle: its verdict line, or the sentence explaining why this
 * machine could not run it at all. A caller never has to tell a refusal to run from a refusal of the
 * bundle, because each arrives in its own field.
 */
export async function verifierOpinion(script: string, directory: string): Promise<{ readonly verdict: string | null; readonly refused: string | null }> {
  let runtime: { readonly node: string; readonly env: NodeJS.ProcessEnv };
  try {
    runtime = verifierRuntime(script);
  } catch (error) {
    return { verdict: null, refused: error instanceof Error ? error.message : String(error) };
  }
  const answer = await run(runtime.node, [script, directory], { env: runtime.env }).catch(
    (error: { stdout?: string; stderr?: string; message?: string }) => ({ stdout: error.stdout ?? '', stderr: error.stderr ?? '' }),
  );
  const verdict =
    String(answer.stdout)
      .trim()
      .split('\n')
      .find((line) => line.trimStart().startsWith('verdict'))
      ?.trim() ?? null;
  return { verdict, refused: null };
}
