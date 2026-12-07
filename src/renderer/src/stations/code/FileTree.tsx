import { useMemo, useState, type JSX } from 'react';
import { ChevronRight } from 'lucide-react';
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
        <span className="wb-tree-title">Explorer</span>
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
              data-ext={isFolder ? undefined : extensionTone(file.name)}
              style={{ paddingLeft: `${8 + file.depth * 16}px`, backgroundSize: `${file.depth * 16}px 100%` }}
              onClick={() => (isFolder ? toggle(file.path) : void openFile(file.path))}
            >
              <span className="wb-entry-mark" aria-hidden="true">
                {isFolder ? (
                  <ChevronRight size={12} strokeWidth={2} className="wb-entry-chevron" data-open={isCollapsed ? 'no' : 'yes'} />
                ) : (
                  <span className="wb-entry-spacer" />
                )}
              </span>
              <span className="wb-entry-glyph" aria-hidden="true">
                {isFolder ? (
                  <svg width="15" height="13" viewBox="0 0 16 14" fill="currentColor">
                    <path d="M1.5 1C.67 1 0 1.67 0 2.5v9c0 .83.67 1.5 1.5 1.5h13c.83 0 1.5-.67 1.5-1.5v-7c0-.83-.67-1.5-1.5-1.5H8L6.5 1h-5Z" />
                  </svg>
                ) : (
                  <svg width="12" height="14" viewBox="0 0 14 16" fill="currentColor">
                    <path d="M1.5 0C.67 0 0 .67 0 1.5v13c0 .83.67 1.5 1.5 1.5h11c.83 0 1.5-.67 1.5-1.5v-10L9.5 0h-8Z" opacity="0.85" />
                    <path d="M9 0v4.5h5" opacity="0.5" />
                  </svg>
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

/** A file's colour family by extension, after 21st.dev's File Tree: code, config, model, text. */
function extensionTone(name: string): string {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  if (['py', 'ts', 'tsx', 'js', 'jsx', 'cpp', 'c', 'h', 'rs', 'sh'].includes(ext)) return 'code';
  if (['yaml', 'yml', 'json', 'toml', 'ini', 'cfg'].includes(ext)) return 'config';
  if (['urdf', 'xml', 'mjcf', 'sdf', 'launch', 'stl', 'obj', 'dae'].includes(ext)) return 'model';
  return 'text';
}
