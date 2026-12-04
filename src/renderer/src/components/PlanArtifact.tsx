import { useState, type JSX } from 'react';

/**
 * K31 (M4): a plan the person can comment on, in Antigravity's artifact manner.
 *
 * A plan turn answers with numbered steps. Each step is a row; hovering shows Comment, and a comment
 * stays under its step. Proceed runs the plan with the comments attached; Revise asks for a new plan
 * that takes them in. Nothing is sent until one of the two is pressed.
 */
export interface PlanStep {
  readonly n: number;
  readonly text: string;
  readonly detail: string;
}

export function planSteps(answer: string): PlanStep[] {
  const steps: PlanStep[] = [];
  for (const line of answer.split('\n')) {
    const step = /^\s*(\d+)[.)]\s+(.+)$/.exec(line);
    if (step !== null) {
      steps.push({ n: Number(step[1]), text: step[2]!.trim(), detail: '' });
    } else if (steps.length > 0 && line.trim() !== '') {
      const last = steps[steps.length - 1]!;
      steps[steps.length - 1] = { ...last, detail: `${last.detail}${last.detail === '' ? '' : '\n'}${line.trim()}` };
    }
  }
  return steps;
}

/** The follow-up a press sends: the instruction, then each comment under the step it is about. */
export function planFollowUp(kind: 'proceed' | 'revise', steps: readonly PlanStep[], comments: Readonly<Record<number, string>>): string {
  const notes = steps
    .filter((step) => (comments[step.n] ?? '').trim() !== '')
    .map((step) => `- On step ${String(step.n)} (${step.text.slice(0, 60)}): ${comments[step.n]!.trim()}`);
  const head = kind === 'proceed' ? 'Proceed with the plan.' : '/plan Revise the plan.';
  return notes.length === 0 ? head : `${head} Take these comments into account:\n${notes.join('\n')}`;
}

export function PlanArtifact({ answer, onSend, disabled = false }: { readonly answer: string; readonly onSend: (text: string) => void; readonly disabled?: boolean }): JSX.Element | null {
  const steps = planSteps(answer);
  const [comments, setComments] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<number | null>(null);
  if (steps.length < 2) return null;
  const count = Object.values(comments).filter((text) => text.trim() !== '').length;
  return (
    <section className="plan-artifact" aria-label="Plan" data-plan-steps={steps.length}>
      <p className="plan-artifact-head">
        <span>Plan</span>
        <span className="plan-artifact-count">{`${String(steps.length)} steps${count === 0 ? '' : ` · ${String(count)} comment${count === 1 ? '' : 's'}`}`}</span>
      </p>
      <ol className="plan-artifact-steps">
        {steps.map((step) => (
          <li key={step.n} className="plan-step" data-plan-step={step.n}>
            <span className="plan-step-n" aria-hidden="true">{step.n}</span>
            <span className="plan-step-body">
              <span className="plan-step-text clamp-2" title={step.detail === '' ? step.text : `${step.text}\n${step.detail}`}>{step.text}</span>
              {editing === step.n ? (
                <textarea
                  className="plan-step-input"
                  autoFocus
                  rows={2}
                  aria-label={`Comment on step ${String(step.n)}`}
                  placeholder="What should change here?"
                  value={comments[step.n] ?? ''}
                  onChange={(event) => setComments({ ...comments, [step.n]: event.target.value })}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
                      event.preventDefault();
                      setEditing(null);
                    }
                  }}
                />
              ) : (comments[step.n] ?? '').trim() === '' ? null : (
                <button type="button" className="plan-step-comment" data-plan-comment={step.n} onClick={() => setEditing(step.n)} title="Edit this comment">
                  {comments[step.n]}
                </button>
              )}
            </span>
            {editing === step.n || (comments[step.n] ?? '').trim() !== '' ? null : (
              <button type="button" className="plan-step-add" data-plan-comment-add={step.n} onClick={() => setEditing(step.n)}>
                Comment
              </button>
            )}
          </li>
        ))}
      </ol>
      <p className="plan-artifact-actions">
        <button type="button" className="plan-revise" data-plan-action="revise" disabled={disabled} title="Ask for a new plan that takes your comments in; nothing runs" onClick={() => onSend(planFollowUp('revise', steps, comments))}>
          Revise
        </button>
        <button type="button" className="plan-proceed" data-plan-action="proceed" disabled={disabled} title="Run this plan with your comments; jobs and downloads still ask first" onClick={() => onSend(planFollowUp('proceed', steps, comments))}>
          Proceed
        </button>
      </p>
    </section>
  );
}
