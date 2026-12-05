import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  actionsFor,
  cellLine,
  diffCells,
  formatBytes,
  shelfBudgetLine,
  shelfLine,
  shelfRefusal,
  type ShelfAction,
  type ShelfCell,
  type ShelfReport,
} from '../../../../shared/shelf';
import './shelf.css';
import { refusalSentence } from '../../../../shared/refusal';

type ShelfBridge =
  | {
      readonly shelf?: (request: { attemptRoot: string; budgetBytes?: number }) => Promise<ShelfReport>;
      readonly shelfAct?: (request: { attemptRoot: string; cell: string; action: 'export' | 'delete' }) => Promise<{ readonly ok: boolean; readonly sentence: string }>;
    }
  | undefined;

function bridge(): ShelfBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as ShelfBridge;
}

const BUDGET = 5 * 1024 ** 3;

/** What each action is called on the button, in the product's own words. */
const ACTION_LABELS: Readonly<Record<ShelfAction, string>> = {
  resume: 'resume',
  export: 'export',
  delete: 'delete',
  diff: 'compare',
};

/**
 * The checkpoint shelf (spec 2.10).
 *
 * Every cell is a checkpoint the run left on disk, with the size, the age, the parameter count read
 * from the header, whether the optimizer and training state are beside the weights, the metric at
 * that step and that step's probe marks. A cell offers only what it can do: a weights-only
 * checkpoint cannot be resumed, and clicking resume on one prints the sentence naming the two files
 * that are missing rather than a disabled button with no reason.
 *
 * Two cells selected together are compared on the fields a shelf can read, and a resume is a fit
 * that carries the checkpoint's path, so what a person continues from is on the record.
 */
export function ShelfPanel({
  attemptRoot,
  onResume,
}: {
  attemptRoot: string | null;
  onResume?: (cell: ShelfCell) => void;
}): JSX.Element {
  const [report, setReport] = useState<ShelfReport | null>(null);
  const [sentence, setSentence] = useState<string | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  /** Re-read after a delete, so the cell leaves the shelf with the files. */
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (attemptRoot === null) {
      setReport(null);
      setSentence('Pick a run to see its checkpoints');
      return;
    }
    const channel = bridge();
    if (typeof channel?.shelf !== 'function') {
      setSentence('this build cannot read a shelf');
      return;
    }
    let live = true;
    setSentence(null);
    void channel
      .shelf({ attemptRoot, budgetBytes: BUDGET })
      .then((next) => {
        if (live) setReport(next);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`the shelf could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [attemptRoot, reload]);

  const pair = useMemo(() => {
    if (report === null || chosen.length !== 2) return null;
    const left = report.cells.find((cell) => cell.name === chosen[0]);
    const right = report.cells.find((cell) => cell.name === chosen[1]);
    return left === undefined || right === undefined ? null : diffCells(left, right);
  }, [report, chosen]);

  const act = (cell: ShelfCell, action: ShelfAction): void => {
    const refusal = shelfRefusal(cell, action);
    if (refusal !== null) {
      setSentence(refusal);
      return;
    }
    setSentence(null);
    if (action === 'resume') {
      onResume?.(cell);
      setSentence(`resuming from ${cell.step === null ? cell.name : `step ${cell.step}`}: the fit carries its path`);
      return;
    }
    if (action === 'diff') {
      setChosen((current) =>
        current.includes(cell.name) ? current.filter((name) => name !== cell.name) : [...current, cell.name].slice(-2),
      );
      return;
    }
    const run = bridge()?.shelfAct;
    if (run === undefined || attemptRoot === null) {
      setSentence(`${action} is not available in this window`);
      return;
    }
    if (action === 'delete' && !globalThis.confirm(`Move ${cell.name} to the Trash?`)) return;
    void run({ attemptRoot, cell: cell.path, action: action === 'export' ? 'export' : 'delete' })
      .then((answer) => {
        setSentence(answer.sentence);
        if (answer.ok && action === 'delete') setReload((count) => count + 1);
      })
      .catch((error: unknown) => setSentence(refusalSentence(error)));
  };

  return (
    <section className="shelf" aria-label="The checkpoint shelf" data-shelf={report === null ? 'reading' : report.cells.length === 0 ? 'empty' : 'listed'}>
      <div className="shelf-head">
        <p className="shelf-title">Checkpoints on disk</p>
        {/* When the shelf is absent its paragraph below says so; the head does not say it twice. */}
        {sentence === null && report !== null && report.absence !== null && shelfLine(report) === report.absence ? null : (
          <p className="shelf-line" data-shelf-line>
            {sentence ?? (report === null ? 'reading the shelf' : shelfLine(report))}
          </p>
        )}
      </div>

      {report === null ? null : (
        <>
          <p className="shelf-budget mono" data-shelf-budget={report.budgetBytes !== null && report.bytes > report.budgetBytes ? 'over' : 'inside'}>
            {shelfBudgetLine(report)}
          </p>
          {report.absence === null ? null : (
            <p className="shelf-absence" data-shelf-absence title={report.absence}>
              {/* K31 (M6): one line on screen; why there is nothing, with the path, on hover. */}
              No checkpoints yet
            </p>
          )}
          <ol className="shelf-cells">
            {report.cells.map((cell) => (
              <li
                key={cell.name}
                className={chosen.includes(cell.name) ? 'shelf-cell is-chosen' : 'shelf-cell'}
                data-shelf-cell={cell.name}
                data-kind={cell.kind}
                data-selected={chosen.includes(cell.name) ? 'true' : 'false'}
              >
                <span className="shelf-cell-line">{cellLine(cell)}</span>
                <span className="shelf-acts">
                  {actionsFor(cell).map((action) => (
                    <button
                      key={action}
                      type="button"
                      className="shelf-act mono"
                      data-shelf-act={`${cell.name}:${action}`}
                      onClick={() => act(cell, action)}
                    >
                      {ACTION_LABELS[action]}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ol>
          {pair === null ? null : (
            <p className="shelf-diff mono" data-shelf-diff={pair.same ? 'same' : 'different'}>
              {pair.same
                ? `${chosen[0]} and ${chosen[1]} agree on everything a shelf can read`
                : `${chosen[0]} \u2194 ${chosen[1]} \u00b7 ${pair.lines.join(' \u00b7 ')}`}
            </p>
          )}
          {report.cells.length === 0 ? null : (
            <p className="shelf-total mono" data-shelf-total>
              {`${formatBytes(report.bytes)} across ${report.cells.length} ${report.cells.length === 1 ? 'cell' : 'cells'}`}
            </p>
          )}
        </>
      )}
    </section>
  );
}
