/**
 * Where the python that knows the protocol lives, from inside a packaged application.
 *
 * A rollout is launched, not imported: `sim/rollout.py` is a file this application runs. From a
 * source checkout it sits beside the repository root; from the dmg it sits inside the bundle, and
 * there is no checkout at all. Resolving that in one place is what keeps the packaged build from
 * being a build that cannot start a run — which it was until a stranger looked inside it.
 *
 * The refusal names the path it looked for. A missing runner is a packaging defect, and the person
 * holding the dmg needs the path to say so with.
 */
import { statSync } from 'node:fs';
import path from 'node:path';

/** The runner, the fitter and the rig, all of which travel with the bundle. */
export const SIM_SCRIPTS = ['rollout.py', 'train.py', 'rig.py'] as const;

export interface SimRoots {
  /** True when this is the packaged application rather than a checkout. */
  readonly packaged: boolean;
  /** Where the bundle's `app` folder is, or the checkout root in development. */
  readonly root: string;
}

/** The roots the running process should use, given what it knows about itself. */
export function simRoots(options: {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly cwd: string;
}): SimRoots {
  return options.packaged
    ? { packaged: true, root: path.join(options.resourcesPath, 'app') }
    : { packaged: false, root: options.cwd };
}

/** The path to one of the scripts, which is a refusal rather than a guess when it is not there. */
export function simScript(name: (typeof SIM_SCRIPTS)[number], roots: SimRoots): string {
  const file = path.join(roots.root, 'sim', name);
  const found = statSync(file, { throwIfNoEntry: false });
  if (found === undefined || !found.isFile()) {
    throw new Error(
      `the python runner is not in this ${roots.packaged ? 'bundle' : 'checkout'}: looked for ${file}. A packaged Kepler ships sim/ beside out/, so this is a packaging defect rather than a missing dependency`,
    );
  }
  return file;
}

/** Every script, or a refusal naming the first one missing. */
export function simScripts(roots: SimRoots): { readonly rollout: string; readonly train: string; readonly rig: string } {
  return { rollout: simScript('rollout.py', roots), train: simScript('train.py', roots), rig: simScript('rig.py', roots) };
}
