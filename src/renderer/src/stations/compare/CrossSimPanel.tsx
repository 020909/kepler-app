import { useMemo, useState, type JSX } from 'react';
import type { ModelLossReport } from '../../../../main/sim/model-loss';
import type { CrossSimReport } from '../../../../shared/simulator-cross-sim';
import { SECOND_ENGINE_COMING_SOON } from '../../../../shared/coming-soon';
import { degrees, heatmapChain, millimetres, SOLVER_VARIANT_LABEL, worstLink } from '../../../../shared/simulator-cross-sim';
import './cross-sim.css';

/**
 * The cross-simulator panel: one model, two physics configurations, and where they stopped agreeing.
 *
 * The surface is deliberately unable to show a number without the label. `kind` is `solver-variant`,
 * the header prints `solver variant, not a second engine`, and the engine cards are two *regimes* of
 * one engine rather than two engines — a screen that hid that would be the exact claim this chunk
 * exists to avoid making.
 *
 * The heatmap walks the model's own parent chain from the root to the selected link, so choosing a
 * deeper link adds nodes. A heatmap that recoloured the same nodes would pass a colour test and tell
 * a person nothing about which link moved.
 *
 * The second line carries the other half of the same truth: the comparison a person can run is not
 * the one the product is for, and the real two-engine comparison is coming soon with the reason it
 * is not here yet. A reader who sees only `solver variant, not a second engine` learns what this is
 * not; the coming-soon line tells them what it waits on, in the same glance, without a click.
 */
export interface CrossSimPanelProps {
  readonly report: CrossSimReport | null;
  readonly modelLoss?: ModelLossReport | null;
  readonly onRun?: () => void;
  readonly running?: boolean;
}

function seriesPath(report: CrossSimReport, link: string): string {
  const entry = report.links.find((candidate) => candidate.link === link);
  if (entry === undefined || entry.series.length === 0) return '';
  const ceiling = Math.max(entry.maxPositionError, report.tolerance * 2);
  const lastT = entry.series[entry.series.length - 1]?.t ?? 1;
  return entry.series
    .map((sample) => `${((sample.t / lastT) * 100).toFixed(2)},${(100 - Math.min(100, (sample.position / ceiling) * 100)).toFixed(2)}`)
    .join(' ');
}

export function CrossSimPanel({ report, modelLoss, onRun, running = false }: CrossSimPanelProps): JSX.Element {
  const [selected, setSelected] = useState<string | null>(null);
  const links = report?.links ?? [];
  const active = selected ?? (report === null ? null : (worstLink(report)?.link ?? links[0]?.link ?? null));
  const chain = useMemo(() => (report === null ? [] : heatmapChain(report, active)), [report, active]);
  const entry = report?.links.find((candidate) => candidate.link === active) ?? null;

  return (
    <section className="cross-sim" aria-label={SOLVER_VARIANT_LABEL}>
      <header className="cross-sim-head">
        <div>
          <h3 className="cross-sim-title">Cross-simulator comparison</h3>
          <p className="cross-sim-label">
            <span className="k-badge" title={SOLVER_VARIANT_LABEL}>
              Solver variant
              <span className="k-visually-hidden">{`: ${SOLVER_VARIANT_LABEL}`}</span>
            </span>
            <span
              className="cross-sim-coming-soon k-badge"
              data-tone="info"
              data-cross-sim-coming-soon
              title={SECOND_ENGINE_COMING_SOON}
            >
              Second engine soon
              <span className="k-visually-hidden">{`: ${SECOND_ENGINE_COMING_SOON}`}</span>
            </span>
          </p>
        </div>
        {onRun === undefined ? null : (
          <button type="button" className="cross-sim-run" onClick={onRun} disabled={running}>
            {running ? 'Comparing…' : 'Compare'}
          </button>
        )}
      </header>

      {report === null ? (
        <p className="cross-sim-empty">No comparison yet. Compare finds where two solver runs disagree.</p>
      ) : (
        <>
          <p className="cross-sim-sentence">{report.sentence}</p>

          <div className="cross-sim-body">
            <div className="cross-sim-links" role="listbox" aria-label="link">
              {links.map((link) => (
                <button
                  key={link.link}
                  type="button"
                  role="option"
                  aria-selected={link.link === active}
                  className={link.link === active ? 'cross-sim-link is-active' : 'cross-sim-link'}
                  onClick={() => setSelected(link.link)}
                >
                  <span className="cross-sim-link-name">{link.link}</span>
                  <span className="cross-sim-link-number">{millimetres(link.maxPositionError)}</span>
                </button>
              ))}
            </div>

            <figure className="cross-sim-plot">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`separation of ${active ?? 'no link'} over time`}>
                <line className="cross-sim-tolerance" x1="0" y1={100 - Math.min(100, (report.tolerance / Math.max(entry?.maxPositionError ?? report.tolerance * 2, report.tolerance * 2)) * 100)} x2="100" y2={100 - Math.min(100, (report.tolerance / Math.max(entry?.maxPositionError ?? report.tolerance * 2, report.tolerance * 2)) * 100)} />
                <polyline className="cross-sim-series" points={active === null ? '' : seriesPath(report, active)} />
                {entry?.firstDivergenceT == null || entry.series.length === 0 ? null : (
                  <line
                    className="cross-sim-marker"
                    data-testid="first-divergence"
                    x1={((entry.firstDivergenceT / (entry.series[entry.series.length - 1]?.t ?? 1)) * 100).toFixed(2)}
                    x2={((entry.firstDivergenceT / (entry.series[entry.series.length - 1]?.t ?? 1)) * 100).toFixed(2)}
                    y1="0"
                    y2="100"
                  />
                )}
              </svg>
              <figcaption className="cross-sim-caption">
                {entry === null
                  ? 'no link selected'
                  : `${entry.link}: ${millimetres(entry.maxPositionError)}, ${degrees(entry.maxAngleError)} within the run; first past tolerance ${
                      entry.firstDivergenceT === null ? 'never' : `at t=${entry.firstDivergenceT.toFixed(3)} s`
                    }`}
              </figcaption>
            </figure>
          </div>

          <div className="cross-sim-heatmap" data-testid="heatmap" data-nodes={chain.length}>
            {chain.map((node) => (
              <span
                key={node.link}
                className="cross-sim-node"
                data-link={node.link}
                title={`${node.link}: ${millimetres(node.error)}`}
                style={{ opacity: 0.25 + node.share * 0.75 }}
              />
            ))}
          </div>

          <div className="cross-sim-engines">
            {[report.engine.left, report.engine.right].map((side) => (
              <article key={side.name} className="cross-sim-engine">
                <h4 className="cross-sim-engine-name">{side.name}</h4>
                <dl className="cross-sim-engine-rows">
                  <dt>contacts</dt>
                  <dd>{side.contacts}</dd>
                  <dt>iterations</dt>
                  <dd>{side.iterations}</dd>
                  <dt>energy drift</dt>
                  <dd>{side.energyDrift.toFixed(4)} J</dd>
                  <dt>timestep</dt>
                  <dd>{side.timestep} s</dd>
                </dl>
              </article>
            ))}
          </div>
          <p className="cross-sim-foot">
            {report.frames} frames at the same timestep, {report.budget.elapsedMs} ms of wall clock, bounded at{' '}
            {Math.round(report.budget.perEngineMs / 1000)} s per engine.
          </p>

          {modelLoss === null || modelLoss === undefined ? null : (
            <article className="cross-sim-loss" data-testid="model-loss">
              <h4 className="cross-sim-engine-name">Model difference, not an engine difference</h4>
              <p className="cross-sim-loss-sentence">{modelLoss.sentence}</p>
              <ul className="cross-sim-loss-rows">
                {modelLoss.findings.slice(0, 4).map((finding) => (
                  <li key={`${finding.link}-${finding.field}`}>{finding.sentence}</li>
                ))}
              </ul>
            </article>
          )}
        </>
      )}
    </section>
  );
}
