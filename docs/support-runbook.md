# Support runbook

What to ask first, what to try, and when to stop. Written for the person holding the beta inbox, not
for an engineer reading the source. Every answer here is something the app itself can say; if it
cannot, that is the bug.

## The first five questions

1. **What does the About panel say?** It prints the version, the commit and the build time from
   `build-info.json`. A build that cannot name its commit is a bundle that was copied by hand, and
   nothing else in this runbook applies until that is fixed.
2. **What did you press, and what did it say?** This app refuses in sentences. "It did not work" is
   the start of the conversation, not the end of it; the sentence usually names the file, the
   channel or the key it wanted.
3. **Is a folder open?** Two thirds of the product is about a project folder. An empty rail and a
   station that says it needs a folder is the app working, not failing.
4. **Is it the same after a relaunch?** A crash writes a redacted report under
   `~/Library/Application Support/Kepler/crashes/` and the next launch opens in safe mode, which
   turns off the GPU path and the agent. If the second launch is fine, we have a crash report and a
   one-boot recovery, and that is a good bug to have.
5. **What did you expect to happen?** Half the reports in a beta are a disagreement about what the
   product promises. If the answer is "it should have trained the arm", this is the wrong product:
   nothing here reaches hardware.

## The three fixes

- **A folder that will not load.** Ask for the path, then check for `~/.kepler` inside it. A project
  written by an older run can carry a stale scan; deleting `.kepler` inside the project and
  rescanning fixes it, and `fixtures/lies/demo-degrees` resets the same way.
- **The interpreter complaint.** MuJoCo runs in a Python 3.12 environment with `mujoco==3.4.0`. The
  Settings sheet's `simulation.python` row names the interpreter; point it at the environment and
  press Simulate once. If the environment is missing, the app says so instead of failing silently,
  and `docs/quickstart.md` has the two commands.
- **The agent will not answer.** The model endpoint and key are rows in Settings. An unsigned beta
  with no key is expected to be without an agent; the app should say that rather than hang.

## When to escalate

- Anything that makes a **claim**: a number, a percentage, an interval, a timing. Those are traceable
  to a JSON file in `docs/`, and if one is wrong the release note is wrong.
- Anything about a **robot, a customer or a stranger**. Nothing in this beta should be in front of
  one, and if it is, that outranks every other queue item.
- A second crash in the same place. One crash is a report; two is a pattern.

## What to say when the answer is "that is not built"

This is a beta with a written list of what it does not do — `docs/limitations.md`. Saying "that
surface exists and is not mounted yet" is a better answer than "it should work", and the release note
says exactly which surfaces those are.
