import type { IpcMain } from 'electron';
import type { RigAnswer, RigCapture, RigFrameRef, RigReset, RigState } from '../rig/agent.ts';
import type { RigSession } from '../rig/session.ts';

export const RIG_RECORD = 'kepler:rig:record';

export const RIG_CONNECT = 'kepler:rig:connect';

export const RIG_STATUS = 'kepler:rig:status';

export const RIG_STATE = 'kepler:rig:state';

export const RIG_ACT = 'kepler:rig:act';

export const RIG_RESET = 'kepler:rig:reset';

export const RIG_CAPTURE = 'kepler:rig:capture';

export const RIG_FRAME = 'kepler:rig:frame';

export const RIG_WATCH = 'kepler:rig:watch';
export const RIG_CLOSE = 'kepler:rig:close';

export function registerRigIpc(ipcMain: IpcMain, session: RigSession): void {
  ipcMain.handle(RIG_CONNECT, () => session.connect());
  ipcMain.handle(RIG_STATUS, () => ({
    connected: session.connected,
    capabilities: session.capabilitiesNow,
  }));
  ipcMain.handle(RIG_STATE, (): Promise<RigAnswer<RigState>> => session.state());
  ipcMain.handle(RIG_ACT, (_event, joints: unknown): Promise<RigAnswer<{ readonly joints: readonly number[] }>> =>
    session.act(Array.isArray(joints) ? joints.map(Number) : []),
  );
  ipcMain.handle(RIG_RESET, (_event, pose: unknown): Promise<RigAnswer<RigReset>> =>
    session.reset(Array.isArray(pose) ? pose.map(Number) : undefined),
  );
  ipcMain.handle(RIG_CAPTURE, (_event, request: { dir?: unknown; frames?: unknown }): Promise<RigAnswer<RigCapture>> =>
    session.capture(String(request?.dir ?? ''), Number(request?.frames ?? 10)),
  );
  ipcMain.handle(RIG_FRAME, (_event, dir: unknown): Promise<RigAnswer<RigFrameRef>> => session.frame(String(dir)));
  // The folder the live frames land in. A read: nothing is written until the rig writes a frame.
  ipcMain.handle(RIG_WATCH, () => session.framesDirectory());
  ipcMain.handle(RIG_CLOSE, async () => {
    await session.disconnect();
    return { ok: true as const, value: null };
  });
}
