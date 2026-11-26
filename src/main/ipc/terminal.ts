import type { IpcMain } from 'electron';
import type { TerminalHost } from '../terminal/index.ts';
import type { TerminalOpenRequest, TerminalSize } from '../../shared/terminal.ts';

export const TERMINAL_OPEN = 'kepler:terminal:open';

export const TERMINAL_WRITE = 'kepler:terminal:write';

export const TERMINAL_COMMAND = 'kepler:terminal:command';

export const TERMINAL_RESIZE = 'kepler:terminal:resize';

export const TERMINAL_CLOSE = 'kepler:terminal:close';

export const TERMINAL_SESSIONS = 'kepler:terminal:sessions';

export const TERMINAL_OUTPUT = 'kepler:terminal:output';

export function registerTerminalIpc(ipcMain: IpcMain, host: TerminalHost): void {
  ipcMain.handle(TERMINAL_OPEN, (_event, request: TerminalOpenRequest) => host.open(request));
  ipcMain.handle(TERMINAL_WRITE, (_event, id: unknown, data: unknown) => host.write(String(id), String(data)));
  ipcMain.handle(TERMINAL_COMMAND, (_event, id: unknown, line: unknown) => host.command(String(id), String(line)));
  ipcMain.handle(TERMINAL_RESIZE, (_event, id: unknown, size: TerminalSize) =>
    host.resize(String(id), size.cols, size.rows),
  );
  ipcMain.handle(TERMINAL_CLOSE, (_event, id: unknown) => host.close(String(id)));
  ipcMain.handle(TERMINAL_SESSIONS, (_event, limit: unknown) => host.list(typeof limit === 'number' ? limit : 50));
}
