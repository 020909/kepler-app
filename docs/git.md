# Git

What the git bar can do, what it refuses, and where each claim is proved.

The engine is `src/main/git/` and its types are `src/shared/git.ts`. Every operation answers with
`{ok: true, value}` or `{ok: false, refusal}`, where the refusal is one sentence naming what git said
and what a person can do about it. Nothing in the surface throws: a refusal crosses the bridge as a
value, so the bar prints it under the button that was pressed.

## What it does

| Verb | Channel | What it answers with |
| --- | --- | --- |
| status | `kepler:git:status` | branch, upstream, ahead/behind, every changed path with its kind and which side it is on |
| stage | `kepler:git:stage` | the status the stage produced |
| unstage | `kepler:git:unstage` | the status, with the working tree untouched |
| commit | `kepler:git:commit` | the commit's hash, git's summary line, and the clean status after it |
| branches | `kepler:git:branches` | local and remote branches, with the current one named |
| checkout | `kepler:git:checkout` | the status on the new branch |
| diff | `kepler:git:diff` | files, hunks, both line numbers and the counts, working tree or index |
| clone | `kepler:git:clone` | an id at once; the phases arrive on `kepler:git:clone-progress` |
| cancel | `kepler:git:clone-cancel` | whether a running clone was stopped |

## What it does not do

There is no push, no merge, no rebase, no reset and no clean. A bar that can rewrite history is a bar
that can lose a person's afternoon with one click; the product's position is that the six verbs above
are what a person needs on a dirty tree. The refusal path exists for the same reason: a request that
names a path outside the repository is refused as a whole rather than half-applied, and a branch
switch on a dirty tree names every path rather than the one git happens to mention.

## Where it is proved

- `tests/git-engine.test.ts`: a throwaway repository runs status, stage, commit, unstage, branches and
  checkout; the dirty-checkout refusal names the file; an unknown branch lists the ones that exist; a
  path outside the repository is refused.
- `tests/git-diff.test.ts`: the parser reads a written diff, a new file, a deletion and a binary file;
  then a real repository's unstaged and staged diffs.
- `tests/git-clone.test.ts`: a local repository clones with phases and a named branch; a missing URL
  is a sentence; an existing folder is refused before anything starts; a cancel leaves no folder.

## The clone's progress

`git clone --progress` prints phases and percentages on stderr. The engine parses those lines
(`receiving objects`, `resolving deltas`, `checking out`) rather than inventing a progress model, and
the surface shows git's own number. A cancelled clone kills the child and removes the folder it had
started, because a directory that looks like a repository and is not one is worse than an empty one.
