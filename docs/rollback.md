# Rollback

How to put the previous build back, what that does to data, and what does not roll back at all.

## The build

There is no auto-update. The channel is `manual`: the app verifies an update manifest, verifies the
download's SHA-256, and then reveals the dmg in Finder. Installing is a drag. Rolling back is the
same drag with the previous dmg.

1. Keep the previous dmg. `dist/` holds the current one; a rollback that has to fetch the old build
   from a URL is a rollback that can fail at the moment it is needed.
2. Quit Kepler. A running app holds its SQLite files open, and replacing a bundle under a live
   process is how a database is corrupted rather than rolled back.
3. Drag the old `Kepler.app` to `/Applications`, replacing the new one.
4. Launch once and read the About panel: it prints the version and the commit, which is the only
   proof the old build is the one running.

## The data

Everything Kepler writes lives in `~/Library/Application Support/Kepler/`:

| File | What it holds | Compatible across a rollback? |
| --- | --- | --- |
| `kepler.db` | the verdict ledger, attempts and takes | yes, it is append-only and the old build ignores rows it does not know |
| `attempts.db` | the fit attempts and their ledger | yes |
| `crash/` | the redacted crash reports and the safe-mode marker | yes; deleting `fatal.json` skips one boot of safe mode |
| `update-public-key.pem` | the key an update manifest is verified against | yes |
| project `.kepler/` folders | per-project scan caches and overlays | yes; deleting one costs a rescan |

**What does not roll back.** The keychain entries for provider credentials and the Kaggle key live in
the login keychain, not in the app's folder, and an old build reads the same entries. That is
deliberate: a credential is the user's, not the build's. Removing one is a keychain edit by the user,
never something the app does on a rollback.

**Never reset `attempts.db` to get past a quota.** The weekly Kaggle quota is the provider's, not the
app's, and deleting the local record does not change it; it only destroys the record of what was
spent.

## The rollback that is not a rollback

If the new build cannot start at all, the answer is safe mode rather than a reinstall: hold the
relaunch once and the app reads the fatal marker the previous boot wrote, turns off the GPU path and
the agent, and says so in the window. One boot wide, consumed on read.
