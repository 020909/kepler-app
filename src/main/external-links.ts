/**
 * Beta security review: what may leave Kepler's window.
 *
 * `shell.openExternal` hands a URL to macOS, which opens whatever app owns its scheme, `file://`
 * included (a .app bundle launches). Links reach it from the code editor (Ctrl+click in a file from a
 * repository the user opened), so only web pages and mail are passed on.
 */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/** The window stays on Kepler's own page: any other navigation is refused (and a web link opens in the browser). */
export function isOwnPage(url: string, current: string): boolean {
  try {
    const next = new URL(url);
    const here = new URL(current);
    if (next.protocol === 'file:' && here.protocol === 'file:') return next.pathname === here.pathname;
    return next.origin === here.origin;
  } catch {
    return false;
  }
}
