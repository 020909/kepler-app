/**
 * The capture harness's route into the table.
 *
 * In the application a dataset arrives over the bridge from the main process. A
 * render has no folder to point at on a machine that may not hold the dataset, so
 * the harness names the committed fixture in the URL hash
 * (`#capture=libero`) and the station loads it through the same store action the
 * reader's index reaches. The fixture chunk is fetched only when the hash asks
 * for it, so it costs nothing in an ordinary run.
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
