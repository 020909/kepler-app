import { useEffect, useMemo, useState, type JSX } from 'react';
import { laneText, placeAt, readAt, type Lane, type LaneReport, type LaneWindow } from '../../../../shared/lanes';
import './lanes.css';

type LaneBridge = { readonly lanes?: (request: { attemptRoot: string; live: boolean }) => Promise<LaneReport> } | undefined;

function bridge(): LaneBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as LaneBridge;
}

const DASH = '\u2014';
/** How often a live run's panel asks for the machine's next readings. */
const TICK_MS = 2000;

/**
 * The lanes (spec 2.9 and 2.13): the run's numbers above, the machine's own below, one shared axis.
 *
 * Every mark is a sample at the timestamp it was taken. Nothing is interpolated, and at the readout
 * position a lane shows the nearest sample as a hollow marker when it is within one and a half frame
 * periods and an em dash when it is not — because a line drawn between two readings is a picture of
 * a moment that was never measured.
 *
 * The row that explains itself is the point of the whole panel: when the step time climbs while
 * utilisation falls, the panel turns the row amber and says `host bound, kernel launch` in the row's
 * own words, so the argument does not depend on a person noticing a shape.
 */
export function LanesPanel({ attemptRoot, at }: { attemptRoot: string | null; at?: number | null }): JSX.Element {
  const [report, setReport] = useState<LaneReport | null>(null);
  const [sentence, setSentence] = useState<string | null>(null);

  useEffect(() => {
    if (attemptRoot === null) {
      setReport(null);
      setSentence('Pick a run to see its metrics');
      return undefined;
    }
    const channel = bridge();
    if (typeof channel?.lanes !== 'function') {
      setSentence('this build cannot read lanes');
      return undefined;
    }
    let live = true;
    setSentence(null);
    const ask = (): void => {
      void channel
        .lanes!({ attemptRoot, live: true })
        .then((next) => {
          if (live) setReport(next);
        })
        .catch((reason: unknown) => {
          if (live) setSentence(`the lanes could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
        });
    };
    ask();
    const timer = setInterval(ask, TICK_MS);
    return () => {
      live = false;
      clearInterval(timer);
      void channel.lanes!({ attemptRoot, live: false }).catch(() => undefined);
    };
  }, [attemptRoot]);

  const lanes = report?.lanes ?? [];
  /**
   * The window is the run's own extent, and the machine's later readings sit beyond it without
   * widening it — otherwise a sampler that has been running for ten seconds past the last step
   * would stretch the axis and leave every lane of the run reading the em dash of a question
   * nobody asked.
   */
  const window = useMemo<LaneWindow>(() => (report === null ? { from: 0, to: 0 } : report.window), [report]);
  const verdict = report === null ? null : report.verdict;
  const readoutAt = at ?? window.to;
  const above = lanes.filter((lane) => lane.row === 'above');
  const below = lanes.filter((lane) => lane.row === 'below');

  const draw = (lane: Lane): JSX.Element => {
    const reading = readAt(lane, readoutAt, 1000 / 30);
    const amber = verdict?.state === 'host-bound' && (lane.id === 'step_s' || lane.id === 'gpu_util');
    return (
      <li key={lane.id} className={amber ? 'lane is-amber' : 'lane'} data-lane={lane.id} data-state={amber ? 'amber' : 'plain'}>
        <span className="lane-label">{lane.label}</span>
        <span className="lane-track">
          {lane.samples.map((sample) => {
            const x = placeAt(window, sample.t);
            return x === null ? null : (
              <span key={sample.t} className="lane-mark" style={{ left: `${x * 100}%` }} data-sample={sample.t} />
            );
          })}
          {reading.distanceMs === null ? null : (
            <span
              className={reading.hollow ? 'lane-nearest is-hollow' : 'lane-nearest'}
              data-hollow={reading.hollow ? 'true' : 'false'}
              data-distance={String(Math.round(reading.distanceMs))}
              style={{
                left: `${(placeAt(window, readoutAt) ?? 0) * 100}%`,
              }}
            />
          )}
        </span>
        <span className="lane-value mono" data-lane-value={lane.id} data-blank={reading.value === null ? 'true' : 'false'}>
          {laneText(lane, readoutAt, 1000 / 30)}
          {lane.unit === '' ? '' : ` ${lane.unit}`}
        </span>
      </li>
    );
  };

  return (
    <section
      className="lanes"
      aria-label="The lanes"
      data-lanes={report === null ? 'reading' : report.absence !== null ? 'empty' : 'drawn'}
      data-verdict={verdict?.state ?? 'unclear'}
    >
      <div className="lanes-head">
        <p className="lanes-title">Metrics and the machine</p>
        <p className="lanes-line" data-lanes-line title={sentence ?? report?.absence ?? verdict?.sentence ?? undefined}>
          {/* K31 (M6): an absent metrics file is one short line; the sentence with its path is on hover. */}
          {sentence ?? (report?.absence != null ? 'No per-step numbers for this run' : (verdict?.sentence ?? 'reading'))}
        </p>
      </div>

      {above.length === 0 ? null : <ol className="lanes-column">{above.map(draw)}</ol>}
      {below.length === 0 ? null : (
        <ol className="lanes-column lanes-machine" data-lanes-machine={String(below.length)}>
          {below.map(draw)}
        </ol>
      )}
      {report === null || report.absence !== null ? null : (
        <p className="lanes-window mono" data-lanes-window>
          {`${laneText({ id: 'window', label: 'window', row: 'below', unit: '', samples: [{ t: window.from, value: window.from / 1000 }, { t: window.to, value: window.to / 1000 }] }, window.from, 1000)} s to ${(window.to / 1000).toFixed(1)} s`}
        </p>
      )}
      {/* The legend explains the gaps in drawn lanes; with nothing drawn it explains nothing. */}
      {report === null || report.absence !== null ? null : (
        <p className="lanes-foot mono" data-lanes-foot title="no sample within one and a half frame periods: nothing is drawn between two readings">
          {`${DASH} no sample`}
        </p>
      )}
    </section>
  );
}
