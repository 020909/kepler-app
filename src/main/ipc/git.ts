/**
 * The git channels: nine calls and one event, and no channel that can rewrite history.
 *
 * Every call answers with the engine's own `GitResult`, so a refusal crosses the bridge as a value
 * and the pane never sees Electron's "Error invoking remote method" wrapper. The clone is the one
 * long call, so it is split the way a long call has to be: `start` returns an id at once, the phases
 * arrive on one event, and `cancel` takes the id back.
 */
import type { IpcMain } from 'electron';
import type { GitBranches, GitDiff, GitResult, GitStatus } from '../../shared/git.ts';
import type { GitCloneEvent } from '../../shared/git.ts';
import { branchesOf, checkoutBranch, commitStaged, stagePaths, statusOf, unstagePaths, type CheckoutRequest, type CommitRequest, type GitCommitView, type StageRequest } from '../git/index.ts';
import { diffOf, type DiffRequest } from '../git/diff.ts';
import { startClone, type CloneHandle, type CloneRequest } from '../git/clone.ts';

export const GIT_STATUS = 'kepler:git:status';
export const GIT_STAGE = 'kepler:git:stage';
export const GIT_UNSTAGE = 'kepler:git:unstage';
export const GIT_COMMIT = 'kepler:git:commit';
export const GIT_BRANCHES = 'kepler:git:branches';
export const GIT_CHECKOUT = 'kepler:git:checkout';
export const GIT_DIFF = 'kepler:git:diff';
export const GIT_CLONE = 'kepler:git:clone';
export const GIT_CLONE_CANCEL = 'kepler:git:clone-cancel';

/** The event a running clone reports on. Sent, never handled, so it is not a bridge channel. */
export const GIT_CLONE_PROGRESS = 'kepler:git:clone-progress';

/** The clones this process is running, so a cancel can find one by id. */
const running = new Map<string, CloneHandle>();

/** Mount the nine channels. The caller owns the window the progress event is sent to. */
export function registerGitIpc(ipcMain: IpcMain): void {
  ipcMain.handle(GIT_STATUS, (_event, request: { root?: string }): Promise<GitStatus> => statusOf(String(request?.root ?? '')));
  ipcMain.handle(GIT_STAGE, (_event, request: StageRequest): Promise<GitResult<GitStatus>> => stagePaths({ root: String(request?.root ?? ''), paths: Array.isArray(request?.paths) ? request.paths.map(String) : [] }));
  ipcMain.handle(GIT_UNSTAGE, (_event, request: StageRequest): Promise<GitResult<GitStatus>> => unstagePaths({ root: String(request?.root ?? ''), paths: Array.isArray(request?.paths) ? request.paths.map(String) : [] }));
  ipcMain.handle(GIT_COMMIT, (_event, request: CommitRequest): Promise<GitResult<GitCommitView>> => commitStaged({ root: String(request?.root ?? ''), message: String(request?.message ?? '') }));
  ipcMain.handle(GIT_BRANCHES, (_event, request: { root?: string }): Promise<GitResult<GitBranches>> => branchesOf(String(request?.root ?? '')));
  ipcMain.handle(GIT_CHECKOUT, (_event, request: CheckoutRequest): Promise<GitResult<GitStatus>> => checkoutBranch({ root: String(request?.root ?? ''), branch: String(request?.branch ?? '') }));
  ipcMain.handle(GIT_DIFF, (_event, request: DiffRequest): Promise<GitResult<GitDiff>> => diffOf({ root: String(request?.root ?? ''), staged: request?.staged === true, paths: Array.isArray(request?.paths) ? request.paths.map(String) : [] }));
  ipcMain.handle(GIT_CLONE, (event, request: CloneRequest): { readonly id: string } => {
    const handle = startClone(
      { url: String(request?.url ?? ''), folder: String(request?.folder ?? '') },
      (progress) => {
        const message: GitCloneEvent = { ...progress, state: 'running', folder: null, branch: null, refusal: null };
        if (!event.sender.isDestroyed()) event.sender.send(GIT_CLONE_PROGRESS, message);
      },
    );
    running.set(handle.id, handle);
    void handle.done.then((result) => {
      running.delete(handle.id);
      if (event.sender.isDestroyed()) return;
      const final: GitCloneEvent =
        result.ok === true
          ? { id: handle.id, phase: 'done', percent: 100, sentence: 'clone finished', state: 'done', folder: result.value.folder, branch: result.value.branch, refusal: null }
          : { id: handle.id, phase: 'failed', percent: null, sentence: result.refusal.sentence, state: 'failed', folder: null, branch: null, refusal: result.refusal };
      event.sender.send(GIT_CLONE_PROGRESS, final);
    });
    return { id: handle.id };
  });
  ipcMain.handle(GIT_CLONE_CANCEL, (_event, request: { id?: string }): { readonly cancelled: boolean } => {
    const id = String(request?.id ?? '');
    const handle = running.get(id);
    if (handle === undefined) return { cancelled: false };
    handle.cancel();
    running.delete(id);
    return { cancelled: true };
  });
}
