import type { JSX } from 'react';
import { STATIONS } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { StationGlyph } from './Glyphs';

export function Rail(): JSX.Element {
  const station = useKeplerStore((state) => state.station);
  const setStation = useKeplerStore((state) => state.setStation);

  return (
    <nav className="rail" aria-label="Stations">
      <div className="rail-stations">
        {STATIONS.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            className="rail-station"
            aria-current={candidate.id === station}
            aria-label={candidate.title}
            title={candidate.title}
            data-station={candidate.id}
            onClick={() => setStation(candidate.id)}
          >
            <StationGlyph station={candidate.id} />
          </button>
        ))}
      </div>
    </nav>
  );
}
