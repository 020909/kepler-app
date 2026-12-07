/**
 * Pre-packaging Electron review (7 Dec 2026): what a page may ask the machine for.
 *
 * Electron grants every permission a page requests unless the session says otherwise: camera,
 * microphone, location, notifications, MIDI, USB. Kepler's window needs one of them, writing to the
 * clipboard (Copy buttons), so that is the whole allow-list and everything else is refused.
 *
 * The second half covers web contents Kepler did not create on purpose: a `<webview>` is never
 * attached, and any other contents may not open windows (a link goes to the browser through the
 * main window's own handler instead).
 */
import type { App, Session, WebContents } from 'electron';

const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write']);

export function permissionAllowed(permission: string): boolean {
  return ALLOWED_PERMISSIONS.has(permission);
}

export function denyUnneededPermissions(session: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>): void {
  session.setPermissionRequestHandler((_contents, permission, callback) => callback(permissionAllowed(permission)));
  session.setPermissionCheckHandler((_contents, permission) => permissionAllowed(permission));
}

export function guardNewWebContents(app: Pick<App, 'on'>): void {
  app.on('web-contents-created', (_event, contents: WebContents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
    if (contents.getType() !== 'window') contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}
