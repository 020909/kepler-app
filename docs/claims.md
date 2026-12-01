# Claims: what a signature proves, what a seed lock proves, and what neither proves

Written for K0.16. Every sentence here is a boundary the product has to keep: the beta's value is that an
engineer can tell provenance from correctness, and the moment the two blur the product is a marketing page
with a 3D viewport.

## A signature proves provenance, and only provenance

When an artefact is signed, the signature says who held a key and what bytes they vouched for. In Kepler that
means four things:

1. **Integrity.** The file the record names is the file that was signed; a byte changed anywhere in it makes
   the digest differ and the check fail.
2. **Presence.** The artefact was there when it was signed, not merely declared in a manifest.
3. **Identity.** The digest is the identity: two files with the same content have the same id, and a file that
   claims an id it does not hash to is refused by name (`src/shared/artefact.ts` refuses a manifest whose
   bytes do not match).
4. **Authorship claim.** Whoever signed it, or whoever holds the key they used, is the party the record
   attributes it to. The beta cannot prove the key was not shared, so this is a claim about a key, not a
   claim about a person.

A signature does **not** prove:

- that the physics is right, that the model behaves as the real robot would, or that a simulation matches a
  machine in a room;
- that the number is correct, correctly sampled, or significant (the interval and the test say that, or
  nothing does);
- that the artefact may be redistributed — a hash is provenance, not a licence, which is why
  `docs/licenses.md` is a separate inventory;
- that the signer understood the result, or that the run was fair.

## A seed lock proves the comparison was over fixed inputs

A seed lock fixes the initial states, the seed list, the engine and its version, the rig and the predicate
**before** the run, and the same list is replayed for both arms. That makes three statements true:

1. **Same inputs.** Both arms started from identical states in identical order, so a difference between them
   is about the policy, not about which arm got the easier start.
2. **Reproducibility on this machine.** The same seed list and engine version produce the same trajectory
   hashes again; a hash that moves is a changed input, and the tool says which pin moved.
3. **Checkability.** A reader can recompute the number from the pinned evidence instead of trusting the
   author's arithmetic; `src/shared/claim.ts` records `reported` and `recomputed` and refuses agreement
   when they differ.

A seed lock does **not** prove:

- that thirty trials is enough to detect the difference you care about (the interval, the power and the
  method say what the sample supports; a lock says nothing about sufficiency);
- that the predicate measures the thing the engineer wants (a locked wrong question is still wrong);
- that the policy generalises past the suite — a locked suite is a sample, not the world;
- that two engines agree, or that simulation equals hardware;
- that nobody edited the results after the run. The lock and the digest catch a changed input, not a changed
  story.

## What neither proves

Neither a signature nor a seed lock proves that a robot is safe to deploy, that any robot can be imported,
that a model is production ready, or that a simulator's physics has been verified against reality. Those are
the four sentences the beta must never print, and the claims guard fails the suite when they appear in copy.
The guard reads the list below rather than carrying its own copy, so removing a phrase here removes it from
the check and adding one teaches the check.

<!-- banned-phrases:start -->
- supports any robot
- physics verified
- safe to deploy
- production ready
<!-- banned-phrases:end -->

## How this shows up in the product

- A claim with fewer than seven pins writes no document; the ledger records the attempt and names the missing
  pin (`src/main/claim/index.ts`).
- `kepler verify` prints six lines about integrity and presence and exits non-zero on a mismatch
  (`src/shared/registry.ts`); it does not print a sentence about physical correctness.
- A comparison with a different suite, seed list, engine or rig is unsealed, and an unsealed comparison cannot
  file a claim (ADR-005).
- Every number on screen opens a receipt: the hashes and seeds behind it, not a badge that says it is true.
