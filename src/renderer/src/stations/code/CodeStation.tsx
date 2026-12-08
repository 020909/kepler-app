import { useWorkbench } from '@renderer/state/workbench';
import { DiffView } from './DiffView';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { FolderCode, GitPullRequestDraft } from 'lucide-react';
import type { ComposedChange } from '../../../../shared/change';
import type { Bill } from '../../../../shared/bill';
import { useKeplerStore } from '@renderer/state/store';
import { stationById } from '@renderer/design/shell';
import { EmptyState } from '@renderer/components/EmptyState';
import { openFolderFlow } from '@renderer/state/open-folder';
import { ProposalSlot } from './ProposalSlot';
import { ChangePanel } from './ChangePanel';
import { PhysicalDiffPanel } from './PhysicalDiffPanel';
import { BillStrip } from './BillStrip';
import { billFromHash } from './bill-fixtures';
import { requestFromHash } from './change-fixtures';
import { ChangeComposer } from './ChangeComposer';
import { EMPTY_COMPOSE, type ComposeDraft } from './compose';
import { DEMO_DIAGNOSTIC, DEMO_ROUTE, REFUSED, cannedFor } from './canned';
import { refusalSentence } from '../../../../shared/refusal';
import { Workbench } from './Workbench';
import { AgentPane } from './AgentPane';
import { useAgentRecord } from '@renderer/state/agent';
import { scopeLine, useSelection } from '@renderer/state/selection';
import { useStationKeys } from '@renderer/components/station-keys';
import type { RepairOutcome } from './proposal';
import type { PhysicalRequest } from '../../../../shared/panels';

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
  const projectRoot = useWorkbench((state) => state.root);
  const root = useKeplerStore((state) =>
    state.fossils.status === 'ready' ? state.fossils.root : state.dataset.status === 'ready' ? state.dataset.index.root : null,
  );
  const datasetEpisodes = useKeplerStore((state) =>
    state.dataset.status === 'ready' ? state.dataset.index.episodes.length : null,
  );
  const selection = useSelection();
  // A model's edit carries the reference that justifies it, and the card prints it.
  const [changeReference, setChangeReference] = useState<string | null>(null);
  const [demoted, setDemoted] = useState(false);
  /**
   * The two things a person does at this station: read and edit the project's files, or
   * read what a run would change. The workbench is the default because a person who opened
   * a project came here to look at it; a proposal, a hash or the demo channel turns the
   * station to the change panel, which is the surface that answers a repair.
   */
  const [view, setView] = useState<'workbench' | 'change' | 'agent'>(() => {
    const hash = typeof window === 'undefined' ? '' : window.location.hash;
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    if (params.get('agent') !== null) return 'agent';
    return params.get('proposal') === null && params.get('change') === null ? 'workbench' : 'change';
  });
  /**
   * The agent's record for this folder, and one place every answer to it goes: a refused call
   * reloads the record so the pane shows what the main process actually holds rather than what the
   * button hoped.
   */
  const agent = useAgentRecord(root);
  /**
   * The model pair the physical diff draws, when there is one.
   *
   * Two ways in, and both end at the same panel: a window named on the command line with
   * `physical-before` and `physical-after` is asking to review that pair, and otherwise the newest
   * proposal the agent's record holds against an MJCF file is the change under review. A change to
   * anything else is not a physical change and the panel does not pretend it is.
   */
  const physicalRequest = useMemo<PhysicalRequest | null>(() => {
    const params = new URLSearchParams((typeof window === 'undefined' ? '' : window.location.hash).replace(/^#/, ''));
    const before = params.get('physical-before');
    const after = params.get('physical-after');
    if (before !== null && after !== null) {
      return { root, file: params.get('physical-file') ?? before, before, after };
    }
    const model = (agent.state?.proposals ?? []).filter(
      (proposal) => /\.(xml|mjcf)$/i.test(proposal.file) && proposal.before !== null && proposal.after !== null,
    );
    const newest = model[model.length - 1];
    if (newest === undefined || newest.before === null || newest.after === null) return null;
    return { root, file: newest.file, before: newest.before, after: newest.after };
  }, [root, agent.state]);
  const answer = useCallback(
    async (call: () => Promise<unknown>) => {
      try {
        await call();
      } catch {
        // The record is the answer either way; the refetch below shows the refusal as a row.
      }
      agent.refresh();
    },
    [agent],
  );
  const wasOutcome = useRef<RepairOutcome | null>(outcome);
  useEffect(() => {
    // A proposal arriving is the one thing that may move a person from the editor to the
    // change panel; switching back is theirs to do.
    if (wasOutcome.current === null && outcome !== null) setView('change');
    wasOutcome.current = outcome;
  }, [outcome]);
  // The station's own keys, declared in components/station-keys.ts: w, c and a for its three panes.
  useStationKeys('code', { w: () => setView('workbench'), c: () => setView('change'), a: () => setView('agent') });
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
   * What the composer answered: the four bands and the bill, from one call.
   *
   * The price is not asked for separately any more: `changePrice` composes the change and prices it
   * over the folder's own attempts in the same request, so the strip beside the bands cannot be
   * about a different edit than the bands are.
   */
  const onCompose = (result: { change: ComposedChange; bill: Bill | null; draft: ComposeDraft } | { refusal: string; draft: ComposeDraft }): void => {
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
    if (result.bill !== null) setBill(result.bill);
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
      {/* One bar, as in Cursor and T3 Code: the station's name and its views on a line, so the
          workbench below takes the screen. The scope is the title's hover. */}
      <div className="code-bar">
      <div className="station-head">
        <h1
          className="station-title"
          id="station-title"
          title={`The change composed for ${scopeLine(selection.selected)}`}
        >
          {STATION.title}
        </h1>
        <p className="station-scope k-visually-hidden" data-code-iteration={selection.selected?.id ?? 'none'}>
          {`the change composed for ${scopeLine(selection.selected)}`}
        </p>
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
        {/* The agent's own record: what it read, the diff it proposed, the command it asked to run. */}
        <button
          type="button"
          role="tab"
          className="code-view"
          aria-selected={view === 'agent'}
          data-code-view="agent"
          onClick={() => setView('agent')}
          title="Review the changes the agent proposed"
        >
          Review
        </button>
      </div>
      </div>

      {view !== 'workbench' && projectRoot === null && root === null && outcome === null && change === null ? (
        // No folder open: Change and Review have nothing to read, so they show the one way in.
        <div className="code-empty" data-code-view-body={view}>
          <EmptyState icon={FolderCode}
            title="Open a project"
            line={view === 'agent' ? 'Review shows what the agent read, changed and ran in a project.' : 'Change shows what a run would change in a project, priced from its history.'}
            actionLabel="Open a folder"
            onAction={() => void openFolderFlow()}
          />
        </div>
      ) : view === 'agent' ? (
        <div className="code-agent" data-code-view-body="agent">
          <AgentPane
            state={agent.state}
            refusal={agent.refusal}
            onAccept={(id) => void answer(() => window.kepler.acceptAgentChange({ root: root ?? '', id }))}
            onReject={(id, reason) => void answer(() => window.kepler.rejectAgentChange({ root: root ?? '', id, reason }))}
            onEdit={(id, content) => void answer(() => window.kepler.editAgentChange({ root: root ?? '', id, content }))}
            onUndo={() => void answer(() => window.kepler.undoAgentWrite(root ?? ''))}
            onAnswer={(id, approve, reason) =>
              void answer(() =>
                window.kepler.answerAgentCommand({
                  id,
                  answer: approve ? { kind: 'approve' } : { kind: 'refuse', reason },
                }),
              )
            }
            onCancel={(id) => void answer(() => window.kepler.cancelAgentCommand({ root: root ?? '', id }))}
            onRules={(rules) => void answer(() => window.kepler.agentRules({ rules }))}
          />
        </div>
      ) : view === 'workbench' ? (
        <div className="code-workbench" data-code-view-body="workbench">
          <Workbench />
        </div>
      ) : (
        <div className="code-change" data-code-view-body="change">
          {/* What git sees in the working tree, before anything this panel composes. */}
          <DiffView root={projectRoot} />
          {/* The way in: a change composed from a real file, priced from the folder's history. */}
          <ChangeComposer
            root={root}
            datasetEpisodes={datasetEpisodes}
            onCompose={onCompose}
            initial={captured}
          />
          {/* No apply path yet: the resolver's write is the next half, so an
              acceptance here is a preview and the panel says so rather than reporting
              a file it did not touch. */}
          <ChangePanel change={change} refusal={changeRefusal} reference={changeReference} />
          {/* The same change to a model, read as the robot it moves rather than the lines it edits. */}
          {physicalRequest === null ? null : <PhysicalDiffPanel request={physicalRequest} />}
          <BillStrip bill={bill} />

          {outcome === null && change === null ? (
            projectRoot !== null ? (
              <div className="code-quiet" data-code-quiet>
                <p className="code-quiet-title">Nothing proposed yet</p>
                <p className="code-quiet-line">Repairs appear here when a diagnostic has a value to change.</p>
              </div>
            ) : (
              <EmptyState icon={GitPullRequestDraft}
                title="Nothing proposed yet"
                line="Repairs appear here when a diagnostic has a value to change."
                actionLabel="Open a folder"
                onAction={() => void openFolderFlow()}
              />
            )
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
