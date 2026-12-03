/**
 * T3 Code reads the native title bar height so a tooltip never opens under the window controls.
 * Kepler's window draws its own top bar inside the page, so there is no native strip to avoid.
 */
export function useNativeTitlebarHeight(): number {
  return 0;
}
