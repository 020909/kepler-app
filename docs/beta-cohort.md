# Beta cohort checklist

Who gets this build, what they are told, what leaves their machine, and how they leave.

## Before an invite goes out

- [ ] The build is the one on the tag, and its About panel names the same commit as the release note.
- [ ] `docs/limitations.md` is current: simulation only, no hardware, unsigned, Kaggle only, no
      auto-update.
- [ ] The release note's "what this build does not do" list has been read by whoever writes the
      invite, so the invite cannot promise more than the note does.
- [ ] A person who has never seen the app has opened it once. If nobody has, the first cohort member
      is doing an unfunded test.

## What the invite says

Four sentences, in this order: what it is (a robot-simulation bench, not a robot controller); what it
does (open a project, simulate, refuse an unfair comparison, evaluate a sealed pair); what it does
not (drive hardware, sign, notarise, auto-update, train without a quota); and what to send back (the
About panel's version and commit, the sentence the app printed, and what they expected).

## Consent, and what leaves the machine

- **Nothing is uploaded automatically.** There is no telemetry and no crash reporting endpoint; a
  crash writes a local redacted file and stops there.
- **The agent's context** goes to the model endpoint a person configured, and nowhere else. The
  `privacy.redact` row strips keys and paths before that call.
- **The update check** is on demand and never on launch. It sends a version string to a feed this
  build does not have configured, so in practice it reports `manual`.
- **Feedback** composes a redacted bundle whose preview *is* the payload, and opens a mail client.
  Nothing is sent by the app.

## How someone leaves

Uninstall is dragging `Kepler.app` to the bin, then removing `~/Library/Application Support/Kepler/`
and any `.kepler/` folder inside a project. The keychain entries are theirs to remove; the app never
touches them on the way out. `docs/uninstall.md` is the same instructions for a person who is not
reading a runbook.

## The cohort's job

Not to be impressed. Each member is asked for one thing: where the app refused and they disagreed
with the refusal. That is the only feedback a bench at this stage can act on, because a refusal is
where the product makes a claim a person can check.
