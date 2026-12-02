import { useKeplerStore } from './store';
import { useWorkbench } from './workbench';

/**
 * Read a folder through all three readers, and say what happened.
 *
 * A chosen folder can be a dataset, a run's outputs, the run itself or a policy repository, so the
 * same path is pointed at the workbench tree, the fossil index and the dataset. Returns whether the
 * folder read as a dataset, which is what decides where a person lands: a button that reports an
 * open and then leaves them on a surface showing nothing reads as a failed open.
 */
export async function readRoot(root: string): Promise<boolean> {
  // A folder is a tree, so the workbench always has something to show.
  void useWorkbench.getState().openProject(root);
  // The fossil index is a run history; a policy folder simply has none, which the Replay station
  // says in its own words rather than treating as a failure.
  void useKeplerStore.getState().openFossils(root);
  await useKeplerStore.getState().openDataset(root);
  return useKeplerStore.getState().dataset.status === 'ready';
}

/**
 * The one way a folder gets opened, so every surface's way in is the same act.
 *
 * This is a function rather than a handler inside the keymap because the empty states on Project,
 * Visualise, Data, Evaluate and the first launch all need it. Each of them used to call `openRoot`,
 * which is the store's *selector* for the folder that is already open — so on a fresh launch every
 * one of those buttons returned a nullable string and changed nothing at all.
 */
export async function openFolderFlow(): Promise<void> {
  const root = await chooseFolder();
  if (root === null) return;
  const read = await readRoot(root);
  useKeplerStore.getState().setStation(read ? 'visualise' : 'code');
}

/**
 * The dialog alone, for the surfaces that read a folder themselves: the workbench's own tree, and
 * the refusal a folder that would not walk leaves behind.
 */
export async function chooseFolder(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const dialog = window.kepler?.openFolder;
  if (typeof dialog !== 'function') {
    // Recorded where the rest of this build records a missing bridge, so a window without the
    // channel says so in the console rather than looking like a button nobody pressed.
    console.error('open folder: this build exposes no folder dialog');
    return null;
  }
  return dialog();
}
