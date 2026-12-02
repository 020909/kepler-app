import type { IpcMain } from 'electron';
import { applyOverlayFix, previewOverlayFix, undoOverlayFix } from '../overlay/index.ts';
import type { OverlayApplyResult, OverlayDiff, OverlayFix, OverlaySnapshot } from '../../shared/overlay.ts';

export const OVERLAY_APPLY_FIX = 'kepler:overlay:apply-fix';
export const OVERLAY_PREVIEW_FIX = 'kepler:overlay:preview-fix';
export const OVERLAY_UNDO_FIX = 'kepler:overlay:undo-fix';

/**
 * The physical overlay's three calls: preview a fix, write it, and take it back.
 *
 * The bridge has invoked these channels since the overlay panel was written, and the handlers that
 * answer them were the half that never landed, so every preview threw in front of the person who
 * pressed the key. The work itself lives in `../overlay/index.ts`; this module only carries the
 * request across the boundary and refuses a request with no project folder instead of guessing one.
 */
export function registerOverlayIpc(ipcMain: IpcMain): void {
  ipcMain.handle(OVERLAY_PREVIEW_FIX, async (_event, request: { readonly root?: unknown; readonly fix?: unknown } | undefined): Promise<OverlayDiff> => {
    const { root, fix } = folderAndFix(request);
    return previewOverlayFix(root, fix);
  });

  ipcMain.handle(OVERLAY_APPLY_FIX, async (_event, request: { readonly root?: unknown; readonly fix?: unknown } | undefined): Promise<OverlayApplyResult> => {
    const { root, fix } = folderAndFix(request);
    return applyOverlayFix(root, fix);
  });

  ipcMain.handle(OVERLAY_UNDO_FIX, async (_event, request: { readonly root?: unknown; readonly snapshot?: unknown } | undefined): Promise<void> => {
    const root = request?.root;
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('Kepler needs a project folder to take an overlay fix back');
    }
    const snapshot = request?.snapshot;
    await undoOverlayFix(root, snapshot === undefined ? null : (snapshot as OverlaySnapshot));
  });
}

function folderAndFix(request: { readonly root?: unknown; readonly fix?: unknown } | undefined): { root: string; fix: OverlayFix } {
  const root = request?.root;
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('Kepler needs a project folder to overlay a fix on');
  }
  const fix = request?.fix;
  if (fix === null || typeof fix !== 'object') {
    throw new Error('Kepler needs a fix to overlay');
  }
  return { root, fix: fix as OverlayFix };
}
