/**
 * The `kepler-media://` URL for a file on disk, and the scheme it belongs to.
 *
 * Chromium treats `file://` as an opaque origin, so a video played from one taints any canvas it
 * is drawn into and the thumbnail cannot be read back. A real scheme is the difference between a
 * frame on screen and a frame in hand, and this is the one string both processes have to agree on.
 */
export const MEDIA_SCHEME = 'kepler-media';

/** Absolute paths only: a relative one has no meaning outside the page that held it. */
export function mediaUrl(file: string): string {
  const absolute = file.startsWith('/') ? file : `/${file}`;
  return `${MEDIA_SCHEME}://local${absolute.split('/').map(encodeURIComponent).join('/')}`;
}
