import type { JSX } from 'react';
import type { SurgeryPlan } from '../../../../main/data/surgery.ts';
import './data.css';

/**
 * The Surgery hand-off's preview (A1).
 *
 * A quality ranking can say which episodes are worth dropping, but dropping them is a write, and the
 * plan is explicit that this surface previews only: it shows the folder LeRobot will write, the exact
 * command, the episodes, the trim and an undo. It deliberately has no Apply button. The person
 * reviews the command and runs it; the source folder is never touched from here.
 */
export function SurgeryPreview({ plan, onClose }: { readonly plan: SurgeryPlan; readonly onClose: () => void }): JSX.Element {
  return (
    <section className="data-surgery" data-surgery-preview-plan="" aria-label="Surgery preview">
      <div className="data-surgery-head">
        <h2 className="data-heading">Surgery preview</h2>
        <button type="button" className="data-filter" data-surgery-close="" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="data-surgery-sentence">{plan.sentence}</p>
      <p className="data-none" data-surgery-target={plan.target}>
        {`Writes ${plan.target}; ${plan.source} is left as it is.`}
      </p>
      <p className="data-none" data-surgery-episodes={plan.episodes.length}>
        {`${plan.episodes.length} episode${plan.episodes.length === 1 ? '' : 's'}: ${plan.episodes.slice(0, 16).join(', ')}${plan.episodes.length > 16 ? `, and ${plan.episodes.length - 16} more` : ''}`}
      </p>
      <p className="data-none">{`Trim: ${plan.trimStart} frames from the start, ${plan.trimEnd} from the end.`}</p>
      <pre className="data-surgery-command" data-surgery-command="" tabIndex={0}>
        {plan.command}
      </pre>
      {plan.script === '' ? null : (
        <details className="data-surgery-script" data-surgery-script="">
          <summary>{'The generated script this command runs'}</summary>
          <pre tabIndex={0}>{plan.script}</pre>
        </details>
      )}
      <p className="data-none">{plan.undo}</p>
      <p className="data-surgery-refusal" data-surgery-preview-only="">
        Preview only: Kepler wrote nothing here. Run the command yourself after reviewing it.
      </p>
    </section>
  );
}
