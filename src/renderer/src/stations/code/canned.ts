import type { RepairOutcome, RepairRoute } from './proposal';

/**
 * The canned answer the demo beat renders.
 *
 * The demo runs with no network and no model, so the proposal it shows is a
 * recorded one. It is not shaped differently from a live answer: the same
 * outcome, the same route object, the same five states. Only the source differs,
 * which is why the slot cannot tell and does not need to.
 */

export const DEMO_ROUTE: RepairRoute = {
  provider: 'local',
  model: 'qwen2.5-coder:1.5b',
  payloadClass: 'numeric',
  bytes: 31,
};

/** The diagnostic the beat opens on: a CUDA device on a machine with no CUDA. */
export const DEMO_DIAGNOSTIC = 'training.device: cuda:0 \u00b7 no CUDA device on this machine';

/**
 * The refusal the beat turns on, verbatim: the model named a key that does not
 * exist, and the sentence ends by naming the one the code does read, which is
 * what the surface turns into a keystroke.
 */
const ILLEGAL_KEY =
  'the proposed change was refused before the card rendered: nothing in the target reads training.devcie; it reads training.device';

/** The first proposal: a key nothing reads, refused before any card existed. */
export const REFUSED: RepairOutcome = {
  renders: false,
  changes: [{ key: 'training.devcie', from: null, to: 'cuda' }],
  verdicts: [],
  closes: false,
  refusal: ILLEGAL_KEY,
  refusalClass: 'illegal-key',
};

/**
 * The second proposal, for the key the refusal named. It renders, its key passes
 * the validator, and the value is marked rather than ticked because nothing in
 * this build can check `cuda` against a machine that has no GPU.
 */
export const RETARGETED: RepairOutcome = {
  renders: true,
  changes: [{ key: 'training.device', from: null, to: 'cuda' }],
  verdicts: [
    {
      name: 'the key is one the code reads',
      passed: true,
      detail: 'the target reads training.device',
    },
    {
      name: 'the value is legal for this key',
      passed: false,
      detail: 'the value was not checked against the code',
    },
  ],
  closes: false,
  refusal: null,
  refusalClass: null,
};

/** A proposal that a validator closed, which is the only state allowed to be green. */
export const CLOSED: RepairOutcome = {
  renders: true,
  changes: [{ key: 'batch_size', from: '64', to: '32' }],
  verdicts: [
    { name: 'the key is one the code reads', passed: true, detail: 'the target reads batch_size' },
    { name: 'the value is legal for this key', passed: true, detail: '32 is an integer above zero' },
  ],
  closes: true,
  refusal: null,
  refusalClass: null,
};

/** A diagnostic that names no key at all, so there is nothing to anchor to. */
export const NO_ANCHOR: RepairOutcome = {
  renders: false,
  changes: [],
  verdicts: [],
  closes: false,
  refusal:
    'no proposal was made: this diagnostic names no key, so there is nothing to anchor a change to',
  refusalClass: 'no-anchorable-value',
};

export const CANNED: Readonly<Record<string, RepairOutcome>> = {
  refused: REFUSED,
  retargeted: RETARGETED,
  accepted: CLOSED,
  unverified: RETARGETED,
  noanchor: NO_ANCHOR,
};

/** The state a capture asks for by name, so all five can be rendered on demand. */
export function cannedFor(name: string): RepairOutcome | null {
  return CANNED[name] ?? null;
}
