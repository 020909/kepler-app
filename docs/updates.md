# Updates

The beta does not auto-update. An unsigned application that replaces itself is a remote-code-execution
path, so the loop is:

1. `Check for updates` fetches a manifest: version, channel, URL, SHA-256, minimum version and notes.
2. The manifest is verified with Ed25519 (`src/main/update/manifest.ts`). A changed byte fails.
3. The free space is checked before the first byte, because a 419 MB download that dies on a full disk
   arrives as a hash mismatch, which is the wrong sentence.
4. The dmg is downloaded to a temp path and hashed; a mismatch is discarded with the two hashes.
5. The verified dmg is revealed in Finder. A person drags it to Applications. No code path replaces
   the app bundle — and that is a test, not a promise: `tests/update-install.test.ts` fails if any
   module under `src/main/update/` names the application's own path, copies over a file or relaunches.

## The four answers the check can give

`checkForUpdate` (`src/main/update/check.ts`) returns one of these and the sentence the surface
prints. They are disjoint on purpose: the failure this exists to prevent is a surface that reads a
failed fetch as "up to date".

| Status | When | What the person reads |
| --- | --- | --- |
| `offline` | the fetch threw: no network, no DNS, a captive portal | `offline, not up to date`, with the reason the fetch gave |
| `up-to-date` | the signed manifest's version is not newer than this build's | the current version is the newest signed one on the channel |
| `available` | a signed build, and the manifest carries a newer version | the version, on the channel that build may use |
| `manual` | this build has no feed, or is unsigned, or the feed offers an unsigned build | a new version exists and is installed by hand from its dmg |
| `failed` | the feed answered badly, the signature did not match, or this build ships no key | the reason, and never a claim about being current |

`channelFor(signed)` is the rule: a signed build may say `stable`, an unsigned one says `manual`. The
channel is a property of the build, not of the feed, so an unsigned build stays `manual` even when the
feed offers something newer.

## Signing

The manifest signature is generated offline with the release key; the public key ships with the app,
and a build without one answers `failed` rather than pretending it checked. Who holds the key, and
where, is an owner decision (see `LAUNCH-PLAN.md` §14) and it is `[blocked]` in this beta: there is no
release key yet, so `checkForUpdate` runs with `publicKeyPem: null` and every build answers `failed`.
That is the honest answer, not a bug.

## The manual step

The reveal sentence is fixed, because it is instructions:

> Kepler 0.9.1 is verified and shown in Finder: drag it to Applications and open it from there. This
> build never replaces itself.

`kepler:update:reveal` refuses any path that is not a `.dmg`, so a renderer cannot aim Finder at an
arbitrary file.

## Rollback

There is no rollback mechanism and no previous version kept: the dmg you installed is the version you
run. To go back, install the older dmg the same way, by dragging it over the one in Applications. Your
profile — projects, runs, crash files — is in `~/Library/Application Support/Kepler` and is not touched
by an install in either direction; `docs/uninstall.md` names every path the app writes.

## What is not built

- The Settings row and the app-menu item that call `kepler:update:check`: the channel and the module
  exist and are tested, the two surfaces are the main process owner's files.
- A release key, and therefore any build that can answer anything but `failed`.
- `Kepler --version`: the packaged binary has no handler for it, so it opens a window instead of
  printing a version. The About panel and the plist do carry the version, commit and build time from
  `build-info.json` once the menu reads it.

## Tests

- `tests/update-crash.test.ts`: a generated Ed25519 pair accepts its own signature and refuses a
  changed version; a download hash match and mismatch; an unsigned build stays `manual`.
- `tests/update-download.test.ts`: a ranged download resumes, matches its hash, and deletes a
  tampered partial.
- `tests/update-check.test.ts`: a failed fetch reads `offline` and never `up to date`; a tampered
  manifest is refused; the four versions compare numerically; the disk preflight refuses 419 MB on a
  disk without room.
- `tests/update-install.test.ts`: the two channels; the reveal refuses a non-dmg; no module under
  `src/main/update/` can reach the app bundle.

```sh
npx vitest run tests/update-crash.test.ts tests/update-download.test.ts tests/update-check.test.ts tests/update-install.test.ts
```
