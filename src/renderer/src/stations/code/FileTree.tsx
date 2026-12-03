import { useMemo, useState, type JSX } from 'react';
import { ChevronDown, ChevronRight, File as FileIcon } from 'lucide-react';
import { visibleWindow } from '@renderer/design/virtual-list';
import { useWorkbench, visibleFiles, folderName } from '@renderer/state/workbench';
import { chooseFolder } from '@renderer/state/open-folder';

/**
 * The project, as a tree.
 *
 * A folder is a disclosure and a file is a tab. Nothing is opened on the person's behalf:
 * a workbench that guessed which config mattered would put them in front of a value they
 * did not ask about, and the first thing this panel has to be is a faithful picture of the
 * folder they chose.
 */
export function FileTree(): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const tree = useWorkbench((state) => state.tree);
  const refusal = useWorkbench((state) => state.treeRefusal);
  const active = useWorkbench((state) => state.active);
  const openFile = useWorkbench((state) => state.openFile);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  /**
   * A repository's file list is unbounded: a policy folder with ten thousand files is a normal
   * Monday. The list renders the window the viewport can see plus an overscan band, using the same
   * arithmetic the episode table and the strip use, so the three cannot disagree about what visible
   * means by a row.
   */
  const [scroll, setScroll] = useState({ offset: 0, height: 420 });
  const ROW = 24;

  const shown = useMemo(
    () => (tree === null ? [] : visibleFiles(tree.files, collapsed)),
    [tree, collapsed],
  );
  const window = visibleWindow({ rowHeight: ROW, overscan: 8, viewport: scroll, total: shown.length });

  const toggle = (path: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div className="wb-tree">
      <div className="wb-tree-head">
        <span className="wb-tree-title">Files</span>
        <span className="wb-tree-root" title={root ?? ''}>
          {root === null ? '' : folderName(root)}
        </span>
      </div>
      <div
        className="wb-tree-list"
        data-project-files={shown.length}
        data-project-files-drawn={window.rows}
        onScroll={(event) => setScroll({ offset: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight || 420 })}
        style={{ overflowY: 'auto' }}
      >
        {refusal === null ? null : (
          <>
            <p className="wb-refusal">{refusal}</p>
            {/* A folder that would not walk is a dead end without this: the only other way out was
                a key a person had no way to know was bound. */}
            <button
              type="button"
              className="standing-escape"
              data-tree-escape
              onClick={() => {
                void chooseFolder().then((folder) => {
                  if (folder !== null) void useWorkbench.getState().openProject(folder);
                });
              }}
            >
              Choose another folder
            </button>
          </>
        )}
        {tree === null && refusal === null ? <p className="wb-note">reading the folder…</p> : null}
        <div style={{ height: `${window.totalHeight}px`, position: 'relative' }}>
        <div style={{ transform: `translateY(${window.offsetY}px)` }}>
        {shown.slice(window.first, window.last).map((file) => {
          const isFolder = file.kind === 'dir';
          const isCollapsed = collapsed.has(file.path);
          return (
            <button
              key={file.path}
              type="button"
              className="wb-entry"
              data-project-file={file.path}
              data-kind={file.kind}
              data-depth={file.depth}
              aria-current={!isFolder && active === file.path}
              aria-expanded={isFolder ? !isCollapsed : undefined}
              title={file.path}
              style={{ paddingLeft: `${8 + file.depth * 12}px` }}
              onClick={() => (isFolder ? toggle(file.path) : void openFile(file.path))}
            >
              <span className="wb-entry-mark" aria-hidden="true">
                {isFolder ? (
                  isCollapsed ? <ChevronRight size={14} strokeWidth={1.75} /> : <ChevronDown size={14} strokeWidth={1.75} />
                ) : (
                  <FileIcon size={14} strokeWidth={1.5} />
                )}
              </span>
              <span className="wb-entry-name">{file.name}</span>
            </button>
          );
        })}
        </div>
        </div>
        {tree?.truncated === true ? (
          <p className="wb-note">the tree stopped at its own limit; the rest of the folder is not shown</p>
        ) : null}
        {tree !== null && tree.skipped.length > 0 ? (
          <p className="wb-note">not walked: {tree.skipped.join(', ')}</p>
        ) : null}
      </div>
    </div>
  );
}
