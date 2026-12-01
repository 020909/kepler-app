# Updates

The beta does not auto-update. An unsigned application that replaces itself is a remote-code-execution
path, so the loop is:

1. `Check for updates` fetches a manifest: version, channel, URL, SHA-256, minimum version and notes.
2. The manifest is verified with Ed25519 (`src/main/update/manifest.ts`). A changed byte fails.
3. The dmg is downloaded to a temp path and hashed; a mismatch is discarded with the two hashes.
4. The verified dmg is revealed in Finder. A person drags it to Applications. No code path replaces
   the app bundle.

`channelFor(signed)` is the rule: a signed build may say `stable`, an unsigned one says `manual`.

## Signing

The manifest signature is generated offline with the release key; the public key ships with the app.
Who holds the key, and where, is an owner decision (see `LAUNCH-PLAN.md` §14).

## Tests

`tests/update-crash.test.ts`: a generated Ed25519 pair accepts its own signature and refuses a
changed version; a download hash match and mismatch; an unsigned build stays `manual`.

## Not built

The in-app check/download flow is a small surface; the cryptography and the rules are here.