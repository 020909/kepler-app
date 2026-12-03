import { useMemo, useState, type JSX } from 'react';
import { capabilityRows, unknownsOf, RESCAN_STEPS, type CapabilityEvidence, type CapabilityState, type ProjectFacts } from './capability';
import { ImportWizard } from './ImportWizard';
import { useWorkbench } from '@renderer/state/workbench';
import { useKeplerStore } from '@renderer/state/store';
import { readRoot } from '@renderer/state/open-folder';
import { STATIONS, type StationId } from '@renderer/design/shell';
import './project.css';

/**
 * The Project surface: what this folder can and cannot say, what to do next, and one rescan.
 *
 * Four rows, each with a source. The unknowns are listed together underneath, because they are the
 * answer to "why can I not do that yet" and a person should not have to collect them from four
 * places. The entry points are the stations that are live for this folder, each with the sentence
 * its own rail glyph would raise; rescan re-reads the four things the report is built from, once.
 */
export function ProjectSurface(props: {
  readonly facts?: Partial<ProjectFacts>;
  readonly onRescan?: () => void;
  readonly onImport?: ((summary: { readonly format: string; readonly values: Readonly<Record<string, string>>; readonly sentence: string }) => void) | undefined;
}): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const dataset = useKeplerStore((state) => state.dataset);
  const fossils = useKeplerStore((state) => state.fossils);
  const verdicts = useKeplerStore((state) => state.verdicts);
  const setStation = useKeplerStore((state) => state.setStation);
  const [rescanning, setRescanning] = useState(false);
  const [rescanNote, setRescanNote] = useState<string | null>(null);

  const facts: ProjectFacts = useMemo(
    () => ({
      root,
      dataset: dataset.status === 'ready' ? { episodes: dataset.index.info.totalEpisodes, source: `${dataset.index.root}/meta/info.json` } : null,
      evaluations: fossils.status === 'ready' ? fossils.index.evaluations.length : 0,
      checks:
        dataset.status === 'ready'
          ? { findings: verdicts.length, rules: verdicts.length === 0 ? 0 : verdicts.length, source: 'checks.json' }
          : null,
      ...props.facts,
    }),
    [root, dataset, fossils, verdicts, props.facts],
  );

  const rows = capabilityRows(facts);
  const unknowns = unknownsOf(rows);
  const counts: Record<CapabilityState, number> = {
    measured: rows.filter((row) => row.state === 'measured').length,
    unknown: rows.filter((row) => row.state === 'unknown').length,
    refused: rows.filter((row) => row.state === 'refused').length,
  };

  return (
    <section className="project-surface" data-project-surface>
      <header className="project-report-head">
        <h2 className="project-report-title">What this folder can say</h2>
        <p className="project-report-counts" data-project-counts>
          {counts.measured} measured · {counts.unknown} not known · {counts.refused} refused
        </p>
      </header>

      <ul className="project-rows" data-project-capabilities>
        {rows.map((row) => (
          <li className="project-row" key={row.label} data-project-capability={row.label} data-project-state={row.state}>
            <span className="project-row-label">{row.label}</span>
            <span className="project-row-state" data-project-state-word={row.state}>{stateWord(row.state)}</span>
            <span className="project-row-sentence">{row.sentence}</span>
            <span className="project-row-source" data-project-source={row.source}>{row.source}</span>
          </li>
        ))}
      </ul>

      {unknowns.length === 0 ? null : (
        <div className="project-unknowns" data-project-unknowns>
          <p className="project-unknowns-title">What would settle the rest</p>
          <ul className="project-unknown-list">
            {unknowns.map((row) => (
              <li key={row.label} data-project-unknown={row.label}>{row.label}: {row.source}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="project-jump-row">
      <div className="project-entry" role="group" aria-label="Entry points">
        {STATIONS.filter((station): station is (typeof STATIONS)[number] & { id: StationId } => station.id !== 'project').slice(0, 6).map((station) => (
          <button key={station.id} type="button" className="project-entry-button" data-project-entry={station.id} onClick={() => setStation(station.id)}>
            {station.title}
          </button>
        ))}
      </div>

      <div className="project-rescan">
        <button
          type="button"
          className="project-rescan-button"
          data-project-rescan
          disabled={rescanning || root === null}
          onClick={() => {
            setRescanning(true);
            setRescanNote(`Re-reading ${RESCAN_STEPS.join(', ')}.`);
            try {
              if (props.onRescan === undefined) {
                if (root !== null) void readRoot(root);
              } else {
                props.onRescan();
              }
            } finally {
              setRescanning(false);
            }
          }}
        >
          {rescanning ? 'Rescanning…' : 'Rescan'}
        </button>
        {rescanNote === null ? null : <p className="project-rescan-note" data-project-rescan-note role="status">{rescanNote}</p>}
      </div>
      </div>

      <ImportWizard onImport={props.onImport} />
    </section>
  );
}

export function stateWord(state: CapabilityState): string {
  if (state === 'measured') return 'measured';
  if (state === 'refused') return 'refused';
  return 'not known';
}

export type { CapabilityEvidence };
