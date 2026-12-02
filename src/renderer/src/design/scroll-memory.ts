/**
 * Where a person had scrolled to, per panel and per station.
 *
 * A file list that jumps to the top when you come back from the editor is a list you scroll twice.
 * The offset is small, boring state: it is stored per project, per station and per panel, and it is
 * restored before the first paint of the panel's content rather than after it.
 *
 * The key shape is the contract. `kepler:scroll:<project>:<station>:<panel>` means two stations
 * showing the same file list keep two offsets, which is what a person expects: opening a file in
 * Code should not move the list they were reading in Project.
 */

export interface ScrollPlace {
  readonly project: string;
  readonly station: string;
  readonly panel: string;
}

export function scrollKey(place: ScrollPlace): string {
  return `kepler:scroll:${place.project}:${place.station}:${place.panel}`;
}

export function readOffset(storage: Pick<Storage, 'getItem'>, place: ScrollPlace): number {
  try {
    const raw = storage.getItem(scrollKey(place));
    if (raw === null) return 0;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
  } catch {
    return 0;
  }
}

export function writeOffset(storage: Pick<Storage, 'setItem'>, place: ScrollPlace, offset: number): void {
  try {
    storage.setItem(scrollKey(place), String(Math.max(0, Math.round(offset))));
  } catch {
    // A full or disabled store costs a scroll position, which is not worth a sentence.
  }
}

/**
 * The offset to restore, clamped to what the panel can actually scroll. Restoring 4,000 pixels into
 * a list that now has 200 rows would leave the panel blank at the bottom, so the restore is the
 * smaller of the stored offset and the panel's own maximum.
 */
export function restoreOffset(stored: number, scrollHeight: number, clientHeight: number): number {
  const max = Math.max(0, scrollHeight - clientHeight);
  return Math.min(Math.max(0, stored), max);
}
