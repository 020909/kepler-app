import type { JSX } from 'react';
import { MOCK_TARGET, armRefusalFor, checklist, haltLabel, type DeployState } from './deploy';
import { StandInBadge } from '../../components/StandInBadge';
import './deploy.css';

/**
 * The Deploy station: a target, an envelope, a checklist, a dry run, and a stop.
 *
 * Every surface here says **simulated deployment**, in the header and beside the button that arms,
 * because the one claim this product must never make is that a policy reached a robot. What the
 * station can show is real: the envelope was validated against the embodiment's own limits, the dry
 * run computed commands and applied none, the latency histogram is measured, and the halt is a latch.
 */
export interface DeployAction {
  readonly kind: 'acknowledge' | 'validate-envelope' | 'dry-run' | 'arm' | 'halt' | 'clear-halt';
}

export interface DeployStationProps {
  readonly state: DeployState;
  readonly onAction?: (action: DeployAction) => void;
}

export function DeployStation({ state, onAction }: DeployStationProps): JSX.Element {
  const items = checklist(state);
  const refusal = armRefusalFor(state);
  return (
    <section
      className="station deploy-station"
      data-deploy-state={state.armed ? 'armed' : state.halted ? 'halted' : 'idle'}
      data-deploy-source={state.fixture === true ? 'fixture' : 'live'}
      aria-labelledby="deploy-title"
    >
      <header className="station-head">
        <h1 className="station-title" id="deploy-title">
          Deploy
        </h1>
        <p className="deploy-label" data-simulated="simulated deployment">
          simulated deployment · no robot, no fleet, no customer
        </p>
        <StandInBadge detail="The target is a mock controller; no policy has reached a physical robot or a customer fleet." />
        {state.fixture === true ? (
          <p className="deploy-fixture" role="note" data-deploy-fixture="recorded">
            recorded fixture · this armed and halted state was built by a fixture, because a project in this beta has no
            policy to load and cannot reach it
          </p>
        ) : null}
      </header>

      {/* One grouped card of steps, as the Settings rows are: a title and one line left, the action right. */}
      <div className="deploy-steps">
      <div className="deploy-target" data-target-kind={state.target.kind}>
        <h2 className="deploy-heading">Target</h2>
        <p className="deploy-sentence">{state.target.sentence}</p>
        <p className="deploy-meta">{`${state.target.joints} joints · ${state.policy === null ? 'no policy selected' : state.policy}`}</p>
      </div>

      <div className="deploy-envelope" data-envelope={state.envelope === null ? 'none' : 'present'}>
        <h2 className="deploy-heading">Envelope</h2>
        {state.envelope === null ? (
          <p className="deploy-sentence">no envelope is attached, so nothing here can be validated</p>
        ) : (
          <>
            <p className="deploy-meta">{`${state.envelope.limits.length} joints · ${state.envelope.watchdogMs} ms watchdog · soft stop ${state.envelope.softStopLatched ? 'latched' : 'not latched'}`}</p>
            <p className="deploy-meta">{`geofence ${state.envelope.geofence.min.join(',')} to ${state.envelope.geofence.max.join(',')}`}</p>
            {state.envelopeFindings.length === 0 ? null : (
              <ul className="deploy-findings">
                {state.envelopeFindings.map((finding) => (
                  <li key={finding.code} data-envelope-finding={finding.code} className="deploy-finding">
                    {finding.sentence}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <button type="button" className="deploy-action" data-deploy-validate="" onClick={() => onAction?.({ kind: 'validate-envelope' })}>
          Validate against the model
        </button>
      </div>

      <div className="deploy-checklist" data-checklist-ready={items.every((item) => item.ok)}>
        <h2 className="deploy-heading">Before arming</h2>
        <ul className="deploy-items">
          {items.map((item) => (
            <li key={item.id} className="deploy-item" data-checklist-item={item.id} data-ok={item.ok}>
              <span className="deploy-mark" aria-hidden="true">
                {item.ok ? '✓' : '·'}
              </span>
              <span className="deploy-item-label">{item.label}</span>
              <span className="deploy-item-sentence">{item.sentence}</span>
            </li>
          ))}
        </ul>
        <button type="button" className="deploy-action" data-deploy-ack="" aria-pressed={state.acknowledged} onClick={() => onAction?.({ kind: 'acknowledge' })}>
          {state.acknowledged ? 'Acknowledged' : 'Acknowledge this is simulated'}
        </button>
      </div>

      <div className="deploy-dry-run" data-dry-run={state.dryRun === null ? 'none' : 'passed'}>
        <h2 className="deploy-heading">Dry run</h2>
        {state.dryRun === null ? (
          <p className="deploy-sentence">no dry run has run: commands are computed and compared, never applied</p>
        ) : (
          <p className="deploy-sentence" data-dry-run-sentence="">
            {`${state.dryRun.commands} commands, p50 ${state.dryRun.p50Ms.toFixed(1)} ms, p95 ${state.dryRun.p95Ms.toFixed(1)} ms, p99 ${state.dryRun.p99Ms.toFixed(1)} ms — ${state.dryRun.sentence}`}
          </p>
        )}
        <button type="button" className="deploy-action" data-deploy-dry-run="" onClick={() => onAction?.({ kind: 'dry-run' })}>
          Run in shadow mode
        </button>
        {state.dryRunRefusal === null || state.dryRunRefusal === undefined ? null : (
          <p className="deploy-sentence" role="status" data-dry-run-refusal>
            {state.dryRunRefusal}
          </p>
        )}
      </div>

      <div className="deploy-arm">
        <button
          type="button"
          className="deploy-action"
          data-deploy-arm=""
          disabled={refusal !== null}
          onClick={() => onAction?.({ kind: 'arm' })}
        >
          Arm the mock target
        </button>
        <p className="deploy-sentence" data-arm-refusal={refusal === null ? '' : 'named'}>
          {refusal ?? 'every check passed: arming this target sends nothing to a robot'}
        </p>
      </div>

      <div className="deploy-halt" data-halt={state.halted ? 'latched' : state.armed ? 'ready' : 'idle'}>
        <button type="button" className="deploy-halt-button" data-deploy-halt="" data-halted={state.halted} onClick={() => onAction?.({ kind: state.halted ? 'clear-halt' : 'halt' })}>
          {haltLabel(state)}
        </button>
        <p className="deploy-sentence">{state.halted ? `stopped: ${state.haltReason ?? 'no reason recorded'}. Esc does nothing until somebody presses this` : `Esc halts from any screen while this target is armed (${MOCK_TARGET.kind} target)`}</p>
        {state.halted ? (
          <button type="button" className="deploy-action" data-deploy-clear-halt="" onClick={() => onAction?.({ kind: 'clear-halt' })}>
            Acknowledge the stop
          </button>
        ) : null}
      </div>
      </div>
    </section>
  );
}
