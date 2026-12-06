# Skills

A skill is a saved procedure: a folder with `SKILL.md`, a short frontmatter and a numbered list of
steps. The agent loads one by name, reads its steps, and follows them — each tool call it makes is
recorded, so a procedure is visible in the transcript rather than hidden inside a prompt.

## The format

```markdown
---
name: audit-urdf
title: Audit a new URDF
description: Check a robot's description file before anything is run with it.
tools: list_files, read_file, run_command
---

1. List the folder for every `.urdf` and `.xacro` file.
2. Read the file and note its links, its joints, every `<limit>` and every `<inertial>`.
3. Run `pnpm robots:verify <path>` and read its verdict.
4. Report one line per finding with the file and the element it came from.
```

- **`name` must equal the folder name.** The folder is the id, and a file that calls itself something
  else is refused rather than silently renamed: two names for one procedure is how a person edits the
  wrong one.
- **`tools` lists the tools the steps use.** `tests/skills.test.ts` builds the application's own
  catalogue and refuses a built-in that names a tool nobody declared.
- **Steps are numbered lines.** Prose between them is not a step and is not shown as one.
- **A folder with no `SKILL.md`, or a file with no steps, is a refusal beside the list** — not a
  reason to hide the skills that are fine.

## Where skills are read from

Nearest wins, and one id resolves to exactly one file:

1. `<project>/.kepler/skills/<id>/SKILL.md`
2. `~/.kepler/skills/<id>/SKILL.md`
3. the twelve built-ins, compiled into `src/main/skills/builtin.ts`

The built-ins are compiled in so a first launch with no folders still has twelve procedures, and so a
packaged application cannot lose them with a resource folder.

## The twelve built-ins

| Id | What it does | Tools it names |
| --- | --- | --- |
| `audit-urdf` | read a robot's description file and report each finding with its element | `list_files`, `read_file`, `run_command` |
| `set-up-ab` | compare two configurations on one dataset and read the verdict | `open_dataset`, `read_outcomes`, `run_experiment`, `read_verdicts` |
| `preflight-hardware` | the checks before a real robot is armed, in the order that matters | `rehearse_launch`, `read_checkpoints`, `run_command` |
| `test-model` | score a Hugging Face model on a simulation benchmark, with its interval | `test_model`, `model_test_status`, `model_test_report` |
| `fine-tune` | teach a Hub model from a few demonstrations, then prove it helped | `fine_tune_and_test`, `model_test_status` |
| `dataset-triage` | read a dataset's counts and flag the episodes whose shape disagrees | `inspect_dataset`, `read_take_table`, `read_outcomes`, `open_dataset` |
| `failure-clusters` | group the failures by the evidence the audit already wrote | `scan_audit`, `read_verdicts`, `read_take_ledger`, `read_outcomes` |
| `run-comparison` | compare two runs on the same episodes and read the paired interval | `read_run_sheet`, `model_test_report`, `read_attempt_history`, `read_outcomes` |
| `sim-vs-real` | compare a rollout with the recording it imitates | `sim_to_real`, `read_verdicts`, `inspect_dataset` |
| `physics-rollout` | roll out under contact and name the physical cause | `scan_audit`, `attributeFailure`, `proposePhysicalFix`, `read_verdicts` |
| `ros2-bag-debug` | read a ROS 2 bag's topics and find the stream that stopped | `list_files`, `read_file`, `run_command`, `read_take_ledger` |
| `dataset-surgery` | cut a dataset down to the episodes that should have been kept | `inspect_dataset`, `read_take_table`, `run_command`, `read_outcomes` |

## Packs, and a skill from a URL

Two packs (`Lab essentials`, `Evidence desk`) ship with the application as text in
`src/shared/skill-packs.ts`. Installing a pack writes each `SKILL.md` into `~/.kepler/skills`, never
into the project, and a manifest beside those folders records what the application wrote — so Remove
deletes only what it installed and never a skill a person wrote.

A GitHub URL is reviewed first: the link must be HTTPS and on `github.com` or
`raw.githubusercontent.com`, the body is capped at 256 KB while it is read, and the parsed steps are
shown before the confirmation. Install writes the text the preview read; it does not fetch again, so a
file that changed after the preview cannot arrive unread. Only HTTPS URLs are accepted, and a URL
with a user name or password is refused because the fetch would carry the secret.

## The agent's door

`run_skill` (declared in `src/main/ipc/skills.ts`) takes a skill id and returns its title, its steps and
the tools they use. An unknown id is a `ToolRefusal` listing the ids that exist. The tool and the
settings list read the same `SkillLibrary`, so they cannot disagree about which skills exist.

## Limits, stated

- A skill is instructions, not a sandboxed script. It changes what the agent is told, not what it is
  allowed to do; permissions are the approval rules and the accept gate's, unchanged.
- The steps are not executed automatically. The model calls the tools they name in order, one at a
  time, and each call is approved the way every other call is.

## Where it is proved

- `tests/skills.test.ts`: the parser's frontmatter, steps and three refusals; the library's precedence,
  a broken folder surviving beside good ones, and an unknown id naming the ones that exist; every
  built-in's and every pack skill's tools present in the application's catalogue; `run_skill`
  returning the steps and the tools, and refusing an unknown id.
- `tests/skill-install.test.ts`: packs installing and removing only their own rows, a hand-written
  folder left alone, the manifest surviving a corrupt read, and the URL path's review-confirm-write
  order with a stubbed fetch.
