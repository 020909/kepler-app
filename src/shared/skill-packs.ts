/**
 * Packs: procedures that are not built in, installed as files a person can read and edit.
 *
 * A built-in is compiled in because it must exist on a first launch. A pack is deliberately not:
 * installing one writes `SKILL.md` into the person's own folder, so the procedure is visible in
 * their editor, can be changed, and can be removed without updating the application. The manifest
 * beside those folders is the only record of what the application put there — so remove never
 * deletes a skill somebody wrote by hand.
 *
 * Every tool a pack names is a tool this build declares; `tests/skills.test.ts` holds that for the
 * built-ins and `tests/skill-install.test.ts` holds it for the packs.
 */
import type { SkillInstallSource } from './skills.ts';

export interface PackSkill {
  readonly id: string;
  /** The complete `SKILL.md`, in the format `parseSkill` documents. */
  readonly text: string;
}

export interface SkillPack {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly skills: readonly PackSkill[];
}

/**
 * Two packs, deliberately small.
 *
 * They are for the work around the built-ins rather than repeats of them: a lab that records its own
 * rig, and a team that has to defend a number. A pack that restated `test-model` would be a second
 * copy of a procedure that already updates with the application.
 */
export const SKILL_PACKS: readonly SkillPack[] = [
  {
    id: 'lab-essentials',
    title: 'Lab essentials',
    description: 'Three procedures for a lab that records its own rig and keeps its data honest.',
    skills: [
      {
        id: 'record-a-rig',
        text: `---
name: record-a-rig
title: Record a new rig
description: Prove a rig's geometry before a demonstration is recorded on it.
tools: list_files, read_file, run_command, rehearse_launch
---

1. List the folder and name the description file, the calibration and the camera; a rig with no description is not ready to record.
2. Read the description and check every joint has a limit and every link has an inertial block; say which element is missing rather than "invalid URDF".
3. Rehearse the launch against the rig and quote its refusal if it makes one; a rehearsal that was skipped is not a pass.
4. Record one short demonstration, then read the take table to confirm its frames, cameras and actions agree.
`,
      },
      {
        id: 'check-cameras',
        text: `---
name: check-cameras
title: Check the cameras
description: Find a camera that is dark, frozen or out of sync before a run is judged.
tools: inspect_dataset, read_take_table, read_take_ledger
---

1. Inspect the dataset and name every camera stream with its resolution and frame count.
2. Read the take table and compare each episode's frame count with the ledger; a camera that stopped early is a data defect, not a model result.
3. Read the ledger's timestamps and flag a stream whose cadence differs from the others by more than one frame interval.
4. Report one line per camera with the episodes it affects, and say plainly when the defect makes a success rate unreadable.
`,
      },
      {
        id: 'define-success',
        text: `---
name: define-success
title: Define success before measuring
description: Write the success predicate down before a rate is computed.
tools: read_outcomes, read_run_sheet, run_command
---

1. Read the run sheet and quote the success predicate it used, exactly as written.
2. If the predicate is not written, stop: propose the predicate (the object, the distance, the frames held) and ask for it to be recorded before any run.
3. Check that the predicate can fail on this rig: a predicate that every episode passes measures nothing.
4. Only then read the outcomes, and report the rate with its interval beside the predicate it was measured under.
`,
      },
    ],
  },
  {
    id: 'evidence-desk',
    title: 'Evidence desk',
    description: 'Two procedures for defending a number in a review.',
    skills: [
      {
        id: 'audit-a-claim',
        text: `---
name: audit-a-claim
title: Audit a claim
description: Trace a published number back to the run that produced it.
tools: read_claims, read_verdicts, read_outcomes, read_run_sheet
---

1. Read the claim and write down its number, its interval and the run it cites; a claim with no run id cannot be audited.
2. Read the run sheet for that run and confirm the episodes, the seed and the model are the ones the claim names.
3. Read the verdicts and outcomes and recompute the rate; if the recomputed rate differs, report both and stop.
4. Say whether the claim's own test supports it: a difference inside its interval is not a result, whatever the headline says.
`,
      },
      {
        id: 'review-a-diff',
        text: `---
name: review-a-diff
title: Review a model diff
description: Read a proposed change against the evidence it would move.
tools: read_file, search_code, read_verdicts, read_run_sheet
---

1. Read the diff and name the behaviour it changes, not only the lines it touches.
2. Search the code for every caller of the changed function and list them; a change with an unseen caller is not reviewed.
3. Read the verdicts and run sheet that cover the behaviour, and say which numbers the change would invalidate.
4. Propose the smallest evidence that would justify the change, or refuse it in one sentence naming what is missing.
`,
      },
    ],
  },
];

/** The source word an installed pack skill carries; the manifest records the pack id beside it. */
export const PACK_SOURCE: SkillInstallSource = 'pack';

export function packById(id: string): SkillPack | null {
  return SKILL_PACKS.find((one) => one.id === id) ?? null;
}

/** The longest URL this surface will fetch, and the longest body it will accept. */
export const SKILL_URL_LIMIT = 262_144;
