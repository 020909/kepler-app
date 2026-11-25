import type { JSX, ReactNode } from 'react';
import { REFUSAL_SENTENCES, type ProposeOutcome } from '../../../shared/propose';

/**
 * The one proposal card, wherever a proposal is shown.
 *
 * A repair action, a composed change and whatever the next verb is all present the same
 * object: a proposal, the anchor that justifies it, and a refusal when there is one.
 * The anchor is printed rather than implied — a paper, a log line, a frame, a row — and
 * when there is none the card says so in the same place, because a proposal whose
 * justification is invisible is the thing this product refuses.
 *
 * A refusal has a code and a sentence. The sentence leads, in the product's words; the
 * code is available for reading and for a test, never for leading.
 */

export interface ProposalAnchor {
  /** What the anchor points at, in a word: a log line, a paper, a frame, a row. */
  readonly what: string;
  /** The reference itself, as the record states it. Null when the proposal cites nothing. */
  readonly reference: string | null;
}

export interface ProposalRefusal {
  /** The closed code the rule refused with, available but never leading. */
  readonly code: string | null;
  /** The sentence a person reads. */
  readonly sentence: string;
}

export interface ProposalCardProps {
  /** Which verb proposed this: `repair`, `change`, or whatever comes later. */
  readonly kind: string;
  /** What the proposal is about, printed beside the kind. */
  readonly subject: string;
  readonly anchor?: ProposalAnchor | null;
  readonly refusal?: ProposalRefusal | null;
  /** The kind's own body: bands, changes, verdicts. */
  readonly children?: ReactNode;
  /** Accept and refuse, or whatever the kind's gesture is. */
  readonly actions?: ReactNode;
  /** Extra classes a surface still owns, so its own styling keeps working. */
  readonly className?: string;
  readonly state?: string;
}

export function anchorLine(anchor: ProposalAnchor | null | undefined): string {
  if (anchor === null || anchor === undefined) {
    return 'no anchor recorded for this proposal';
  }
  const reference = anchor.reference?.trim() ?? '';
  return reference.length === 0
    ? `no anchor: ${anchor.what} is not named`
    : `anchored on ${anchor.what}: ${reference}`;
}

export function ProposalCard({
  kind,
  subject,
  anchor = null,
  refusal = null,
  children,
  actions,
  className,
  state = 'proposal',
}: ProposalCardProps): JSX.Element {
  const anchored = (anchor?.reference?.trim() ?? '').length > 0;

  return (
    <section
      className={className === undefined ? 'proposal-card' : `proposal-card ${className}`}
      data-proposal={kind}
      data-proposal-state={refusal === null ? state : 'refused'}
      data-anchored={anchored ? 'yes' : 'no'}
      aria-label={`The proposal: ${kind}`}
    >
      <header className="proposal-card-head">
        <p className="proposal-card-kind mono">{kind}</p>
        <p className="proposal-card-subject mono">{subject}</p>
      </header>

      {/* Printed, never implied. This is the line the product refuses to leave out. */}
      <p className="proposal-card-anchor mono" data-anchor={anchored ? 'present' : 'absent'}>
        {anchorLine(anchor)}
      </p>

      {refusal === null ? null : (
        <p className="proposal-card-refusal" data-refusal-code={refusal.code ?? 'none'} role="alert">
          <span className="proposal-card-refusal-sentence">{refusal.sentence}</span>
          {refusal.code === null ? null : (
            <span className="proposal-card-refusal-code mono">{`code: ${refusal.code}`}</span>
          )}
        </p>
      )}

      {children === undefined ? null : <div className="proposal-card-body">{children}</div>}

      {actions === undefined ? null : <div className="proposal-card-actions">{actions}</div>}
    </section>
  );
}

/**
 * The card for one propose outcome, whatever surface asked for it.
 *
 * Both halves of the answer are final strings by the time they arrive: `output` is what
 * the model said and `anchor` is the key it means, or `code` names a refusal whose
 * sentence is written once in `REFUSAL_SENTENCES`. So this mapping is the whole of what
 * a surface has to know about the propose verb, and two surfaces cannot word the same
 * refusal differently because neither of them words it at all.
 */
export function ProposalOutcomeCard({
  outcome,
  kind,
  target,
  actions,
}: {
  readonly outcome: ProposeOutcome;
  /** The verb that was asked for. The refusal does not carry it, and the card says it. */
  readonly kind: string;
  readonly target: string;
  readonly actions?: ReactNode;
}): JSX.Element {
  if (!outcome.ok) {
    return (
      <ProposalCard
        kind={kind}
        subject={target}
        anchor={null}
        refusal={{ code: outcome.code, sentence: REFUSAL_SENTENCES[outcome.code] ?? outcome.sentence }}
        actions={actions}
      />
    );
  }

  return (
    <ProposalCard
      kind={kind}
      subject={outcome.proposal.target}
      anchor={{ what: 'the key this proposal means', reference: outcome.proposal.anchor }}
      actions={actions}
    >
      <pre className="proposal-card-output mono">{outcome.proposal.output}</pre>
    </ProposalCard>
  );
}
