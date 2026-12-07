import { Activity, AlertTriangle, ArrowLeft, ArrowRight, Bot, Bug, Compass, CornerDownLeft, Database, FileCode2, FolderOpen, Keyboard, LayoutGrid, MessageSquare, PanelLeft, Plug, Plus, Settings, Sparkles, UserRound, Wand2, type LucideIcon } from 'lucide-react';
import { StationGlyph } from './Glyphs';
import type { StationId } from '@renderer/design/shell';
import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { PALETTE_KIND_LABELS, PALETTE_KINDS, searchPalette, type PaletteItem } from '@renderer/design/palette';
import './command-palette.css';

/**
 * One field, six kinds of answer, and a keyboard that works without a mouse.
 *
 * The palette is a dialog with a listbox in it: the field is the only focus stop, the arrow keys
 * move the active option, Enter chooses and Escape closes. Focus returns to whatever was focused
 * when it opened, because a palette that leaves the person at the top of the document is a
 * keyboard trap with a nice coat on.
 *
 * The listener is installed once and dispatches through refs. Two keys that land inside one render
 * — `Enter` to open and `Escape` to step back — used to reach the listener the previous render had
 * registered, which is how this surface once closed on a stale row. The ref carries what the key
 * means right now.
 */
/** Anything that wants the palette open (the Commands field in the top bar) sends this. */
export const OPEN_PALETTE_EVENT = 'kepler:open-palette';

export function CommandPalette(props: {
  readonly open: boolean;
  readonly items: readonly PaletteItem[];
  readonly onChoose: (item: PaletteItem) => void;
  readonly onClose: () => void;
}): JSX.Element | null {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const results = useMemo(() => searchPalette(props.items, query), [props.items, query]);

  const live = useRef({ results, cursor, onChoose: props.onChoose, onClose: props.onClose });
  live.current = { results, cursor, onChoose: props.onChoose, onClose: props.onClose };

  const returnTo = useRef<HTMLElement | null>(null);
  const field = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!props.open) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setCursor(0);
    const focus = window.setTimeout(() => field.current?.focus(), 0);
    const onKey = (event: KeyboardEvent): void => {
      const current = live.current;
      if (event.key === 'Escape') {
        event.preventDefault();
        current.onClose();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const count = current.results.length;
        if (count === 0) return;
        setCursor((value) => (value + step + count) % count);
        return;
      }
      if (event.key === 'Enter') {
        const chosen = current.results[current.cursor];
        if (chosen === undefined) return;
        event.preventDefault();
        current.onChoose(chosen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focus);
      window.removeEventListener('keydown', onKey);
      returnTo.current?.focus?.();
    };
  }, [props.open]);

  if (!props.open) return null;

  const groups = PALETTE_KINDS.map((kind) => ({ kind, rows: results.filter((item) => item.kind === kind) })).filter((group) => group.rows.length > 0);
  let offset = 0;

  return (
    <div className="palette-scrim" data-command-palette onClick={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={field}
          className="palette-field"
          data-palette-field
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={results[cursor] === undefined ? undefined : `palette-row-${cursor}`}
          aria-autocomplete="list"
          placeholder="Search files, runs, datasets, embodiments, signals and actions"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setCursor(0); }}
        />
        {/* The empty sentence is a status beside the list, not a row in it: a listbox may hold
            options and groups, and a paragraph inside one is a list that claims to be a list. */}
        {results.length === 0 ? (
          <p className="palette-empty" data-palette-empty role="status">
            {query.trim() === ''
              ? 'Nothing is indexed yet. Open a folder and its runs, files and datasets appear here.'
              : `Nothing in this project matches “${query.trim()}”.`}
          </p>
        ) : null}
        <div className="palette-results" id="palette-results" role="listbox" aria-label="Results">
          {results.length === 0 ? null : (
            groups.map((group) => {
              const start = offset;
              offset += group.rows.length;
              return (
                <div className="palette-group" key={group.kind} role="group" aria-label={PALETTE_KIND_LABELS[group.kind]}>
                  <p className="palette-group-label" aria-hidden="true">{PALETTE_KIND_LABELS[group.kind]}</p>
                  {group.rows.map((item, index) => {
                    const row = start + index;
                    return (
                      <div
                        key={`${item.kind}:${item.id}`}
                        id={`palette-row-${row}`}
                        role="option"
                        aria-selected={row === cursor}
                        className="palette-row"
                        data-palette-kind={item.kind}
                        data-palette-id={item.id}
                        onMouseEnter={() => setCursor(row)}
                        onClick={() => props.onChoose(item)}
                      >
                        <span className="palette-icon" aria-hidden="true">
                          <PaletteIcon item={item} />
                        </span>
                        <span className="palette-label">{item.label}</span>
                        {item.detail === undefined ? null : <span className="palette-detail">{item.detail}</span>}
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
        <p className="palette-foot" data-palette-foot>
          {results.length === 0 ? 'No result' : `${results.length} of ${props.items.length}`} · ↑↓ to move · ⏎ to open · Esc to close
        </p>
      </div>
    </div>
  );
}

/** A glyph per row, as Cursor's quick open draws one: by kind, and for actions by what they open. */
function PaletteIcon({ item }: { readonly item: PaletteItem }): JSX.Element {
  const size = 15;
  const stroke = 1.6;
  if (item.kind === 'action') {
    const id = item.id;
    if (id.startsWith('go:')) return <StationGlyph station={id.slice(3) as StationId} />;
    if (id.startsWith('task:')) return <MessageSquare size={size} strokeWidth={stroke} />;
    if (id.startsWith('skill:')) return <Sparkles size={size} strokeWidth={stroke} />;
    if (id.startsWith('mcp:')) return <Plug size={size} strokeWidth={stroke} />;
    if (id.startsWith('preset:')) return <LayoutGrid size={size} strokeWidth={stroke} />;
    const byId: Record<string, LucideIcon> = {
      'new-task': Plus,
      'open-folder': FolderOpen,
      settings: Settings,
      wizard: Wand2,
      report: Bug,
      shortcuts: Keyboard,
      sidebar: PanelLeft,
      agent: MessageSquare,
      back: ArrowLeft,
      forward: ArrowRight,
      tour: Compass,
      'sign-in': UserRound,
    };
    const Glyph = byId[id] ?? CornerDownLeft;
    return <Glyph size={size} strokeWidth={stroke} />;
  }
  const byKind: Record<string, LucideIcon> = { file: FileCode2, run: Activity, dataset: Database, embodiment: Bot, signal: AlertTriangle };
  const Glyph = byKind[item.kind] ?? CornerDownLeft;
  return <Glyph size={size} strokeWidth={stroke} />;
}
