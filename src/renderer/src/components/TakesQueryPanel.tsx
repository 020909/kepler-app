import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  TAKE_COLUMNS,
  TAKE_LIMIT,
  addFilter,
  chipName,
  defaultTakeQuery,
  opsFor,
  removeFilter,
  runTakeQuery,
  setFilter,
  takeColumn,
  type TakeChip,
  type TakeColumnName,
  type TakeQuery,
  type TakeTable,
} from '../../../shared/takes';
import { rowsOf } from '@renderer/state/episodes';
import { useKeplerStore } from '@renderer/state/store';
import './takes.css';

type TakesBridge =
  | {
      readonly takesTable?: (request: { root: string; limit?: number }) => Promise<TakeTable>;
      readonly takeChips?: () => Promise<readonly TakeChip[]>;
      readonly saveTakeChip?: (request: { name: string; query: TakeQuery }) => Promise<TakeChip>;
      readonly removeTakeChip?: (id: string) => Promise<readonly TakeChip[]>;
    }
  | undefined;

function bridge(): TakesBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as TakesBridge;
}

function cellText(value: string | number | boolean | null): string {
  if (value === null) return '—';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3);
  return value;
}

/**
 * The take table, queried (spec 2.7).
 *
 * Columns above, the question under them, the chips a person saved below. The table is read
 * once per open folder and the query runs over the rows this process already holds, so typing a
 * filter is a render rather than a read; saving a chip is the only write.
 *
 * Two absences are printed rather than smoothed: a folder with no `observation.state` says which
 * column it cannot answer, and a read bounded by the episode limit says how many of the dataset's
 * takes it looked at. A surface that showed rows without either would be claiming a whole corpus
 * it did not read.
 */
export function TakesQueryPanel({ root }: { root: string | null }): JSX.Element {
  const [table, setTable] = useState<TakeTable | null>(null);
  const [sentence, setSentence] = useState<string | null>(null);
  const [query, setQuery] = useState<TakeQuery>(defaultTakeQuery);
  const [chips, setChips] = useState<readonly TakeChip[]>([]);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [adding, setAdding] = useState<TakeColumnName>('task');

  useEffect(() => {
    const api = bridge();
    if (api?.takeChips === undefined) {
      setSentence('nothing read: this build exposes no saved-question channel');
      return;
    }
    let live = true;
    void api
      .takeChips()
      .then((next) => {
        if (live) setChips(next);
      })
      .catch((reason: unknown) => {
        if (live) setNote(`the saved questions could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (root === null) {
      setTable(null);
      setSentence('no dataset is open, so there is no take table to query');
      return;
    }
    const api = bridge();
    if (api?.takesTable === undefined) {
      setTable(null);
      setSentence('nothing read: this build exposes no take table');
      return;
    }
    let live = true;
    setSentence(null);
    void api
      .takesTable({ root })
      .then((next) => {
        if (!live) return;
        setTable(next);
        if (next.absence !== null) setSentence(next.absence);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`the take table could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [root]);

  const result = useMemo(() => (table === null ? null : runTakeQuery(table.rows, query)), [table, query]);

  const apply = (next: TakeQuery): void => {
    setNote(null);
    setQuery(next);
  };

  const save = (): void => {
    const api = bridge();
    const trimmed = name.trim() === '' ? chipName(query) : name.trim();
    if (api?.saveTakeChip === undefined) {
      setNote('this build cannot save a question');
      return;
    }
    void api
      .saveTakeChip({ name: trimmed, query })
      .then((chip) => {
        setChips((current) => {
          const rest = current.filter((entry) => entry.id !== chip.id);
          return [...rest, chip];
        });
        setNote(`saved "${chip.name}"`);
        setName('');
      })
      .catch((reason: unknown) => setNote(`the question was not saved: ${reason instanceof Error ? reason.message : String(reason)}`));
  };

  const remove = (id: string): void => {
    const api = bridge();
    if (api?.removeTakeChip === undefined) return;
    void api
      .removeTakeChip(id)
      .then((next) => {
        setChips(next);
        setNote('removed');
      })
      .catch((reason: unknown) => setNote(`the question was not removed: ${reason instanceof Error ? reason.message : String(reason)}`));
  };

  /**
   * Opening a take is not a request to see frame zero. The take table measures the frame the
   * recording goes wrong at (`worst_frame`), so that is where the playhead lands; a take with no
   * such frame says so rather than pretending the start is the interesting part.
   */
  const openTake = (takeId: number, worstFrame: number | null): void => {
    const store = useKeplerStore.getState();
    const rows = rowsOf(store.dataset);
    const position = rows.findIndex((row) => row.index === takeId);
    if (position === -1) {
      setNote(`episode ${takeId} is not in the table this window is showing`);
      return;
    }
    store.setStation('visualise');
    store.select(position);
    if (worstFrame === null) {
      store.clearArrival();
      setNote(`episode ${takeId} is selected, and nothing measured a worst frame for it, so the playhead is where it was`);
      return;
    }
    store.arriveAt(takeId, worstFrame);
    setNote(`episode ${takeId} at frame ${worstFrame}, the frame the take table measured as its worst`);
  };

  return (
    <div className="takes" data-takes={table === null ? 'reading' : table.rows.length === 0 ? 'empty' : 'listed'}>
      <p className="takes-summary mono" data-takes-summary>
        {sentence ??
          (table === null
            ? 'reading the take table'
            : `${result?.matched ?? 0} of ${table.read} takes match \u00b7 ${table.read} of ${table.total} read in ${table.elapsedMs} ms`)}
      </p>

      <div className="takes-columns" aria-label="Columns">
        {TAKE_COLUMNS.map((column) => {
          const chosen = query.select.includes(column.name);
          return (
            <button
              key={column.name}
              type="button"
              className={chosen ? 'takes-toggle is-on' : 'takes-toggle'}
              data-take-column={column.name}
              aria-pressed={chosen}
              title={column.description}
              onClick={() =>
                apply({
                  ...query,
                  select: chosen ? query.select.filter((name) => name !== column.name) : [...query.select, column.name],
                })
              }
            >
              {column.label}
            </button>
          );
        })}
      </div>

      <div className="takes-where" aria-label="Where">
        {query.where.map((filter, at) => {
          const column = takeColumn(filter.column);
          return (
            <div className="takes-filter" key={`${filter.column}-${at}`} data-take-filter={filter.column}>
              <span className="takes-filter-name mono">{column?.label ?? filter.column}</span>
              <select
                className="takes-select mono"
                name={`take-op-${at}`}
                value={filter.op}
                onChange={(event) => apply(setFilter(query, at, { op: event.target.value as TakeQuery['where'][number]['op'] }))}
              >
                {opsFor(filter.column).map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
              <input
                className="takes-input mono"
                name={`take-value-${at}`}
                value={filter.value}
                placeholder={column?.kind === 'boolean' ? 'true or false' : column?.kind === 'number' ? 'a number' : 'text'}
                onChange={(event) => apply(setFilter(query, at, { value: event.target.value }))}
              />
              <button type="button" className="takes-remove" data-take-filter-remove={at} onClick={() => apply(removeFilter(query, at))}>
                ×
              </button>
            </div>
          );
        })}
        <div className="takes-add">
          <select
            className="takes-select mono"
            name="take-add-column"
            value={adding}
            onChange={(event) => setAdding(event.target.value as TakeColumnName)}
          >
            {TAKE_COLUMNS.filter((column) => !query.where.some((filter) => filter.column === column.name)).map((column) => (
              <option key={column.name} value={column.name}>
                add {column.label}
              </option>
            ))}
          </select>
          <button type="button" className="takes-add-button" onClick={() => apply(addFilter(query, adding))}>
            add filter
          </button>
          <span className="takes-order mono">
            <button
              type="button"
              className="takes-toggle"
              data-take-order={query.order}
              onClick={() => apply({ ...query, order: query.order === 'asc' ? 'desc' : 'asc' })}
            >
              {query.order === 'asc' ? 'earlier first' : 'later first'}
            </button>
            <button
              type="button"
              className="takes-toggle"
              data-take-limit={query.limit === TAKE_LIMIT ? 'default' : 'all'}
              onClick={() => apply({ ...query, limit: query.limit === TAKE_LIMIT ? 5000 : TAKE_LIMIT })}
            >
              {query.limit === TAKE_LIMIT ? `first ${TAKE_LIMIT}` : 'every row'}
            </button>
          </span>
        </div>
      </div>

      {result?.refusal === null || result === null ? null : (
        <p className="takes-refusal mono" data-takes-refusal>
          {result.refusal}
        </p>
      )}
      {table?.absence !== null && table?.absence !== undefined ? (
        <p className="takes-absence mono" data-takes-absence>
          {table.absence}
        </p>
      ) : null}

      {result === null ? null : (
        <div className="takes-table-wrap">
          <table className="takes-table mono">
            <thead>
              <tr>
                {query.select.map((name) => (
                  <th key={name} scope="col">
                    {takeColumn(name)?.label ?? name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row) => (
                <tr key={row.take_id} data-take-row={row.take_id}>
                  {query.select.map((name, at) => (
                    <td key={name}>
                      {at === 0 ? (
                        <button
                          type="button"
                          className="takes-open"
                          onClick={() => openTake(row.take_id, typeof row['worst_frame'] === 'number' ? row['worst_frame'] : null)}
                        >
                          {cellText(row[name])}
                        </button>
                      ) : (
                        cellText(row[name])
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {result.rows.length === 0 && result.refusal === null ? (
            <p className="takes-absence mono" data-takes-no-match>
              nothing in this table answers that question, over {table?.read ?? 0} takes read
            </p>
          ) : null}
        </div>
      )}

      <div className="takes-chips" aria-label="Saved questions">
        {chips.length === 0 ? (
          <p className="takes-absence mono" data-takes-chips-empty>
            no question saved yet
          </p>
        ) : (
          chips.map((chip) => (
            <span className="takes-chip" key={chip.id} data-take-chip={chip.id}>
              <button type="button" className="takes-chip-name" title={chipName(chip.query)} onClick={() => apply(chip.query)}>
                {chip.name}
              </button>
              <button type="button" className="takes-remove" data-take-chip-remove={chip.id} onClick={() => remove(chip.id)}>
                ×
              </button>
            </span>
          ))
        )}
        <span className="takes-save">
          <input
            className="takes-input mono"
            name="take-chip-name"
            placeholder={chipName(query)}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="button" className="takes-add-button" data-takes-save onClick={save}>
            save this question
          </button>
        </span>
      </div>

      {note === null ? null : (
        <p className="takes-note mono" data-takes-note>
          {note}
        </p>
      )}
    </div>
  );
}
