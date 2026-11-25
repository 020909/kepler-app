import type { FossilIndexView } from '../../../shared/fossil';
import { refusalSentence } from '../../../shared/refusal';

/**
 * What the brief is reading, and how far it has got.
 *
 * A lab's history is a folder of directories, so the unit here is a root and one
 * index read from it. The reader lives in the main process; this slice holds the
 * answer and the four states the brief has to be honest in.
 */
export type FossilState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly root: string; readonly label: string }
  | { readonly status: 'ready'; readonly root: string; readonly index: FossilIndexView }
  | { readonly status: 'error'; readonly root: string; readonly label: string; readonly reason: string };

export interface FossilSlice {
  readonly fossils: FossilState;
  openFossils(root: string): Promise<void>;
  closeFossils(): void;
}

/** The last segment of a path, which is what an engineer calls the folder. */
export function labelOf(root: string): string {
  const trimmed = root.replace(/\/+$/, '');
  const at = trimmed.lastIndexOf('/');
  return at === -1 ? trimmed : trimmed.slice(at + 1);
}

export function createFossilSlice(set: (partial: Partial<FossilSlice>) => void): FossilSlice {
  return {
    fossils: { status: 'idle' },
    openFossils: async (root: string) => {
      const bridge = typeof window === 'undefined' ? undefined : window.kepler;
      const label = labelOf(root);
      if (!bridge || typeof bridge.fossilIndex !== 'function') {
        set({
          fossils: { status: 'error', root, label, reason: 'this build has no reader to read it with' },
        });
        return;
      }
      set({ fossils: { status: 'loading', root, label } });
      try {
        const index = await bridge.fossilIndex(root);
        set({ fossils: { status: 'ready', root, index } });
      } catch (error) {
        set({
          fossils: {
            status: 'error',
            root,
            label,
            reason: refusalSentence(error),
          },
        });
      }
    },
    closeFossils: () => set({ fossils: { status: 'idle' } }),
  };
}

/** The root named on the command line the capture harness uses, if any. */
export function fossilRootFromHash(hash: string): string | null {
  const spec = new URLSearchParams(hash.replace(/^#/, '')).get('fossils');
  return spec && spec.length > 0 ? spec : null;
}
