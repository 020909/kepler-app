import { useEffect, useState, type JSX } from 'react';
import { ChevronRight, FolderCode, PanelLeft, PanelRight, X } from 'lucide-react';
import { useWorkbench } from '@renderer/state/workbench';
import { chooseFolder } from '@renderer/state/open-folder';
import { FileTree } from './FileTree';
import { EditorPane } from './EditorPane';
import { BindingsPanel } from './BindingsPanel';
import { VocabularyPanel } from './VocabularyPanel';
import { WorkspacePanel } from './WorkspacePanel';
import { BuiltinModelsPanel } from './BuiltinModelsPanel';
import { TerminalDrawer } from '@renderer/components/TerminalDrawer';
import { EmptyState } from '@renderer/components/EmptyState';

/**
 * The workbench: a tree, tabs, an editor and the composed config's provenance.
 *
 * The composition is debounced on the buffer and on the overrides line, because a panel
 * that recomposed on every keystroke would be reading the parser rather than the person.
 * A quarter of a second is one pause in typing, and the last composition wins: a slower
 * answer that arrives after a newer one is dropped rather than painted.
 */
function useComposeOnChange(): void {
  const active = useWorkbench((state) => state.active);
  const text = useWorkbench((state) =>
    state.tabs.find((candidate) => candidate.path === state.active)?.text ?? '',
  );
  const overrides = useWorkbench((state) => state.overrides);

  useEffect(() => {
    if (active === null) return undefined;
    const timer = setTimeout(() => {
      void useWorkbench.getState().compose();
    }, 250);
    return () => clearTimeout(timer);
  }, [active, text, overrides]);
}

/** The strip of open files: a click switches, a cross closes, a dot means unsaved. */
function TabStrip(): JSX.Element {
  const tabs = useWorkbench((state) => state.tabs);
  const active = useWorkbench((state) => state.active);
  const setActive = useWorkbench((state) => state.setActive);
  const closeTab = useWorkbench((state) => state.closeTab);

  return (
    <div className="wb-tabs" role="tablist" aria-label="Open files" data-tabs={tabs.length}>
      {tabs.length === 0 ? <p className="wb-tabs-empty">No file open</p> : null}
      {tabs.map((tab) => (
        <div key={tab.path} className="wb-tab" aria-current={tab.path === active} data-tab={tab.path}>
          <button
            type="button"
            role="tab"
            aria-selected={tab.path === active}
            className="wb-tab-name"
            title={tab.path}
            data-dirty={tab.dirty}
            onClick={() => setActive(tab.path)}
          >
            {tab.dirty ? <span className="wb-tab-dirty" aria-label="unsaved" /> : null}
            {tab.name}
          </button>
          <button
            type="button"
            className="wb-tab-close"
            aria-label={`Close ${tab.name}`}
            data-close-tab={tab.path}
            onClick={() => closeTab(tab.path)}
          >
            <X size={12} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Workbench(): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const tree = useWorkbench((state) => state.tree);
  const active = useWorkbench((state) => state.active);
  const composed = useWorkbench((state) => state.composed);
  const refusal = useWorkbench((state) => state.composeRefusal);
  const openProject = useWorkbench((state) => state.openProject);
  useComposeOnChange();
  const [explorerState, setExplorerState] = usePersisted<'open' | 'closed'>('kepler.code.explorer', 'open', ['open', 'closed']);
  const [inspectorState, setInspectorState] = usePersisted<'open' | 'closed'>('kepler.code.inspector', 'open', ['open', 'closed']);
  const [inspectorTab, setInspectorTab] = usePersisted<InspectorTab>('kepler.code.inspectorTab', 'bindings', INSPECTOR_TABS.map((tab) => tab.id));
  const explorerOpen = explorerState === 'open';
  const inspectorOpen = inspectorState === 'open';
  const setExplorerOpen = (open: boolean): void => setExplorerState(open ? 'open' : 'closed');
  const setInspectorOpen = (open: boolean): void => setInspectorState(open ? 'open' : 'closed');
  /** A capture waits on this attribute rather than on a container that mounted early. */
  const ready = tree !== null && active !== null && (composed !== null || refusal !== null);

  if (root === null) {
    const choose = (): void => {
      void chooseFolder().then((folder) => {
        if (folder !== null) void openProject(folder);
      });
    };
    return (
      <div className="workbench workbench-empty" data-workbench="empty">
        {/* The station's first state is the shared empty state, not a block of its own prose. */}
        <EmptyState icon={FolderCode}
          title="Open a project"
          line="Browse your policy code and see every config value in one place."
          actionLabel="Open a folder"
          onAction={choose}
        />
      </div>
    );
  }

  return (
    <div className="wb-frame">
      <div
        className="workbench"
        data-workbench="open"
        data-project={root}
        data-workbench-ready={ready ? 'workbench' : undefined}
        data-explorer={explorerOpen ? 'open' : 'closed'}
        data-inspector={inspectorOpen ? 'open' : 'closed'}
      >
        {explorerOpen ? <FileTree /> : null}
        <div className="wb-main">
          <div className="wb-toolbar">
            <button
              type="button"
              className="wb-icon"
              aria-label={explorerOpen ? 'Hide the explorer' : 'Show the explorer'}
              aria-pressed={explorerOpen}
              data-wb-toggle="explorer"
              onClick={() => setExplorerOpen(!explorerOpen)}
            >
              <PanelLeft size={15} strokeWidth={1.6} aria-hidden="true" />
            </button>
            <TabStrip />
            <button
              type="button"
              className="wb-icon"
              aria-label={inspectorOpen ? 'Hide the inspector' : 'Show the inspector'}
              aria-pressed={inspectorOpen}
              data-wb-toggle="inspector"
              onClick={() => setInspectorOpen(!inspectorOpen)}
            >
              <PanelRight size={15} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
          <Breadcrumb root={root} path={active} />
          <EditorPane />
        </div>
        {/* The inspector, as Cursor's secondary side bar: one panel at a time, chosen from its strip. */}
        {inspectorOpen ? (
          <aside className="wb-side" aria-label="Inspector" data-wb-inspector={inspectorTab}>
            <div className="wb-side-tabs" role="tablist" aria-label="Inspector panels">
              {INSPECTOR_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === tab.id}
                  className="wb-side-tab"
                  data-wb-inspector-tab={tab.id}
                  onClick={() => setInspectorTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="wb-side-body" role="tabpanel">
              {inspectorTab === 'bindings' ? <BindingsPanel /> : null}
              {inspectorTab === 'workspace' ? <WorkspacePanel /> : null}
              {inspectorTab === 'models' ? <BuiltinModelsPanel /> : null}
              {inspectorTab === 'words' ? <VocabularyPanel /> : null}
            </div>
          </aside>
        ) : null}
      </div>
      <TerminalDrawer />
    </div>
  );
}

const INSPECTOR_TABS = [
  { id: 'bindings', label: 'Bindings' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'models', label: 'Models' },
  { id: 'words', label: 'Words' },
] as const;
type InspectorTab = (typeof INSPECTOR_TABS)[number]['id'];

/** A panel's open or closed state, kept across windows. */
function usePersisted<T extends string>(key: string, fallback: T, allowed: readonly T[]): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = window.localStorage.getItem(key) as T | null;
      return stored !== null && allowed.includes(stored) ? stored : fallback;
    } catch {
      return fallback;
    }
  });
  const set = (next: T): void => {
    setValue(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // A refused store keeps the choice for this window only.
    }
  };
  return [value, set];
}

/** Where the open file sits in the project, as Cursor draws it under the tabs. */
function Breadcrumb({ root, path }: { readonly root: string; readonly path: string | null }): JSX.Element {
  const relative = path !== null && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  const parts = relative === null ? [] : relative.split('/').filter(Boolean);
  return (
    <nav className="wb-crumbs" aria-label="File path" data-wb-crumbs={parts.length}>
      <span className="wb-crumb wb-crumb-root">{root.split('/').filter(Boolean).pop() ?? root}</span>
      {parts.map((part, index) => (
        <span key={`${index}-${part}`} className="wb-crumb" aria-current={index === parts.length - 1 ? 'page' : undefined}>
          <ChevronRight size={12} strokeWidth={1.75} aria-hidden="true" />
          {part}
        </span>
      ))}
    </nav>
  );
}
