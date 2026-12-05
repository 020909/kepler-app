import { memo, useCallback, useEffect, useMemo, useRef, useState, type JSX, type RefObject } from 'react';
import type { EpisodeSelection } from '@renderer/state/episodes';
import { formatCount, secondsOf, shortDigest, type EpisodeOrder, type EpisodeRow } from './source';
import { scrollExtent, scrollTopFor, visibleRange, type Viewport } from './virtual';

export interface EpisodeTableProps {
  readonly rows: readonly EpisodeRow[];
  readonly fps: number;
  readonly order: EpisodeOrder;
  readonly selection: EpisodeSelection | null;
  readonly onSelect: (position: number) => void;
  readonly onOrder: (order: EpisodeOrder) => void;
  /**
   * Passed by the capture harness and by tests, where there is no layout to
   * measure. In the application the table measures its own window.
   */
  readonly viewport?: Viewport | undefined;
}

const FALLBACK_ROW_HEIGHT = 24;

function pixelsOf(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * The window a list renders is a function of its scroll position and its
 * measured height, so the table measures once and moves the window on scroll.
 * Nothing but the visible rows and their overscan is ever in the DOM.
 */
function useMeasuredViewport(
  scrollRef: RefObject<HTMLDivElement | null>,
  injected: Viewport | undefined,
): Viewport | null {
  const [measured, setMeasured] = useState<Viewport | null>(injected ?? null);

  const measure = useCallback(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const rowHeight = pixelsOf(
      getComputedStyle(element).getPropertyValue('--row-height'),
      FALLBACK_ROW_HEIGHT,
    );
    const height = element.clientHeight;
    setMeasured((previous) =>
      previous && previous.rowHeight === rowHeight && previous.height === height
        ? previous
        : { height, rowHeight },
    );
  }, [scrollRef]);

  useEffect(() => {
    if (injected) {
      setMeasured(injected);
      return;
    }
    measure();
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver !== 'function') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [injected, measure, scrollRef]);

  return measured;
}


/** Beta: the optional columns, each drawn only when at least one row has a value for it. */
export type OptionalColumn = 'success' | 'cameras' | 'initialState' | 'revision' | 'judgement';
const COLUMN_WIDTH: Readonly<Record<OptionalColumn, string>> = { success: '72px', cameras: '64px', initialState: '132px', revision: '64px', judgement: '148px' };
const OPTIONAL: readonly OptionalColumn[] = ['success', 'cameras', 'initialState', 'revision', 'judgement'];

export function visibleColumns(rows: readonly EpisodeRow[]): ReadonlySet<OptionalColumn> {
  return new Set(OPTIONAL.filter((column) => rows.some((row) => row[column] !== null)));
}

function gridFor(columns: ReadonlySet<OptionalColumn>): string {
  return ['56px', 'minmax(160px, 2fr)', '88px', ...OPTIONAL.filter((column) => columns.has(column)).map((column) => COLUMN_WIDTH[column])].join(' ');
}

interface RowProps {
  readonly row: EpisodeRow;
  readonly position: number;
  readonly top: number;
  readonly height: number;
  readonly fps: number;
  readonly selected: boolean;
  readonly onSelect: (position: number) => void;
  readonly columns: ReadonlySet<OptionalColumn>;
  readonly grid: string;
}

function rowSeconds(frames: number, fps: number): string {
  return `${secondsOf(frames, fps).toFixed(1)}s`;
}

const EpisodeTableRow = memo(function EpisodeTableRow({
  row,
  position,
  top,
  height,
  fps,
  selected,
  onSelect,
  columns,
  grid,
}: RowProps): JSX.Element {
  const digest = shortDigest(row.initialState);
  const revision = shortDigest(row.revision, 7);

  return (
    <div
      id={`episode-row-${row.index}`}
      role="option"
      aria-selected={selected}
      className="episode-row"
      data-episode={row.index}
      data-selected={selected ? 'true' : 'false'}
      style={{ top, height, gridTemplateColumns: grid }}
      onClick={() => onSelect(position)}
    >
      <span className="episode-cell episode-index">{row.index}</span>
      <span className="episode-cell episode-task" title={row.task ?? undefined}>
        {row.task === null ? <span className="unmeasured">unknown</span> : row.task}
      </span>
      <span className="episode-cell episode-number">
        {row.length}
        <span className="episode-unit">{` ${rowSeconds(row.length, fps)}`}</span>
      </span>
      {columns.has('success') ? <span className="episode-cell">
        {row.success === null ? (
          <span className="unmeasured">unknown</span>
        ) : row.success ? (
          <span className="flag-pass">pass</span>
        ) : (
          <span className="flag-fail">fail</span>
        )}
      </span> : null}
      {columns.has('cameras') ? <span className="episode-cell episode-number" title={row.cameras === null ? 'This recording keeps its cameras in its own topics or arrays; select the episode to see them beside the plot' : undefined}>{row.cameras ?? '—'}</span> : null}
      {columns.has('initialState') ? <span className="episode-cell episode-digest mono">
        {digest === null ? <span className="unmeasured">unknown</span> : `b3:${digest}`}
      </span> : null}
      {columns.has('revision') ? <span className="episode-cell episode-digest mono">
        {revision === null ? <span className="unmeasured">unknown</span> : revision}
      </span> : null}
      {/* What the ledger says about this take. The row's own click opens it in the wall, so a
          judgement is never a label with nowhere to go. */}
      {columns.has('judgement') ? <span className="episode-cell episode-ledger mono" data-episode-ledger={row.judgement ?? 'unjudged'}>
        {row.judgement === null ? <span className="episode-unjudged">unjudged</span> : row.judgement}
      </span> : null}
    </div>
  );
});

export function EpisodeTable({
  rows,
  fps,
  order,
  selection,
  onSelect,
  onOrder,
  viewport,
}: EpisodeTableProps): JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null);
  const measured = useMeasuredViewport(scrollRef, viewport);
  const [scrollTop, setScrollTop] = useState(0);

  const range = measured ? visibleRange(scrollTop, measured, rows.length) : { start: 0, end: 0 };
  const extent = measured ? scrollExtent(rows.length, measured) : 0;

  const onScroll = useCallback(() => {
    const element = scrollRef.current;
    if (element) {
      setScrollTop(element.scrollTop);
    }
  }, []);

  /** `J` and `K` move the selection; the list moves only as far as it must. */
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !measured || selection === null) {
      return;
    }
    const want = scrollTopFor(selection.position, element.scrollTop, measured, rows.length);
    if (want !== element.scrollTop) {
      element.scrollTop = want;
      setScrollTop(want);
    }
  }, [measured, rows.length, selection]);

  const columns = useMemo(() => visibleColumns(rows), [rows]);
  const grid = useMemo(() => gridFor(columns), [columns]);
  const first = range.start + 1;
  const last = range.end;

  return (
    <div className="episode-table">
      <div className="episode-thead" style={{ gridTemplateColumns: grid }}>
        <button
          type="button"
          className="episode-th episode-th-sort"
          aria-pressed={order === 'index'}
          data-order="index"
          onClick={() => onOrder('index')}
        >
          #{order === 'index' ? ' \u25be' : ''}
        </button>
        <span className="episode-th">Task</span>
        <button
          type="button"
          className="episode-th episode-th-sort"
          aria-pressed={order === 'length'}
          data-order="length"
          onClick={() => onOrder('length')}
        >
          {`Length${order === 'length' ? ' \u25be' : ''}`}
        </button>
        {columns.has('success') ? <button
          type="button"
          className="episode-th episode-th-sort"
          aria-pressed={order === 'evidence'}
          data-order="evidence"
          onClick={() => onOrder('evidence')}
        >
          {`Success${order === 'evidence' ? ' \u25be' : ''}`}
        </button> : null}
        {columns.has('cameras') ? <span className="episode-th">Cameras</span> : null}
        {columns.has('initialState') ? <span className="episode-th">Initial state</span> : null}
        {columns.has('revision') ? <span className="episode-th">Revision</span> : null}
        {columns.has('judgement') ? <span className="episode-th">Ledger</span> : null}
      </div>

      <div
        className="episode-scroll"
        ref={scrollRef}
        role="listbox"
        aria-label="Episodes"
        aria-activedescendant={
          selection === null ? undefined : `episode-row-${selection.episodeIndex}`
        }
        tabIndex={0}
        onScroll={onScroll}
      >
        <div className="episode-canvas" style={{ height: extent }}>
          {measured
            ? rows.slice(range.start, range.end).map((row, offset) => {
                const position = range.start + offset;
                return (
                  <EpisodeTableRow
                    key={row.index}
                    row={row}
                    position={position}
                    top={position * measured.rowHeight}
                    height={measured.rowHeight}
                    fps={fps}
                    selected={selection?.episodeIndex === row.index}
                    onSelect={onSelect}
                    columns={columns}
                    grid={grid}
                  />
                );
              })
            : null}
        </div>
      </div>

      <p className="episode-count">
        {last === 0
          ? `${formatCount(rows.length)} episodes, none rendered yet`
          : `rows ${formatCount(first)} to ${formatCount(last)} of ${formatCount(rows.length)} in the window`}
      </p>
    </div>
  );
}
