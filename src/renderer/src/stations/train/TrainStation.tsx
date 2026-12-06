import { useEffect, useMemo, useState, type JSX } from 'react';
import { Eye, SlidersHorizontal } from 'lucide-react';
import { useWorkbench } from '@renderer/state/workbench';
import { readStacks } from '@renderer/design/stacks';
import { stationById } from '@renderer/design/shell';
import { entryFromHash } from './expectation-fixtures';
import { useKeplerStore } from '@renderer/state/store';
import { useSelection } from '@renderer/state/selection';
import { useReports } from '@renderer/state/reports';
import { refusalSentence } from '../../../../shared/refusal';
import { observedFor, type EntryInput } from './expectation';
import { ExpectationBox } from './ExpectationBox';
import { ExpectationGate } from './ExpectationGate';
import { FitPanel } from './FitPanel';
import { LanesPanel } from './LanesPanel';
import { ShelfPanel } from './ShelfPanel';
import { shelfRootFromHash } from '../../../../shared/shelf';
import { LaunchPanel } from './LaunchPanel';
import { RunBar } from './RunBar';
import { TakesPanel } from './TakesPanel';
import { takesFromHash } from './takes-fixtures';
import { useLiveTakes } from '@renderer/state/liveTakes';
import { refusedSentence, unwiredSentence, type AttemptView, type Launcher } from './launch';
import { DeployStation } from '@renderer/stations/deploy/DeployStation';
import { SO101_EMBODIMENT } from '../../../../shared/embodiment/so101.ts';
import { applyIntent, initialState, type DeployIntent } from '@renderer/stations/deploy/live';
import { deployFromHash } from '@renderer/stations/deploy/deploy-fixtures';
import { useStationKeys } from '@renderer/components/station-keys';
import { FineTuneSheet } from './FineTune';
import { useWatches, WatchList, WatchRunSheet } from './WatchRun';

const STATION = stationById('train');

/** No dataset open: the box offers no chips, and this is one array rather than one per render. */
const NO_EPISODES: readonly number[] = [];

/**
 * The launch surface, for the one thing a launch has to ask first.
 *
 * Kepler asks for three things in one field before a fit exists: what you changed,
 * what you expect the number to be, and which episodes are behind it. Only a surface
 * that owns the launch can ask, which is why this is here rather than in a tracker.
 *
 * The box is the only place in the product where typing is allowed, and it is two
 * lines. When a run has answered, the same expectation comes back as one computed row
 * above the brief; this station shows it too, because the person who wrote it is
 * still standing here.
 */
export function TrainStation(): JSX.Element {
  /** K31: watched training runs, each new checkpoint tested against the one before. */
  const watches = useWatches();
  const projectRoot = useWorkbench((state) => state.root);
  const stacks = useMemo(() => readStacks(globalThis.localStorage), []);
  const showDeploy = stacks === null || stacks.includes('lerobot');
  /** A resume from the shelf is a fit that carries the checkpoint's own path. */
  const resumeFrom = (cell: { readonly path: string }): void => {
    setResumed(cell.path);
  };
  const [resumed, setResumed] = useState<string | null>(null);
  const [checkRefusal, setCheckRefusal] = useState<string | null>(null);
  /**
   * The attempt an expectation is about: the iteration every station is a view of, and the newest
   * attempt the record holds when nobody has picked one. It used to be the literal `413`, which
   * meant the box asked about a run that existed in a fixture and nowhere else.
   */
  // The selection is resolved in one place (`state/selection.ts`), so this station and the strip
  // behind it cannot disagree about which iteration is in view.
  const { selected } = useSelection();
  const attempts = useKeplerStore((state) =>
    state.fossils.status === 'ready' ? state.fossils.index.attempts : null,
  );
  const datasetRoot = useKeplerStore((state) =>
    state.dataset.status === 'ready' ? state.dataset.index.root : null,
  );
  const dataset = useKeplerStore((state) => state.dataset);
  /**
   * Every episode the dataset holds, because this is what an expectation is checked against: a
   * person who names episode 588 means it, and validating against the twenty ids that fit as chips
   * would refuse them for a limit of the surface rather than of the data.
   */
  const referenceEpisodes = useMemo(
    () => (dataset.status === 'ready' ? dataset.index.episodes.map((episode) => episode.index) : null),
    [dataset],
  );

  const attemptId =
    selected !== null
      ? `${selected.attemptId}`
      : attempts !== null && attempts.length > 0
        ? `${attempts[attempts.length - 1]!.id}`
        : '';
  /**
   * The run whose checkpoints the shelf reads: the attempt in view, which is the iteration's own
   * folder, or the newest attempt the record holds when nobody has picked one. It is derived
   * rather than stored, because a stored root survives a folder being re-read and then points the
   * shelf at a run that is no longer in the record.
   */
  const shelfRoot = useMemo(() => {
    const named = shelfRootFromHash(window.location.hash);
    if (named !== null) return named;
    if (attempts === null || attempts.length === 0) return null;
    const chosen = attempts.find((one) => `${one.id}` === attemptId) ?? attempts[attempts.length - 1];
    return chosen?.path ?? null;
  }, [attempts, attemptId]);
  // A run can name what a person typed as well as what came back, so the refused state
  // is lookable too: an expectation that rests on an absent episode has a face.
  const [seed, setSeed] = useState<ReturnType<typeof entryFromHash>>(null);
  /**
   * The entry as typed, so the record can keep it. The box previews the arithmetic on every
   * keystroke; this is the same entry, held here because the write happens when the run starts.
   */
  const [typed, setTyped] = useState<EntryInput | null>(null);
  // Nothing has been launched from this window yet. The launch surface used to start on a fixture
  // named `attempt 414`, which printed a command no process would ever run. An absent attempt is
  // the honest state, and the Run bar beside it is the way one becomes real.
  const [attempt, setAttempt] = useState<AttemptView | null>(null);
  // What the surface says when a start could not become an attempt. Kept as the sentence
  // rather than a flag, so the thing a person reads is the thing that was decided.
  const [unstarted, setUnstarted] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  /**
   * Two jobs at this station: the fit, and what happens to what it produced.
   *
   * Deploy is a view here rather than a station of its own because a policy that has no fit behind it
   * is not a deployment waiting to happen — it is the same job one step later.
   */
  const [view, setView] = useState<'fit' | 'deploy'>('fit');
  // A capture has no policy to load and no run to arm, so a hash may name the recorded fixture the
  // halt picture is taken from; every other page starts from the state this project can produce.
  const [deploy, setDeploy] = useState(
    () => deployFromHash(typeof window === 'undefined' ? '' : window.location.hash, SO101_EMBODIMENT) ?? initialState(SO101_EMBODIMENT),
  );
  // The station's own keys, declared in components/station-keys.ts: f for the fit, d for the deploy.
  useStationKeys('train', { f: () => setView('fit'), d: () => setView('deploy') });
  const takes = useMemo(() => takesFromHash(window.location.hash) ?? null, []);
  // A running attempt streams its takes; a capture feeds the same panel from a fixture, so
  // the surface being rendered is the surface that runs.
  const streamed = useLiveTakes(attempt?.state === 'running' ? attempt.plan.attemptId : null);
  // The rail's pip for this station: a fit is running, so there is something here to look at. It
  // is reported by the body that knows and cleared when the run ends or the station unmounts.
  const report = useReports((state) => state.report);
  useEffect(() => {
    report('train', streamed.running ? 'fit' : null);
    return () => report('train', null);
  }, [report, streamed.running]);

  useEffect(() => {
    setSeed(entryFromHash(window.location.hash));
  }, []);

  // A running attempt says how long it has been running, and that number has to move: a
  // clock stopped at the moment the page loaded is a stale number wearing a live face.
  useEffect(() => {
    if (attempt?.state !== 'running') return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [attempt?.state]);

  // The launcher is E2's half of step 26, and this is the one place the surface assumes
  // anything about it.
  //
  // Two different facts get two different sentences: a build with no launcher, and a
  // launcher that was reached and refused. Collapsing them would let a wired build wear
  // the sentence that means it was never wired, which is the same class of lie as
  // painting a running attempt with no process behind it.
  /**
   * Write the expectation onto the attempt, before anything runs.
   *
   * The record is what the brief reads after the number exists, so a failure here is a sentence on
   * this surface rather than a silent gap: an expectation nobody wrote is exactly the state the
   * brief has to be able to name.
   */
  const writeExpectation = (attemptIdToWrite: string): void => {
    if (typed === null || attemptIdToWrite === '') return;
    if (!Number.isFinite(typed.expectedRate) || !Number.isFinite(typed.tolerancePoints)) return;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.expectationWrite !== 'function') {
      setCheckRefusal('this build exposes no way to write an expectation, so none was recorded');
      return;
    }
    void bridge
      .expectationWrite({
        attemptId: attemptIdToWrite,
        change: typed.change ?? '',
        expectedRate: typed.expectedRate,
        tolerancePoints: typed.tolerancePoints,
        episodes: typed.episodes,
      })
      .catch((error: unknown) => setCheckRefusal(refusalSentence(error)));
  };

  const onStart = (candidate: AttemptView): void => {
    const launcher = (window.kepler as { launch?: Launcher } | undefined)?.launch;
    if (typeof launcher !== 'function') {
      setUnstarted(unwiredSentence(candidate.plan));
      return;
    }
    writeExpectation(candidate.plan.attemptId);
    // The rig is written before the run starts, because this is the only moment the machine is
    // the machine that ran it. A build with no rig channel still launches: the record then says
    // the machine is unknown rather than naming this one.
    const rig = (window.kepler as { recordRig?: (attemptId: string) => Promise<unknown> } | undefined)?.recordRig;
    if (typeof rig === 'function') {
      void rig(candidate.plan.attemptId).catch(() => undefined);
    }
    void launcher(candidate.plan)
      .then((started) => {
        setUnstarted(null);
        setAttempt(started);
      })
      .catch((reason: unknown) => setUnstarted(refusedSentence(candidate.plan, reason)));
  };

  /**
   * Ask the record to check the entry over the dataset the run would read.
   *
   * The local answer is the same arithmetic, so this is not where the number is computed: it is
   * where the expectation stops being the window's opinion and becomes a request against a folder.
   * A build with no folder open says so, because an expectation checked against nothing is a wish.
   */
  const checkExpectation = (entry: EntryInput): void => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.expectation !== 'function') {
      setCheckRefusal('this build exposes no channel to check an expectation');
      return;
    }
    if (datasetRoot === null) {
      setCheckRefusal('no dataset is open, so there is nothing to check this expectation against');
      return;
    }
    setCheckRefusal(null);
    void bridge
      .expectation({ root: datasetRoot, entry })
      .then((checked) => setCheckRefusal(checked.refusal?.sentence ?? null))
      .catch((error: unknown) => setCheckRefusal(refusalSentence(error)));
  };

  /**
   * Beta: with no project, no run, no watch and nothing launched, Train opens on its two actions as
   * Home's cards, with the plain command under them. The hypothesis form, Fit / Deploy, the service
   * fit, the shelf and the lanes are about a run, so they wait for one.
   */
  const starter =
    projectRoot === null && selected === null && watches.views.length === 0 && attempt === null && takes === null && !streamed.running && streamed.takes.length === 0;
  const openSheet = (selector: string): void => {
    const sheet = document.querySelector<HTMLDetailsElement>(selector);
    if (sheet !== null) sheet.open = true;
  };

  return (
    <section className="station train" aria-labelledby="station-title" data-station-body="train">
      {/* With the starter cards up, the two pills would say the same thing twice; the cards open the same sheets. */}
      <div className="station-head" data-train-head={starter ? 'starter' : 'run'}>
        <h1 className="station-title" id="station-title">
          {STATION.title}
        </h1>
        <FineTuneSheet />
        <WatchRunSheet onAdded={watches.refresh} />
      </div>
      <WatchList
        views={watches.views}
        onRemove={(id) => {
          void window.kepler?.watchRemove?.({ id }).then(watches.refresh);
        }}
      />

      {starter ? (
        <div className="train-starter" data-train-starter>
          <div className="loop-try-cards" role="list">
            <button
              type="button"
              role="listitem"
              className="loop-chip loop-card"
              data-train-start="finetune"
              title="Fine-tune a Hub model on a few demonstrations on a free Kaggle T4, then test it against the base on the same episodes"
              onClick={() => openSheet('[data-finetune]')}
            >
              <span className="loop-card-icon" aria-hidden="true">
                <SlidersHorizontal size={16} strokeWidth={1.6} />
              </span>
              <span className="loop-card-title">Fine-tune a model</span>
              <span className="loop-card-line">a Hub model on your demonstrations, on a free T4</span>
            </button>
            <button
              type="button"
              role="listitem"
              className="loop-chip loop-card"
              data-train-start="watch"
              title="Test every new checkpoint of a training run against the one before it, on the same episodes; a regression is called only when the interval says so"
              onClick={() => openSheet('[data-watch]')}
            >
              <span className="loop-card-icon" aria-hidden="true">
                <Eye size={16} strokeWidth={1.6} />
              </span>
              <span className="loop-card-title">Watch a training run</span>
              <span className="loop-card-line">each new checkpoint tested against the last</span>
            </button>
          </div>
          <RunBar />
          <div className="train-beside k-visually-hidden">
            <p className="fit-bill clamp-1" data-train-bill="unpriced">
              the bill for knowing is priced from a change, not from a launch · compose one in Code and its strip is
              priced over this folder's own attempts
            </p>
          </div>
        </div>
      ) : (
        <>
      {/* Launch: Deploy is a simulated SO-101 target, so a team that said it does not use LeRobot does not see it. */}
      {!showDeploy ? null : (
      <div className="code-views" role="tablist" aria-label="Train views">
        <button
          type="button"
          role="tab"
          className="code-view"
          aria-selected={view === 'fit'}
          data-train-view="fit"
          onClick={() => setView('fit')}
        >
          Fit
        </button>
        <button
          type="button"
          role="tab"
          className="code-view"
          aria-selected={view === 'deploy'}
          data-train-view="deploy"
          onClick={() => setView('deploy')}
        >
          Deploy
        </button>
      </div>
      )}

      {view === 'deploy' && showDeploy ? (
        <div data-train-view-body="deploy">
          <DeployStation
            state={deploy}
            onAction={(action) => {
              const intent: DeployIntent =
                action.kind === 'halt' ? { kind: 'halt', reason: 'a person pressed the stop on the mock target' } : action;
              setDeploy((current) => applyIntent(current, intent, SO101_EMBODIMENT));
            }}
          />
        </div>
      ) : (
        <div data-train-view-body="fit">
      <ExpectationBox
        attemptId={attemptId}
        referenceEpisodes={referenceEpisodes ?? NO_EPISODES}
        value={seed}
        onEntry={setTyped}
        onCheck={checkExpectation}
        checkRefusal={checkRefusal}
      />

      {/* A command a person pastes, composed into the argv the launcher runs, before any fit exists. */}
      <RunBar />

      <div className="train-launch">
        {/* No attempt yet is said by the Run card's empty field; a second card saying it was noise (K29). */}
        {attempt === null ? null : <LaunchPanel attempt={attempt} onStart={onStart} nowMs={nowMs} />}
        <div className="train-beside">
          {/*
            No price here, and the sentence says why rather than leaving a gap. The bill is priced
            from a change's shape — what it moves and the effect it is meant to find, over this
            folder's own finished attempts — so a number beside a launch would be a number about
            nothing. It used to be `BILL_FIXTURES.priced`, a fixture wearing the same strip as the
            Code station's real one, which is the one kind of fabrication this build cannot contain
            once somebody reads it as an estimate.
          */}
          <p
            className="fit-bill clamp-1 k-visually-hidden"
            data-train-bill="unpriced"
            title="The bill for knowing is priced from a change, not from a launch. Compose one in Code and its strip is priced over this folder's own attempts."
          >
            the bill for knowing is priced from a change, not from a launch · compose one in Code and its strip is
            priced over this folder's own attempts
          </p>
          <ExpectationGate
            attemptId={attemptId === '' ? null : attemptId}
            observed={observedFor(selected)}
            state={attempt?.state === 'running' ? 'running' : selected?.rate === null ? 'unscored' : 'finished'}
            referenceEpisodes={referenceEpisodes ?? NO_EPISODES}
          />
        </div>
      </div>

      {takes !== null ? (
        <TakesPanel takes={takes.takes} refusals={takes.refusals} live={takes.live ?? undefined} />
      ) : streamed.takes.length === 0 && !streamed.running ? null : (
        <TakesPanel
          takes={streamed.takes}
          refusals={streamed.refusals}
          live={{
            running: streamed.running,
            expected: streamed.expected,
            exitCode: streamed.exitCode,
            sawStart: streamed.sawStart,
            partial: streamed.partial,
          }}
        />
      )}

      {unstarted === null ? null : (
        <p className="launch-unstarted mono" data-unstarted>
          {unstarted}
        </p>
      )}

      {/* A fit and everything in flight are one surface: a person chooses a target, presses
          submit, and the row that appears in the same panel is the job. */}
      <details className="train-more" data-train-fit-disclosure>
        <summary className="train-more-summary">Fit on a service</summary>
        <FitPanel />
      </details>
      {/* The shelf sits under the fit because it is the same question one step later: what did the
          run leave on disk, and which of those can be picked up again. */}
      {resumed === null ? null : (
        <p className="fit-bill mono" data-resumed-from>
          {`resuming from ${resumed}`}
        </p>
      )}
      <ShelfPanel attemptRoot={shelfRoot} onResume={resumeFrom} />
      {/* 2.9: the run's own numbers and this machine's, on one axis, marks only. */}
      <LanesPanel attemptRoot={shelfRoot} />
        </div>
      )}
        </>
      )}
    </section>
  );
}
