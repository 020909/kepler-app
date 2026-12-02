import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import type { FossilEvaluation } from '../../../../shared/fossil';
import type { PairingReport } from '../../../../shared/pairing';
import { stationById } from '@renderer/design/shell';
import { intervalOf, pairFor, seedRange } from '@renderer/stations/brief/brief';
import { useKeplerStore } from '@renderer/state/store';
import { openFolderFlow } from '@renderer/state/open-folder';
import { scopeLine, useSelection } from '@renderer/state/selection';
import { useBeatReady } from '@renderer/state/beats';
import { PAIRED_EVENT, PLAYHEAD_EVENT } from '@renderer/state/keys';
import { refusalSentence } from '../../../../shared/refusal';
import { rowsOf } from '@renderer/state/episodes';
import { DesignBlock } from './DesignBlock';
import { membershipOf, type Membership } from '../../../../shared/design';
import { SamplePanel } from './SamplePanel';
import { BisectPanel, useBisectMembers } from './BisectPanel';
import { DivergencePanel } from './DivergencePanel';
import { AttributionPanel } from './AttributionPanelView';
import { CrossSimDoor } from './CrossSimDoor';
import { TrialPanel } from './TrialPanel';
import { designFromHash } from './design-fixtures';
import { selectionOf } from '@renderer/state/selection';
import { sampleRefusalSentence } from '../../../../shared/design.ts';
import type { SampleRead } from '../../../../main/sample/index.ts';
import { DesignForm } from './DesignForm';
import { ReconstructionPanel } from './ReconstructionPanel';
import type { DesignRecord } from '../../../../shared/design';
import { sampleRefFor } from './design-draft';
import type { AttributionRequest } from '../../../../shared/panels';
import {
  axisFor,
  barFor,
  refusalFor,
  sampleSizeSentence,
  stepPlayhead,
  verdictFrom,
  type Bar,
  type PairRefusal,
  type Verdict,
} from './compare';

const STATION = stationById('replay');

const PLAYHEAD_STEP = 0.02;

interface Pair {
  readonly candidate: FossilEvaluation;
  readonly baseline: FossilEvaluation;
}

function armLabel(evaluation: FossilEvaluation): string {
  const seeds = seedRange(evaluation) ?? 'no seeds';
  return `n=${evaluation.rollouts} \u00b7 seeds ${seeds}`;
}

/**
 * Two intervals on one axis, over the seeds both runs actually shared.
 *
 * Nothing here draws two percentages side by side and lets a reader assume they
 * share a sample. The pair is found in the index, checked against the prefix
 * rule, and then audited in the main process; when the audit refuses, the surface
 * prints the refusal and draws no bars at all.
 */
export function CompareStation(): JSX.Element {
  /** `B` opens the bisect over these, in the order the record holds them. */
  const bisectRequest = useBisectMembers();
  /**
   * The two artefacts the divergence ledger holds: the open folder, and the first two episodes its
   * index lists. Named from the record rather than from a picker, so the column always has a pair
   * the folder itself can prove, and it says so when the folder holds fewer than two.
   */
  const datasetIndex = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index : null));
  /** The two arms the trial pairs: the same scored attempts the bisect reads, first two in order. */
  const trialRequest = useMemo(
    () => ({
      root: bisectRequest.root,
      // The sample's own name: the record has no per-sample label yet, so the folder itself is it.
      sample: datasetIndex?.root !== undefined ? datasetIndex.root : 'the open folder',
      arms:
        bisectRequest.members.length >= 2
          ? { candidate: bisectRequest.members[0]!.file, baseline: bisectRequest.members[1]!.file }
          : null,
    }),
    [bisectRequest, datasetIndex],
  );
  const divergenceRequest = useMemo(
    () => ({
      root: datasetIndex?.root ?? null,
      episodes: (datasetIndex?.episodes ?? []).slice(0, 2).map((episode) => episode.index),
    }),
    [datasetIndex],
  );
  /**
   * The two runs an attribution is read from. A window named on the command line with
   * `attribution-failed` and `attribution-baseline` is asking for a specific pair of step logs;
   * otherwise the panel is empty and says which two logs it needs, in its own words.
   */
  const attributionRequest = useMemo<AttributionRequest>(() => {
    const params = new URLSearchParams((typeof window === 'undefined' ? '' : window.location.hash).replace(/^#/, ''));
    return {
      root: params.get('attribution-root') ?? datasetIndex?.root ?? null,
      failed: params.get('attribution-failed'),
      baseline: params.get('attribution-baseline'),
      ablations: params.get('attribution-ablations'),
    };
  }, [datasetIndex]);
  const fossils = useKeplerStore((state) => state.fossils);
  const [playhead, setPlayhead] = useState(0.5);
  const [answered, setAnswered] = useState(false);
  const [report, setReport] = useState<PairingReport | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);

  // The pair is anchored on the iteration in view: the candidate arm is one of its own
  // evaluations when that forms a prefix pair, and the folder's pair otherwise, with the
  // difference printed rather than implied.
  const { selected } = useSelection();
  // Replay's second mode: the judgement the record holds, under the pair the bars draw.
  const debug = useKeplerStore((state) => state.replayDebug);
  const verdicts = useKeplerStore((state) => state.verdicts);
  const judgement = verdicts.length === 0 ? null : verdicts[verdicts.length - 1]!;
  const anchored = useMemo(() => {
    if (fossils.status !== 'ready') return { pair: null, scoped: false };
    return pairFor(fossils.index.evaluations, selected);
  }, [fossils, selected]);
  const pair: Pair | null =
    anchored.pair === null
      ? null
      : { candidate: anchored.pair.slice, baseline: anchored.pair.whole };

  const refusal: PairRefusal | null = pair === null ? null : refusalFor(pair.candidate, pair.baseline);

  useEffect(() => {
    setReport(null);
    setUnavailable(null);
    setAnswered(false);
    if (fossils.status !== 'ready' || pair === null || refusal !== null) {
      return;
    }
    // The bridge's own name for this is `pair`, and the request names the arm ids
    // with either the index file or the root that produced them.
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    const pairings = (bridge as unknown as {
      pair?: (request: {
        candidateId: number;
        baselineId: number;
        indexFile?: string;
        root?: string;
      }) => Promise<PairingReport>;
    } | undefined)?.pair;
    if (typeof pairings !== 'function') {
      setUnavailable('this build exposes no paired audit, so no verdict can be computed from these files');
      return;
    }
    let cancelled = false;
    void pairings({
      candidateId: pair.candidate.id,
      baselineId: pair.baseline.id,
      ...(fossils.status === 'ready'
        ? { indexFile: fossils.index.indexFile, root: fossils.index.root }
        : {}),
    })
      .then((result) => {
        if (!cancelled) setReport(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) setUnavailable(refusalSentence(error));
      });
    return () => {
      cancelled = true;
    };
  }, [fossils, pair, refusal]);

  const verdict: Verdict | null = report === null ? null : verdictFrom(report);

  // Comma and period are the shell's keys, not this surface's. A listener on the key
  // itself would also hear it at Fit tempo, where it steps the iteration, and one press
  // would then move two things at once; so the keymap decides and tells this surface.
  useEffect(() => {
    const onStep = (event: Event): void => {
      const detail = (event as CustomEvent<{ direction?: 1 | -1 } | undefined>).detail;
      const direction = detail?.direction === -1 ? -1 : 1;
      setPlayhead((at) => stepPlayhead(at, direction * PLAYHEAD_STEP));
    };
    window.addEventListener(PLAYHEAD_EVENT, onStep);
    return () => window.removeEventListener(PLAYHEAD_EVENT, onStep);
  }, []);

  // `P` is the shell's key, not this surface's: it reaches here from the keymap so
  // it means the same thing from any station, and it toggles this verdict.
  useEffect(() => {
    const onPaired = (): void => setAnswered((was) => !was);
    window.addEventListener(PAIRED_EVENT, onPaired);
    return () => window.removeEventListener(PAIRED_EVENT, onPaired);
  }, []);

  const bars: { candidate: Bar | null; baseline: Bar | null; axis: ReturnType<typeof axisFor> | null } =
    useMemo(() => {
      if (pair === null || refusal !== null) {
        return { candidate: null, baseline: null, axis: null };
      }
      const candidateInterval = intervalOf(pair.candidate);
      const baselineInterval = intervalOf(pair.baseline);
      if (candidateInterval === null || baselineInterval === null) {
        return { candidate: null, baseline: null, axis: null };
      }
      // The axis is in percentage points; the estimate is a fraction.
      const candidatePoints = { low: candidateInterval.low * 100, high: candidateInterval.high * 100 };
      const baselinePoints = { low: baselineInterval.low * 100, high: baselineInterval.high * 100 };
      const axis = axisFor([candidatePoints, baselinePoints]);
      return {
        axis,
        candidate: barFor(axis, {
          id: `candidate-${pair.candidate.id}`,
          label: 'the fifty',
          rate: pair.candidate.rate,
          low: candidatePoints.low,
          high: candidatePoints.high,
          n: pair.candidate.rollouts,
          seeds: seedRange(pair.candidate),
        }),
        baseline: barFor(axis, {
          id: `baseline-${pair.baseline.id}`,
          label: 'the five hundred',
          rate: pair.baseline.rate,
          low: baselinePoints.low,
          high: baselinePoints.high,
          n: pair.baseline.rollouts,
          seeds: seedRange(pair.baseline),
        }),
      };
    }, [pair, refusal]);

  useBeatReady('compare', bars.candidate !== null && bars.baseline !== null);

  // The design and the sample the number was measured over. Until the record store
  // carries a design row for this evaluation, the block says so rather than inventing
  // one: a number with no design and a number designed badly are different facts.
  const recorded = useMemo(
    () => designFromHash(typeof window === 'undefined' ? '' : window.location.hash),
    [],
  );

  /**
   * The design the book holds for this sample, read through the channel.
   *
   * A capture may bring its own; otherwise this is the live path, and a folder with no design
   * written says so — a number with no design and a number designed badly are different facts.
   */
  const designRoot = useKeplerStore((state) =>
    state.dataset.status === 'ready' ? state.dataset.index.root : null,
  );
  const [written, setWritten] = useState<DesignRecord | null>(null);

  /**
   * The sample the corpus itself holds: this dataset's episodes' initial states, ordered by the
   * evaluation in view.
   *
   * It is read rather than named. A capture may still bring a sample through the hash — the frames
   * below are reproducible — but the live path reads the folder, and when it cannot, `sampleNote`
   * says which fact is missing instead of quietly showing the fixture. A fallback nobody can see is
   * the thing this row exists to prevent.
   */
  const evaluationFile = useKeplerStore((state) => {
    if (state.fossils.status !== 'ready') return null;
    const { selected } = selectionOf({
      fossils: state.fossils,
      claims: state.claims,
      runs: state.runs,
      iterationId: state.iterationId,
    });
    if (selected === null) return null;
    const newest = selected.evaluations[selected.evaluations.length - 1];
    return state.fossils.index.evaluations.find((one) => one.id === newest)?.file ?? null;
  });
  const [corpus, setCorpus] = useState<SampleRead | null>(null);
  const [sampleNote, setSampleNote] = useState<string | null>(null);
  /**
   * Which of the sample's states the evaluation actually covered, joined by the state's episode.
   *
   * The membership sentence used to come from the URL hash, which is a fixture wearing a record's
   * clothes. This reads the evaluation's own per-episode list and the sample's own states, and when
   * either is missing it says which one rather than printing a count nothing computed.
   */
  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipNote, setMembershipNote] = useState<string | null>(null);
  useEffect(() => {
    if (designRoot === null) {
      setCorpus(null);
      setSampleNote('no dataset is open, so there is no corpus to read a sample from');
      return;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.sample !== 'function') {
      setCorpus(null);
      setSampleNote('this build exposes no channel to read a sample from the corpus');
      return;
    }
    let live = true;
    void bridge
      .sample({ root: designRoot, evaluation: evaluationFile })
      .then((read) => {
        if (!live) return;
        setCorpus(read);
        setSampleNote(read.sample === null ? sampleRefusalSentence(read) : null);
      })
      .catch((error: unknown) => {
        if (!live) return;
        setCorpus(null);
        setSampleNote(refusalSentence(error));
      });
    return () => {
      live = false;
    };
  }, [designRoot, evaluationFile]);

  useEffect(() => {
    setMembership(null);
    setMembershipNote(null);
    if (corpus?.sample === null || corpus?.sample === undefined) return;
    if (fossils.status !== 'ready') {
      setMembershipNote('no lab folder is open, so no evaluation names the episodes in this number');
      return;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.outcomes !== 'function') {
      setMembershipNote('this build exposes no channel to read an evaluation\u2019s episodes');
      return;
    }
    let live = true;
    void bridge
      .outcomes(fossils.index.root)
      .then((read) => {
        if (!live) return;
        const evaluation = read.evaluations.find((one) => one.file === evaluationFile);
        if (evaluation === undefined) {
          setMembershipNote('no evaluation on this folder names the episodes this number was scored over');
          return;
        }
        if (evaluation.failed.length === 0) {
          setMembershipNote(evaluation.refusal ?? 'the evaluation names no episodes, so the sample covers nothing it measured');
          return;
        }
        setMembership(membershipOf(corpus.sample!, evaluation.failed.map(([episode]) => episode)));
      })
      .catch((error: unknown) => {
        if (live) setMembershipNote(refusalSentence(error));
      });
    return () => {
      live = false;
    };
  }, [corpus, evaluationFile, fossils]);

  useEffect(() => {
    if (designRoot === null) {
      setWritten(null);
      return;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.design !== 'function') return;
    let live = true;
    void bridge
      .design(sampleRefFor(designRoot))
      .then((held) => {
        if (live) setWritten(held);
      })
      .catch(() => {
        if (live) setWritten(null);
      });
    return () => {
      live = false;
    };
  }, [designRoot]);


  // An exclusion is a row in the record about an episode that still exists, so opening
  // it is navigation rather than a fetch. When the folder this window has open does not
  // contain the episode, the surface says that instead of selecting a different one.
  const [arrival, setArrival] = useState<string | null>(null);
  const openRecording = useCallback((episode: number) => {
    const state = useKeplerStore.getState();
    const rows = state.dataset.status === 'ready' ? rowsOf(state.dataset) : [];
    const position = rows.findIndex((row) => row.index === episode);
    if (position < 0) {
      setArrival(`episode ${episode} is not in the folder this window has open, so there is no recording to show for it`);
      return;
    }
    setArrival(null);
    state.select(position);
    state.setStation('visualise');
  }, []);

  return (
    <section
      className="station compare"
      aria-labelledby="station-title"
      data-compare={refusal !== null ? 'refused' : pair === null ? 'empty' : 'paired'}
    >
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {STATION.title}
        </h1>
        <p className="station-scope" data-compare-iteration={selected?.id ?? 'none'}>
          {`two evaluations of ${scopeLine(selected ?? null)}`}
        </p>
      </div>

      {debug ? (
        <section className="compare-debug" data-replay-debug={judgement === null ? 'no-judgement' : 'judged'}>
          <p className="compare-debug-label">Replay · debug</p>
          {judgement === null ? (
            <p className="compare-debug-line">
              no judgement has been recorded in this session, so there is nothing to replay against
            </p>
          ) : (
            <>
              <p className="compare-debug-line" data-debug-target={judgement.target.kind}>
                {`${judgement.target.kind} ${judgement.target.id} · ${judgement.value} · ${judgement.reason}`}
              </p>
              <p className="compare-debug-note">
                {`recorded by ${judgement.actor} at ${judgement.at}${judgement.supersedes === null ? '' : ', replacing an earlier judgement'} · W closes this`}
              </p>
            </>
          )}
        </section>
      ) : null}

      {/*
        Four ways this station has nothing to draw, and one way out of all four: another folder.
        Every one of them used to be a sentence with no control under it, so a person who landed
        here on a fresh launch could read what they needed and had no way to do it.
      */}
      {fossils.status !== 'ready' ? (
        <div className="standing">
          <p className="standing-label">Nothing read yet</p>
          <p className="standing-reason">
            Open a folder with two evaluations of the same seeds to compare them.
          </p>
          <button type="button" className="standing-escape" data-compare-open onClick={() => void openFolderFlow()}>
            Open a folder
          </button>
        </div>
      ) : pair === null ? (
        <div className="standing">
          <p className="standing-label">No pair to compare</p>
          <p className="standing-reason">
            No two evaluations in this folder share a starting seed, so no pair of them is one
            prefix of the other.
          </p>
          <button type="button" className="standing-escape" data-compare-open onClick={() => void openFolderFlow()}>
            Choose another folder
          </button>
        </div>
      ) : refusal !== null ? (
        <div className="standing" data-compare-refusal={refusal.code}>
          <p className="standing-label">Cannot compare these two</p>
          <p className="standing-reason">{refusal.message}</p>
          <p className="standing-action">Two intervals over different samples are not a comparison.</p>
          <button type="button" className="standing-escape" data-compare-open onClick={() => void openFolderFlow()}>
            Choose another folder
          </button>
        </div>
      ) : bars.axis === null ? (
        <div className="standing">
          <p className="standing-label">No interval to draw</p>
          <p className="standing-reason">Neither evaluation has rollouts to compute an interval from.</p>
          <button type="button" className="standing-escape" data-compare-open onClick={() => void openFolderFlow()}>
            Choose another folder
          </button>
        </div>
      ) : (
        <>
          <div className="compare-axis" data-axis-low={bars.axis.low} data-axis-high={bars.axis.high}>
            {bars.axis.ticks.map((tick) => (
              <span
                className="compare-tick mono"
                key={tick}
                style={{ left: `${((tick - bars.axis!.low) / (bars.axis!.high - bars.axis!.low)) * 100}%` }}
              >
                {tick}
              </span>
            ))}
          </div>

          <div className="compare-plot">
            {[bars.candidate, bars.baseline].map((bar, at) =>
              bar === null ? null : (
                <div className="compare-row" key={bar.id} data-arm={at === 0 ? 'candidate' : 'baseline'}>
                  <span className="compare-label">{bar.label}</span>
                  <div className="compare-track">
                    <div
                      className={at === 0 ? 'compare-bar is-narrow' : 'compare-bar'}
                      style={{ left: `${bar.left * 100}%`, width: `${bar.width * 100}%` }}
                      data-n={bar.n}
                      data-rate={bar.rate}
                    >
                      <span className="compare-handle is-low" />
                      <span className="compare-handle is-high" />
                    </div>
                    <span className="compare-playhead" style={{ left: `${playhead * 100}%` }} />
                  </div>
                  <span className="compare-number mono">{`${bar.rate.toFixed(1)}%`}</span>
                  <span className="compare-interval mono">
                    {`[${bar.low.toFixed(1)}, ${bar.high.toFixed(1)}] \u00b7 ${armLabel(at === 0 ? pair.candidate : pair.baseline)}`}
                  </span>
                </div>
              ),
            )}
          </div>

          {answered ? (
            verdict === null ? (
              <p className="compare-verdict mono" data-verdict="unavailable">
                {unavailable ?? 'the paired audit has not answered yet'}
              </p>
            ) : (
              <>
                <p className="compare-verdict mono" data-verdict={verdict.decided ? 'decided' : 'undecided'}>
                  {verdict.headline}
                </p>
                <p className="compare-detail mono">{verdict.detail}</p>
                <p className="compare-power mono" data-power={sampleSizeSentence(5)}>
                  {sampleSizeSentence(5)}
                </p>
              </>
            )
          ) : (
            <p className="compare-prompt mono">
              {`P \u00b7 whether these two can be told apart \u00b7 , and . move the playhead`}
            </p>
          )}
        </>
      )}

      <ReconstructionPanel root={designRoot} />

      {designRoot === null && recorded === null ? null : (
        <>
      <DesignBlock
        design={recorded?.design ?? written?.design ?? null}
        sampleCount={written?.sampleCount ?? (recorded === null ? null : recorded.sample.validity.count)}
        membership={membership ?? recorded?.membership ?? null}
        membershipNote={membershipNote}
        {...(recorded !== null || written !== null
          ? {}
          : {
              absentNote:
                designRoot === null
                  ? 'no dataset is open, so this number has no sample and no design to be read beside'
                  : 'no design was written for this sample: write one below, and the number is read with it from then on',
            })}
      />

      {recorded !== null ? (
        <SamplePanel sample={recorded.sample} onOpenRecording={openRecording} />
      ) : corpus?.sample ? (
        <>
          <SamplePanel sample={corpus.sample} onOpenRecording={openRecording} />
          <p className="sample-source mono" data-sample-source={corpus.evaluation === null ? 'unordered' : 'ordered'}>
            {corpus.evaluation === null
              ? 'read from this dataset’s own episodes, unordered: no evaluation on this folder has scored them'
              : `read from this dataset’s own episodes, ordered by the failures in ${corpus.evaluation}`}
          </p>
        </>
      ) : (
        <p className="sample-refusal mono" data-sample-refusal>
          {sampleNote ?? 'no sample could be read from this corpus'}
        </p>
      )}

        </>
      )}

      {/* `B`: the bisect, over the attempts the record holds in the order they happened. */}
      <BisectPanel request={bisectRequest} />

      {/* `V`: two episodes of the open folder held as one and stepped by event. */}
      <DivergencePanel request={divergenceRequest} />

      {/* Where the two part, and why: the divergence marker, the ranked causes and the evidence. */}
      <AttributionPanel request={attributionRequest} />

      {/* One model under two solver regimes: built and labelled since K8, and reachable from here. */}
      <CrossSimDoor />

      {/* `X`: the paired trial, one row per state per arm, blind until the row is scored. */}
      <TrialPanel request={trialRequest} />

      {designRoot === null ? null : (
        <DesignForm
        root={designRoot}
        sampleCount={corpus?.sample?.validity.count ?? null}
        onWritten={setWritten}
      />
      )}

      {arrival === null ? null : (
        <p className="sample-arrival mono" data-arrival>
          {arrival}
        </p>
      )}
    </section>
  );
}
