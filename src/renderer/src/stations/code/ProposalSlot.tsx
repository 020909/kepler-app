import { useMemo, useState, type JSX } from 'react';
import { useBeatReady } from '@renderer/state/beats';
import { anchorLine } from '@renderer/components/ProposalCard';
import type {
  Disposition,
  RepairOutcome,
  RepairRoute,
} from './proposal';
import {
  AI_OFF,
  OVER_CEILING,
  REFUSALS,
  VALUE_UNCHECKED,
  attributionLine,
  changeLine,
  outcomeLine,
  provenanceLine,
  stateOf,
  suggestedKey,
  verdictMark,
} from './proposal';

export interface ProposalSlotProps {
  /** Null when the action never ran. */
  readonly outcome: RepairOutcome | null;
  /** The route the answer came back on, which the slot never omits. */
  readonly route: RepairRoute | null;
  /** What a person did, once they did anything. */
  readonly disposition: Disposition | null;
  /** The machine this build runs on has no model, and says so rather than pretending. */
  readonly aiOff?: boolean;
  /** A payload above the project's ceiling, refused rather than downgraded. */
  readonly overCeiling?: boolean;
  readonly onAccept?: () => void;
  readonly onReject?: (reason: string) => void;
  /** Re-runs the action anchored on the key a refusal named. */
  readonly onAnchor?: (key: string) => void;
  /** When the accepted change is cited by a claim, the line that cannot be turned off. */
  readonly citedBy?: { changes: number; at: Date } | null;
  /**
   * Whether the action is still offered at all. An action whose acceptance has
   * fallen under its floor demotes itself, and a retired action may not show a
   * card in any state: the refusal is the content, exactly as it is for a
   * proposal the rule turned down.
   */
  readonly actionState?: 'on' | 'demoted';
  /** The chrome's own line about acceptance, printed verbatim when it is demoted. */
  readonly acceptanceLine?: string | null;
}

/**
 * The proposal slot: the one place in the product where a model's answer is shown
 * beside the evidence for it, and where the answer being wrong is a visible state
 * rather than a dismissed dialog.
 *
 * Nothing here carries a verdict hue. A proposal is a dashed edge, a person's
 * judgement is the ring, and green appears only when a validator closed the
 * diagnostic — because a proposal that looks decided is the failure this exists
 * to prevent.
 */
export function ProposalSlot({
  outcome,
  route,
  disposition,
  aiOff = false,
  overCeiling = false,
  onAccept,
  onReject,
  onAnchor,
  citedBy = null,
  actionState = 'on',
  acceptanceLine = null,
}: ProposalSlotProps): JSX.Element {
  const [reason, setReason] = useState('');
  useBeatReady('code-proposal', outcome !== null);
  const suggested = useMemo(() => suggestedKey(outcome?.refusal ?? null), [outcome]);

  if (actionState === 'demoted') {
    return (
      <section className="proposal-card slot" data-proposal="repair" data-slot="action-demoted" data-action-state="demoted">
        <p className="slot-refusal">
          {acceptanceLine ?? 'this action was retired for want of acceptance, so no card is offered'}
        </p>
      </section>
    );
  }

  if (aiOff) {
    return (
      <section className="proposal-card slot" data-proposal="repair" data-slot="ai-off">
        <p className="slot-note">{AI_OFF}</p>
      </section>
    );
  }

  if (overCeiling) {
    return (
      <section className="proposal-card slot" data-proposal="repair" data-slot="over-ceiling">
        <p className="slot-note">{OVER_CEILING}</p>
      </section>
    );
  }

  if (outcome === null) {
    return (
      <section className="proposal-card slot" data-proposal="repair" data-slot="idle">
        <p className="slot-note">No action has run here yet.</p>
      </section>
    );
  }

  if (!outcome.renders) {
    const sentence =
      outcome.refusal ?? (outcome.refusalClass === null ? null : REFUSALS[outcome.refusalClass]);
    return (
      <section className="proposal-card slot" data-proposal="repair" data-slot="refused" data-refusal-class={outcome.refusalClass ?? 'none'}>
        <p className="proposal-card-anchor mono" data-anchor={suggested === null ? 'absent' : 'present'}>
          {anchorLine(
            suggested === null
              ? null
              : { what: 'the key this proposal is anchored on', reference: suggested },
          )}
        </p>
        <p className="slot-refusal" data-refusal-code={outcome.refusalClass ?? 'none'}>
          {sentence ?? 'the proposal was refused, and the rule that refused it said nothing'}
        </p>
        {suggested === null || onAnchor === undefined ? null : (
          <button type="button" className="slot-anchor" onClick={() => onAnchor(suggested)}>
            {`anchor on ${suggested}`}
          </button>
        )}
      </section>
    );
  }

  const state = stateOf(outcome, disposition);
  const unchecked = outcome.verdicts.some((verdict) => !verdict.passed);
  const accepted = disposition === 'accepted';

  return (
    <section
      className={accepted ? 'proposal-card slot is-accepted' : 'proposal-card slot'}
      data-proposal="repair"
      data-anchor={suggested === null ? 'absent' : 'present'}
      data-slot={state}
      data-closes={outcome.closes ? 'true' : 'false'}
      data-disposition={disposition ?? 'none'}
    >
      {/* Printed rather than implied: a proposal whose justification is invisible is
          the thing this product refuses. */}
      <p className="proposal-card-anchor mono" data-anchor={suggested === null ? 'absent' : 'present'}>
        {anchorLine(
          suggested === null ? null : { what: 'the key this proposal is anchored on', reference: suggested },
        )}
      </p>

      {suggested === null ? null : (
        <p className="slot-retarget">
          {`anchored on ${suggested}`}
        </p>
      )}

      <ul className="slot-changes">
        {outcome.changes.map((change) => (
          <li className="slot-change mono" key={change.key}>
            {changeLine(change)}
          </li>
        ))}
      </ul>

      <ul className="slot-verdicts">
        {outcome.verdicts.map((verdict) => (
          <li className="slot-verdict" key={verdict.name} data-passed={verdict.passed ? 'true' : 'false'}>
            <span className="slot-verdict-name">{verdict.name}</span>
            <span className="slot-verdict-detail mono">{verdict.detail}</span>
            <span className="slot-verdict-mark mono">{verdictMark(verdict)}</span>
          </li>
        ))}
      </ul>

      {unchecked ? (
        <p className="slot-unchecked" data-unchecked="true">
          {VALUE_UNCHECKED}
        </p>
      ) : null}

      {/* Never omitted, and never promoted above the change it describes. */}
      {route === null ? (
        <p className="slot-provenance mono" data-provenance="missing">
          no route was recorded for this answer
        </p>
      ) : (
        <p className="slot-provenance mono">{provenanceLine(route)}</p>
      )}

      {accepted ? (
        <p className={outcome.closes ? 'slot-outcome is-closed' : 'slot-outcome'}>{outcomeLine(outcome)}</p>
      ) : (
        <div className="slot-actions">
          <button type="button" className="slot-accept" onClick={onAccept}>
            Accept
          </button>
          <input
            className="slot-reason mono"
            value={reason}
            placeholder="reason, recorded as given"
            aria-label="reason for rejecting"
            onChange={(event) => setReason(event.target.value)}
          />
          <button type="button" className="slot-reject" onClick={() => onReject?.(reason)}>
            Reject
          </button>
        </div>
      )}

      {citedBy === null ? null : (
        <p className="slot-attribution mono">{attributionLine(citedBy.changes, citedBy.at)}</p>
      )}
    </section>
  );
}
