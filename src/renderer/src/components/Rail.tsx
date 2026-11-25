import type { JSX } from 'react';
import { STATIONS } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { StationGlyph, ThemeGlyph } from './Glyphs';

export function Rail(): JSX.Element {
  const station = useKeplerStore((state) => state.station);
  const setStation = useKeplerStore((state) => state.setStation);
  const theme = useKeplerStore((state) => state.theme);
  const toggleTheme = useKeplerStore((state) => state.toggleTheme);

  const nextTheme = theme === 'dark' ? 'light' : 'dark';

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
      <div className="rail-foot">
        <button
          type="button"
          className="rail-station"
          aria-label={`Use the ${nextTheme} theme`}
          title={`Use the ${nextTheme} theme`}
          data-theme-toggle=""
          onClick={toggleTheme}
        >
          <ThemeGlyph />
        </button>
      </div>
    </nav>
  );
}
