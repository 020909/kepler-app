import type { IpcMain } from 'electron';
import { WorkspaceCache } from '../discovery/cache.ts';
import { probeStatus } from '../discovery/live-probe.ts';
import { scanWorkspace } from '../discovery/scan.ts';
import { runExecutableLoad } from '../discovery/executable-load.ts';
import type {
  WorkspaceLoadRequestView,
  WorkspaceLoadView,
  WorkspaceScanView,
} from '../../shared/discovery.ts';
import type { LiveProbeStatusView } from '../../shared/live-probe.ts';

export const WORKSPACE_SCAN = 'kepler:workspace:scan';
export const WORKSPACE_LOAD = 'kepler:workspace:load';
export const WORKSPACE_PROBE = 'kepler:workspace:probe-status';

function badRequest(sentence: string): WorkspaceLoadView {
  return { ok: false, sentence, code: 'BAD_REQUEST', provenance: null };
}

/**
 * The workspace panel's two calls.
 *
 * Scan is static and bounded. Load is the approved executable path; the panel's button is the
 * approval, and the request carries who pressed it and when. The handler does not create an
 * approval on the caller's behalf: an empty name reaches `runExecutableLoad` and is refused there.
 */
export function registerWorkspaceIpc(ipcMain: IpcMain, cacheDirectory?: string): void {
  const cache = cacheDirectory === undefined ? null : new WorkspaceCache(cacheDirectory);
  ipcMain.handle(WORKSPACE_SCAN, async (_event, request: { readonly root?: unknown } | undefined): Promise<WorkspaceScanView> => {
    const root = request?.root;
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('Kepler needs a project folder to scan');
    }
    if (cache !== null) {
      const cached = await cache.read(root);
      if (cached.state === 'hit') return { report: cached.report, embodiments: [] };
    }
    const next = await scanWorkspace(root);
    if (cache !== null) await cache.write(root, next.report).catch(() => undefined);
    return next;
  });

  ipcMain.handle(WORKSPACE_PROBE, async (_event, request: { readonly root?: unknown } | undefined): Promise<LiveProbeStatusView> => {
    const root = request?.root;
    if (typeof root !== 'string' || root.trim() === '') {
      return { state: 'none', sentence: 'no project folder was named', checkedAt: null };
    }
    if (cacheDirectory === undefined) return { state: 'none', sentence: 'this build has no probe cache', checkedAt: null };
    return probeStatus(root, cacheDirectory);
  });

  ipcMain.handle(WORKSPACE_LOAD, async (_event, request: WorkspaceLoadRequestView | undefined): Promise<WorkspaceLoadView> => {
    if (request === undefined || typeof request.root !== 'string' || request.root.trim() === '') {
      return badRequest('no project folder was named, so nothing was loaded');
    }
    if (typeof request.path !== 'string' || request.path.trim() === '') {
      return badRequest('no file was named, so nothing was loaded');
    }
    if (request.format !== 'mjcf' && request.format !== 'xacro') {
      return badRequest(`${String(request.format)} is not a format this worker loads`);
    }
    const result = await runExecutableLoad({
      root: request.root,
      path: request.path,
      format: request.format,
      approval: {
        approvedBy: request.approvedBy,
        approvedAt: request.approvedAt,
        reason: request.reason,
      },
    });
    return result.ok
      ? {
          ok: true,
          sentence: `${result.path} loaded with ${result.format}`,
          code: null,
          provenance: result.provenance,
        }
      : { ok: false, sentence: result.error.message, code: result.error.code, provenance: null };
  });
}
