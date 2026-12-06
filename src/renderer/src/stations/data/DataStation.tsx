import { useMemo, useState, type JSX } from 'react';
import type { DatasetQuality, EpisodeQuality } from '../../../../main/data/quality.ts';
import { Database, FolderOpen, Import, Radio, Sparkles, type LucideIcon } from 'lucide-react';
import './data.css';
import { HubImport } from './HubImport';
import { useDatasetStats } from './data-stats';
import {
  NO_FILTER,
  applyFilter,
  auditRows,
  corruptIndex,
  emptyCopy,
  histogram,
  previewSlice,
  readImport,
  tagsOf,
  visibleWindow,
  type DataFinding,
  type DataSource,
  type Filter,
} from './data';

/**
 * The Data station: what is in this dataset, what the checks found in it, and exactly what a fit
 * would read if it started now.
 *
 * The station is a view over a record, not a browser over a folder: it draws what a reader found and
 * offers four actions — filter, exclude, slice, import — and every one of them names its consequence
 * before it happens. `simulated` appears nowhere here because nothing on this surface is a simulation:
 * the episodes are real files on this machine and the audit is arithmetic over their own rows.
 *
 * The list is virtualised because a dataset is not twenty episodes: a thousand rows in the DOM is a
 * surface that takes a second to paint, so only the window in view is rendered and the count above it
 * carries the rest.
 */

/** Rows drawn either side of the visible window, so a fast scroll does not show blank lines. */
const OVERSCAN = 2;
const ROW_HEIGHT = 44;
const VIEWPORT = 528;

export interface DataAction {
  readonly kind: 'open-folder' | 'example' | 'generate' | 'import' | 'save-slice' | 'exclude' | 'new-version' | 'open-at';
  /** Launch: seconds into the episode, when the action opens it there. */
  readonly seconds?: number;
  /** The slice, when the action is saving one. */
  readonly episodes?: readonly number[];
  /** The excluded episode, when the action is an exclusion. */
  readonly episode?: number;
  /** The quality flag the exclusion was made for, so the ledger names its reason. */
  readonly flag?: string | null;
}

export interface DataStationProps {
  readonly source: DataSource;
  /** Undefined in a test or a preview: an action with no handler is drawn and inert, never hidden. */
  readonly onAction?: (action: DataAction) => void;
  /** The files an import wizard was pointed at. Null until the wizard is opened. */
  readonly importFiles?: readonly string[] | null;
  /** K31 (M2): every episode measured and ranked worst first, or null while it is read. */
  readonly quality?: DatasetQuality | null;
  /** The sentence the last action answered with. */
  readonly notice?: string | null;
  /** Compare this dataset with another folder; absent where there is nothing to compare. */
  readonly onCompare?: (() => void) | undefined;
  /** What the page adds under the station: the dataset diff, when one was asked for. */
  readonly footer?: JSX.Element | null;
  /** Beta: false when the frame audit does not read this format (it reads LeRobot v3); the section is then not drawn. */
  readonly audited?: boolean;
}

/** One glyph per way in, so the three cards read at a glance. */
const WAY_ICONS: Readonly<Record<string, LucideIcon>> = { 'open-folder': FolderOpen, example: Radio, import: Import, generate: Sparkles };

export function DataStation({ source, onAction, importFiles = null, quality = null, notice = null, onCompare, footer = null, audited = true }: DataStationProps): JSX.Element {
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  /** Launch: the ranking is the point of this screen, so it opens worst first. */
  const [worstFirst, setWorstFirst] = useState(true);
  const flaggedCount = quality === null ? 0 : quality.episodes.filter((entry) => entry.flags.length > 0).length;
  const unit = quality !== null && /recordings/.test(quality.line) ? 'recordings' : 'episodes';
  const ranked = useMemo(() => new Map<number, { rank: number; quality: EpisodeQuality }>((quality?.episodes ?? []).map((entry, rank) => [entry.episode, { rank, quality: entry }])), [quality]);
  /** One distribution per recorded joint, read from the first episode; empty until it answers. */
  const stats = useDatasetStats(source);
  const [scrollTop, setScrollTop] = useState(0);
  const [excluded, setExcluded] = useState<readonly number[]>([]);

  const episodes = source.status === 'ready' ? source.episodes.filter((episode) => !excluded.includes(episode.index)) : [];
  const filtered = useMemo(() => applyFilter(episodes, filter), [episodes, filter]);
  /** K31: with no outcome recorded anywhere, an Outcome column and its filters would show nothing but dashes. */
  const hasOutcomes = useMemo(() => episodes.some((episode) => episode.success !== null), [episodes]);
  /** One task for every episode is said once in the filter chip, not again on every row. */
  const oneTask = useMemo(() => new Set(episodes.map((episode) => episode.tags.join(' · '))).size <= 1, [episodes]);
  /** Worst first: the quality ranking's order, flagged episodes on top, the rest as they were. */
  const selected = useMemo(
    () => (worstFirst ? [...filtered].sort((a, b) => (ranked.get(a.index)?.rank ?? 1e9) - (ranked.get(b.index)?.rank ?? 1e9)) : filtered),
    [filtered, ranked, worstFirst],
  );
  const window = visibleWindow({ rows: selected.length, scrollTop, viewportHeight: VIEWPORT, rowHeight: ROW_HEIGHT, overscan: OVERSCAN });
  const findings = source.status === 'ready' ? source.findings : [];

  if (source.status === 'empty') {
    const copy = emptyCopy();
    return (
      <section className="station data-station" data-data-state="empty" aria-labelledby="data-title">
        <header className="station-head">
          <h1 className="station-title" id="data-title">
            Data
          </h1>
          <HubImport />
        </header>
        <div className="data-empty">
          <span className="empty-icon" aria-hidden="true">
            <Database size={20} strokeWidth={1.5} />
          </span>
          <p className="standing-label data-empty-title">{copy.headline}</p>
          <ul className="data-ways">
            {copy.ways.map((way) => {
              const Glyph = WAY_ICONS[way.action] ?? FolderOpen;
              return (
                <li key={way.action} className="data-way">
                  <button type="button" className="data-way-card" data-way={way.action} onClick={() => onAction?.({ kind: way.action as DataAction['kind'] })}>
                    <span className="data-way-icon" aria-hidden="true">
                      <Glyph size={16} strokeWidth={1.5} />
                    </span>
                    <span className="data-way-label">{way.label}</span>
                    <span className="data-way-sentence">{way.sentence}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    );
  }

  if (source.status === 'error') {
    const reading = corruptIndex(source.file);
    return (
      <section className="station data-station" data-data-state="error" aria-labelledby="data-title">
        <header className="station-head">
          <h1 className="station-title" id="data-title">
            Data
          </h1>
        </header>
        <div className="data-error" role="alert">
          {/* The file's name on screen and its whole path on hover: a path is a fact, not a heading. */}
          <p className="data-error-file" data-error-file={reading.file} title={reading.file}>
            {reading.file.split(/[\\/]/).filter((part) => part !== '').pop() ?? reading.file}
          </p>
          <p className="data-error-sentence">{source.sentence}</p>
          <div className="data-error-actions">
            {reading.actions.map((action) => (
              <button
                key={action.action}
                type="button"
                className="data-action"
                data-error-action={action.action}
                title={action.sentence}
                onClick={() => onAction?.({ kind: action.action === 'exclude' ? 'exclude' : 'open-folder' })}
              >
                {action.label}
              </button>
            ))}
          </div>
          <ul className="data-ways">
            {reading.actions.map((action) => (
              <li key={`${action.action}-sentence`} className="data-way">
                <span className="data-way-sentence" data-error-sentence={action.action}>
                  {`${action.label}: ${action.sentence}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  const importReading = importFiles === null ? null : readImport(importFiles);
  const slice = previewSlice(source.dataset.id, selected);
  const tags = tagsOf(episodes);
  const audit = auditRows(findings);

  return (
    <section className="station data-station" data-data-state="ready" aria-labelledby="data-title">
      <header className="station-head">
        <h1 className="station-title" id="data-title">
          Data
        </h1>
        <p className="data-identity" data-dataset-id={source.dataset.id} title={source.dataset.id}>
          {/* What is known, once; what is not is left out rather than printed as "unnamed". */}
          {[
            source.dataset.id.split('/').filter(Boolean).pop() ?? source.dataset.id,
            source.dataset.format,
            `${source.dataset.episodes} episode${source.dataset.episodes === 1 ? '' : 's'}`,
            source.dataset.fps === null ? null : `${source.dataset.fps} fps`,
            source.dataset.robot,
            source.dataset.licence,
          ]
            .filter((part): part is string => typeof part === 'string' && part !== '' && part !== 'unknown')
            .join(' · ')}
        </p>
        <div className="data-head-actions">
          {onCompare === undefined ? null : (
            <button type="button" className="model-test-pill" data-data-compare="" title="Compare this dataset with another folder: episodes added and removed, features that shifted, quality on each side" onClick={onCompare}>
              Compare with…
            </button>
          )}
          <HubImport />
        </div>
      </header>

      <div className="data-filters" role="group" aria-label="Filter episodes">
        {(hasOutcomes ? (['all', 'success', 'failure'] as const) : ([] as const)).map((outcome) => (
          <button
            key={outcome}
            type="button"
            className="data-filter"
            aria-pressed={filter.outcome === outcome}
            data-filter-outcome={outcome}
            onClick={() => setFilter({ ...filter, outcome })}
          >
            {outcome === 'all' ? 'All' : outcome === 'success' ? 'Success' : 'Failure'}
          </button>
        ))}
        {tags.map((tag) => (
          <button
            key={tag}
            type="button"
            className="data-filter"
            aria-pressed={filter.tag === tag}
            data-filter-tag={tag}
            onClick={() => setFilter({ ...filter, tag: filter.tag === tag ? null : tag })}
          >
            {tag}
          </button>
        ))}
        <button
          type="button"
          className="data-filter"
          aria-pressed={worstFirst}
          data-filter-worst=""
          disabled={quality === null}
          title={quality?.sentence ?? 'Measuring every episode'}
          onClick={() => setWorstFirst(!worstFirst)}
        >
          Worst first
        </button>
        <details className="data-more" data-data-more>
          <summary className="data-more-summary">More filters</summary>
          <div className="data-more-body">
        <label className="data-filter-number">
          Min length
          <input
            type="number"
            min={0}
            value={filter.minLength ?? ''}
            data-filter-min-length=""
            onChange={(event) => setFilter({ ...filter, minLength: event.target.value === '' ? null : Number(event.target.value) })}
          />
        </label>
        <label className="data-filter-number">
          Skew above, ms
          <input
            type="number"
            min={0}
            step={1}
            value={filter.skewAboveMs ?? ''}
            data-filter-skew=""
            onChange={(event) => setFilter({ ...filter, skewAboveMs: event.target.value === '' ? null : Number(event.target.value) })}
          />
        </label>
          </div>
        </details>
      </div>

      {/* Launch, moment 1: the verdict first, as a sentence; the rows below are the evidence. */}
      {quality === null ? (
        <p className="data-verdict is-measuring" data-data-verdict="measuring">Measuring every episode…</p>
      ) : (
        <p className="data-verdict" data-data-verdict={flaggedCount} title={quality.sentence}>
          {flaggedCount === 0
            ? `No problems found in ${quality.episodes.length} ${unit}`
            : `${flaggedCount} of ${quality.episodes.length} ${unit} need a look`}
          {flaggedCount === 0 ? null : <span className="data-verdict-hint"> · click one to see the moment</span>}
        </p>
      )}
      <div className="data-columns">
        <div className="data-list" data-rows={selected.length} data-outcomes={hasOutcomes ? 'some' : 'none'}>
          <div className="data-list-head">
            <span>Episode</span>
            <span>Length</span>
            {hasOutcomes ? <span>Outcome</span> : null}
            <span>Quality</span>
          </div>
          <div
            className="data-list-window"
            // Beta: a short dataset's list ends at its last row instead of leaving an empty card.
            style={{ height: Math.min(VIEWPORT, Math.max(1, selected.length) * ROW_HEIGHT) }}
            data-window-start={window.start}
            data-window-end={window.end}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            <div style={{ height: `${selected.length * ROW_HEIGHT}px`, position: 'relative' }}>
              {selected.slice(window.start, window.end).map((episode, offset) => (
                <div
                  key={episode.index}
                  className="data-row"
                  data-episode-row={episode.index}
                  data-flagged={(ranked.get(episode.index)?.quality.flags.length ?? 0) > 0 ? 'yes' : undefined}
                  onClick={(event) => {
                    // The whole flagged row opens its moment; the Exclude button keeps its own click.
                    if ((event.target as HTMLElement).closest('button') !== null) return;
                    const worst = ranked.get(episode.index)?.quality.flags[0];
                    if (worst !== undefined) onAction?.({ kind: 'open-at', episode: episode.index, seconds: worst.at ?? 0, flag: `${worst.line}${worst.at === undefined || worst.at < 0.05 ? '' : ` at ${worst.at.toFixed(1)} s`}` });
                  }}
                  style={{ position: 'absolute', top: `${(window.start + offset) * ROW_HEIGHT}px`, height: ROW_HEIGHT, left: 0, right: 0 }}
                >
                  <span className="data-row-episode">
                    <span className="data-row-index" aria-hidden="true">{episode.index}</span>
                    <span className="data-row-name">
                      <span className="data-row-title">{`Episode ${episode.index}`}</span>
                      {episode.tags.length === 0 || oneTask ? null : <span className="data-row-sub clamp-1">{episode.tags.join(' · ')}</span>}
                    </span>
                  </span>
                  <span className="data-row-frames">
                    <span className="data-row-strong">{episode.length}</span>
                    <span className="data-row-unit">{source.dataset.fps === null ? 'frames' : `${(episode.length / source.dataset.fps).toFixed(1)} s`}</span>
                  </span>
                  {!hasOutcomes ? null : (
                  <span className="data-row-outcome">
                    {episode.success === null ? (
                      <span className="unmeasured" title="Outcome not recorded">
                        outcome not recorded
                      </span>
                    ) : (
                      <span className="data-pill" data-tone={episode.success ? 'pass' : 'fail'}>
                        {episode.success ? 'Reached' : 'Missed'}
                      </span>
                    )}
                  </span>
                  )}
                  <QualityCell entry={ranked.get(episode.index)?.quality ?? null} measured={quality !== null} onExclude={(flag) => onAction?.({ kind: 'exclude', episode: episode.index, flag })} onOpen={(seconds, why) => onAction?.({ kind: 'open-at', episode: episode.index, seconds, flag: why })} />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="data-audit" data-audit-rows={audit.length}>
          {!audited ? null : <><h2 className="data-heading">Audit</h2>
          {audit.length === 0 ? (
            <p className="data-none" title="No finding fired on this dataset. A clean audit is a hygiene result, not a sampling guarantee.">No findings</p>
          ) : (
            <table className="data-audit-table">
              <thead>
                <tr>
                  <th scope="col">code</th>
                  <th scope="col">severity</th>
                  <th scope="col">episode</th>
                  <th scope="col">frame</th>
                  <th scope="col">reason</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((row, position) => (
                  <tr key={`${row.code}-${row.episode ?? 'dataset'}-${position}`} data-audit-row={row.code}>
                    <td>{row.code}</td>
                    <td data-severity={row.severity}>{row.severity}</td>
                    <td>{row.episode === null ? 'dataset' : row.episode}</td>
                    <td>{row.frame === null ? '—' : row.frame}</td>
                    <td>{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}</>}

          <h2 className="data-heading">Slice</h2>
          <p className="data-slice" data-slice-count={slice.episodes.length}>
            {slice.sentence}
          </p>
          <button type="button" className="data-action" data-slice-save="" disabled={slice.episodes.length === 0} onClick={() => onAction?.({ kind: 'save-slice', episodes: slice.episodes })}>
            Save this slice
          </button>
          {quality === null ? null : (
            <p className="data-none" data-quality-line="" title={quality.sentence}>
              {quality.line}
            </p>
          )}
          {quality === null || quality.episodes.every((entry) => entry.flags.length === 0) ? null : source.dataset.format === 'lerobot' ? (
            <button
              type="button"
              className="data-action"
              data-new-version=""
              title="Write a new dataset version without the flagged episodes, with LeRobot's own editor; this one is never changed"
              onClick={() => onAction?.({ kind: 'new-version', episodes: quality.episodes.filter((entry) => entry.flags.length > 0).map((entry) => entry.episode) })}
            >
              {`New version without ${quality.episodes.filter((entry) => entry.flags.length > 0).length} flagged`}
            </button>
          ) : (
            /**
             * The button promised a LeRobot command that does not exist for MCAP, HDF5, RLDS or
             * Zarr, and on an Intel Mac it did not exist for LeRobot either. A dataset this build
             * can read but not rewrite says so instead of offering an edit it cannot make.
             */
            <p
              className="data-none"
              data-new-version-refused={source.dataset.format}
              title={`Dropping flagged episodes writes a new LeRobot folder with LeRobot's own editor. This is a ${source.dataset.format} dataset, so Kepler reports the flags and leaves the files as they are.`}
            >
              {`No new version for ${source.dataset.format.toUpperCase()}`}
            </p>
          )}
          {notice === null ? null : (
            <p className="data-none" data-data-notice="" title={notice}>
              {notice}
            </p>
          )}
        </div>
      </div>

      {stats.length === 0 ? null : (
        <section className="data-distribution" data-distribution={stats.length}>
          <h2 className="data-heading">Distribution</h2>
          {/*
            * On screen, because the numbers are 161 where the dataset holds 25,650 frames. The
            * charts are one episode's own rows: a caption that did not say so would read as a
            * summary of the corpus, and the hover says the same thing at length.
            */}
          <p
            className="data-none"
            data-distribution-scope="first-episode"
            title="Each chart is every recorded value of one joint in the first episode, bucketed. It is what that file holds, not a sample of the other episodes."
          >
            First episode, by joint
          </p>
      <div className="data-stats" data-stats={stats.length}>
        {stats.map((feature) => {
          const drawn = histogram(feature.feature, feature.values, feature.unit);
          return (
            <figure
              key={feature.feature}
              className="data-histogram"
              data-histogram={feature.feature}
              data-unit={feature.unit}
              title={`${feature.feature}: every recorded value of it in the first episode, bucketed. This is a distribution of what the file holds, not a sample of the corpus.`}
            >
              <figcaption>
                {drawn.sentence}
                {feature.unit === '' ? null : <span className="data-unit">{` (${feature.unit})`}</span>}
              </figcaption>
              <div className="data-bars">
                {drawn.bins.map((bin, index) => (
                  <span key={index} className="data-bar" style={{ height: `${drawn.largest === 0 ? 0 : Math.round((bin.count / drawn.largest) * 100)}%` }} data-bar-count={bin.count} />
                ))}
              </div>
            </figure>
          );
        })}
      </div>
        </section>
      )}

      {importReading === null ? null : (
        <div className="data-import" data-import-format={importReading.format}>
          <h2 className="data-heading">Import</h2>
          <p className="data-import-sentence">{importReading.sentence}</p>
          {importReading.refusal === null ? (
            <table className="data-mapping">
              <thead>
                <tr>
                  <th scope="col">from</th>
                  <th scope="col">to</th>
                </tr>
              </thead>
              <tbody>
                {importReading.fields.map((field) => (
                  <tr key={field.from}>
                    <td>{field.from}</td>
                    <td>{field.to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="data-refusal" role="alert">
              {importReading.refusal}
            </p>
          )}
        </div>
      )}

      {excluded.length === 0 ? null : (
        <p className="data-none" data-excluded={excluded.length}>
          {`${excluded.length} episode${excluded.length === 1 ? '' : 's'} excluded from every slice and export; the files are untouched`}
        </p>
      )}

      {footer}
      {findings.length === 0 ? null : (
        <ExcludeControl
          findings={findings}
          onExclude={(episode) => {
            setExcluded([...excluded, episode]);
            /** K31: the exclusion is also written to the ledger; before, it only hid the row. */
            onAction?.({ kind: 'exclude', episode });
          }}
        />
      )}
    </section>
  );
}

/** An exclusion is offered on an episode a finding names, and it never touches the file. */
function ExcludeControl({ findings, onExclude }: { readonly findings: readonly DataFinding[]; readonly onExclude: (episode: number) => void }): JSX.Element {
  const episodes = [...new Set(findings.map((finding) => finding.episode).filter((episode): episode is number => episode !== null))];
  return (
    <div className="data-exclude" data-exclude-options={episodes.length}>
      {episodes.map((episode) => (
        <button key={episode} type="button" className="data-filter" data-exclude-episode={episode} onClick={() => onExclude(episode)}>
          {`Exclude episode ${episode}`}
        </button>
      ))}
    </div>
  );
}

/**
 * One row's quality: its worst flag in one line, every flag's sentence on hover, and Exclude beside
 * it. An unflagged episode says nothing; one not yet measured says so.
 */
function QualityCell(props: { readonly entry: EpisodeQuality | null; readonly measured: boolean; readonly onExclude: (flag: string) => void; readonly onOpen?: (seconds: number, why: string) => void }): JSX.Element {
  if (props.entry === null) {
    return <span className="data-row-skew unmeasured">{props.measured ? '' : 'measuring'}</span>;
  }
  const [worst, ...rest] = props.entry.flags;
  if (worst === undefined) return <span className="data-row-skew" />;
  return (
    <span className="data-row-skew data-quality" data-quality-flag={worst.code} title={props.entry.flags.map((flag) => flag.sentence).join('\n')}>
      {/* Launch, moment 1: the flag opens the episode in Visualise at the second it is first seen. */}
      <button
        type="button"
        className="data-quality-line data-quality-open"
        data-quality-open={props.entry.episode}
        aria-label={`Open episode ${props.entry.episode} at ${(worst.at ?? 0).toFixed(1)} s: ${worst.line}`}
        onClick={() => props.onOpen?.(worst.at ?? 0, `${worst.line}${worst.at === undefined || worst.at < 0.05 ? '' : ` at ${worst.at.toFixed(1)} s`}`)}
      >
        {rest.length === 0 ? worst.line : `${worst.line} +${rest.length}`}
        {worst.at === undefined || worst.at < 0.05 ? null : <span className="data-quality-at">{` at ${worst.at.toFixed(1)} s`}</span>}
      </button>
      <button type="button" className="data-quality-exclude" data-exclude-episode={props.entry.episode} onClick={() => props.onExclude(worst.code)}>
        Exclude
      </button>
    </span>
  );
}
