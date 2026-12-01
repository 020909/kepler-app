import { useEffect, useMemo, useState, type JSX } from 'react';
import { STATIONS, type StationId } from '@renderer/design/shell';
import { availabilityOf, availabilityStateOf } from '@renderer/design/availability';
import { useKeplerStore } from '@renderer/state/store';
import { useReports, type PipKind } from '@renderer/state/reports';
import { useSelection } from '@renderer/state/selection';
import { StationGlyph } from './Glyphs';

/**
 * The rail: the loop first, then the six stations it composes. Labels are not decoration —
 * a glyph a person has to learn is a glyph they avoid.
 */
export function Rail(): JSX.Element {
  const station = useKeplerStore((state) => state.station);
  const setStation = useKeplerStore((state) => state.setStation);
  const fossils = useKeplerStore((state) => state.fossils);
  const dataset = useKeplerStore((state) => state.dataset);
  const verdicts = useKeplerStore((state) => state.verdicts);
  const { selected } = useSelection();
  const pips = useReports((state) => state.pips);
  const [raised, setRaised] = useState<StationId | null>(null);

  const availability = useMemo(
    () => availabilityStateOf({ fossils, dataset, verdicts }, selected ?? null),
    [fossils, dataset, verdicts, selected],
  );
  const shown = raised === null ? null : availabilityOf(raised, availability);

  useEffect(() => {
    if (raised === null) return;
    if (availabilityOf(raised, availability).live) setRaised(null);
  }, [raised, availability]);

  const renderStation = (candidate: (typeof STATIONS)[number]): JSX.Element => {
    const one = availabilityOf(candidate.id, availability);
    const pip: PipKind | undefined = pips[candidate.id];
    return (
      <button
        key={candidate.id}
        type="button"
        className={candidate.id === 'loop' ? 'rail-station rail-station-primary' : 'rail-station'}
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
        <span className="rail-label">{candidate.title}</span>
        {pip === undefined ? null : <span className="rail-pip" data-rail-pip={pip} />}
      </button>
    );
  };

  const primary = STATIONS.find((candidate) => candidate.id === 'loop');
  const rest = STATIONS.filter((candidate) => candidate.id !== 'loop');

  return (
    <nav className="rail" aria-label="Stations">
      {primary === undefined ? null : <div className="rail-stations">{renderStation(primary)}</div>}
      <p className="rail-group">Workbench</p>
      <div className="rail-stations">{rest.map(renderStation)}</div>
      {shown === null || shown.reason === null ? null : (
        <p className="rail-reason" role="status" data-rail-reason={raised ?? 'none'}>
          {shown.reason}
        </p>
      )}
    </nav>
  );
}
