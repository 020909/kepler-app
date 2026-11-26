import type { JSX } from 'react';
import { stationById } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { BriefStation } from '@renderer/stations/brief/BriefStation';
import { CodeStation } from '@renderer/stations/code/CodeStation';
import { CompareStation } from '@renderer/stations/compare/CompareStation';
import { EpisodeStation } from '@renderer/stations/episode/EpisodeStation';
import { TrainStation } from '@renderer/stations/train/TrainStation';
import { RigPanel } from '@renderer/stations/record/RigPanel';

/**
 * The canvas belongs to the selected station. A station with a body of its own
 * renders it; every other station is empty in this build, and an empty station
 * states why it is empty and what would fill it instead of showing a blank plane.
 */
export function StationSurface(): JSX.Element {
  const station = stationById(useKeplerStore((state) => state.station));

  if (station.id === 'code') {
    return <CodeStation />;
  }

  // A launch has to ask what you expect before the number exists, and that question
  // belongs to the station that launches.
  if (station.id === 'train') {
    return <TrainStation />;
  }

  // The Record station is the rig's: a board of cells before a take, and the record behind it.
  if (station.id === 'record') {
    return <RigPanel />;
  }

  if (station.id === 'visualise') {
    return <EpisodeStation />;
  }

  // The brief is the morning state: what finished, what changed because of it,
  // and which rows need a person. It lives on Evaluate because that is the
  // station whose question it is.
  if (station.id === 'evaluate') {
    return <BriefStation />;
  }

  // Replay is where two evaluations are read together: the same seeds, one axis,
  // one transport.
  if (station.id === 'replay') {
    return <CompareStation />;
  }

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
