import { useEffect, useMemo, useState, type JSX } from 'react';
import { STATIONS, type StationId } from '@renderer/design/shell';
import { availabilityOf, availabilityStateOf } from '@renderer/design/availability';
import { useKeplerStore } from '@renderer/state/store';
import { useReports, type PipKind } from '@renderer/state/reports';
import { useSelection } from '@renderer/state/selection';
import { StationGlyph } from './Glyphs';

/**
 * The rail: the six stations in the order the product argues them, then the loop that composes
 * them from a sentence, and the dimming that says why one of them is dark.
 *
 * A dimmed glyph is not a disabled button with no explanation. Hovering or focusing it raises the
 * sentence that says what would make the station live and what to do now — `no evaluation of #412
 * yet · run one, or press E to build a set from the last fit` — and the same sentence is what the
 * keyboard prints when a digit reaches a station whose context is not there. One rule, two ways in.
 *
 * The pip is three pixels at the top right and it is only ever set by the station that knows: a fit
 * running, a capture session attached, a claim unsigned. The rail does not infer it, because a pip
 * inferred from "something is in the store" lights on every folder and stops meaning anything.
 */
export function Rail(): JSX.Element {
  const station = useKeplerStore((state) => state.station);
  const setStation = useKeplerStore((state) => state.setStation);
  const fossils = useKeplerStore((state) => state.fossils);
  const dataset = useKeplerStore((state) => state.dataset);
  const verdicts = useKeplerStore((state) => state.verdicts);
  const { selected } = useSelection();
  const pips = useReports((state) => state.pips);

  const availability = useMemo(
    () =>
      availabilityStateOf({ fossils, dataset, verdicts }, selected ?? null),
    [fossils, dataset, verdicts, selected],
  );

  // Which station is showing its sentence, if any. Hover and focus both count, because a keyboard
  // user reaches the same question by tabbing into a dimmed glyph.
  const [raised, setRaised] = useState<StationId | null>(null);
  const shown = raised === null ? null : availabilityOf(raised, availability);

  // A station that becomes live while its sentence is up should not keep a sentence about a dark
  // station, and a station that goes dark under the cursor should raise one without a second hover.
  useEffect(() => {
    if (raised === null) return;
    if (availabilityOf(raised, availability).live) setRaised(null);
  }, [raised, availability]);

  return (
    <nav className="rail" aria-label="Stations">
      <div className="rail-stations">
        {STATIONS.map((candidate) => {
          const one = availabilityOf(candidate.id, availability);
          const pip: PipKind | undefined = pips[candidate.id];
          return (
            <button
              key={candidate.id}
              type="button"
              className="rail-station"
              aria-current={candidate.id === station}
              aria-label={candidate.title}
              aria-disabled={one.live ? undefined : true}
              data-station={candidate.id}
              data-live={one.live ? 'yes' : 'no'}
              data-pip={pip ?? 'none'}
              title={one.reason ?? candidate.title}
              onClick={() => setStation(candidate.id)}
              onMouseEnter={() => setRaised(one.live ? null : candidate.id)}
              onMouseLeave={() => setRaised((current) => (current === candidate.id ? null : current))}
              onFocus={() => setRaised(one.live ? null : candidate.id)}
              onBlur={() => setRaised((current) => (current === candidate.id ? null : current))}
            >
              <StationGlyph station={candidate.id} />
              {pip === undefined ? null : <span className="rail-pip" data-rail-pip={pip} />}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="rail-tool"
        data-rail-tool="agent"
        aria-label="Agent"
        title="Agent (⌘J)"
        onClick={() => useKeplerStore.getState().setOperationOpen(true)}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="M3.5 4.5h13v9h-8l-5 4v-13z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      </button>
      {shown === null || shown.reason === null ? null : (
        <p className="rail-reason" role="status" data-rail-reason={raised ?? 'none'}>
          {shown.reason}
        </p>
      )}
    </nav>
  );
}
