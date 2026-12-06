import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { AttemptRecord } from '../../../../shared/attempt.ts';
import type { QueueRow } from '../../../../main/queue/index.ts';
import type { RunComparison } from '../../../../main/rollout/compare.ts';
import {
  EMPTY_FIT,
  clockOf,
  fitBillLine,
  fitId,
  fitProgressSentence,
  fitRefusal,
  fitRequest,
  lastSeenWord,
  queueLine,
  refusedFit,
  serviceWord,
  stillMoving,
  unwiredFit,
  type FitDraft,
} from './fit';
import { queueFromHash } from './queue-fixtures';
import { StandInBadge } from '../../components/StandInBadge';
import {
  PREFLIGHT_LABELS,
  preflightLine,
  preflightRefusal,
  type PreflightReport,
  type PreflightRow,
} from '../../../../shared/preflight';

/** How often a running fit is asked about. Nothing in the main process sleeps for this. */
const POLL_MS = 4000;
/** How often the list is re-read while a person is looking at it. */
const REFRESH_MS = 5000;

/**
 * The measurement a finished fit answers with, typed by the module that computes it.
 *
 * The sentence is the result and is printed verbatim: `resolved` says whether the interval
 * excluded zero, so this surface never does its own arithmetic on two runs and never calls a
 * difference that is inside the noise a difference.
 */
type FitScore = { readonly checkpoint: string; readonly comparison: Pick<RunComparison, 'sentence' | 'resolved'> };

interface FitBridge {
  readonly preflight?: (request: {
    root: string;
    configFile?: string;
    checkpoint?: string;
    slug?: string;
  }) => Promise<PreflightReport>;
  readonly submitFit?: (request: { attemptId: string; fit: unknown }) => Promise<AttemptRecord>;
  readonly pollFit?: (attemptId: string) => Promise<AttemptRecord>;
  readonly queue?: (limit?: number) => Promise<readonly QueueRow[]>;
  readonly scoreCheckpoint?: (attemptId: string) => Promise<FitScore>;
}

type Score =
  | { readonly state: 'measuring' }
  | { readonly state: 'measured'; readonly sentence: string; readonly resolved: boolean }
  | { readonly state: 'refused'; readonly sentence: string };

function bridge(): FitBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window.kepler as FitBridge | undefined);
}

/**
 * A fit and everything in flight, as one surface.
 *
 * A person does not think of starting a job and watching a queue as two things: they choose a
 * target, press submit, and the row that appears is the job. So the form stays where it is after
 * it submits — a form that disappears while its list lives somewhere else is the shape this
 * product exists to avoid — and the row it made is marked in the same list as every other job.
 *
 * The list is a read and never an action: nothing here starts, stops or retries. A local run says
 * it answers by existing rather than printing the moment of the read, a remote row carries when
 * it was last heard from, and an attempt whose view this window has forgotten still appears with
 * the last thing it saw, because a job on somebody's GPU does not stop existing when a process
 * restarts.
 */
export function FitPanel(): JSX.Element {
  const [draft, setDraft] = useState<FitDraft>(EMPTY_FIT);
  const [confirming, setConfirming] = useState(false);
  const [sentence, setSentence] = useState<string | null>(null);
  const [mine, setMine] = useState<{ attemptId: string; checkpointPath: string | null } | null>(null);
  const [record, setRecord] = useState<AttemptRecord | null>(null);
  const [rows, setRows] = useState<readonly QueueRow[]>([]);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [polls, setPolls] = useState(0);
  const [score, setScore] = useState<Score | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  /** B8: true while the queue shown is a capture fixture rather than the book. */
  const [fixture, setFixture] = useState(false);
  /**
   * The rehearsal, and what it said. A fit is submitted on a rehearsal that found no failure,
   * because the queue commits two days to a run and the point of the rehearsal is that a person
   * cannot commit them to something they have not seen.
   */
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [rehearsing, setRehearsing] = useState(false);
  /** The launcher's own config, as text, when a person asked to edit it rather than only the knobs. */
  const [configText, setConfigText] = useState<{ file: string; text: string } | null>(null);

  const pollTimer = useRef<number | null>(null);
  const refreshTimer = useRef<number | null>(null);
  const reading = useRef(false);

  useEffect(
    () => () => {
      if (pollTimer.current !== null) window.clearTimeout(pollTimer.current);
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
    },
    [],
  );

  // The sentence says "40 s ago", so it moves with each answer rather than on its own clock:
  // the reads are every few seconds and a second-by-second re-render of a list buys nothing but
  // a number that looks more precise than the service it describes.

  const readQueue = (): void => {
    const channel = bridge();
    // A capture has no job to look at, so a hash may name a fixture; the list a person sees in
    // the application is always read from the book.
    const fixture = queueFromHash(window.location.hash);
    if (fixture !== null) {
      setRows(fixture);
      setAsOf(new Date().toISOString());
      setFixture(true);
      return;
    }
    setFixture(false);
    const queue = channel?.queue;
    if (typeof queue !== 'function') {
      setSentence('nothing to show: this build exposes no queue channel');
      return;
    }
    if (reading.current) return;
    reading.current = true;
    void queue(50)
      .then((next) => {
        reading.current = false;
        setRows(next);
        setAsOf(new Date().toISOString());
        setNowMs(Date.now());
        refreshTimer.current = window.setTimeout(readQueue, REFRESH_MS);
      })
      .catch((reason: unknown) => {
        reading.current = false;
        // A read that fails stops the loop and says so: asking a broken channel four times a
        // second is a panel nobody can read.
        setSentence(`the queue could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
  };

  useEffect(() => {
    readQueue();
    return () => {
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
    };
    // One read on mount; the chain reschedules itself from each answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const follow = (attemptId: string): void => {
    const pollFit = bridge()?.pollFit;
    if (typeof pollFit !== 'function') return;
    const tick = (): void => {
      pollTimer.current = window.setTimeout(() => {
        void pollFit(attemptId)
          .then((next) => {
            setPolls((count) => count + 1);
            setRecord(next);
            setNowMs(Date.now());
            // Asking again only while the answer can still change.
            if (stillMoving(next.state)) tick();
            else readQueue();
          })
          .catch(() => undefined);
      }, POLL_MS);
    };
    tick();
  };

  /**
   * Runs the rehearsal and keeps what it said.
   *
   * It is asked of the same folders the submit would use, so a rehearsal that passes is a rehearsal
   * of the job about to be sent rather than of a similar one.
   */
  const rehearse = (): void => {
    const channel = bridge();
    if (typeof channel?.preflight !== 'function') {
      setSentence('this build cannot rehearse a run, so there is nothing to show before the queue commits');
      return;
    }
    setRehearsing(true);
    setSentence(null);
    void channel
      .preflight({ root: draft.takes.trim(), slug: draft.slug.trim() })
      .then((report) => {
        setPreflight(report);
        setRehearsing(false);
        const failed = preflightRefusal(report);
        if (failed !== null) setSentence(failed);
      })
      .catch((reason: unknown) => {
        setRehearsing(false);
        setSentence(`the rehearsal could not run: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
  };

  /** The launcher's own config, read and written through the channels the workbench already has. */
  const readConfig = (): void => {
    const channel = bridge() as unknown as {
      projectRead?: (request: { root: string; file: string }) => Promise<{ text: string }>;
    };
    const file = `${draft.takes.trim().replace(/\/+$/, '')}/train_config.json`;
    if (typeof channel?.projectRead !== 'function') {
      setSentence('this build cannot read a config file');
      return;
    }
    void channel
      .projectRead({ root: draft.takes.trim(), file })
      .then((read) => setConfigText({ file, text: read.text }))
      .catch((reason: unknown) =>
        setSentence(`the launcher config could not be read: ${reason instanceof Error ? reason.message : String(reason)}`),
      );
  };

  const writeConfig = (): void => {
    const channel = bridge() as unknown as {
      projectWrite?: (request: { root: string; file: string; text: string }) => Promise<unknown>;
    };
    if (configText === null || typeof channel?.projectWrite !== 'function') return;
    void channel
      .projectWrite({ root: draft.takes.trim(), file: configText.file, text: configText.text })
      .then(() => setSentence(`wrote ${configText.file}`))
      .catch((reason: unknown) =>
        setSentence(`the launcher config was not written: ${reason instanceof Error ? reason.message : String(reason)}`),
      );
  };

  const refusal = fitRefusal(draft);
  const request = refusal === null ? fitRequest(draft) : null;

  const submit = (): void => {
    const channel = bridge();
    /**
     * The rehearsal is the gate, not a suggestion: a report that found a failure, or one that never
     * ran, stops the submit with the sentence naming the field that failed.
     */
    const stopped =
      preflight === null
        ? 'a run is submitted on a rehearsal: press Rehearse first, and read the seven rows'
        : preflightRefusal(preflight);
    if (stopped !== null) {
      setSentence(stopped);
      setConfirming(false);
      return;
    }
    if (typeof channel?.submitFit !== 'function') {
      setSentence(unwiredFit());
      setConfirming(false);
      return;
    }
    if (request === null) {
      setSentence(refusal);
      setConfirming(false);
      return;
    }
    // The name exists before anything is sent, so a refusal still leaves a row to look up.
    const attemptId = fitId(request, Date.now().toString(36));
    const checkpointPath = `${request.takes.replace(/\/+$/, '')}/${attemptId}/checkpoint.json`;
    setSentence(null);
    setConfirming(false);
    setMine({ attemptId, checkpointPath });
    void channel
      .submitFit({ attemptId, fit: request })
      .then((submitted) => {
        setRecord(submitted);
        follow(attemptId);
        readQueue();
      })
      .catch((reason: unknown) => {
        setSentence(refusedFit(reason));
        setMine(null);
      });
  };

  // A finished fit has a checkpoint, and a checkpoint is not a result. So the moment the fit
  // ends, this asks for the measurement — two runs, one after the other, which is why the
  // surface shows a state rather than a spinner with no exit — and prints what comes back
  // verbatim, refusing in the service's own sentence when it refuses.
  useEffect(() => {
    if (mine === null || score !== null) return;
    const state = record?.state ?? null;
    if (state !== 'exited') return;
    const channel = bridge();
    if (typeof channel?.scoreCheckpoint !== 'function') {
      setScore({
        state: 'refused',
        sentence: 'this build cannot measure a checkpoint, so the fit has a file and no result',
      });
      return;
    }
    const scoreCheckpoint = channel.scoreCheckpoint;
    setScore({ state: 'measuring' });
    void scoreCheckpoint(mine.attemptId)
      .then((result) => {
        setScore({ state: 'measured', sentence: result.comparison.sentence, resolved: result.comparison.resolved });
      })
      .catch((reason: unknown) => {
        setScore({ state: 'refused', sentence: reason instanceof Error ? reason.message : String(reason) });
      });
  }, [mine, record, score]);

  // The row this panel made, and the row the book has for it once it is there.
  const mineRow = mine === null ? null : (rows.find((row) => row.attemptId === mine.attemptId) ?? null);
  const progress = useMemo(() => {
    if (mine === null) return null;
    return fitProgressSentence({
      state: mineRow?.state ?? record?.state ?? 'starting',
      note: mineRow?.note ?? record?.note ?? null,
      service: mineRow?.service ?? 'local',
      lastSeenAt: mineRow?.lastSeenAt ?? null,
      checkpointPath: mine.checkpointPath,
      nowMs,
      measured: score?.state === 'measured',
    });
  }, [mine, mineRow, record, nowMs, score]);

  const remote = rows.filter((row) => row.service !== 'local').length;

  return (
    <section className="fit" aria-label="Fit and queue" data-fit={request === null ? 'incomplete' : 'ready'}>
      <div className="fit-head">
        <p className="fit-title">Fit on a service</p>
        <p className="fit-state mono">{asOf === null ? '' : `queue as of ${clockOf(asOf)} UTC`}</p>
      </div>

      <div className="fit-fields">
        <label className="fit-field">
          <span className="fit-label">Takes</span>
          <input
            className="fit-input mono"
            name="takes"
            value={draft.takes}
            placeholder="/Users/…/takes"
            onChange={(event) => setDraft({ ...draft, takes: event.target.value })}
          />
        </label>
        <label className="fit-field is-narrow">
          <span className="fit-label">Episodes</span>
          <input
            className="fit-input mono"
            name="episodes"
            value={draft.episodes}
            onChange={(event) => setDraft({ ...draft, episodes: event.target.value })}
          />
        </label>
        <label className="fit-field is-narrow">
          <span className="fit-label">Epochs</span>
          <input
            className="fit-input mono"
            name="epochs"
            value={draft.epochs}
            onChange={(event) => setDraft({ ...draft, epochs: event.target.value })}
          />
        </label>
        <label className="fit-field">
          <span className="fit-label">Kernel</span>
          <input
            className="fit-input mono"
            name="slug"
            value={draft.slug}
            placeholder="owner/name"
            onChange={(event) => setDraft({ ...draft, slug: event.target.value })}
          />
        </label>
        <label className="fit-field is-check">
          <input
            type="checkbox"
            name="gpu"
            checked={draft.gpu}
            onChange={(event) => setDraft({ ...draft, gpu: event.target.checked })}
          />
          <span className="fit-label">Ask for a GPU</span>
        </label>
      </div>

      <div className="fit-preflight-acts">
        <button type="button" className="fit-button" data-fit-rehearse onClick={rehearse} disabled={rehearsing}>
          {rehearsing ? 'rehearsing…' : 'Rehearse'}
        </button>
        <button
          type="button"
          className="fit-button"
          data-fit-config
          onClick={() => (configText === null ? readConfig() : setConfigText(null))}
        >
          {configText === null ? 'Edit the launcher config' : 'Close the config'}
        </button>
      </div>

      {preflight === null ? null : (
        <div className="fit-preflight" data-fit-preflight={preflight.complete ? 'complete' : 'cut-short'}>
          <p className="fit-preflight-line" data-fit-preflight-line>
            {preflightLine(preflight)}
          </p>
          <ol className="fit-preflight-rows">
            {preflight.rows.map((row: PreflightRow) => (
              <li key={row.id} className="fit-preflight-row mono" data-fit-row={row.id} data-state={row.state}>
                <span className="fit-preflight-name">{PREFLIGHT_LABELS[row.id]}</span>
                <span className="fit-preflight-state">{row.state}</span>
                <span className="fit-preflight-sentence">{row.sentence}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {configText === null ? null : (
        <div className="fit-config" data-fit-config-editor={configText.file}>
          <p className="fit-label">{configText.file}</p>
          <textarea
            className="fit-config-text mono"
            name="launcher-config"
            value={configText.text}
            onChange={(event) => setConfigText({ file: configText.file, text: event.target.value })}
          />
          <button type="button" className="fit-button" data-fit-config-write onClick={writeConfig}>
            Write the config
          </button>
        </div>
      )}

      {request === null ? (
        <p className="fit-refusal mono" data-fit-refusal>
          {refusal}
        </p>
      ) : confirming ? (
        <div className="fit-confirm" data-fit-phase="confirm">
          <p className="fit-bill mono" data-fit-bill>
            {fitBillLine(request)}
          </p>
          <div className="fit-acts">
            <button type="button" className="fit-button is-primary" onClick={submit}>
              Confirm submission to {request.slug}
            </button>
            <button type="button" className="fit-button" onClick={() => setConfirming(false)}>
              Back
            </button>
          </div>
        </div>
      ) : (
        <div className="fit-acts" data-fit-phase="ready">
          <p className="fit-bill mono" data-fit-bill>
            {fitBillLine(request)}
          </p>
          <button type="button" className="fit-button is-primary" onClick={() => setConfirming(true)}>
            Fit
          </button>
        </div>
      )}

      {progress === null ? null : (
        <p className="fit-progress mono" data-fit-progress={mineRow?.state ?? record?.state ?? 'starting'}>
          {progress}
          {record === null && mineRow === null ? ' · submitted, and the book has not caught up yet' : ''}
          {polls === 0 ? '' : ` · ${polls} ${polls === 1 ? 'poll' : 'polls'}`}
        </p>
      )}

      {score === null ? null : (
        <p
          className={score.state === 'measured' ? 'fit-result mono' : 'fit-result is-pending mono'}
          data-fit-score={score.state}
        >
          {score.state === 'measuring'
            ? 'measuring the checkpoint: two runs, one after the other, so this takes as long as two rollouts'
            : score.sentence}
          {score.state === 'measured' ? (score.resolved ? ' \u00b7 these episodes separate the two runs' : ' \u00b7 inside the noise') : ''}
        </p>
      )}

      {sentence === null ? null : (
        <p className="fit-sentence" data-fit-sentence>
          {sentence}
        </p>
      )}

      <div className="queue" data-queue={rows.length === 0 ? 'empty' : 'listed'}>
        <div className="queue-head">
          <p className="queue-title">In flight</p>
          {fixture ? <StandInBadge detail="This queue is a capture fixture, not the book of jobs this machine has run." /> : null}
          <p className="queue-count mono" data-queue-count>
            {rows.length === 0
              ? 'nothing in the book yet'
              : `${rows.length} ${rows.length === 1 ? 'attempt' : 'attempts'} \u00b7 ${remote} on a service`}
          </p>
        </div>
        {rows.length === 0 ? null : (
          <ol className="queue-rows" aria-label="Attempts in flight">
            {rows.map((row) => (
              <li
                className={row.attemptId === mine?.attemptId ? 'queue-row is-mine' : 'queue-row'}
                key={row.attemptId}
                data-attempt={row.attemptId}
                data-service={row.service}
                data-state={row.state}
                data-mine={row.attemptId === mine?.attemptId ? 'true' : undefined}
                title={queueLine(row)}
              >
                <span className="queue-who mono">{row.attemptId}</span>
                <span className="queue-where mono">{serviceWord(row)}</span>
                <span className="queue-state mono">{row.state}</span>
                <span className="queue-seen mono">{lastSeenWord(row)}</span>
                <span className="queue-lines mono">{`${row.lines} ${row.lines === 1 ? 'line' : 'lines'}`}</span>
                {row.note === null ? null : (
                  <span className="queue-note" data-queue-note>
                    {row.note}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
