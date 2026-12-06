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
  {
    id: 'dataset-triage',
    text: `---
name: dataset-triage
title: Triage a dataset
description: Decide whether a recording is worth training on, from its own counts.
tools: inspect_dataset, read_take_table, read_outcomes, open_dataset
---

1. Inspect the dataset and name its episodes, frames, cameras and tasks; a folder that cannot be inspected is refused rather than guessed at.
2. Read the take table and list the episodes with no frames, no actions or no camera at every step.
3. Read the outcomes already recorded and separate failures the data explains from failures it does not.
4. Answer with three counts — usable episodes, defective episodes, and episodes nobody judged — and name the episodes behind each count.
`,
  },
  {
    id: 'failure-clusters',
    text: `---
name: failure-clusters
title: Cluster the failures
description: Group failed episodes by what they have in common, before proposing a cause.
tools: scan_audit, read_verdicts, read_take_ledger, read_outcomes
---

1. Scan the audit and read the verdicts it wrote; a cluster is built from checks that ran, not from a guess about what usually breaks.
2. Read the take ledger and group failed episodes by the check they failed and the step it failed at.
3. Name each cluster with its episode count, its first failing step and the evidence row a person can open.
4. Propose one cause per cluster at most, and say which cluster has no evidence behind it yet instead of inventing one.
`,
  },
  {
    id: 'run-comparison',
    text: `---
name: run-comparison
title: Compare two runs
description: Read two results as one comparison, on the same episodes and the same predicate.
tools: read_run_sheet, model_test_report, read_attempt_history, read_outcomes
---

1. Read both run sheets and confirm the benchmark, the episode count, the seed and the success predicate agree; a comparison across different predicates is two results, not one.
2. Read the model-test reports and quote each rate with its 95% interval.
3. Read the attempt history and name any retry, stopped job or missing artefact that would make a rate unreadable.
4. Report the paired verdict, and say plainly when the difference is inside the interval rather than calling it a win.
`,
  },
  {
    id: 'sim-vs-real',
    text: `---
name: sim-vs-real
title: Compare simulation with a recording
description: Find where a rollout and the take it imitates part company.
tools: sim_to_real, read_verdicts, inspect_dataset
---

1. Inspect the dataset and name the episode, the camera and the frames the comparison will use.
2. Run sim_to_real and read its divergence table rather than a single score; a mean hides the moment that matters.
3. Read the verdicts and quote the first step where the two part, with the joint or the object involved.
4. Say whether the gap is a model difference or a recording difference, and stop when the evidence cannot tell them apart.
`,
  },
  {
    id: 'physics-rollout',
    text: `---
name: physics-rollout
title: Roll out under physics
description: Turn a failed grasp into a physical cause, or say there is not evidence for one.
tools: scan_audit, attributeFailure, proposePhysicalFix, read_verdicts
---

1. Scan the audit and confirm the simulator stepped the episode; a rollout that never ran is not a physics result.
2. Attribute the failure and quote the physical signature it found, with the joint and the frame.
3. Read the verdicts and check the attribution against the checks that ran; a cause with no check behind it is a hypothesis, not a finding.
4. Propose at most one physical fix and say which measurement would show it worked; do not edit a file in this procedure.
`,
  },
  {
    id: 'ros2-bag-debug',
    text: `---
name: ros2-bag-debug
title: Debug a ROS 2 bag
description: Read a recording's joints and transport before blaming the policy.
tools: list_files, read_file, run_command, read_take_ledger
---

1. List the folder and name the bag, its metadata and any conversion the recording needed; a bag read through the wrong transport is a different recording.
2. Read the metadata and quote the topics, their rates and the recorder's clock.
3. Read the take ledger and check every joint and camera the policy expects is present at the rate it expects.
4. Run the narrowest command that proves the missing piece, and report the transport finding before any statement about the policy.
`,
  },
  {
    id: 'dataset-surgery',
    text: `---
name: dataset-surgery
title: Surgery on a dataset
description: Trim or drop episodes through LeRobot's own API, into a derivative folder.
tools: inspect_dataset, read_take_table, run_command, read_outcomes
---

1. Inspect the dataset and read the take table; name the episodes to drop and the ones to trim, with the frames.
2. Confirm the output will be a derivative folder, never an edit of the original; say the path before running anything.
3. Run a generated script that calls LeRobot's dataset API for the deletion or the trim, and refuse a hand-written parquet rewrite.
4. Read the derivative folder back, compare its episode count with the plan, and say every episode that did not survive.
`,
  },
];

/** The source every built-in carries, so a row can say where it came from. */
export const BUILTIN_SOURCE: SkillSource = 'builtin';
