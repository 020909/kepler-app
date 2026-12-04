/**
 * K30: every IPC channel answers only Kepler's own renderer page.
 */
import { describe, expect, it, vi } from 'vitest';
import { guardedIpc, isTrustedRenderer } from '../src/main/ipc/trusted.ts';

describe('the trusted sender', () => {
  it('trusts the bundled page and the dev server, and nothing else', () => {
    expect(isTrustedRenderer('file:///Applications/Kepler.app/Contents/Resources/app.asar/out/renderer/index.html', undefined)).toBe(true);
    expect(isTrustedRenderer('file:///x/out/renderer/index.html#/code', undefined)).toBe(true);
    expect(isTrustedRenderer('http://localhost:5173/#/', 'http://localhost:5173')).toBe(true);
    expect(isTrustedRenderer('https://example.com/', 'http://localhost:5173')).toBe(false);
    expect(isTrustedRenderer('file:///Users/me/Downloads/evil.html', undefined)).toBe(false);
    expect(isTrustedRenderer('', undefined)).toBe(false);
  });

  it('refuses an invoke from a foreign frame and answers one from Kepler', async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipc = { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, fn), on: vi.fn() };
    const guarded = guardedIpc(ipc as never, (url) => url === 'kepler');
    guarded.handle('kepler:x', () => 'ok');
    const handler = handlers.get('kepler:x')!;
    expect(handler({ senderFrame: { url: 'kepler' } })).toBe('ok');
    expect(() => handler({ senderFrame: { url: 'https://example.com' } })).toThrow(/refused/);
    expect(() => handler({ senderFrame: null })).toThrow(/refused/);
  });
});
