import type { JSX } from 'react';
import { stationById, type StationId } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { CodeStation } from '@renderer/stations/code/CodeStation';
import { CompareStation } from '@renderer/stations/compare/CompareStation';
import { EvaluateStation } from '@renderer/stations/compare/EvaluateStation';
import { DataStationLive } from '@renderer/stations/data/DataLive';
import { EpisodeStation } from '@renderer/stations/episode/EpisodeStation';
import { TrainStation } from '@renderer/stations/train/TrainStation';
import { LoopStation } from '@renderer/stations/loop/LoopStation';
import { RigBoard } from '@renderer/stations/record/RigPanel';
import { ProjectStation } from '@renderer/stations/project/ProjectStation';
import { requestArrival } from '@renderer/state/arrival';
import { openFolderFlow } from '@renderer/state/open-folder';
import type { DatasetState } from '@renderer/state/episodes';

/**
 * The canvas belongs to the selected station.
 *
 * Every station has a body, and the map from id to body is exhaustive in the type: `bodyFor` takes
 * the eight stations that draw a plane, and the Record is the ninth but a layer over whichever one
 * is behind it. There used to be a fallback here — a heading and a sentence with no control, for a
 * station that had no body — and it was the last place the shell could put a bare sentence on screen.
 * Deleting it is what makes "every station's first state offers a control" a fact rather than a
 * coincidence of which stations happened to be built.
 */
/**
 * Home stays mounted behind every other page, in the same place in the tree, so a conversation with the
 * agent keeps streaming while a person looks at Data or Code; the sidebar and status bar show it
 * working and take them back with one press. Hidden and inert while another page is in front.
 */
export function StationSurface(): JSX.Element {
  const id = useKeplerStore((state) => state.station);
  const onHome = id === 'loop';
  return (
    <>
      {onHome ? null : <StationBody />}
      <div className="station-keep" data-station-keep={onHome ? 'shown' : 'kept'} hidden={!onHome} inert={onHome ? undefined : true}>
        <LoopStation />
      </div>
    </>
  );
}

function StationBody(): JSX.Element {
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
          {/*
            The layer sits over a plane. A stored `stationBehind` of `record` would be a layer over
            itself — the same bare sentence the old fallback drew — so the Project station is what a
            window with no plane of its own shows.
          */}
          {bodyFor(behind === 'record' ? 'project' : behind, dataset)}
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

/**
 * The station's own canvas, by id. One switch, so the layer and the plane cannot disagree.
 *
 * `Exclude<StationId, 'record'>` is the whole check: a station added to the rail fails to compile
 * here until it has a body, which is how this file stopped being able to render an empty plane.
 */
function bodyFor(station: Exclude<StationId, 'record'>, dataset: DatasetState): JSX.Element {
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
      <DataStationLive
        dataset={dataset}
        onRoute={(action) => {
          // Two of the three ways in are a route rather than a read: the import wizard is on
          // Project and the generator is the loop, so a button that says "import a rung" goes to
          // the surface that does it instead of sitting inert.
          if (action.kind === 'open-folder') void openFolderFlow();
          else if (action.kind === 'open-at' && action.episode !== undefined) {
            requestArrival(action.episode, action.seconds ?? 0, action.flag ?? null);
            useKeplerStore.getState().setStation('visualise');
          } else if (action.kind === 'example') {
            void window.kepler?.exampleDatasets?.().then((found) => {
              const ros = found.find((one) => one.name.startsWith('ros2'));
              if (ros !== undefined) void useKeplerStore.getState().openDataset(ros.path);
            });
          } else if (action.kind === 'import') useKeplerStore.getState().setStation('project');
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

  return assertEveryStationHasABody(station);
}

/**
 * The compiler's proof that the chain above covers the rail, written as a function so it can be
 * called: `station` is `never` at that point, and adding a station without a body fails here.
 */
function assertEveryStationHasABody(station: never): JSX.Element {
  throw new Error(`the rail named a station with no body: ${String(station)}`);
}
