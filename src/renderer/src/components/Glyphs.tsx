import type { JSX } from 'react';
import type { StationId } from '@renderer/design/shell';

const PATHS: Readonly<Record<StationId, readonly string[]>> = {
  // Chevrons: the source and its config, a pair.
  code: ['M6.25 4.75 3 8l3.25 3.25', 'M9.75 4.75 13 8l-3.25 3.25'],
  // The take: one shot, captured.
  record: ['M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Z'],
  // The fit: a loss coming down to its floor.
  train: ['M2.5 13.25h11', 'M3 4.25c2.3.5 3.3 3.4 4.2 5.2.9 1.8 2.4 2.9 4.3 2.9'],
  // The wall: four tiles, no layout heuristic.
  visualise: [
    'M4 2.75h3v4.5H4z',
    'M9 2.75h3v4.5H9z',
    'M4 8.75h3v4.5H4z',
    'M9 8.75h3v4.5H9z',
  ],
  // The playhead.
  replay: ['M6.5 5.75 10.5 8l-4 2.25z'],
  // The number and its interval.
  evaluate: ['M8 2.75v10.5', 'M5.25 2.75h5.5', 'M5.25 13.25h5.5', 'M6.25 8h3.5'],
};

export function StationGlyph({ station }: { station: StationId }): JSX.Element {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[station].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function ThemeGlyph(): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M8 2.75a5.25 5.25 0 1 0 0 10.5Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}
