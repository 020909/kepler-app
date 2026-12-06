import { useCallback, useEffect, useState, type JSX } from 'react';
import { FlaskConical, Scale } from 'lucide-react';
import { useWorkbench } from '@renderer/state/workbench';
import { openFolderFlow } from '@renderer/state/open-folder';
import { EmptyState } from '@renderer/components/EmptyState';
import { refusalSentence } from '../../../../shared/refusal.ts';
import type { SuiteView, TaskSuite } from '../../../../shared/suite.ts';
import {
  bundleOf,
  exportRefusal,
  matrixRows,
  preflightOf,
  readComparison,
  regressionsOnly,
  verdictOf,
  type ComparisonPair,
  type MatrixRow,
  type SealedComparison,
} from './evaluate';
import { ModelTestResult, ModelTestRuns, ModelTestSheet, useModelTests } from './ModelTest';
import { RealTrialsSheet } from './RealTrials';
import './evaluate.css';

/**
 * Evaluate: the sealed comparison a skeptical engineer believes.
 *
 * Four things in one plane — the suite on the left, the verdict on top, the matrix in the middle and
 * the failures under it — because a reader who has to change screens to check a number has already
 * stopped believing it. Every number here was computed before it arrived: the surface reads
 * statistics, an eligibility verdict and a refusal's own sentence out of the document the engine
 * wrote, and refuses to render a document that is missing one.
 *
 * A live run reveals its cells as they land, on `kepler:comparison:progress`. Nothing in this build
 * dispatches that event yet, so the station's own path is a document read from the project; the
 * event is the seam a runner uses on the day one exists.
 */

/** One pair as a runner reports it, for the streaming path. */
interface PairEvent extends ComparisonPair {}

export function EvaluateStation(): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [suites, setSuites] = useState<readonly SuiteView[]>([]);
  const [suitesSentence, setSuitesSentence] = useState<string | null>(null);
  const [file, setFile] = useState('comparison.json');
  const [state, setState] = useState<'idle' | 'reading' | 'ready' | 'error'>('idle');
  const [sentence, setSentence] = useState<string | null>(null);
  const [comparison, setComparison] = useState<SealedComparison | null>(null);
  const [streamed, setStreamed] = useState<readonly ComparisonPair[]>([]);
  const [regressions, setRegressions] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [suite, setSuite] = useState<TaskSuite | null>(null);
  /** K31: testing a Hub model. The sheet floats from the header pill; the result sits on the page. */
  const tests = useModelTests();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [compareWith, setCompareWith] = useState<string | null>(null);
  const [testId, setTestId] = useState<string | null>(null);
  /** The newest test is open until another is picked, so a finished test is the first thing seen. */
  /** A person's own tests, or, until they have one, Kepler's shipped real example. */
  const listed = tests.runs.length > 0 ? tests.runs : tests.examples;
  const shownTest = listed.find((run) => run.id === testId) ?? listed[0] ?? null;
  /** K31: an Inspect Robots log, scored with Kepler's statistics, lands beside the person's own tests. */
  const [importNote, setImportNote] = useState<string | null>(null);
  const importPill =
    typeof bridge?.modelTestImport !== 'function' ? null : (
      <button
        type="button"
        className="model-test-pill"
        data-model-test-import
        title={importNote ?? 'Open a finished Kepler run folder to read its sweep again, or score results any eval wrote (kepler_rows.jsonl), an Isaac Lab-Arena experiment folder or an Inspect Robots log, with honest intervals and comparison episode by episode'}
        onClick={() => {
          setImportNote(null);
          void bridge
            .modelTestImport!({ project: root })
            .then((run) => {
              if (run === null) return;
              setTestId(run.id);
              tests.refresh();
            })
            .catch((error: unknown) => setImportNote(refusalSentence(error)));
        }}
      >
        Import results…
      </button>
    );
  const testPill = (
    <details
      className="model-test-open"
      data-model-test-open
      open={sheetOpen}
      onToggle={(event) => {
        const open = event.currentTarget.open;
        setSheetOpen(open);
        if (!open) setCompareWith(null);
      }}
    >
      <summary title="Run a Hugging Face model on a simulation benchmark and get a score with an honest interval">
        {compareWith === null ? 'Test a model' : 'Compare with…'}
      </summary>
      {sheetOpen ? (
        <ModelTestSheet
          project={root}
          compareWith={compareWith}
          onStarted={(run) => {
            setSheetOpen(false);
            setCompareWith(null);
            setTestId(run.id);
            tests.refresh();
          }}
        />
      ) : null}
    </details>
  );
  const testSection = (
    <>
      <ModelTestRuns runs={listed} selected={shownTest?.id ?? null} onSelect={setTestId} />
      {shownTest === null ? null : (
        <ModelTestResult
          run={shownTest}
          others={tests.runs}
          onRetried={tests.refresh}
          onCompare={(modelId) => {
            setCompareWith(modelId);
            setSheetOpen(true);
          }}
        />
      )}
    </>
  );

  const read = useCallback(async (): Promise<void> => {
    if (root === null || typeof bridge?.readProjectFile !== 'function') return;
    setState('reading');
    setSentence(null);
    setStreamed([]);
    setSelected(null);
    try {
      // The reader takes an absolute path and refuses anything outside the folder, so a relative
      // name typed into the field is resolved against the project first.
      const answer = await bridge.readProjectFile({ root, file: absoluteIn(root, file) });
      const result = readComparison(answer.text);
      if (result.comparison === null) {
        setComparison(null);
        setSentence(result.sentence);
        setState('error');
        return;
      }
      setComparison(result.comparison);
      setState('ready');
    } catch (error) {
      setComparison(null);
      setSentence(refusalSentence(error));
      setState('error');
    }
  }, [bridge, file, root]);

  useEffect(() => {
    if (root === null || typeof bridge?.suiteList !== 'function') return;
    let cancelled = false;
    void bridge
      .suiteList()
      .then((answer) => {
        if (cancelled) return;
        setSuites(answer.suites);
        setSuitesSentence(answer.unreadable.length === 0 ? null : `${answer.unreadable.length} suite files are unreadable`);
      })
      .catch((error: unknown) => {
        if (!cancelled) setSuitesSentence(refusalSentence(error));
      });
    return () => {
      cancelled = true;
    };
  }, [bridge, root]);

  useEffect(() => {
    const onPair = (event: Event): void => {
      const detail = (event as CustomEvent<PairEvent>).detail;
      if (detail === undefined) return;
      setStreamed((current) => (current.some((pair) => pair.scene === detail.scene) ? current : [...current, detail]));
    };
    window.addEventListener('kepler:comparison:progress', onPair);
    return () => window.removeEventListener('kepler:comparison:progress', onPair);
  }, []);

  /** Streamed pairs win while a run is landing; the document's own list is the fallback. */
  const pairs = streamed.length > 0 ? streamed : (comparison?.pairs ?? []);
  const viewed: SealedComparison | null = comparison === null ? null : { ...comparison, pairs };
  const verdict = viewed === null ? null : verdictOf(viewed);
  const rows = viewed === null ? [] : matrixRows(viewed);
  const shown: readonly MatrixRow[] = regressions ? regressionsOnly(rows) : rows;
  const preflight = viewed === null ? null : preflightOf(viewed, verdict?.pairs ?? 0);
  const disabledReason = viewed === null ? null : exportRefusal(viewed);
  const pairAt: MatrixRow | null = selected === null ? null : (rows.find((row) => row.scene === selected) ?? null);

  const createSuite = async (): Promise<void> => {
    if (root === null || typeof bridge?.suiteFromDataset !== 'function') return;
    try {
      const created = await bridge.suiteFromDataset(root);
      setSuites((current) => [created, ...current.filter((entry) => entry.suite.id !== created.suite.id)]);
      setSentence(`Suite ${created.suite.id}@${created.suite.suiteVersion} written from this project's dataset`);
    } catch (error) {
      setSentence(refusalSentence(error));
    }
  };

  const exportBundle = async (): Promise<void> => {
    if (viewed === null || root === null || typeof bridge?.writeProjectFile !== 'function') return;
    try {
      const written = await bridge.writeProjectFile({ root, file: `${file.replace(/\.json$/, '')}.bundle.json`, text: bundleOf(viewed) });
      setExported(written.path);
      setSentence(`Claim bundle written to ${written.path}`);
    } catch (error) {
      setSentence(refusalSentence(error));
    }
  };

  if (root === null) {
    return (
      <section className="station evaluate" data-evaluate="absent" aria-label="Evaluate">
        <header className="evaluate-head">
          <h1 className="station-title">Evaluate</h1>
          <span className="evaluate-pills">
            <RealTrialsSheet
              project={root}
              earlier={tests.runs}
              onSaved={(run) => {
                setTestId(run.id);
                tests.refresh();
              }}
            />
            {importPill}
            {testPill}
          </span>
        </header>
        {listed.length > 0 ? (
          testSection
        ) : (
          /* A station with no folder still says what it is for, in the shared shape: a title, one
             line and the one thing to do first. A model test needs no project: it lands in Kepler's own folder. */
          <EmptyState icon={FlaskConical}
            title="No project open"
            line="Open a project to read its sealed comparisons, or test a Hugging Face model."
            actionLabel="Open a folder"
            onAction={() => void openFolderFlow()}
          />
        )}
      </section>
    );
  }

  return (
    <section className="station evaluate" data-evaluate={state} aria-label="Evaluate">
      <header className="evaluate-head">
        <h1 className="station-title">Evaluate</h1>
        <div className="evaluate-load">
          <label className="evaluate-file">
            <span className="workspace-label">Comparison</span>
            <input type="text" value={file} aria-label="Comparison file" onChange={(event) => setFile(event.currentTarget.value)} />
          </label>
          <button type="button" className="evaluate-action" data-evaluate-read disabled={state === 'reading'} onClick={() => void read()}>
            Load
          </button>
          <span className="evaluate-pills">
            <RealTrialsSheet
              project={root}
              onSaved={(run) => {
                setTestId(run.id);
                tests.refresh();
              }}
            />
            {importPill}
            {testPill}
          </span>
        </div>
      </header>

      <div className="evaluate-body">
        <aside className="evaluate-suites" aria-label="Sealed suites">
          <p className="workspace-title">Suites</p>
          {suites.length === 0 ? <p className="workspace-note" data-evaluate-suites="empty">No sealed suite</p> : null}
          {suitesSentence === null ? null : <p className="workspace-note" data-evaluate-suites-note>{suitesSentence}</p>}
          <ul className="evaluate-suite-rows">
            {suites.map((entry) => (
              <li key={`${entry.suite.id}@${entry.suite.suiteVersion}`}>
                <button
                  type="button"
                  className="evaluate-suite"
                  data-evaluate-suite={entry.suite.id}
                  aria-pressed={suite?.id === entry.suite.id}
                  title={entry.absence ?? ''}
                  onClick={() => setSuite(entry.suite)}
                >
                  <span className="evaluate-suite-name">{entry.suite.id}</span>
                  <span className="evaluate-suite-version">{entry.suite.suiteVersion}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="evaluate-action" data-evaluate-create onClick={() => void createSuite()}>
            Create from dataset
          </button>
          {suite === null ? null : (
            <dl className="evaluate-identity" data-evaluate-identity={suite.id}>
              {identityOf(suite).map(([field, value]) => (
                <div key={field} className="evaluate-identity-row">
                  <dt>{field}</dt>
                  <dd data-evaluate-identity-field={field}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </aside>

        <div className="evaluate-main">
          {testSection}
          {state === 'idle' && tests.runs.length === 0 ? (
            <EmptyState icon={Scale}
              title="No comparison loaded"
              line="Load this folder's comparison. Or create a sealed suite from its dataset in Suites."
              actionLabel="Load comparison"
              onAction={() => void read()}
            />
          ) : null}
          {state === 'error' && sentence !== null ? <p className="workspace-note" data-evaluate-note="error">{sentence}</p> : null}

          {verdict === null ? null : (
            <div className="evaluate-verdict" data-evaluate-verdict={verdict.status}>
              <span className="evaluate-delta" data-evaluate-delta>{`${verdict.deltaPp >= 0 ? '+' : '\u2212'}${Math.abs(verdict.deltaPp).toFixed(1)} pp`}</span>
              <span className="evaluate-interval" data-evaluate-interval>{`${Math.round(verdict.confidence * 100)}% [${verdict.interval[0] * 100 >= 0 ? '+' : '\u2212'}${Math.abs(verdict.interval[0] * 100).toFixed(1)}, ${verdict.interval[1] * 100 >= 0 ? '+' : '\u2212'}${Math.abs(verdict.interval[1] * 100).toFixed(1)}]`}</span>
              <span className="evaluate-p" data-evaluate-p>{verdict.p === null ? 'p not tested' : `McNemar p ${verdict.p < 0.001 ? '< 0.001' : verdict.p.toFixed(3)}`}</span>
              <span className="evaluate-pairs" data-evaluate-pairs>{`${verdict.pairs} of ${verdict.minimumPairs} pairs`}</span>
              <span className="evaluate-status" data-evaluate-status>{verdict.status}</span>
              <p className="evaluate-sentence" data-evaluate-sentence>{verdict.sentence}</p>
            </div>
          )}

          {viewed === null || viewed.eligibility.eligible ? null : (
            <section className="evaluate-refusals" data-evaluate-refused={viewed.eligibility.refusals.length} aria-label="Not claim eligible">
              <p className="workspace-title">Not claim eligible</p>
              <ul className="evaluate-refusal-rows">
                {viewed.eligibility.refusals.map((refusal, at) => (
                  <li key={`${refusal.code}:${at}`} data-evaluate-refusal={refusal.code}>
                    <span className="evaluate-code">{refusal.code}</span>
                    <span className="evaluate-refusal-sentence">{refusal.sentence}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {preflight === null ? null : (
            <section className="evaluate-preflight" data-evaluate-preflight={preflight.ok ? 'ready' : 'refused'} aria-label="Preflight">
              {preflight.lines.map((line) => (
                <span key={line} className="evaluate-preflight-line">
                  {line}
                </span>
              ))}
              <span className="evaluate-preflight-line" data-evaluate-minutes>
                {preflight.minutes === null ? 'minutes not estimated' : `${preflight.minutes.toFixed(1)} min estimated`}
              </span>
              {preflight.refusal === null ? null : (
                <p className="workspace-note" data-evaluate-preflight-refusal>{preflight.refusal}</p>
              )}
            </section>
          )}

          {state === 'ready' && viewed !== null && viewed.crash != null ? (
            <p className="workspace-note" data-evaluate-crash>{`Run stopped: ${viewed.crash.sentence}`}</p>
          ) : null}

          {viewed === null ? null : (
            <>
              <div className="evaluate-matrix-head">
                <p className="workspace-title">Matrix</p>
                <label className="evaluate-toggle">
                  <input type="checkbox" checked={regressions} data-evaluate-regressions onChange={(event) => setRegressions(event.currentTarget.checked)} />
                  Show regressions only
                </label>
                <button
                  type="button"
                  className="evaluate-action"
                  data-evaluate-export
                  disabled={disabledReason !== null}
                  title={disabledReason ?? 'Write the claim bundle beside the comparison'}
                  onClick={() => void exportBundle()}
                >
                  Export bundle
                </button>
              </div>
              {disabledReason === null ? null : <p className="workspace-note" data-evaluate-export-refusal>{disabledReason}</p>}
              {exported === null ? null : <p className="workspace-note" data-evaluate-exported>{exported}</p>}
              <table className="evaluate-matrix" data-evaluate-matrix={shown.length}>
                <thead>
                  <tr>
                    <th scope="col">Scene</th>
                    <th scope="col">Baseline</th>
                    <th scope="col">Candidate</th>
                    <th scope="col">Category</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.scene} data-evaluate-row={row.scene} data-evaluate-category={row.category} aria-selected={selected === row.scene}>
                      <td>
                        <button type="button" className="evaluate-scene" data-evaluate-open={row.scene} onClick={() => setSelected(row.scene)}>
                          {row.scene}
                        </button>
                      </td>
                      <td data-outcome={row.baseline === null ? 'none' : row.baseline ? 'pass' : 'fail'}>{row.baseline === null ? 'not run' : row.baseline ? 'pass' : 'fail'}</td>
                      <td data-outcome={row.candidate === null ? 'none' : row.candidate ? 'pass' : 'fail'}>{row.candidate === null ? 'not run' : row.candidate ? 'pass' : 'fail'}</td>
                      <td>{row.category}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length === 0 ? <p className="workspace-note" data-evaluate-note="filtered">No regressions in this comparison</p> : null}
            </>
          )}

          {pairAt === null ? null : (
            <section className="evaluate-pair" data-evaluate-pair={pairAt.scene} aria-label="Paired replay">
              <header className="evaluate-pair-head">
                <p className="workspace-title">{`Pair ${pairAt.scene}`}</p>
                <button type="button" className="evaluate-action" data-evaluate-pair-close onClick={() => setSelected(null)}>
                  Close
                </button>
              </header>
              <p className="evaluate-pair-line" data-evaluate-pair-predicate>{`Predicate ${viewed?.suite.predicate ?? 'unrecorded'}`}</p>
              <p className="evaluate-pair-line" data-evaluate-pair-arms>
                {`baseline ${pairAt.baseline === null ? 'not run' : pairAt.baseline ? 'pass' : 'fail'} · candidate ${pairAt.candidate === null ? 'not run' : pairAt.candidate ? 'pass' : 'fail'}`}
              </p>
            </section>
          )}
        </div>
      </div>

      {sentence !== null && state === 'ready' ? <p className="workspace-note" data-evaluate-say>{sentence}</p> : null}
    </section>
  );
}

/** A project-relative name, turned into the absolute path the project reader takes. */
function absoluteIn(root: string, file: string): string {
  const trimmed = file.trim();
  if (trimmed.startsWith('/')) return trimmed;
  return `${root.replace(/[\\/]+$/, '')}/${trimmed.replace(/^\.?[\\/]+/, '')}`;
}

/**
 * A suite's five identity fields, in the words a comparison compares.
 *
 * An unsealed suite reads `unsealed` rather than an empty string: the absence is the fact, and a
 * blank beside `predicate` would look like a value nobody filled in.
 */
function identityOf(suite: TaskSuite): readonly (readonly [string, string])[] {
  const seal = suite.seal ?? null;
  const seeds = seal?.seeds ?? suite.tasks.map((task) => task.episode);
  return [
    ['engine', seal === null ? 'unsealed' : `${seal.engine} ${seal.engineVersion}`],
    ['predicate', seal === null ? 'unsealed' : seal.predicate],
    ['seeds', String(seeds.length)],
    ['world', seal === null ? 'unsealed' : seal.worldHash],
    ['rig', seal?.rig ?? 'not recorded'],
  ];
}
