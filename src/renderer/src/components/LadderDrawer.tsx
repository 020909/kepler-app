import { useEffect, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { refusalSentence } from '../../../shared/refusal';
import {
  dayOf,
  intervalOf,
  machineOf,
  type LadderView,
  type ReleaseGate,
  type SuiteView,
  type TaskSuite,
} from '../../../shared/suite';

/**
 * Published tasks and the release ladder (spec 3.11): a versioned task suite with the reference
 * set root it pins, the claims measured over those initial states, and the gate a person presses
 * before a tag goes out.
 *
 * The page has exactly one action that is not a read, and it is the one the spec asks for: the
 * gate. A release may go out only when every policy the suite names has a verified claim over
 * this suite's own set, and a refusal names the policy and the reason — no claim, a stale claim,
 * a claim over a different set — rather than reporting that something went wrong. The verdict is
 * printed here exactly as the command prints it and is written into the profile, so the answer a
 * person pressed for is the answer a colleague reads back.
 *
 * Publishing waits for the owner's word; this surface is the local gate over published suites,
 * which is the half that can be built without one.
 */
export function LadderDrawer(): JSX.Element | null {
  const open = useKeplerStore((state) => state.ladderOpen);
  const close = useKeplerStore((state) => state.setLadderOpen);
  const datasetRoot = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.root : null));

  const [suites, setSuites] = useState<readonly SuiteView[]>([]);
  const [chosen, setChosen] = useState<{ readonly id: string; readonly suiteVersion: string } | null>(null);
  const [view, setView] = useState<LadderView | null>(null);
  const [absence, setAbsence] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [policy, setPolicy] = useState('');
  const [verdict, setVerdict] = useState<ReleaseGate | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    setAbsence(null);
    setRefusal(null);
    setVerdict(null);
    setPolicy('');
    setView(null);

    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.suiteList !== 'function' || typeof bridge.ladder !== 'function') {
      setAbsence('nothing was read: this build exposes no task suites');
      return undefined;
    }
    let live = true;
    void bridge
      .suiteList()
      .then((listing) => {
        if (!live) return;
        setSuites(listing.suites);
        const first = listing.suites[0];
        if (first === undefined) {
          setAbsence('this profile holds no task suite, so there is no ladder to read: a suite is written from a pinned dataset folder');
          return;
        }
        setChosen({ id: first.suite.id, suiteVersion: first.suite.suiteVersion });
        return bridge
          .ladder({ id: first.suite.id, suiteVersion: first.suite.suiteVersion })
          .then((next) => {
            if (live) setView(next);
          });
      })
      .catch((reason: unknown) => {
        if (live) setAbsence(`the suites could not be read: ${refusalSentence(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [open]);

  if (!open) return null;

  const read = (id: string, suiteVersion: string): void => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.ladder !== 'function') return;
    setChosen({ id, suiteVersion });
    setVerdict(null);
    setRefusal(null);
    void bridge
      .ladder({ id, suiteVersion })
      .then((next) => {
        setView(next);
        setAbsence(null);
      })
      .catch((reason: unknown) => setAbsence(refusalSentence(reason)));
  };

  const writeFromDataset = async (): Promise<void> => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.suiteFromDataset !== 'function' || typeof bridge.openFolder !== 'function') {
      setRefusal('this build exposes no way to write a suite, so the ladder cannot start here');
      return;
    }
    setRefusal(null);
    const picked = await bridge.openFolder().catch((reason: unknown) => {
      setRefusal(refusalSentence(reason));
      return null;
    });
    if (picked === null) return;
    const written = await bridge.suiteFromDataset(picked).catch((reason: unknown) => {
      setRefusal(refusalSentence(reason));
      return null;
    });
    if (written === null) return;
    const listing = await bridge.suiteList().catch(() => null);
    if (listing !== null) setSuites(listing.suites);
    read(written.suite.id, written.suite.suiteVersion);
  };

  const saveSuite = async (next: TaskSuite): Promise<void> => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.saveSuite !== 'function') {
      setRefusal('this build exposes no suite writer, so this release list cannot be saved');
      return;
    }
    const written = await bridge.saveSuite(next).catch((reason: unknown) => {
      setRefusal(refusalSentence(reason));
      return null;
    });
    if (written === null) return;
    setSuites((current) =>
      current.map((entry) =>
        entry.suite.id === written.suite.id && entry.suite.suiteVersion === written.suite.suiteVersion ? written : entry,
      ),
    );
    read(written.suite.id, written.suite.suiteVersion);
  };

  const press = async (): Promise<void> => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (chosen === null || bridge === undefined || typeof bridge.gateRelease !== 'function') {
      setRefusal('this build exposes no release gate, so no verdict can be written');
      return;
    }
    setBusy(true);
    setRefusal(null);
    const answer = await bridge.gateRelease(chosen).catch((reason: unknown) => {
      setRefusal(refusalSentence(reason));
      return null;
    });
    setBusy(false);
    if (answer === null) return;
    setVerdict(answer);
    void bridge
      .ladder(chosen)
      .then((next) => setView(next))
      .catch(() => undefined);
  };

  const suite = view?.suite ?? null;
  const rungs = view?.rungs ?? [];

  return (
    <div className="ladder-scrim" role="dialog" aria-modal="true" aria-label="The release ladder">
      <section className="ladder" data-ladder={suite === null ? 'absent' : 'listed'}>
        <div className="ladder-head">
          <p className="ladder-title">The release ladder</p>
          <p className="ladder-count mono" data-ladder-summary>
            {absence ??
              (suite === null
                ? 'no suite is selected'
                : `${suite.id}@${suite.suiteVersion} · ${rungs.length} ${rungs.length === 1 ? 'claim' : 'claims'} over this set`)}
          </p>
          <button type="button" className="ladder-close" onClick={() => close(false)} aria-label="Close the ladder">
            Esc
          </button>
        </div>

        <div className="ladder-actions">
          <select
            className="ladder-select mono"
            name="ladder-suite"
            aria-label="Task suite"
            value={chosen === null ? '' : `${chosen.id}@${chosen.suiteVersion}`}
            onChange={(event) => {
              const cut = event.target.value.lastIndexOf('@');
              if (cut > 0) read(event.target.value.slice(0, cut), event.target.value.slice(cut + 1));
            }}
          >
            {suites.map((entry) => (
              <option key={`${entry.suite.id}@${entry.suite.suiteVersion}`} value={`${entry.suite.id}@${entry.suite.suiteVersion}`}>
                {`${entry.suite.id}@${entry.suite.suiteVersion}${entry.usable ? '' : ' · no reference set'}`}
              </option>
            ))}
          </select>
          <button type="button" className="ladder-write" data-ladder-write onClick={() => void writeFromDataset()}>
            {datasetRoot === null ? 'Choose a dataset folder…' : 'Write a suite from the open dataset'}
          </button>
          <button
            type="button"
            className="ladder-gate"
            data-ladder-press-gate
            disabled={busy || suite === null}
            onClick={() => void press()}
          >
            {busy ? 'running the gate' : 'Gate this release'}
          </button>
        </div>

        {refusal === null ? null : (
          <p className="ladder-absence mono" data-ladder-refusal>
            {refusal}
          </p>
        )}

        {suite === null ? null : (
          <>
            <p className="ladder-root mono" data-ladder-root>
              {suite.referenceSetRoot === null
                ? 'this suite pins no reference set root, so no claim can be measured against its initial states'
                : `reference set blake3-${suite.referenceSetRoot.replace(/^blake3-/, '')}`}
            </p>
            {view?.absence === null || view === null ? null : (
              <p className="ladder-absence mono" data-ladder-absence>
                {view.absence}
              </p>
            )}

            <div className="ladder-tasks">
              <p className="ladder-label mono">{`initial states · ${suite.tasks.length}`}</p>
              <ol className="ladder-task-list">
                {suite.tasks.map((task) => (
                  <li key={task.episode} className="ladder-task mono" data-ladder-task={task.episode}>
                    <span className="ladder-task-episode">{`episode ${task.episode}`}</span>
                    <span className="ladder-task-initial">{task.initial.replace(/^blake3-/, '').slice(0, 8)}</span>
                    <span className="ladder-task-text">{task.task ?? 'no task recorded for this episode'}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="ladder-policies">
              <p className="ladder-label mono">
                {suite.policies.length === 0
                  ? 'this release names no policy yet, so the gate has nothing to check'
                  : `policies in this release · ${suite.policies.length}`}
              </p>
              <ol className="ladder-policy-list">
                {suite.policies.map((named) => (
                  <li key={named} className="ladder-policy mono" data-ladder-policy={named}>
                    {named}
                  </li>
                ))}
              </ol>
              <div className="ladder-add">
                <input
                  className="ladder-input mono"
                  name="ladder-policy"
                  placeholder="a policy pin, as a claim names it"
                  value={policy}
                  onChange={(event) => setPolicy(event.target.value)}
                />
                <button
                  type="button"
                  className="ladder-add-press"
                  data-ladder-add-policy
                  disabled={policy.trim() === ''}
                  onClick={() => {
                    if (suite.policies.includes(policy.trim())) return;
                    void saveSuite({ ...suite, policies: [...suite.policies, policy.trim()] }).then(() => setPolicy(''));
                  }}
                >
                  Add policy
                </button>
              </div>
            </div>

            <div className="ladder-rungs">
              <p className="ladder-label mono">{'claims over this set · newest first'}</p>
              {rungs.length === 0 ? (
                <p className="ladder-absence mono" data-ladder-no-rungs>
                  no claim in this registry was measured over this suite&rsquo;s reference set
                </p>
              ) : (
                <ol className="ladder-rung-list">
                  {rungs.map((rung) => (
                    <li key={rung.address} className="ladder-rung mono" data-ladder-rung={rung.address} data-rung-status={rung.status}>
                      <span className="ladder-rung-date">{dayOf(rung.writtenAt)}</span>
                      <span className="ladder-rung-interval">{intervalOf(rung)}</span>
                      <span className="ladder-rung-machine">{machineOf(rung)}</span>
                      <span className="ladder-rung-status">
                        {rung.status === 'verified' ? 'verified' : 'stale'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}

        {verdict === null ? (
          view?.gate === null || view?.gate === undefined ? null : <Verdict gate={view.gate} kind="recorded" />
        ) : (
          <Verdict gate={verdict} kind="pressed" />
        )}
        {view?.gateAbsence === null || view?.gateAbsence === undefined ? null : (
          <p className="ladder-absence mono" data-ladder-gate-absence>
            {view.gateAbsence}
          </p>
        )}
      </section>
    </div>
  );
}

/** The verdict in the four lines the command prints, with each refusal named under it. */
function Verdict({ gate, kind }: { readonly gate: ReleaseGate; readonly kind: 'pressed' | 'recorded' }): JSX.Element {
  return (
    <div className="ladder-verdict" data-ladder-gate={kind} data-gate-ok={gate.ok ? 'yes' : 'no'}>
      <ol className="ladder-gate-lines">
        {gate.lines.map((text, index) => (
          <li key={index} className="ladder-gate-line mono" data-ladder-gate-line={index + 1}>
            {text}
          </li>
        ))}
      </ol>
      {gate.refusals.map((refusal) => (
        <p key={refusal.policy} className="ladder-absence mono" data-ladder-gate-refusal={refusal.policy}>
          {`${refusal.reason} · ${refusal.sentence}`}
        </p>
      ))}
      <p className="ladder-absence mono" data-ladder-gate-when>{`verdict written ${dayOf(gate.at)}`}</p>
    </div>
  );
}
