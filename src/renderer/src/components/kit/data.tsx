import type { JSX, ReactNode } from 'react';
import { Icon } from './icons';

/**
 * The kit's data surfaces: a table, a tree, a place in a sidebar, and the frames that hold them.
 *
 * These are the components that carry the most text, so their rules are the ones contrast and
 * density touch: every label is a ramp token that passes AA, every row is a density height rather
 * than a padding, and a number is mono because a column of digits has to line up.
 */

function stateAttr(state: string | undefined): { readonly 'data-kit-state'?: string } {
  return state === undefined ? {} : { 'data-kit-state': state };
}

export interface TableColumn {
  readonly title: string;
  readonly numeric?: boolean;
  readonly sort?: 'ascending' | 'descending';
}

export interface TableProps {
  readonly caption: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly (readonly string[])[];
  readonly selectedRow?: number;
  readonly compact?: boolean;
  readonly emptyLabel?: string;
  readonly state?: string;
  /**
   * The per-row mark: a menu, a button or nothing. It draws a trailing cell in every row and a
   * matching header cell, because a row that can act on itself needs somewhere inside the row to say
   * so — a column of buttons the caller invents in `rows` is a column the reader cannot tell apart
   * from data, and a menu that lives outside the row belongs to the table rather than to the row.
   */
  readonly rowAction?: (row: readonly string[], index: number) => ReactNode;
  /** What the trailing column is, for a screen reader: `Row actions` by default. */
  readonly rowActionLabel?: string;
}

export function Table({
  caption,
  columns,
  rows,
  selectedRow,
  compact = false,
  emptyLabel,
  state,
  rowAction,
  rowActionLabel = 'Row actions',
}: TableProps): JSX.Element {
  const trailing = rowAction === undefined ? 0 : 1;
  return (
    <table className="k-table" data-density={compact ? 'compact' : 'regular'} {...stateAttr(state)}>
      <caption className="k-table-caption">{caption}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.title}
              scope="col"
              data-numeric={column.numeric === true ? 'true' : undefined}
              {...(column.sort === undefined ? {} : { 'aria-sort': column.sort })}
            >
              {column.title}
            </th>
          ))}
          {rowAction === undefined ? null : (
            <th scope="col" className="k-table-action">
              <span className="k-visually-hidden">{rowActionLabel}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr className="k-table-empty">
            <td colSpan={columns.length + trailing}>{emptyLabel ?? 'Nothing to read yet.'}</td>
          </tr>
        ) : (
          rows.map((row, index) => (
            <tr
              key={`${String(index)}`}
              aria-selected={index === selectedRow ? true : undefined}
              /* The selected row is the one a keyboard can reach: a roving tab stop, not a tab per row. */
              tabIndex={index === selectedRow ? 0 : undefined}
            >
              {row.map((cell, cellIndex) => {
                const first = cellIndex === 0;
                return first ? (
                  <th
                    key={`${String(cellIndex)}`}
                    scope="row"
                    data-numeric={columns[cellIndex]?.numeric === true ? 'true' : undefined}
                    data-mono={columns[cellIndex]?.numeric === true ? 'number' : undefined}
                  >
                    {cell}
                  </th>
                ) : (
                  <td
                    key={`${String(cellIndex)}`}
                    data-numeric={columns[cellIndex]?.numeric === true ? 'true' : undefined}
                    data-mono={columns[cellIndex]?.numeric === true ? 'number' : undefined}
                  >
                    {cell}
                  </td>
                );
              })}
              {rowAction === undefined ? null : <td className="k-table-action">{rowAction(row, index)}</td>}
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

export interface SidebarItemProps {
  readonly label: string;
  readonly glyph?: ReactNode;
  readonly count?: string;
  readonly current?: boolean;
  readonly disabled?: boolean;
  readonly state?: string;
}

export function SidebarItem({ label, glyph, count, current = false, disabled = false, state }: SidebarItemProps): JSX.Element {
  return (
    <button
      type="button"
      className="k-side"
      aria-current={current ? true : undefined}
      disabled={disabled}
      {...stateAttr(state)}
    >
      {glyph === undefined ? null : (
        <span className="k-side-glyph" aria-hidden="true">
          {glyph}
        </span>
      )}
      <span className="k-side-label">{label}</span>
      {count === undefined ? null : (
        <span className="k-side-count" data-mono="number">
          {count}
        </span>
      )}
    </button>
  );
}

export interface TreeRowProps {
  readonly label: string;
  readonly level?: 1 | 2 | 3;
  readonly hasChildren?: boolean;
  readonly expanded?: boolean;
  readonly selected?: boolean;
  readonly meta?: string;
  /** `path` when the label is a file or a folder name, which is a string a person copies. */
  readonly mono?: 'path';
  readonly state?: string;
}

export function TreeRow({ label, level = 1, hasChildren = false, expanded = false, selected = false, meta, mono, state }: TreeRowProps): JSX.Element {
  return (
    <div
      className="k-tree-row"
      role="treeitem"
      aria-level={level}
      aria-selected={selected}
      aria-expanded={hasChildren ? expanded : undefined}
      data-level={level}
      tabIndex={selected ? 0 : -1}
      {...stateAttr(state)}
    >
      <span className="k-tree-caret" aria-hidden="true">
        {hasChildren ? <Icon name={expanded ? 'caret-down' : 'caret-right'} size={16} /> : <Icon name="file" size={16} />}
      </span>
      <span className="k-tree-label" data-mono={mono}>
        {label}
      </span>
      {meta === undefined ? null : (
        <span className="k-tree-meta" data-mono="number">
          {meta}
        </span>
      )}
    </div>
  );
}

export interface EmptyStateProps {
  readonly title: string;
  readonly line: string;
  readonly action?: ReactNode;
  readonly compact?: boolean;
  readonly state?: string;
}

export function EmptyState({ title, line, action, compact = false, state }: EmptyStateProps): JSX.Element {
  return (
    <div className="k-empty" data-compact={compact ? 'true' : undefined} {...stateAttr(state)}>
      <p className="k-empty-title">{title}</p>
      <p className="k-empty-line">{line}</p>
      {action === undefined ? null : <div className="k-empty-action">{action}</div>}
    </div>
  );
}

export interface StatusSegment {
  readonly label: string;
  readonly tone?: 'neutral' | 'pass' | 'warn' | 'fail';
  /** `number` when the segment carries a reading — a rate, a load, a count — rather than a word. */
  readonly mono?: 'number';
}

export interface StatusBarProps {
  readonly segments: readonly StatusSegment[];
  readonly busy?: boolean;
  readonly state?: string;
}

export function StatusBar({ segments, busy = false, state }: StatusBarProps): JSX.Element {
  return (
    <div className="k-status" data-busy={busy ? 'true' : undefined} {...stateAttr(state)}>
      {segments.map((segment) => (
        <span
          key={segment.label}
          className="k-status-seg"
          data-tone={segment.tone ?? 'neutral'}
          {...(segment.mono === undefined ? {} : { 'data-mono': segment.mono })}
        >
          <span className="k-status-dot" aria-hidden="true" />
          {segment.label}
        </span>
      ))}
    </div>
  );
}

export interface SplitPaneProps {
  readonly start: ReactNode;
  readonly end: ReactNode;
  readonly orientation?: 'horizontal' | 'vertical';
  readonly ratio?: number;
  readonly state?: string;
}

export function SplitPane({ start, end, orientation = 'horizontal', ratio = 50, state }: SplitPaneProps): JSX.Element {
  const style =
    orientation === 'horizontal'
      ? { gridTemplateColumns: `minmax(0, ${String(ratio)}fr) var(--border) minmax(0, ${String(100 - ratio)}fr)` }
      : { gridTemplateRows: `minmax(0, ${String(ratio)}fr) var(--border) minmax(0, ${String(100 - ratio)}fr)` };
  return (
    <div className="k-split" data-orientation={orientation} style={style} {...stateAttr(state)}>
      <div className="k-split-pane" data-pane="start">
        {start}
      </div>
      <div
        className="k-split-handle"
        role="separator"
        aria-orientation={orientation === 'horizontal' ? 'vertical' : 'horizontal'}
        aria-label="Resize the panes"
        tabIndex={0}
      />
      <div className="k-split-pane" data-pane="end">
        {end}
      </div>
    </div>
  );
}
