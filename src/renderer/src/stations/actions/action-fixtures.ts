import type { ActionEntry } from './actions';

/**
 * The list the demo opens with `Cmd K`, over the generated lab.
 *
 * Every entry that can be previewed carries the action's real output with writes
 * suppressed. `record-the-take` is here without a preview on purpose: it is the entry
 * the surface must not offer, and a test asserts it never reaches the list.
 */
export const ACTION_ENTRIES: readonly ActionEntry[] = [
  {
    id: 'scan-the-folder',
    label: 'scan this folder for checks that never passed',
    writes: false,
    refusal: null,
    preview: {
      text: 'audit: 22 episodes read, 6 flags, 1 cluster of 3 (stall)\nthis is a scan only: nothing on disk is touched',
    },
  },
  {
    id: 'compose-the-config',
    label: 'compose the config the launcher would run',
    writes: false,
    refusal: null,
    preview: {
      text: 'batch_size: 16 → 32 (from --batch_size, not from the file)\nnum_inference_steps: 100 → 20 (from --num_inference_steps)\n3 targets resolved, 0 unresolved',
    },
  },
  {
    id: 'retarget-the-camera',
    label: 'retarget the wrist camera to the recipe view',
    writes: true,
    refusal: {
      code: 'no-anchorable-value',
      sentence: 'this diagnostic names no key, so there is nothing to anchor a change to',
    },
    preview: { text: 'no preview: the registry refused this action before running it' },
  },
  {
    id: 'record-the-take',
    label: 'record three new takes on the rig',
    writes: true,
    refusal: null,
    preview: null,
  },
];
