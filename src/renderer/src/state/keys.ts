import { useEffect } from 'react';
import { STATION_IDS, type StationId, type Tempo } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { useWorkbench } from '@renderer/state/workbench';

/**
 * The keys the demo is performed with, and nothing else (E1).
 *
 * Every surface here is reachable without them, and none of it is reachable by a
 * person opening the application without a gesture that opens a folder. So the
 * map is small on purpose: one key to open a folder, one per station, and the
 * four that move a sequence forward. A key that does nothing visible is a lie
 * about the product, so no key is bound for a surface that does not exist.
 *
 * The stepping keys are decided here rather than by the surface they move, because
 * one key means two things and only one place may decide which. `,` and `.` step
 * one iteration at Fit tempo and one frame of the transport at Take tempo; a surface
 * that listened for them itself would also hear them at the other tempo, and a key
 * that does two things at once is worse than a key that does nothing.
 *
 * The decision is a pure function of the keystroke and where the cursor is, so a
 * test can hold every key against every station without a browser.
 */

export type Command =
  | { readonly kind: 'open-folder' }
  | { readonly kind: 'station'; readonly station: StationId }
  | { readonly kind: 'compare' }
  | { readonly kind: 'paired' }
  | { readonly kind: 'bisect' }
  | { readonly kind: 'divergence' }
  | { readonly kind: 'trial' }
  | { readonly kind: 'handoff' }
  | { readonly kind: 'code-proposal' }
  | { readonly kind: 'actions' }
  | { readonly kind: 'copy-card' }
  | { readonly kind: 'tempo' }
  | { readonly kind: 'corpus' }
  | { readonly kind: 'terminal' }
  | { readonly kind: 'review' }
  | { readonly kind: 'data-diff' }
  | { readonly kind: 'sweep' }
  | { readonly kind: 'registry' }
  | { readonly kind: 'ladder' }
  | { readonly kind: 'intake' }
  | { readonly kind: 'operation' }
  | { readonly kind: 'consent' }
  | { readonly kind: 'agent' }
  | { readonly kind: 'step-iteration'; readonly direction: 1 | -1 }
  | { readonly kind: 'step-playhead'; readonly direction: 1 | -1 }
  | { readonly kind: 'replay-debug' };

export interface Keystroke {
  readonly key: string;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
}

export interface Where {
  readonly station: StationId;
  /** What the transport is reading: one episode, or every fit in the selected set. */
  readonly tempo: Tempo;
  /** True while a person is typing into a field, where no key belongs to us. */
  readonly typing: boolean;
  /** How many judgements this session has recorded. `W` needs one to be a command at all. */
  readonly verdicts?: number;
}

/** `,` and `.` are earlier and later; the angle brackets are the same keys shifted. */
export function stepFor(key: string): 1 | -1 | null {
  if (key === ',' || key === '<') return -1;
  if (key === '.' || key === '>') return 1;
  return null;
}

/** Station order is the rail's order, so `Cmd 1` is the first station a person sees. */
export function stationForDigit(key: string): StationId | null {
  // One digit per station, in the rail's order, however many stations there are: the ninth is `9`
  // and the mapping follows the list rather than a count written twice.
  if (key.length !== 1 || key < '1' || key > '9') {
    return null;
  }
  return STATION_IDS[Number(key) - 1] ?? null;
}

export function commandFor(event: Keystroke, where: Where): Command | null {
  if (event.altKey === true) {
    return null;
  }

  const letter = event.key.toLowerCase();
  const accelerator = event.metaKey === true || event.ctrlKey === true;

  /**
   * A focused field owns the letters typed into it, and nothing more.
   *
   * The application's accelerators keep working while a reason box has focus — a folder
   * that cannot be opened because a textarea is focused reads as a dead key, and that is
   * exactly how the restart failed once: the restored station left a field focused and
   * `Cmd O` was swallowed. Copy is the exception, because inside a field `Cmd C` is the
   * field's own copy and stealing it would take the text a person just selected.
   */
  if (where.typing && !accelerator) {
    return null;
  }
  if (where.typing && accelerator && letter === 'c') {
    return null;
  }

  if (accelerator) {
    if (letter === 'o') {
      return { kind: 'open-folder' };
    }
    if (letter === 'c') {
      return { kind: 'copy-card' };
    }
    if (letter === 'k') {
      return { kind: 'actions' };
    }
    // Shift F is the corpus: the drawer that answers what this machine has tried.
    if (letter === 'f' && event.shiftKey === true) {
      return { kind: 'corpus' };
    }
    // Shift R is the review queue: what needs a person, and what happened while nobody looked.
    if (letter === 'r' && event.shiftKey === true) {
      return { kind: 'review' };
    }
    // Shift D is the data diff: what is different between two reference sets, by content hash.
    if (letter === 'd' && event.shiftKey === true) {
      return { kind: 'data-diff' };
    }
    // Shift S is the sweep: one question asked N times with one knob moved, and its spend.
    if (letter === 's' && event.shiftKey === true) {
      return { kind: 'sweep' };
    }
    // Shift G is the registry: the policies this profile admitted, and the way in for another.
    if (letter === 'g' && event.shiftKey === true) {
      return { kind: 'registry' };
    }
    // Shift L is the release ladder: a versioned task suite, its claims, and the tag gate.
    if (letter === 'l' && event.shiftKey === true) {
      return { kind: 'ladder' };
    }
    // Shift I is the intake ladder: a foreign corpus read into the table the gates already read.
    if (letter === 'i' && event.shiftKey === true) {
      return { kind: 'intake' };
    }
    // Shift A is the agent pane: the sentence, the meter and the turn. It is open by default, and
    // this key is how a person closes it to give the canvas its width back.
    if (letter === 'a' && event.shiftKey === true) {
      return { kind: 'agent' };
    }
    // J is the operation surface: what it asked for, what the gate said, and what came back.
    if (letter === 'j' && event.shiftKey !== true) {
      return { kind: 'operation' };
    }
    // Shift P is the consent surface: the bytes that would leave, and the decision about them.
    if (letter === 'p' && event.shiftKey === true) {
      return { kind: 'consent' };
    }
    const station = stationForDigit(event.key);
    return station === null ? null : { kind: 'station', station };
  }

  /**
   * `Tab` is the glue pane, and only at the station that has the document it belongs to. A
   * field keeps its own Tab: the check above returns early while a person is typing, and both
   * Monaco and xterm put a textarea under the cursor, so indentation and completion still win.
   */
  if (event.key === 'Tab') {
    return where.station === 'code' ? { kind: 'terminal' } : null;
  }

  if (event.key === 'Enter') {
    // The audit strip owns Enter on its own station; the brief is where Enter
    // means "show me the comparison this evaluation came from".
    return where.station === 'evaluate' ? { kind: 'compare' } : null;
  }

  const step = stepFor(event.key);
  if (step !== null) {
    return where.tempo === 'fit'
      ? { kind: 'step-iteration', direction: step }
      : { kind: 'step-playhead', direction: step };
  }

  if (letter === 't') {
    return { kind: 'tempo' };
  }

  if (letter === 'p') {
    return { kind: 'paired' };
  }

  /**
   * `B` is the bisect: one protocol across the checkpoints that bracket a change, with the pairing
   * verified at each. It is a toggle on the comparison surface rather than a seventh station.
   */
  if (letter === 'b') {
    return { kind: 'bisect' };
  }

  /**
   * `V` is the divergence ledger: two artefacts held as one and stepped by event. Like `B` it is a
   * column on the comparison surface rather than a station of its own.
   */
  if (letter === 'v') {
    return { kind: 'divergence' };
  }

  /** `X` is the paired trial: two arms over the same states, blind until a row is scored. */
  if (letter === 'x') {
    return { kind: 'trial' };
  }

  /**
   * `W` is Replay's second mode, not a seventh station, and it only exists once a judgement has
   * been recorded in this session: it shows the judgement the record holds for that episode under
   * the pair the bars draw. With nothing recorded there is no debug view to open, so the key is
   * not bound rather than opening an empty panel.
   */
  if (letter === 'w') {
    return (where.verdicts ?? 0) > 0 ? { kind: 'replay-debug' } : null;
  }

  if (letter === 'h') {
    return { kind: 'handoff' };
  }

  if (letter === 'a') {
    // The proposal is a recorded model run: with the model off, nothing in the
    // build proposes one, so this is the only way a person performing the demo
    // reaches the card at all.
    return { kind: 'code-proposal' };
  }

  return null;
}

/** The mounted surface hears this and turns the paired verdict on. */
export const PAIRED_EVENT = 'kepler:paired-verdict';
/** The mounted handoff card hears this and copies itself as Markdown. */
export const COPY_CARD_EVENT = 'kepler:copy-card';
/** The action surface hears this and opens. */
export const ACTIONS_EVENT = 'kepler:actions';
/** The comparison surface hears this and opens the bisect column. */
export const BISECT_EVENT = 'kepler:bisect';
/** And this one, the divergence ledger. */
export const DIVERGENCE_EVENT = 'kepler:divergence';
/** And this one, the paired trial. */
export const TRIAL_EVENT = 'kepler:trial';
/**
 * The transport hears this and moves its handle.
 *
 * A surface cannot own the stepping keys, because at the other tempo the same key
 * belongs to the iteration; so the keymap decides and tells the transport what
 * happened. `direction` is `-1` or `1` in the event's detail.
 */
export const PLAYHEAD_EVENT = 'kepler:playhead-step';

function typingIn(target: EventTarget | null): boolean {
  if (target === null || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Installed once, at module scope, before React renders.
 *
 * A listener installed inside a component's effect attaches after the first paint, so a
 * keystroke arriving during a warm load — which is most of them in a harness — is
 * discarded, and the application then looks as if the key does not work. Installing from
 * `main.tsx` closes that window instead of narrowing it.
 */
let installed = false;

export function installKeymap(): void {
  if (typeof window === 'undefined' || installed) {
    return;
  }
  installed = true;
  {
    const onKey = (event: KeyboardEvent): void => {
      const store = useKeplerStore.getState();
      const command = commandFor(event, {
        station: store.station,
        tempo: store.tempo,
        typing: typingIn(event.target),
        verdicts: store.verdicts.length,
      });
      if (command === null) {
        return;
      }
      event.preventDefault();

      switch (command.kind) {
        case 'open-folder': {
          const folder = window.kepler?.openFolder;
          if (typeof folder !== 'function') {
            console.error('Cmd O: this build exposes no folder dialog');
            return;
          }
          void folder().then((root) => {
            if (root === null) {
              return;
            }
            // A chosen folder can be a dataset, a run's outputs, the run itself, or
            // a policy repository, so three doors are opened on the same path and
            // the one that finds nothing says so in its own station. The workbench
            // is the one that always has something: a folder is a tree.
            void useWorkbench.getState().openProject(root);
            void useKeplerStore
              .getState()
              .openDataset(root)
              .then(() => {
                // Choosing a folder and landing on a station that shows nothing reads
                // as a failed open. The station that shows what was chosen is where a
                // person belongs after choosing it.
                useKeplerStore.getState().setStation('visualise');
              })
              .catch(() => {
                // Not a dataset: a repository full of configs belongs in the
                // workbench, which is the Code station.
                useKeplerStore.getState().setStation('code');
              });
            void useKeplerStore.getState().openFossils(root);
          });
          return;
        }
        case 'station': {
          store.setStation(command.station);
          return;
        }
        case 'compare': {
          store.setStation('replay');
          return;
        }
        case 'paired': {
          store.setStation('replay');
          window.dispatchEvent(new CustomEvent(PAIRED_EVENT));
          return;
        }
        case 'handoff': {
          void import('@renderer/state/beats').then(({ demoBeat }) => demoBeat('handoff'));
          return;
        }
        case 'actions': {
          window.dispatchEvent(new CustomEvent(ACTIONS_EVENT));
          return;
        }
        case 'code-proposal': {
          void import('@renderer/state/beats').then(({ demoBeat }) => demoBeat('code-proposal'));
          return;
        }
        case 'copy-card': {
          window.dispatchEvent(new CustomEvent(COPY_CARD_EVENT));
          return;
        }
        case 'terminal': {
          useKeplerStore.getState().setTerminalOpen(!useKeplerStore.getState().terminalOpen);
          return;
        }
        case 'corpus': {
          // Toggling rather than opening, so the same key that reaches the drawer leaves it.
          useKeplerStore.getState().setCorpusOpen(!useKeplerStore.getState().corpusOpen);
          return;
        }
        case 'review': {
          useKeplerStore.getState().setReviewOpen(!useKeplerStore.getState().reviewOpen);
          return;
        }
        case 'data-diff': {
          useKeplerStore.getState().setDataDiffOpen(!useKeplerStore.getState().dataDiffOpen);
          return;
        }
        case 'sweep': {
          useKeplerStore.getState().setSweepOpen(!useKeplerStore.getState().sweepOpen);
          return;
        }
        case 'registry': {
          useKeplerStore.getState().setRegistryOpen(!useKeplerStore.getState().registryOpen);
          return;
        }
        case 'ladder': {
          useKeplerStore.getState().setLadderOpen(!useKeplerStore.getState().ladderOpen);
          return;
        }
        case 'intake': {
          useKeplerStore.getState().setIntakeOpen(!useKeplerStore.getState().intakeOpen);
          return;
        }
        case 'operation': {
          useKeplerStore.getState().setOperationOpen(!useKeplerStore.getState().operationOpen);
          return;
        }
        case 'consent': {
          useKeplerStore.getState().setConsentOpen(!useKeplerStore.getState().consentOpen);
          return;
        }
        /**
         * One conversation, so both keys open it. `Cmd Shift A` used to open a chat with no tools and
         * a person had to know which panel a request belonged in; the catalogue now holds both halves
         * and says which class each tool is, so the answer is the same whichever key was pressed.
         */
        case 'agent': {
          useKeplerStore.getState().setOperationOpen(!useKeplerStore.getState().operationOpen);
          return;
        }
        case 'trial': {
          store.setStation('replay');
          window.dispatchEvent(new CustomEvent(TRIAL_EVENT));
          return;
        }
        case 'divergence': {
          store.setStation('replay');
          window.dispatchEvent(new CustomEvent(DIVERGENCE_EVENT));
          return;
        }
        case 'bisect': {
          // The column lives on the comparison surface, so the key opens it there rather than
          // toggling a panel nobody can see from another station.
          store.setStation('replay');
          window.dispatchEvent(new CustomEvent(BISECT_EVENT));
          return;
        }
        case 'tempo': {
          store.setTempo(store.tempo === 'take' ? 'fit' : 'take');
          return;
        }
        case 'replay-debug': {
          // Replay's second mode, on the station that owns it: the station changes and the mode
          // toggles, so the same key opens and closes it and a person never has to find a control.
          store.setStation('replay');
          store.setReplayDebug(!useKeplerStore.getState().replayDebug);
          return;
        }
        case 'step-iteration': {
          store.stepSelection(command.direction);
          return;
        }
        case 'step-playhead': {
          window.dispatchEvent(
            new CustomEvent(PLAYHEAD_EVENT, { detail: { direction: command.direction } }),
          );
          return;
        }
      }
    };

    window.addEventListener('keydown', onKey);
  }
}

/** Kept for components that want the keymap to exist, and harmless to call twice. */
export function useKeymap(): void {
  useEffect(() => {
    installKeymap();
  }, []);
}