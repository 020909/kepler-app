/**
 * The last step of an update, which is a person's step and not this process's.
 *
 * An unsigned application that replaces itself is a remote-code-execution path, so the verified
 * download is shown in Finder and the sentence that follows names the two macOS steps. Nothing in
 * this module knows where the application bundle lives — it is handed a dmg path and a
 * reveal function — so there is no code path here that could write over the bundle even if a
 * future change wanted one.
 */

export interface RevealDeps {
  /** macOS's own "show in Finder", injected so a test does not launch Finder. */
  readonly reveal: (path: string) => void;
}

export interface RevealResult {
  readonly ok: boolean;
  readonly sentence: string;
}

export function revealVerifiedUpdate(version: string, dmgPath: string, deps: RevealDeps): RevealResult {
  /**
   * An update is a dmg and nothing else. The guard lives here rather than in the channel that will
   * call it, so no caller — a channel, a menu item, a future surface — can point Finder at an
   * arbitrary file on the machine.
   */
  if (!dmgPath.endsWith('.dmg')) {
    return { ok: false, sentence: `refusing to reveal ${dmgPath === '' ? 'nothing' : dmgPath}: an update is a dmg and nothing else` };
  }
  try {
    deps.reveal(dmgPath);
  } catch (error) {
    return {
      ok: false,
      sentence: `Kepler ${version} is downloaded and verified at ${dmgPath}, and Finder could not be asked to show it: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return {
    ok: true,
    sentence: `Kepler ${version} is verified and shown in Finder: drag it to Applications and open it from there. This build never replaces itself.`,
  };
}
