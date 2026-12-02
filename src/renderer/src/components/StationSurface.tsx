import type { JSX } from 'react';
import { stationById, type StationId } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { CodeStation } from '@renderer/stations/code/CodeStation';
import { CompareStation } from '@renderer/stations/compare/CompareStation';
import { EvaluateStation } from '@renderer/stations/compare/EvaluateStation';
import { DataStation } from '@renderer/stations/data/DataStation';
import { EpisodeStation } from '@renderer/stations/episode/EpisodeStation';
import { TrainStation } from '@renderer/stations/train/TrainStation';
import { LoopStation } from '@renderer/stations/loop/LoopStation';
import { RigBoard } from '@renderer/stations/record/RigPanel';
import { ProjectStation } from '@renderer/stations/project/ProjectStation';
import { dataSourceOf } from './data-source';
import { openFolderFlow } from '@renderer/state/open-folder';
import type { DatasetState } from '@renderer/state/episodes';

/**
 * The canvas belongs to the selected station. A station with a body of its own renders it; every
 * other station is empty in this build, and an empty station states why it is empty and what would
 * fill it instead of showing a blank plane.
 */
export function StationSurface(): JSX.Element {
  const station = stationById(useKeplerStore((state) => state.station));
  const behind = useKeplerStore((state) => state.stationBehind);
  const dataset = useKeplerStore((state) => state.dataset);

  // The Record is a layer over the window rather than a plane in it: a rig is recorded against
  // whatever the window is showing, so the station it covers stays there underneath. It is in the
  // rail's second position because the order is the product's argument, and it draws nothing of its
  // own yet because there is no rig to record — the robot agent arrives at step 18.
  if (station.id === 'record') {
    return (
      <div className="record-window" data-record-layer="record" data-record-behind={behind}>
        <div className="record-under" aria-hidden="true" inert>
          {bodyFor(behind, dataset)}
        </div>
        <section className="station record-layer" aria-labelledby="record-title" data-layer="record">
          <div className="station-head">
            <h1 className="station-title" id="record-title">
              {station.title}
            </h1>
          </div>
          {/* The board is the layer's content: nine cells over the rig, and the record behind them. */}
          <RigBoard />
        </section>
      </div>
    );
  }

  return bodyFor(station.id, dataset);
}

/** The station's own canvas, by id. One switch, so the layer and the plane cannot disagree. */
function bodyFor(station: StationId, dataset: DatasetState): JSX.Element {
  if (station === 'project') {
    return <ProjectStation />;
  }

  if (station === 'code') {
    return <CodeStation />;
  }

  // A launch has to ask what you expect before the number exists, and that question
  // belongs to the station that launches.
  if (station === 'train') {
    return <TrainStation />;
  }
  // The Data station reads the dataset the window has open: the same reader the episode table reads,
  // so the two surfaces are about one folder. With nothing open it is its own empty state, which
  // offers the three ways in rather than a blank plane.
  if (station === 'data') {
    return (
      <DataStation
        source={dataSourceOf(dataset)}
        onAction={(action) => {
          // Two of the three ways in are a route rather than a read: the import wizard is on
          // Project and the generator is the loop, so a button that says "import a rung" goes to
          // the surface that does it instead of sitting inert.
          if (action.kind === 'open-folder') void openFolderFlow();
          else if (action.kind === 'import') useKeplerStore.getState().setStation('project');
          else if (action.kind === 'generate') useKeplerStore.getState().setStation('loop');
        }}
      />
    );
  }

  if (station === 'visualise') {
    return <EpisodeStation />;
  }

  // The brief is the morning state: what finished, what changed because of it,
  // and which rows need a person. It lives on Evaluate because that is the
  // station whose question it is.
  if (station === 'evaluate') {
    return <EvaluateStation />;
  }

  // Replay is where two evaluations are read together: the same seeds, one axis,
  // one transport.
  if (station === 'replay') {
    return <CompareStation />;
  }

  // The loop is the call that composes the other six: a sentence in, nine steps watched,
  // and a claim a stranger can check.
  if (station === 'loop') {
    return <LoopStation />;
  }

  const one = stationById(station);
  return (
    <section className="station" aria-labelledby="station-title" data-station-body={one.id}>
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {one.title}
        </h1>
      </div>
      <div className="standing">
        <p className="standing-label">Nothing here yet</p>
        <p className="standing-reason">{one.title} reads nothing until there is something to read.</p>
        <p className="standing-action">
          <span className="action-name">{one.action}</span>
          {` \u00b7 arrives at ${one.arrivesAt}`}
        </p>
      </div>
    </section>
  );
}