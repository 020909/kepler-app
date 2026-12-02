/**
 * The attribution channel, mounted like every other group.
 *
 * One channel, one handler, and it calls the same function the agent's tool calls — a surface and a
 * model must not be able to get two answers to the same question about one run. The registrar lives
 * here rather than under `src/main/ipc/` because the attribution is a module with its own readers,
 * the way the expectation and the code session have theirs.
 */
import type { IpcMain } from 'electron';
import { ATTRIBUTE_FAILURE, attributeFailure, type AttributeFailureRequest, type AttributeFailureResult } from './tool.ts';

export function registerAttributionIpc(ipcMain: IpcMain): void {
  ipcMain.handle(ATTRIBUTE_FAILURE, async (_event, request: AttributeFailureRequest): Promise<AttributeFailureResult> => {
    const failed = String(request?.failed ?? '').trim();
    const baseline = String(request?.baseline ?? '').trim();
    if (failed === '' || baseline === '') {
      throw new Error('attributing a failure needs the failed run\'s step log and a passing baseline\'s step log, and at least one of them is missing');
    }
    return attributeFailure({
      failed,
      baseline,
      ...(request?.ablations === undefined || request.ablations.trim() === '' ? {} : { ablations: request.ablations }),
      ...(request?.minimumTrials === undefined ? {} : { minimumTrials: request.minimumTrials }),
    });
  });
}
