/**
 * The files the main suite does not run, and why each one is run on its own instead.
 *
 * Both of these measure the machine rather than the code: one asks the login keychain to hold a
 * secret and give it back, the other drives a hidden Electron window at 60 frames a second and times
 * it. Sharing a machine with 186 other test files makes both of them flaky for a reason that has
 * nothing to do with what they check — the keychain write-then-read fails under contention and the
 * frame loop cannot find a quiet moment — and a flake that every lane has to re-run by hand is the
 * largest pure waste in the gate.
 *
 * The list lives here and nowhere else: `vitest.config.ts` excludes these files by reading it, and
 * `scripts/test-alone.mjs` runs them by reading it. A second copy of this list would be a second
 * thing to forget, and a test dropped from both runs without anything saying so is worse than a flake.
 *
 * Neither is skipped. Both run on every `pnpm test`, one worker, with the load average printed beside
 * each verdict, so a failure is still a failure — it just no longer shares a CPU with the suite.
 */
export const DEFERRED = [
  {
    file: 'tests/ai-secrets.test.ts',
    why: 'writes a key to the login keychain and reads it back, and the security CLI contends with anything else using it',
  },
  {
    file: 'tests/episode-budget.test.ts',
    why: 'times a hidden Electron window at 60 frames a second, which it cannot do while 186 other files share the machine',
  },
];

/** The command that runs just them, named once so the note printed after the suite cannot drift. */
export const ALONE_SCRIPT = 'pnpm test:alone';
