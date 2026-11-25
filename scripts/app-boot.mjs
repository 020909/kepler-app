import { BrowserWindow } from 'electron';
import path from 'node:path';

/**
 * Boots the application's own main process so its IPC handlers are registered,
 * then throws away the window it created. `ipcMain` handlers belong to the
 * process, not the window, so a harness window made afterwards answers on the
 * same channels. Without this every bridge call fails with "No handler
 * registered": a harness that only loads the renderer is not the application.
 *
 * Call this from inside `app.whenReady().then()` — never with a top-level
 * await, because Electron does not fire `ready` until the entry module's
 * evaluation settles, so awaiting it at top level deadlocks.
 */
export async function bootApplicationIpc() {
  process.env['KEPLER_HIDDEN'] = '1';
  await import(path.resolve('out/main/index.js'));
  for (let attempt = 0; attempt < 20 && BrowserWindow.getAllWindows().length === 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const created = BrowserWindow.getAllWindows();
  for (const window of created) {
    window.destroy();
  }
  return created.length;
}
