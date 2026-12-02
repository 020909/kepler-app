import type { JSX } from 'react';
import type { StationId } from '@renderer/design/shell';

const PATHS: Readonly<Record<StationId, readonly string[]>> = {
  project: ['M2.5 4.5h11v8h-11z', 'M2.5 4.5 8 2l5.5 2.5'],
  code: ['M5.5 4.5 2 8l3.5 3.5', 'M10.5 4.5 14 8l-3.5 3.5'],
  record: ['M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z', 'M10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'],
  train: ['M2 13.5h12', 'M3 11l3-4 2.5 2L13 3.5'],
  data: ['M2.5 3.5c0-1 2.5-1.5 5.5-1.5s5.5.5 5.5 1.5v9c0 1-2.5 1.5-5.5 1.5s-5.5-.5-5.5-1.5z', 'M2.5 8c0 1 2.5 1.5 5.5 1.5s5.5-.5 5.5-1.5'],
  visualise: ['M2.5 2.5h4.5v4.5H2.5z', 'M9 2.5h4.5v4.5H9z', 'M2.5 9h4.5v4.5H2.5z', 'M9 9h4.5v4.5H9z'],
  replay: ['M5 3.5v9l7.5-4.5z'],
  evaluate: ['M6 8.5l1.5 1.5L10.5 6.5', 'M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z'],
  loop: ['M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5h-3v-4h-4v4H3a.5.5 0 0 1-.5-.5z'],
};

export function StationGlyph({ station }: { station: StationId }): JSX.Element {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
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