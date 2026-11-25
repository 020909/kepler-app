# Install Kepler

Kepler is unsigned. That is a decision, not an oversight: a signed build needs an Apple
developer account, and there is no budget for one in this round. The consequence is one
extra step on first launch, and it is worth knowing exactly what it is.

## From the dmg

1. Open `Kepler.dmg`.
2. Drag **Kepler** into **Applications**.
3. Open it from Applications. macOS will refuse the first time with a dialog that says
   Apple cannot check it for malicious software.
4. Open **System Settings → Privacy & Security**, scroll to the bottom, and press
   **Open Anyway** next to Kepler. Confirm.
5. It opens from then on.

If you would rather not use that dialog, the terminal equivalent is:

```sh
xattr -dr com.apple.quarantine /Applications/Kepler.app
```

`pnpm package` produced this dmg locally from the checkout. It contains everything the
application needs to start, including its runtime dependencies. Nothing in it phones
home, and it works with no network.

## From source

```sh
pnpm install
pnpm build
pnpm demo     # the refusals, no model and no network
pnpm start    # the application
```

Node 20.19 or newer. The statistics sidecar is Rust: `pnpm stats:build` compiles it, and
`pnpm stats:test` runs its eight tests. Nothing needs Python, and nothing needs a GPU.

## What this build does not do

See `KNOWN-DEFECTS.md`. It is short and it is honest: every line in it is something I
could not measure tonight, not something I did not get to.
