import { useKeplerStore } from './store';
import type { StationId } from '@renderer/design/shell';
import { useWorkbench } from './workbench';

/** The folders this window has opened, newest first. The context bar's project picker reads it. */
const RECENT = 'kepler:recent-projects';

/**
 * Remember a folder, so the project picker has somewhere to go back to.
 *
 * Nothing wrote this key before, which is why the picker's menu was always empty. It is written
 * here rather than by the picker because opening a folder has one way in, and a recent list that
 * only remembers the folders opened from one surface is a list that lies.
 */
function rememberProject(root: string): void {
  try {
    const storage = globalThis.localStorage;
    if (storage === undefined) return;
    const raw = storage.getItem(RECENT);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : [];
    storage.setItem(RECENT, JSON.stringify([root, ...list.filter((entry) => entry !== root)].slice(0, 6)));
  } catch {
    // A refused store costs a menu row, not the open.
  }
}

/**
 * Read a folder through all three readers, and say what happened.
 *
 * A chosen folder can be a dataset, a run's outputs, the run itself or a policy repository, so the
 * same path is pointed at the workbench tree, the fossil index and the dataset. Returns whether the
 * folder read as a dataset, which is what decides where a person lands: a button that reports an
 * open and then leaves them on a surface showing nothing reads as a failed open.
 */
export async function readRoot(root: string): Promise<boolean> {
  rememberProject(root);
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
/**
 * Open a folder the window already knows, and land where its contents belong.
 *
 * The picker and the context bar's recent projects both go through here, so a folder opened from
 * the bar lands on the same station a folder opened from the button would.
 */
export async function openRootAt(root: string, options: { readonly land?: StationId } = {}): Promise<boolean> {
  const read = await readRoot(root);
  useKeplerStore.getState().setStation(options.land ?? (read ? 'visualise' : 'code'));
  return read;
}

/** `land` names the page to finish on (first launch finishes on Home); by default, where the folder's contents belong. */
export async function openFolderFlow(options: { readonly land?: StationId } = {}): Promise<void> {
  const root = await chooseFolder();
  if (root === null) return;
  await openRootAt(root, options);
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
