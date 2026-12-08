# Uninstall

Kepler leaves things in four places. Remove them deliberately:

| What | Where |
| --- | --- |
| the application | `/Applications/Kepler.app` |
| the profile | `~/Library/Application Support/Kepler/` (ledger, projects, environment, logs) |
| the cache | `~/Library/Caches/Kepler/` (media and model cache) |
| secrets | the login keychain: `kepler-kaggle`, `kepler-account` and any model key entry |

On Linux: remove the package (`sudo apt remove kepler`) or the AppImage, then `~/.config/Kepler/` (the profile), `~/.cache/Kepler/` and `~/.kepler/keychain.json` (the secrets, a file only you can read).

A project's own folder is not touched by uninstall. `.kepler/` inside a project holds the overlay and
the audit log; keep it with the repository or delete it yourself.

The models fetched by `pnpm conformance` live in the checkout's `.cache/` and are not part of an
install.