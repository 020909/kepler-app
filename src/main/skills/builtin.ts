/**
 * The three procedures this build ships with, as SKILL.md text.
 *
 * They are strings rather than files on disk for one reason: a built-in has to exist in a packaged
 * application with no resource folder to lose, and a test that reads the same string the application
 * loads cannot disagree with the shipped copy. Each one is written in the documented format and read
 * by the same parser a person's skill goes through, so the format's own test is these three.
 *
 * Every tool a step names is a real channel in this build; `tests/skills.test.ts` builds the
 * application's catalogue and refuses a built-in that names a tool nobody declared.
 */
import type { SkillSource } from '../../shared/skills.ts';

export interface BuiltinSkill {
  readonly id: string;
  readonly text: string;
}

export const BUILTIN_SKILLS: readonly BuiltinSkill[] = [
  {
    id: 'audit-urdf',
    text: `---
name: audit-urdf
title: Audit a new URDF
description: Check a robot's description file before anything is run with it.
tools: list_files, read_file, run_command
---

1. List the folder for every \`.urdf\` and \`.xacro\` file, so the audit names the file it read.
2. Read the file and note its links, its joints, every \`<limit>\` and every \`<inertial>\`; a missing limit is a failure, not a warning.
3. Run \`pnpm robots:verify <path>\` and read its verdict; the command refuses a file it cannot parse rather than guessing.
4. Report one line per finding with the file and the element it came from; a clean file is one line saying so.
`,
  },
  {
    id: 'set-up-ab',
    text: `---
name: set-up-ab
title: Set up an A/B
description: Compare two configurations on the same dataset and read the verdict.
tools: open_dataset, read_outcomes, run_experiment, read_verdicts
---

1. Open the dataset both sides will run on and note its episode count; two runs over different data are not a comparison.
2. Read the outcomes already recorded, so the comparison starts from what happened rather than from what was hoped.
3. Run the experiment with the two configurations and the same seed; the tool refuses a pair that shares no seed prefix.
4. Read the verdicts and quote the interval beside each rate; a rate with no interval is not evidence.
`,
  },
  {
    id: 'preflight-hardware',
    text: `---
name: preflight-hardware
title: Preflight hardware
description: The checks before a real robot is armed, in the order that matters.
tools: rehearse_launch, read_checkpoints, run_command
---

1. Rehearse the launch against the recorded run and read the refusal if there is one; a rehearsal that was skipped is not a pass.
2. Read the checkpoints to confirm the rig's state is the one the run expects.
3. Run the envelope check and confirm the watchdog is set; a heartbeat that stops must stop motion.
4. Only then arm the robot, and say which of the three checks each failure belonged to.
`,
  },
  {
    id: 'test-model',
    text: `---
name: test-model
title: Test a robot model
description: Score a Hugging Face model on a simulation benchmark, honestly.
tools: test_model, model_test_status, model_test_report
---

1. Start the test with test_model, naming the model and the benchmark the person gave; if they named a second model, pass it as compare_with so both run on the same episodes.
2. If the tool refuses, quote its one sentence and stop; a refusal is the answer, not a reason to try another benchmark.
3. Say the run id and that it is running on a free Kaggle T4, then check it with model_test_status until it is done or failed.
4. Report the rate with its 95% interval, the simulator faults separately, and say plainly when the setup is unverified and so cannot be signed.
5. When the person wants it in a pull request or a chat thread, give them model_test_report's Markdown as it comes, unedited.
`,
  },
  {
    id: 'fine-tune',
    text: `---
name: fine-tune
title: Fine-tune and test
description: Teach a Hub model from a few demonstrations, then prove it helped.
tools: fine_tune_and_test, model_test_status
---

1. Say back the base model, the dataset and the episodes you will train on, and the benchmark you will test on; a few episodes (5 to 50) and a few thousand steps is the usual start.
2. Start it with fine_tune_and_test; if it refuses, quote the sentence and stop.
3. Check it with model_test_status until it is done or failed; a fine-tune takes longer than a test, so say so instead of polling quickly.
4. Report the paired verdict between the base and the fine-tuned model on the same episodes, with the interval, and say whether the job stopped early.
`,
  },
];

/** The source every built-in carries, so a row can say where it came from. */
export const BUILTIN_SOURCE: SkillSource = 'builtin';
