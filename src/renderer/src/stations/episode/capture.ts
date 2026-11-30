/**
 * The capture harness's route into the table.
 *
 * In the application a dataset arrives over the bridge from the main process. A
 * render has no folder to point at on a machine that may not hold the dataset, so
 * the harness names the committed fixture in the URL hash
 * (`#capture=libero`) and the station loads it through the same store action the
 * reader's index reaches. The fixture chunk is fetched only when the hash asks
 * for it, so it costs nothing in an ordinary run.
 *
 * `#dataset=<path>` is the other half: a real folder on this machine, opened
 * through the same bridge call the picker makes. A probe of a generated dataset
 * has to be a probe of the bytes on disk — a fixture of the same rows would prove
 * that a fixture renders, which is not the claim.
 */
import type { DatasetIndex } from '../../../../shared/lerobot';

export interface CapturedDataset {
  readonly index: DatasetIndex;
  readonly revision: string | null;
}

export async function capturedDataset(): Promise<CapturedDataset | null> {
  if (typeof window === 'undefined') {
    return null;
  }
  const name = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('capture');
  if (name !== 'libero') {
    return null;
  }
  const { liberoIndex, LIBERO_REVISION } = await import('./fixtures/libero');
  return { index: liberoIndex(), revision: LIBERO_REVISION };
}

/** A folder named in the hash, for a harness that put a real dataset on this disk. */
export function capturedRoot(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const root = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('dataset');
  return root === null || root.trim() === '' ? null : root;
}
