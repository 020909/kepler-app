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
3. the three built-ins, compiled into `src/main/skills/builtin.ts`

The built-ins are compiled in so a first launch with no folders still has three procedures, and so a
packaged application cannot lose them with a resource folder.

## The three built-ins

| Id | What it does | Tools it names |
| --- | --- | --- |
| `audit-urdf` | read a robot's description file and report each finding with its element | `list_files`, `read_file`, `run_command` |
| `set-up-ab` | compare two configurations on one dataset and read the verdict | `open_dataset`, `read_outcomes`, `run_experiment`, `read_verdicts` |
| `preflight-hardware` | the checks before a real robot is armed, in the order that matters | `rehearse_launch`, `read_checkpoints`, `run_command` |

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
  built-in's tools present in the application's catalogue; `run_skill` returning the steps and the
  tools, and refusing an unknown id.
