import type { JSX } from 'react';
import { stationById } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';

/**
 * The canvas belongs to the selected station. Every station in this build is
 * empty, and an empty station states why it is empty and what would fill it
 * instead of showing a blank plane.
 */
export function StationSurface(): JSX.Element {
  const station = stationById(useKeplerStore((state) => state.station));

  return (
    <section className="station" aria-labelledby="station-title" data-station-body={station.id}>
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {station.title}
        </h1>
        <p className="station-statement">{station.statement}</p>
      </div>
      <div className="standing">
        <p className="standing-label">Nothing here yet</p>
        <p className="standing-reason">
          {station.title} reads nothing until there is something to read.
        </p>
        <p className="standing-action">
          <span className="action-name">{station.action}</span>
          {` \u00b7 arrives at ${station.arrivesAt}`}
        </p>
      </div>
    </section>
  );
}
