import { useEffect, useState, type JSX } from 'react';
import { refusalSentence } from '../../../../shared/refusal';
import type { PhysicalRequest } from '../../../../shared/panels';
import type { PhysicalDiff, PhysicalDiffResult } from '../../../../main/code/physical-diff';
import './physical.css';

type PhysicalBridge = { readonly physicalDiff?: (request: PhysicalRequest) => Promise<PhysicalDiffResult> } | undefined;

function bridge(): PhysicalBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as PhysicalBridge;
}

/** What to do to get content, in words a person can act on. */
const NO_CHANGE =
  'No model change is open. A proposal that touches an MJCF model is reviewed twice — its source lines on one side and the links, joints, inertia and frames it moves on the other — and this side appears as soon as one is proposed against the folder.';

const SUBJECTS: Readonly<Record<string, string>> = {
  joint: 'joint',
  link: 'link',
  inertia: 'inertia',
  frame: 'frame',
};

/**
 * The physical diff: what a change does to the robot, beside what it does to the text.
 *
 * A reviewer reads lines; the same patch to a model file moves a mass, a joint limit or a shape, and
 * those numbers are what the product is about. Both sides come from `physicalDiff` in the main
 * process, computed from the same two texts through the same parser the importer uses, so a change
 * the importer would ignore cannot appear here as a physical one.
 *
 * The assumptions are printed under the rows rather than folded away: a unit fix is only correct
 * under the convention that reads the model's angles as degrees, and a reviewer who cannot see which
 * convention the change rests on cannot judge it.
 */
export function PhysicalDiffPanel({ request }: { readonly request: PhysicalRequest | null }): JSX.Element {
  const [result, setResult] = useState<PhysicalDiffResult | null>(null);
  const file = request?.file ?? null;
  const before = request?.before ?? null;
  const after = request?.after ?? null;
  const root = request?.root ?? null;

  useEffect(() => {
    const call = bridge();
    if (typeof call?.physicalDiff !== 'function' || before === null || after === null || file === null) {
      setResult(null);
      return;
    }
    let live = true;
    void call
      .physicalDiff({ root, file, before, after })
      .then((answer) => {
        if (live) setResult(answer);
      })
      .catch((error: unknown) => {
        if (live) setResult({ ok: false, sentence: refusalSentence(error) });
      });
    return () => {
      live = false;
    };
  }, [root, file, before, after]);

  const state = request === null ? 'absent' : result === null ? 'reading' : result.ok ? 'diff' : 'refused';

  return (
    <section className="physical" aria-label="Physical diff" data-physical={state}>
      <header className="physical-head">
        <h3 className="physical-title">Physical diff</h3>
        <p className="physical-sub k-visually-hidden">what the change does to the robot, beside what it does to the text</p>
      </header>

      {request === null ? (
        <p className="physical-note clamp-1" data-physical-empty title={NO_CHANGE}>
          {NO_CHANGE}
        </p>
      ) : result === null ? (
        <p className="physical-note" data-physical-reading>
          {`reading ${request.file} twice, as it is and as the change would leave it…`}
        </p>
      ) : result.ok ? (
        <PhysicalBody diff={result.diff} />
      ) : (
        <p className="physical-note" role="alert" data-physical-refused>
          {result.sentence}
        </p>
      )}
    </section>
  );
}

function PhysicalBody({ diff }: { readonly diff: PhysicalDiff }): JSX.Element {
  return (
    <div className="physical-body">
      <div className="physical-source">
        <p className="physical-caption" data-physical-file>
          {`${diff.file} · ${diff.source.additions} added, ${diff.source.deletions} removed`}
        </p>
        <pre className="physical-diff">{diff.source.text}</pre>
      </div>

      <div className="physical-side">
        <p className="physical-sentence">{diff.sentence}</p>
        {diff.changes.length === 0 ? (
          <p className="physical-note" data-physical-no-changes>
            no link, joint, inertia or frame moved: this change reads the same physically after it as before it
          </p>
        ) : (
          <table className="physical-table">
            <thead>
              <tr>
                <th scope="col">subject</th>
                <th scope="col">name</th>
                <th scope="col">field</th>
                <th scope="col">before</th>
                <th scope="col">after</th>
                <th scope="col">line</th>
              </tr>
            </thead>
            <tbody>
              {diff.changes.map((change, index) => (
                <tr key={`${change.name}-${change.field}-${index}`} data-physical-row={change.subject}>
                  <td className="physical-subject">{SUBJECTS[change.subject] ?? change.subject}</td>
                  <td>{change.name}</td>
                  <td className="mono">{change.field}</td>
                  <td className="mono">{change.before}</td>
                  <td className="mono">{change.after}</td>
                  <td className="mono">{change.line}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <ul className="physical-assumptions" data-physical-assumptions={diff.assumptions.length}>
          {diff.assumptions.map((assumption) => (
            <li key={assumption}>{assumption}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
