/**
 * The workbench's own state: the project a person opened, the tabs they have visited, and
 * the composition of the tab on screen.
 *
 * It is a second store rather than a slice of the shell's, because a project is a thing a
 * person opens in one place and the shell's selection is a thing six stations share. The
 * two join at exactly one point: the terminal binds what it runs to `iterationId`, and it
 * reads that from the shell, not from here.
 */
import { create } from 'zustand';
import type { ComposedConfig } from '../../../shared/config';
import type { ProjectFile, ProjectTree, SymbolReferenceReport, SymbolRenameReport } from '../../../shared/project';
import { refusalSentence } from '../../../shared/refusal';

export interface WorkbenchTab {
  readonly path: string;
  readonly name: string;
  /** What the editor holds now. */
  readonly text: string;
  /** What the file held when it was read or saved. */
  readonly saved: string;
  readonly dirty: boolean;
}

/** Where a bindings row asked the editor to put the cursor. */
export interface Reveal {
  readonly file: string;
  readonly line: number | null;
  /** Bumped on every ask, so asking for the same line twice still moves the cursor. */
  readonly at: number;
}

export interface WorkbenchState {
  readonly root: string | null;
  readonly tree: ProjectTree | null;
  readonly treeRefusal: string | null;
  readonly tabs: readonly WorkbenchTab[];
  readonly active: string | null;
  /** The overrides line, as the launcher would pass it: `--batch_size 32 dataset.repo=x`. */
  readonly overrides: string;
  readonly composed: ComposedConfig | null;
  readonly composeRefusal: string | null;
  readonly reveal: Reveal | null;
  openProject(root: string): Promise<void>;
  closeProject(): void;
  openFile(file: string): Promise<void>;
  setActive(file: string): void;
  closeTab(file: string): void;
  edit(file: string, text: string): void;
  save(file?: string): Promise<void>;
  setOverrides(overrides: string): void;
  compose(): Promise<void>;
  revealAt(file: string, line: number | null): void;
  /** Renames a symbol through the main process, then reloads every tab it wrote. */
  renameSymbol(symbol: string, to: string, definition: string | null): Promise<SymbolRenameReport>;
  /**
   * Every place a symbol appears, read before it is renamed: a rename is only safe to agree to
   * when the person can see what it will touch.
   */
  symbolReferences(symbol: string, definition: string | null): Promise<SymbolReferenceReport>;
  /** Reads a file again after something outside the editor wrote it. */
  reload(file: string): Promise<void>;
}

const CONFIG = /\.(ya?ml|json)$/;

/** True when the file is a config the resolver can compose. */
export function isConfig(path: string): boolean {
  return CONFIG.test(path);
}

/** The files a tree shows with the folders a person has collapsed taken out. */
export function visibleFiles(files: readonly ProjectFile[], collapsed: ReadonlySet<string>): ProjectFile[] {
  return files.filter((file) => {
    for (const folder of collapsed) {
      if (file.path.startsWith(folder + '/') && file.depth > 0) return false;
    }
    return true;
  });
}

/** The root of a path, for a heading that names a folder rather than a checkout. */
export function folderName(root: string): string {
  const parts = root.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? root;
}

function flatArguments(line: string): string[] {
  return line
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

function bridge(): Window['kepler'] | undefined {
  return typeof window === 'undefined' ? undefined : window.kepler;
}

export const useWorkbench = create<WorkbenchState>()((set, get) => ({
  root: null,
  tree: null,
  treeRefusal: null,
  tabs: [],
  active: null,
  overrides: '',
  composed: null,
  composeRefusal: null,
  reveal: null,

  openProject: async (root) => {
    const kepler = bridge();
    set({ root, tree: null, treeRefusal: null, tabs: [], active: null, composed: null, composeRefusal: null, reveal: null });
    if (kepler?.projectTree === undefined) {
      set({ treeRefusal: 'this build exposes no project reader, so the workbench has nothing to walk' });
      return;
    }
    try {
      const tree = await kepler.projectTree(root);
      if (get().root !== root) return;
      set({ tree });
    } catch (error) {
      if (get().root !== root) return;
      set({ treeRefusal: refusalSentence(error) });
    }
  },

  closeProject: () => {
    set({ root: null, tree: null, treeRefusal: null, tabs: [], active: null, composed: null, composeRefusal: null, reveal: null });
  },

  openFile: async (file) => {
    const existing = get().tabs.find((tab) => tab.path === file);
    if (existing !== undefined) {
      get().setActive(file);
      return;
    }
    const kepler = bridge();
    const root = get().root;
    if (root === null) return;
    if (kepler?.readProjectFile === undefined) {
      set({ treeRefusal: 'this build exposes no file reader, so a tab cannot be opened' });
      return;
    }
    try {
      const text = await kepler.readProjectFile({ root, file });
      const name = file.split(/[\\/]/).at(-1) ?? file;
      const tab: WorkbenchTab = { path: text.path, name, text: text.text, saved: text.text, dirty: false };
      const tabs = [...get().tabs.filter((candidate) => candidate.path !== text.path), tab];
      set({ tabs, active: text.path });
      if (isConfig(text.path)) void get().compose();
      else set({ composed: null, composeRefusal: null });
    } catch (error) {
      set({ treeRefusal: refusalSentence(error) });
    }
  },

  setActive: (file) => {
    // A source file is not a config: the panel goes back to saying so rather than printing
    // the composition of the tab the person was reading a moment ago.
    if (!isConfig(file)) {
      set({ active: file, composed: null, composeRefusal: null });
      return;
    }
    set({ active: file });
    void get().compose();
  },

  closeTab: (file) => {
    const wasActive = get().active === file;
    const tabs = get().tabs.filter((tab) => tab.path !== file);
    const active = wasActive ? (tabs.at(-1)?.path ?? null) : get().active;
    set(wasActive ? { tabs, active, composed: null, composeRefusal: null } : { tabs, active });
    if (wasActive && active !== null && isConfig(active)) void get().compose();
  },

  edit: (file, text) => {
    set({
      tabs: get().tabs.map((tab) =>
        tab.path === file ? { ...tab, text, dirty: text !== tab.saved } : tab,
      ),
    });
  },

  save: async (file) => {
    const target = file ?? get().active;
    const root = get().root;
    if (target === null || root === null) return;
    const tab = get().tabs.find((candidate) => candidate.path === target);
    const kepler = bridge();
    if (tab === undefined || kepler?.writeProjectFile === undefined) return;
    try {
      const written = await kepler.writeProjectFile({ root, file: target, text: tab.text });
      set({
        tabs: get().tabs.map((candidate) =>
          candidate.path === target
            ? { ...candidate, text: written.text, saved: written.text, dirty: false }
            : candidate,
        ),
      });
      if (isConfig(target)) void get().compose();
    } catch (error) {
      set({ composeRefusal: refusalSentence(error) });
    }
  },

  setOverrides: (overrides) => set({ overrides }),

  compose: async () => {
    const active = get().active;
    const root = get().root;
    if (active === null || root === null || !isConfig(active)) return;
    const tab = get().tabs.find((candidate) => candidate.path === active);
    const kepler = bridge();
    if (kepler?.composeConfig === undefined) {
      set({ composeRefusal: 'this build exposes no config resolver, so the panel has nothing to compose' });
      return;
    }
    const overrides = get().overrides;
    const request = {
      file: active,
      cli: flatArguments(overrides),
      roots: [root],
      ...(tab === undefined || !tab.dirty ? {} : { text: tab.text }),
    };
    try {
      const composed = await kepler.composeConfig(request);
      if (get().active !== active || get().overrides !== overrides) return;
      set({ composed, composeRefusal: null });
    } catch (error) {
      if (get().active !== active) return;
      set({ composed: null, composeRefusal: refusalSentence(error) });
    }
  },

  revealAt: (file, line) => {
    set({ reveal: { file, line, at: (get().reveal?.at ?? 0) + 1 } });
  },

  renameSymbol: async (symbol, to, definition) => {
    const root = get().root;
    const kepler = bridge();
    if (root === null || kepler?.renameSymbol === undefined) {
      throw new Error('this build exposes no symbol rename');
    }
    const report = await kepler.renameSymbol({ root, symbol, to, definition });
    for (const written of report.files) {
      await get().reload(written.file);
    }
    return report;
  },

  symbolReferences: async (symbol, definition) => {
    const root = get().root;
    const kepler = bridge();
    if (root === null || kepler?.symbolReferences === undefined) {
      throw new Error('this build exposes no symbol reference read');
    }
    return kepler.symbolReferences({ root, symbol, definition });
  },

  reload: async (file) => {
    const root = get().root;
    const kepler = bridge();
    if (root === null || kepler?.readProjectFile === undefined) return;
    if (!get().tabs.some((tab) => tab.path === file)) return;
    try {
      const text = await kepler.readProjectFile({ root, file });
      set({
        tabs: get().tabs.map((tab) =>
          tab.path === file ? { ...tab, text: text.text, saved: text.text, dirty: false } : tab,
        ),
      });
      if (get().active === file) void get().compose();
    } catch {
      // A file a rename wrote is already on disk; a read that fails leaves the buffer alone.
    }
  },
}));
