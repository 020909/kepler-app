/**
 * The gallery's route flag: a hash, and nothing else.
 *
 * The gallery is a dev-only surface. It is not in `STATIONS`, so the rail has no entry for it and a
 * person cannot reach it by clicking, and it mounts only when the document was loaded with
 * `#gallery=` in its hash — a route the capture harness names explicitly and a person would have to
 * be told about. That is the whole gate: there is no setting to turn on and no hidden keystroke,
 * because a hidden keystroke is a feature nobody can find and a setting is a feature that ships.
 *
 *   #gallery=dark            the kit in the dark theme
 *   #gallery=light           the kit in the light theme
 *   #gallery=dark&anchor=table   the same page, scrolled so a section is at the top of the frame
 *
 * `anchor` exists because the kit is taller than a window: one frame cannot hold 20 primitives and
 * every state of each, so a capture names the half it is a picture of and the probe says where the
 * scroll landed. A frame that claimed to be the whole gallery would be a frame that lies.
 */

export const GALLERY_PARAM = 'gallery';

export type GalleryTheme = 'dark' | 'light';

export interface GalleryRoute {
  readonly theme: GalleryTheme;
  /** The section to put at the top of the frame, or null for the top of the page. */
  readonly anchor: string | null;
}

/** The route a hash names, or null when this is an ordinary boot. */
export function galleryRoute(hash: string): GalleryRoute | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const flag = params.get(GALLERY_PARAM);
  if (flag === null) return null;
  const theme: GalleryTheme = flag === 'light' ? 'light' : 'dark';
  const anchor = params.get('anchor');
  return { theme, anchor: anchor === null || anchor === '' ? null : anchor };
}

/** The hash a captured frame is named with, so a scene and a route cannot drift apart. */
export function galleryHash(theme: GalleryTheme, anchor?: string): string {
  return anchor === undefined ? `#${GALLERY_PARAM}=${theme}` : `#${GALLERY_PARAM}=${theme}&anchor=${anchor}`;
}
