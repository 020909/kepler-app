import { useEffect, type JSX } from 'react';
import { FolderCode } from 'lucide-react';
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
            ×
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
      >
        <FileTree />
        <div className="wb-main">
          <TabStrip />
          <EditorPane />
        </div>
        {/* The right column, as Cursor's: what the open file binds, then the project around it. */}
        <aside className="wb-side" aria-label="Project">
          <BindingsPanel />
          <WorkspacePanel />
          <BuiltinModelsPanel />
          <VocabularyPanel />
        </aside>
      </div>
      <TerminalDrawer />
    </div>
  );
}