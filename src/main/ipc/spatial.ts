import type { IpcMain } from 'electron';
import type { ReachabilityReading, ReachabilityRequest } from '../../shared/reachability.ts';
import { checkScene } from '../spatial/index.ts';

/**
 * The reachability refusal: what the arm can and cannot do in a scene, before anything is trained.
 *
 * One verb, additive, and it answers with a sentence rather than a boolean — the product's whole
 * point here is that `"pick up the red cup"` comes back as
 * `impossible · the gripper opens 0.05 m and the red cup is 0.08 m across` in the first second,
 * with the numbers that say which way to fix it. The arm it judges against is this build's own
 * chain (see `src/main/spatial/index.ts`), so a task the check passes is one the viewport and the
 * sim can pose.
 */
export const SPATIAL_REACHABILITY = 'kepler:spatial:reachability';

export function registerSpatialIpc(ipcMain: IpcMain): void {
  ipcMain.handle(SPATIAL_REACHABILITY, (_event, request: ReachabilityRequest): ReachabilityReading => {
    if (request === null || typeof request !== 'object' || request.scene === undefined || request.ask === undefined) {
      throw new Error('a reachability check needs a scene and a task to check it against');
    }
    return checkScene(request);
  });
}
