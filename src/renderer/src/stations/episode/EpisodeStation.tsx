import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import type { BudgetReport } from '../../../../shared/governor';
import { stationById } from '@renderer/design/shell';
import { rowsOf, selectedRow, type DatasetState } from '@renderer/state/episodes';
import { useKeplerStore } from '@renderer/state/store';
import { EpisodeTable } from './EpisodeTable';
import { capturedDataset } from './capture';
import { listKeyOf } from './keyboard';
import { AuditStrip } from '@renderer/stations/audit/AuditStrip';
import { judgementOf } from '../../../../shared/take-ledger';
import { DEMO_AUDIT } from '@renderer/stations/audit/canned';
import { CameraWall } from '@renderer/stations/cameras/CameraWall';
import { SpatialViewport } from '@renderer/stations/spatial/SpatialViewport';
import { DiscriminateBar } from './DiscriminateBar';
import { SyncBadge } from './SyncBadge';
import { DiscriminateBuilder } from './DiscriminateBuilder';
import { DEMO_CONDITION, corpusFromHash } from './query-fixtures';
import { capturedStreams, streamsForEpisode } from '@renderer/stations/cameras/streams';
import { formatCount, formatDuration, shortDigest, type EpisodeRow } from './source';
import type { Viewport } from './virtual';

import { scopeLine, useSelection } from '@renderer/state/selection';
import { evidenceOf, headerFacts, successOf, type Evidence } from './evidence';

const STATION = stationById('visualise');

/**
 * The dataset line above the table: what the reader found, before any click, and
 * where a fact does not exist it says so rather than leaving the space blank.
 */
function DatasetFacts({
  dataset,
  order,
  evidence,
}: {
  dataset: DatasetState;
  order: string;
  evidence: Evidence;
}): JSX.Element {
  if (dataset.status !== 'ready') {
    return <p className="episode-facts" />;
  }

  const { info } = dataset.index;
  const revision = shortDigest(dataset.revision, 7);
  const seconds = info.fps > 0 ? info.totalFrames / info.fps : 0;
  const facts: readonly { text: string; mono?: boolean; unknown?: boolean }[] = [
    { text: dataset.index.root, mono: true },
    { text: revision === null ? 'revision not recorded' : `rev ${revision}`, mono: true },
    { text: `${info.codebaseVersion} \u00b7 ${info.robotType} \u00b7 ${info.fps} fps` },
    { text: `${info.videoKeys.length} cameras \u00b7 ${formatCount(info.totalEpisodes)} episodes` },
    { text: `${formatCount(info.totalFrames)} frames \u00b7 ${formatDuration(seconds)}` },
    { text: `${info.totalTasks} tasks` },
    {
      text:
        order === 'index'
          ? 'order: index'
          : order === 'length'
            ? 'order: length, longest first'
            : `order: evidence, ${evidence.failed.size} failed first`,
    },
    evidence.evaluation === null
      ? { text: 'no evaluation on this dataset yet', unknown: true as const }
      : {
          text: `${evidence.failed.size} failed of ${evidence.evaluation.rollouts} rollouts in ${evidence.evaluation.file.split('/').slice(-2).join('/')}`,
        },
  ];

  return (
    <p className="episode-facts">
      {facts.map((fact, position) => (
        <span key={fact.text} className="episode-fact-wrap">
          {position > 0 ? <span className="episode-sep">{'\u00b7'}</span> : null}
          <span
            className={
              fact.unknown === true
                ? 'episode-fact unmeasured'
                : fact.mono === true
                  ? 'episode-fact mono'
                  : 'episode-fact'
            }
          >
            {fact.text}
          </span>
        </span>
      ))}
    </p>
  );
}

function Reading(): JSX.Element | null {
  const dataset = useKeplerStore((state) => state.dataset);
  if (dataset.status !== 'loading') {
    return null;
  }
  const done = dataset.total !== null && dataset.total > 0;
  const share = done ? Math.min(1, dataset.read / (dataset.total ?? 1)) : 0;
  return (
    <div className="episode-reading" role="status">
      <p className="episode-reading-line mono">{`reading ${dataset.label}`}</p>
      {done ? (
        <div
          className="episode-reading-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={dataset.total ?? 0}
          aria-valuenow={dataset.read}
        >
          <div className="episode-reading-fill" style={{ width: `${share * 100}%` }} />
        </div>
      ) : null}
      <p className="episode-reading-count">
        {done
          ? `${formatCount(dataset.read)} of ${formatCount(dataset.total ?? 0)}`
          : 'no count yet'}
      </p>
    </div>
  );
}

function Unreadable(): JSX.Element | null {
  const dataset = useKeplerStore((state) => state.dataset);
  if (dataset.status !== 'error') {
    return null;
  }
  return (
    <div className="standing">
      <p className="standing-label">Could not read</p>
      <p className="standing-reason mono">{dataset.label}</p>
      <p className="standing-reason">{dataset.reason}</p>
      <p className="standing-action">Nothing was changed on disk.</p>
    </div>
  );
}

function Nothing(): JSX.Element {
  return (
    <div className="standing">
      <p className="standing-label">No dataset open</p>
      <p className="standing-reason">
        Kepler lists every episode in a LeRobot v3 folder with its task, its length and the revision
        it was read from. Nothing is open, so there is nothing to list.
      </p>
      <p className="standing-action">
        <span className="action-name">Open a folder</span>
        {' \u00b7 read through the main process, one folder at a time'}
      </p>
    </div>
  );
}

function EmptyDataset(): JSX.Element {
  return (
    <div className="standing">
      <p className="standing-label">No episodes</p>
      <p className="standing-reason">
        This dataset read cleanly and holds no episodes. An episodes metadata file with no rows is
        a collection that never wrote a take.
      </p>
      <p className="standing-action">Record a take, or point Kepler at a different folder.</p>
    </div>
  );
}

/**
 * The Visualise station, whose object is the episode list. The table is the
 * centre, the inspector is its evidence, and the strip at the bottom states what
 * the keys do (spec 6.6).
 */
export function EpisodeStation({ viewport }: { viewport?: Viewport | undefined }): JSX.Element {
  const dataset = useKeplerStore((state) => state.dataset);
  const order = useKeplerStore((state) => state.order);
  const selection = useKeplerStore((state) => state.selection);
  const iterationSelection = useSelection();
  const outcomes = useKeplerStore((state) => state.outcomes);
  const loadOutcomes = useKeplerStore((state) => state.loadOutcomes);
  const folder = useKeplerStore((state) =>
    state.fossils.status === 'ready' ? state.fossils.root : null,
  );
  const setOrder = useKeplerStore((state) => state.setOrder);
  const select = useKeplerStore((state) => state.select);
  const step = useKeplerStore((state) => state.step);
  const clearSelection = useKeplerStore((state) => state.clearSelection);
  const openDataset = useKeplerStore((state) => state.openDataset);

  useEffect(() => {
    void capturedDataset().then((captured) => {
      if (captured && useKeplerStore.getState().dataset.status === 'idle') {
        useKeplerStore.getState().loadDataset(captured.index, captured.revision);
      }
    });
  }, []);

  /**
   * The evidence order and the header's facts, read from the folder's own evaluations. It is
   * loaded when the folder is, so a sort or a step never waits on a read.
   */
  useEffect(() => {
    if (folder !== null) void loadOutcomes(folder);
  }, [folder, loadOutcomes]);

  const evidence: Evidence = useMemo(
    () => evidenceOf(outcomes.status === 'ready' ? outcomes.read : null, iterationSelection.selected),
    [outcomes, iterationSelection.selected],
  );

  /**
   * The rows with the evaluation's verdict joined on, which is what the table's Success column reads
   * and what the evidence order sorts by. A row the evaluation never scored keeps `null` rather than
   * being called a pass.
   */
  const scoredRows = useMemo(() => {
    if (dataset.status !== 'ready' || evidence.evaluation === null) return rowsOf(dataset);
    const verdict = successOf(evidence);
    return dataset.rows.map((one: EpisodeRow) =>
      verdict.has(one.index) ? { ...one, success: verdict.get(one.index) ?? null } : one,
    );
  }, [dataset, evidence]);

  /**
   * The ledger's judgement on each take, joined onto the rows the table shows.
   *
   * The counts the brief prints and the judgement on a row come from the same channel, so a take
   * the brief calls rejected reads as rejected here rather than as an absence with no reason. A
   * dataset the ledger cannot read leaves every row unjudged instead of quietly blank.
   */
  const [ledger, setLedger] = useState<ReadonlyMap<number, string> | null>(null);
  useEffect(() => {
    const root = dataset.status === 'ready' ? dataset.index.root : null;
    const read = window.kepler?.takeLedger;
    if (root === null || typeof read !== 'function') {
      setLedger(null);
      return undefined;
    }
    let live = true;
    void read(root)
      .then((view) => {
        if (live) setLedger(new Map(view.takes.map((take) => [take.take, judgementOf(take)])));
      })
      .catch(() => {
        if (live) setLedger(null);
      });
    return () => {
      live = false;
    };
  }, [dataset]);

  const ledgerRows = useMemo(() => {
    if (ledger === null) return scoredRows;
    return scoredRows.map((one: EpisodeRow) => ({
      ...one,
      judgement: ledger.get(one.index) ?? null,
    }));
  }, [scoredRows, ledger]);

  /**
   * The cameras of the selected episode, and the governor's answer for them. The
   * wall renders that answer and computes none of it: the budget is a fact about
   * the machine and the main process owns the arithmetic.
   */
  const streams = useMemo(() => {
    const captured = capturedStreams(
      typeof window === 'undefined' ? '' : window.location.hash,
    );
    if (captured !== null) {
      return captured;
    }
    if (dataset.status !== 'ready' || selection === null) {
      return [];
    }
    const episode = dataset.index.episodes.find((row) => row.index === selection.episodeIndex);
    return episode ? streamsForEpisode(dataset.index, episode) : [];
  }, [dataset, selection]);

  const [budget, setBudget] = useState<BudgetReport | null>(null);

  /**
   * The audit, and where a reader arrived from it. The report comes over the
   * bridge when the main process exposes one; the capture harness feeds the same
   * component a recorded report so the surface being demoed is the one tested.
   */
  const audit = useKeplerStore((state) => state.audit);
  const auditSource = useKeplerStore((state) => state.auditSource);
  const setAudit = useKeplerStore((state) => state.setAudit);
  /**
   * Where inside the selected episode a reader arrived from the audit. Only the
   * frame is kept: the episode is the selection object's, and a second copy of it
   * here would be a second answer to which episode is open.
   */
  const [arrivalFrame, setArrivalFrame] = useState<number | null>(null);
  /**
   * A frame another surface asked for — the takes query's row, which names the frame the recording
   * goes wrong at. The request is consumed here and cleared, so the playhead stays this station's
   * own state and a second arrive does not re-apply the first.
   */
  const arrival = useKeplerStore((state) => state.arrival);
  const clearArrival = useKeplerStore((state) => state.clearArrival);
  useEffect(() => {
    if (arrival === null) return;
    if (selection === null || selection.episodeIndex !== arrival.episode) return;
    setArrivalFrame(arrival.frame);
    clearArrival();
  }, [arrival, selection, clearArrival]);

  useEffect(() => {
    // The capture harness names a folder on the command line, the same way the
    // wall and the brief are named: nothing in the application reads this.
    const params = new URLSearchParams(
      (typeof window === 'undefined' ? '' : window.location.hash).replace(/^#/, ''),
    );
    const folder = params.get('dataset');
    if (folder !== null && folder.length > 0 && dataset.status === 'idle') {
      void openDataset(folder);
    }
    const requested = params.get('audit');
    if (requested === 'demo') {
      setAudit(DEMO_AUDIT, 'recorded');
      return;
    }
    // The bridge's name for this is `audit`, and it scans the folder it is given.
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    const scan = bridge?.audit;
    if (typeof scan !== 'function' || dataset.status !== 'ready') {
      return;
    }
    let cancelled = false;
    void scan({ root: dataset.index.root })
      .then((report) => {
        if (!cancelled) setAudit(report, 'live');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [dataset, openDataset, setAudit]);


  /**
   * The camera the reader opened at full size. Opening one is a request the
   * governor may refuse: it answers with what it demoted and why, and the wall
   * prints that sentence rather than quietly showing fewer pixels.
   */
  const [opened, setOpened] = useState<string | null>(null);

  useEffect(() => {
    setOpened(null);
  }, [streams]);

  const openTile = useCallback((id: string) => {
    setOpened((current) => (current === id ? null : id));
  }, []);

  useEffect(() => {
    if (streams.length === 0) {
      setBudget(null);
      return;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (!bridge || typeof bridge.allocateBudget !== 'function') {
      return;
    }
    let cancelled = false;
    void bridge
      .allocateBudget({
        tiles: streams.map((stream) => ({
          id: stream.id,
          name: stream.name,
          width: stream.width,
          height: stream.height,
          fps: stream.fps,
          lastScrubbed: 0,
        })),
        ...(opened === null ? {} : { requestFull: opened }),
      })
      .then((report) => {
        if (!cancelled) {
          setBudget(report);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [opened, streams]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const key = listKeyOf(event);
      if (key === null) {
        return;
      }
      event.preventDefault();
      if (key === 'next') {
        step(1);
      } else if (key === 'previous') {
        step(-1);
      } else {
        clearSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearSelection, step]);

  // The rows on screen carry the evaluation's verdict, so the table's Success column is what the
  // evaluation said rather than a column of unknowns, and the order can sort by it.
  const rows = dataset.status === 'ready' ? ledgerRows : [];
  const row = selectedRow(dataset, selection);
  const fps = dataset.status === 'ready' ? dataset.index.info.fps : 0;

  const arrive = useCallback(
    (episode: number, frame: number | null) => {
      const position = rows.findIndex((row) => row.index === episode);
      if (position >= 0) {
        select(position);
      }
      setArrivalFrame(frame === null ? 0 : frame);
    },
    [rows, select],
  );

  // A new selection ends the arrival: the frame belonged to the episode the audit
  // named, not to whichever episode is open now.
  useEffect(() => {
    setArrivalFrame(null);
  }, [selection]);

  const arrivalOffset = arrivalFrame !== null && fps > 0 ? arrivalFrame / fps : 0;

  // The corpus the query is scored over. The capture harness names one; the application
  // A capture may bring a corpus AND a condition; otherwise the builder below states the condition
  // and asks the dataset and the evaluation for the rows, which is the path a person uses.
  const corpus = useMemo(
    () => corpusFromHash(typeof window === 'undefined' ? '' : window.location.hash),
    [],
  );

  return (
    <section
      className="station episode-station"
      aria-labelledby="station-title"
      data-station-body={STATION.id}
    >
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {STATION.title}
        </h1>
        <p className="station-statement">{STATION.statement}</p>
        <p className="station-scope mono" data-episode-iteration={iterationSelection.selected?.id ?? 'none'}>
          {`the episodes of ${scopeLine(iterationSelection.selected)}`}
        </p>
      </div>

      {/* The query sits above the corpus it asks about, and it is scored from what this
          machine can actually see: nothing, until a run sheet carries a measured variable
          and an outcome per episode. */}
      {corpus === null ? (
        <DiscriminateBuilder />
      ) : (
        <DiscriminateBar corpus={corpus} condition={DEMO_CONDITION} />
      )}

      {streams.length > 0 && dataset.status !== 'ready' ? (
        <>
          <p className="episode-facts">
            <span className="episode-fact mono">{`${streams.length} cameras \u00b7 captured`}</span>
          </p>
          <CameraWall
            streams={streams}
            budget={budget}
            opened={opened}
            onOpen={openTile}
          />
        </>
      ) : dataset.status === 'idle' ? (
        <Nothing />
      ) : dataset.status === 'loading' ? (
        <Reading />
      ) : dataset.status === 'error' ? (
        <Unreadable />
      ) : rows.length === 0 ? (
        <EmptyDataset />
      ) : (
        <>
          <DatasetFacts dataset={dataset} order={order} evidence={evidence} />
          {/* The playhead's footing: measured, assumed or unknown, decided by the weakest stream. */}
          <SyncBadge root={dataset.index.root} />
          {/* The four facts before any click: where this episode is, what the evaluation said,
              how rare that is, and whether another run agreed. */}
          {row === null ? null : (
            <p className="episode-arrival mono" data-episode-arrival={evidence.evaluation === null ? 'unscored' : evidence.failed.has(row.index) ? 'failed' : 'scored'}>
              {headerFacts(row, rows, fps, evidence)}
            </p>
          )}
          <AuditStrip report={audit} source={auditSource} onArrive={arrive} />
          {/* The pose at the playhead and the sweep it would produce. It sits above the
              table because it is the station's object; the table is the evidence list. */}
          <SpatialViewport
            {...(row === null ? {} : { frames: row.length })}
            fps={fps}
            {...(arrivalOffset > 0 ? { startSeconds: arrivalOffset } : {})}
          />
          {streams.length > 0 ? (
            <div className="station-split">
              <div className="station-pane is-list">
                <EpisodeTable
                  rows={rows}
                  fps={fps}
                  order={order}
                  selection={selection}
                  onSelect={select}
                  onOrder={(next) => setOrder(next, evidence.failed)}
                  viewport={viewport}
                />
              </div>
              <div className="station-pane">
                <CameraWall
                  streams={streams}
                  budget={budget}
                  opened={opened}
                  onOpen={openTile}
                  startOffsetSeconds={arrivalOffset}
                />
              </div>
            </div>
          ) : (
            <EpisodeTable
              rows={rows}
              fps={fps}
              order={order}
              selection={selection}
              onSelect={select}
              onOrder={(next) => setOrder(next, evidence.failed)}
              viewport={viewport}
            />
          )}
          <footer className="station-strip episode-strip">
            <span className="episode-strip-key mono">J</span>
            <span className="episode-strip-what">next episode in the order on screen</span>
            <span className="episode-strip-key mono">K</span>
            <span className="episode-strip-what">previous</span>
            <span className="episode-strip-key mono">Esc</span>
            <span className="episode-strip-what">clears the selection</span>
            <span className="episode-strip-tail">
              {row === null
                ? 'nothing selected'
                : `ep ${row.index} \u00b7 ${row.length} frames \u00b7 ${formatCount(rows.length)} in the set`}
            </span>
          </footer>
        </>
      )}
    </section>
  );
}
