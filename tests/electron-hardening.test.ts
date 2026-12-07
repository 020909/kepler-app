// @vitest-environment node
/** Pre-packaging Electron review (7 Dec 2026): the window asks the machine for nothing but the clipboard. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { denyUnneededPermissions, guardNewWebContents, permissionAllowed } from '../src/main/hardening.ts';

describe('electron hardening', () => {
  it('allows clipboard writes and refuses camera, microphone, location and notifications', () => {
    expect(permissionAllowed('clipboard-sanitized-write')).toBe(true);
    for (const p of ['media', 'geolocation', 'notifications', 'midi', 'hid', 'usb', 'serial', 'openExternal', 'clipboard-read']) expect(permissionAllowed(p)).toBe(false);
  });

  it('wires both session handlers to the same allow-list', () => {
    let request: ((c: unknown, p: string, cb: (ok: boolean) => void) => void) | null = null;
    let check: ((c: unknown, p: string) => boolean) | null = null;
    denyUnneededPermissions({ setPermissionRequestHandler: (h: never) => (request = h), setPermissionCheckHandler: (h: never) => (check = h) } as never);
    const answers: boolean[] = [];
    request!(null, 'media', (ok) => answers.push(ok));
    request!(null, 'clipboard-sanitized-write', (ok) => answers.push(ok));
    expect(answers).toEqual([false, true]);
    expect(check!(null, 'geolocation')).toBe(false);
  });

  it('never attaches a webview and denies windows from contents that are not windows', () => {
    const appHandlers: Record<string, (...a: unknown[]) => void> = {};
    guardNewWebContents({ on: (name: string, h: never) => (appHandlers[name] = h) } as never);
    const contentHandlers: Record<string, (e: { preventDefault: () => void }) => void> = {};
    let opener: (() => { action: string }) | null = null;
    appHandlers['web-contents-created']!({}, { on: (n: string, h: never) => (contentHandlers[n] = h), getType: () => 'webview', setWindowOpenHandler: (h: never) => (opener = h) });
    let prevented = false;
    contentHandlers['will-attach-webview']!({ preventDefault: () => (prevented = true) });
    expect(prevented).toBe(true);
    expect(opener!()).toEqual({ action: 'deny' });
  });

  it('runs the renderer sandboxed with isolation on and node off', () => {
    const main = readFileSync('src/main/index.ts', 'utf8');
    expect(main).toMatch(/sandbox: true,\s*\n\s*contextIsolation: true,\s*\n\s*nodeIntegration: false/);
    expect(main).toContain('guardNewWebContents(app)');
    expect(main).toContain('denyUnneededPermissions(session.defaultSession)');
  });
});
