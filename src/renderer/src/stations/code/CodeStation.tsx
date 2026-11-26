import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { ComposedChange } from '../../../../shared/change';
import { useKeplerStore } from '@renderer/state/store';
import { stationById } from '@renderer/design/shell';
import { ProposalSlot } from './ProposalSlot';
import { ChangePanel } from './ChangePanel';
import { BillStrip } from './BillStrip';
import { billFromHash } from './bill-fixtures';
import { requestFromHash } from './change-fixtures';
import { ChangeComposer } from './ChangeComposer';
import { EMPTY_COMPOSE, effectPointsOf, type ComposeDraft } from './compose';
import { DEMO_DIAGNOSTIC, DEMO_ROUTE, REFUSED, cannedFor } from './canned';
import { refusalSentence } from '../../../../shared/refusal';
import { Workbench } from './Workbench';
import type { RepairOutcome } from './proposal';

const STATION = stationById('code');

/** The chrome's own sentence, verbatim from `repairAcceptance`. */
const DEMOTED_LINE =
  'config-repair: 2 of 20 offered accepted (10%), under the 15% floor, so it demotes itself';

/**
 * The Code station's repair card.
 *
 * A live answer arrives over the bridge once the action exists; until then the
 * demo's beat renders a recorded answer through exactly the same component, so
 * the surface being shown is the surface being tested. The diagnostic stays on
 * screen above the slot, because a card that outlives its diagnostic is how a
 * product convinces someone a change worked.
 */
export function CodeStation(): JSX.Element {
  const [name, setName] = useState<string | null>(null);
  const outcome = useKeplerStore((state) => state.proposal);
  const setProposalStore = useKeplerStore((state) => state.setProposal);
  const disposition = useKeplerStore((state) => state.proposalDisposition);
  const setDispositionStore = useKeplerStore((state) => state.setProposalDisposition);
  const [anchored, setAnchored] = useState(false);
  // The composed change this station is showing, as the resolver computed it, and
  // the resolver's refusal when it refused to compose one at all.
  const [change, setChange] = useState<ComposedChange | null>(null);
  const [changeRefusal, setChangeRefusal] = useState<string | null>(null);
  // The bill this station shows, priced by the shared arithmetic from the attempts a
  // run names. Until an editor hands the resolver a draft, a named bill comes from
  // the hash the same way a change does.
  const [bill, setBill] = useState<ReturnType<typeof billFromHash>>(null);
  // The folder the window has open: a config is read from inside it and the bill is priced over it.
  const root = useKeplerStore((state) =>
    state.fossils.status === 'ready' ? state.fossils.root : state.dataset.status === 'ready' ? state.dataset.index.root : null,
  );
  const datasetEpisodes = useKeplerStore((state) =>
    state.dataset.status === 'ready' ? state.dataset.index.episodes.length : null,
  );
  // A model's edit carries the reference that justifies it, and the card prints it.
  const [changeReference, setChangeReference] = useState<string | null>(null);
  const [demoted, setDemoted] = useState(false);
  /**
   * The two things a person does at this station: read and edit the project's files, or
   * read what a run would change. The workbench is the default because a person who opened
   * a project came here to look at it; a proposal, a hash or the demo channel turns the
   * station to the change panel, which is the surface that answers a repair.
   */
  const [view, setView] = useState<'workbench' | 'change'>(() => {
    const hash = typeof window === 'undefined' ? '' : window.location.hash;
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    return params.get('proposal') === null && params.get('change') === null ? 'workbench' : 'change';
  });
  const wasOutcome = useRef<RepairOutcome | null>(outcome);
  useEffect(() => {
    // A proposal arriving is the one thing that may move a person from the editor to the
    // change panel; switching back is theirs to do.
    if (wasOutcome.current === null && outcome !== null) setView('change');
    wasOutcome.current = outcome;
  }, [outcome]);
  const setOutcome = setProposalStore;
  const setDisposition = setDispositionStore;

  useEffect(() => {
    const params = new URLSearchParams(
      (typeof window === 'undefined' ? '' : window.location.hash).replace(/^#/, ''),
    );
    const requested = params.get('proposal');
    setName(requested);
    // A retired action shows its acceptance line and no card, whatever was asked for.
    if (params.get('action') === 'demoted') {
      setDemoted(true);
    }
    if (requested === null) {
      // Nothing named on the command line: leave whatever the demo channel set.
      return;
    }
    setOutcome(cannedFor(requested));
    setDisposition(requested === 'accepted' ? 'accepted' : null);
  }, []);

  // A change comes from the resolver, never from the renderer: the composer hands it a
  // real file and the text the edit would leave, and the four bands are computed from
  // them. A refused edit is a rejected promise rather than a band with a verdict, so
  // its sentence is the refusal and no band renders beside it.
  //
  // A capture may name a composition in the hash; that only fills the composer's fields,
  // so the surface being photographed is the surface a person drives.
  const [captured, setCaptured] = useState<ComposeDraft>(EMPTY_COMPOSE);
  useEffect(() => {
    const request = requestFromHash(window.location.hash);
    setBill(billFromHash(window.location.hash));
    if (request === null) {
      setCaptured(EMPTY_COMPOSE);
      return;
    }
    setCaptured({
      file: request.file,
      after: request.after,
      author: request.author.kind === 'model' ? 'model' : 'human',
      reference: request.author.kind === 'model' ? (request.author.reference ?? '') : '',
      cli: (request.cli ?? []).join(' '),
      effectPoints: '6',
    });
    setChangeReference(request.author.kind === 'model' ? (request.author.reference ?? null) : null);
    const resolver = window.kepler?.change;
    if (typeof resolver !== 'function') return;
    let cancelled = false;
    void resolver(request)
      .then((composed) => {
        if (!cancelled) setChange(composed);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setChange(null);
          setChangeRefusal(refusalSentence(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Price the change, from the history the folder holds.
   *
   * The question is the person's: the effect they want to detect, the episodes the dataset they
   * are about to read has, and whether the change forces a rerecord. A folder with no history
   * gets the strip's own sentence about that rather than a figure this surface made up.
   */
  const price = (composed: ComposedChange | null, answered: ComposeDraft): void => {
    const bridge = window.kepler;
    if (typeof bridge?.bill !== 'function' || root === null) return;
    const effect = effectPointsOf(answered);
    if (effect === null) return;
    void bridge
      .bill({
        root,
        question: {
          datasetEpisodes,
          rolloutSeconds: null,
          // A vocabulary consequence is the dataset's schema moving, which forces a rerecord.
          changesVocabulary: composed !== null && composed.vocabulary.length > 0,
          effectPoints: effect,
          baselineRate: null,
        },
      })
      .then((priced) => setBill(priced))
      .catch(() => undefined);
  };

  const onCompose = (result: { change: ComposedChange; draft: ComposeDraft } | { refusal: string; draft: ComposeDraft }): void => {
    if ('refusal' in result) {
      setChange(null);
      setChangeRefusal(result.refusal);
      setChangeReference(null);
      return;
    }
    const author = result.draft.author;
    setChange(result.change);
    setChangeRefusal(null);
    setChangeReference(
      author === 'model' && result.draft.reference.trim() !== '' ? result.draft.reference.trim() : null,
    );
    price(result.change, result.draft);
  };

  const onAnchor = useCallback(() => {
    const retargeted = cannedFor('retargeted');
    if (retargeted !== null) {
      // The refusal stays on the outcome, because the card says which key the
      // second proposal is anchored on: a re-target with no record of what it was
      // re-targeted from reads exactly like a first proposal, which it is not.
      setOutcome({ ...retargeted, refusal: REFUSED.refusal });
      setAnchored(true);
      setDisposition(null);
    }
  }, []);

  const onAccept = useCallback(() => {
    setDisposition('accepted');
  }, []);

  const onReject = useCallback(() => {
    setDisposition('rejected');
  }, []);

  const citedBy = useMemo(
    () => (disposition === 'accepted' ? { changes: 1, at: new Date() } : null),
    [disposition],
  );

  return (
    <section className="station code" aria-labelledby="station-title" data-station-body="code">
      <div className="station-head">
        <h1 className="station-title" id="station-title">
          {STATION.title}
        </h1>
        <p className="station-statement">{STATION.statement}</p>
      </div>

      <div className="code-views" role="tablist" aria-label="Code views">
        <button
          type="button"
          role="tab"
          className="code-view"
          aria-selected={view === 'workbench'}
          data-code-view="workbench"
          onClick={() => setView('workbench')}
        >
          Workbench
        </button>
        <button
          type="button"
          role="tab"
          className="code-view"
          aria-selected={view === 'change'}
          data-code-view="change"
          onClick={() => setView('change')}
        >
          Change
        </button>
      </div>
      <div className="code-views" role="tablist" aria-label="Code views">
        <button
          type="button"
          role="tab"
          className="code-view"
          aria-selected={view === 'workbench'}
          data-code-view="workbench"
          onClick={() => setView('workbench')}
        >
          Workbench
        </button>
        <button
          type="button"
          role="tab"
          className="code-view"
          aria-selected={view === 'change'}
          data-code-view="change"
          onClick={() => setView('change')}
        >
          Change
        </button>
      </div>

      {view === 'workbench' ? (
        <Workbench />
      ) : (
        <div className="code-change" data-code-view-body="change">
          {/* The way in: a change composed from a real file, priced from the folder's history. */}
          <ChangeComposer root={root} onCompose={onCompose} initial={captured} />
          {/* No apply path yet: the resolver's write is the next half, so an
              acceptance here is a preview and the panel says so rather than reporting
              a file it did not touch. */}
          <ChangePanel change={change} refusal={changeRefusal} reference={changeReference} />
          <BillStrip bill={bill} />

          {outcome === null && change === null ? (
            <div className="standing">
              <p className="standing-label">Nothing here yet</p>
              <p className="standing-reason">
                A repair card appears where a diagnostic has a value to change. Nothing has been opened,
                so nothing has been proposed.
              </p>
            </div>
          ) : (
            <>
              <p className="code-diagnostic mono">
                {anchored ? 'training.device: cuda:0 \u00b7 no CUDA device on this machine' : DEMO_DIAGNOSTIC}
              </p>
              <ProposalSlot
                outcome={outcome}
                route={DEMO_ROUTE}
                disposition={disposition}
                onAccept={onAccept}
                onReject={onReject}
                onAnchor={onAnchor}
                citedBy={citedBy}
                actionState={demoted ? 'demoted' : 'on'}
                acceptanceLine={DEMOTED_LINE}
              />
              {name === null ? null : <span className="code-source" data-canned={name} hidden />}
            </>
          )}
        </div>
      )}
    </section>
  );
}
