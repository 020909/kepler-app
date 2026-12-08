import { app, BrowserWindow, ipcMain, Menu, protocol, session, shell, type WebContents } from 'electron';
import { denyUnneededPermissions, guardNewWebContents } from './hardening.ts';
import { guardedIpc } from './ipc/trusted.ts';
import { isOwnPage, isSafeExternalUrl } from './external-links.ts';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDemoPass } from './demo/index.ts';
import { installCrashHandlers } from './crash/install.ts';
import { installLogFile } from './log/index.ts';
import { FATAL_MARKER, decideSafeMode, safeModeBoot } from './crash/safe-mode.ts';
import { RENDERER_MARKER, decideRendererNotice, decideRendererRecovery, type RendererDeath } from './crash/recovery.ts';
import type { CrashNotice } from './ipc/crash.ts';
import type { EnvProgress } from '../shared/environment.ts';
import { runKeystrokes } from './demo/keys.ts';
import path from 'node:path';
import { stat } from 'node:fs/promises';
import { readRigs } from './rig/index.ts';
import { RigSession, simulatorRig } from './rig/session.ts';
import { recoverSessions } from './recorder/session.ts';
import { liveRecorder } from './recorder/live.ts';
import { AGENT_EVENT, CRED_OPEN, INTAKE_PROGRESS, SWEEP_PROGRESS, TERMINAL_OUTPUT } from './ipc.ts';
import { CodeHost } from './code/host.ts';
import { mountIpcRegistrars } from './ipc/registry.ts';
import { TakeQueryBook } from './takes/index.ts';
import { SearchIndex, searchFile } from './search/index.ts';
import type { IndexSources } from './search/service.ts';
import { readCorpus } from './corpus/index.ts';
import { fossilIndex } from './ipc.ts';
import { TerminalHost } from './terminal/index.ts';
import * as pty from 'node-pty';
import { SweepBook, type SweepProgress } from './sweep/index.ts';
import { AttemptBook } from './attempts/index.ts';
import { Launcher } from './launch/index.ts';
import { DesignBook } from './designs/index.ts';
import { FitRunner } from './fit/index.ts';
import { KaggleDriver } from './remote/kaggle.ts';
import { simRoots, simScripts } from './sim/index.ts';
import { scoreFit } from './fit/score.ts';
import { usableEnvironment } from './env/index.ts';
import { MEDIA_SCHEME } from '../shared/media.ts';
import { answerMedia } from './media/index.ts';
import { Ledger } from './ai/ledger.ts';
import { resolveOperationModel } from './operation/model.ts';
import { BUG_REPORT_URL, FEEDBACK_URL } from '../shared/feedback-links.ts';

/** The dev-only live fit and sweep push to a Kaggle kernel the developer names; the build carries no account's slug. */
function liveFitSlug(): string {
  const slug = process.env['KEPLER_FIT_SLUG']?.trim() ?? '';
  if (slug === '') throw new Error('set KEPLER_FIT_SLUG to your own Kaggle kernel, owner/name, for the live fit');
  return slug;
}

/**
 * The scheme has to be declared before the application is ready, or the page's first request for
 * it is refused and a video stays an opaque origin for the rest of the session.
 */
guardNewWebContents(app);
protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const WINDOW = {
  width: 1440,
  height: 900,
  minWidth: 1080,
  minHeight: 720,
  /** The registry's canvas. There is one theme, so there is one background. */
  background: '#07080A',
} as const;

/** Automated renders load the real application without putting it on screen. */
const HIDDEN = process.env['KEPLER_HIDDEN'] === '1';

/** `pnpm demo` runs the refusals in this process, then times the window. */
const DEMO = process.env['KEPLER_DEMO'] === '1';

/** `pnpm release:check` boots the packaged app and proves it is complete. */
const SMOKE = process.env['KEPLER_SMOKE'] === '1';

/** `pnpm demo:run` times the four minutes: each beat called, then waited for. */
const BEATS_MODE = process.env['KEPLER_BEATS'] === '1';

/** `pnpm demo:keys` performs the same four minutes with the keys a person presses. */
const KEYS_MODE = process.env['KEPLER_KEYS'] === '1';

/**
 * The same keys, on a profile that already has a record in it: the second launch of a
 * restart, which is the only way to show a ring that survives one.
 */
const REOPEN_MODE = process.env['KEPLER_REOPEN'] === '1';

/** `pnpm demo:edit` performs the acting half with keys: judge, exclude, and the number moves. */
const EDIT_MODE = process.env['KEPLER_EDIT'] === '1';

/** `pnpm demo:frame` measures how long a frame takes to come out of a video in this window. */
const FRAME_MODE = process.env['KEPLER_FRAME'] === '1';
const ROLLOUT_MODE = process.env['KEPLER_ROLLOUT'] === '1';
const BRIDGE_MODE = process.env['KEPLER_BRIDGE'] === '1';
const ENVIRONMENT_MODE = process.env['KEPLER_ENVIRONMENT'] === '1';
/** `run` submits one real fit from the page; `queue` reads what a second process can see of it. */
const FIT_LIVE = process.env['KEPLER_FIT_LIVE'] ?? null;
/** A sweep asked from the page, through the same channels a surface will use. */
const SWEEP_LIVE = process.env['KEPLER_SWEEP_LIVE'] === '1';
/** What the installed application does on its first run, read from its own page. */
const FIRST_RUN = process.env['KEPLER_FIRST_RUN'] === '1';
/** A harness that needs this process's bridge and opens a window of its own: `pnpm measure` does. */
const IPC_ONLY = process.env['KEPLER_IPC_ONLY'] === '1';

/**
 * A throwaway profile for every automated launch. The shared default profile is what
 * collided with his own Electron applications before, and a harness that leaves one
 * behind leaves the next run with somebody else's state.
 */
const THROWAWAY =
  DEMO ||
  SMOKE ||
  BEATS_MODE ||
  KEYS_MODE ||
  REOPEN_MODE ||
  EDIT_MODE ||
  FRAME_MODE ||
  ROLLOUT_MODE ||
  BRIDGE_MODE ||
  ENVIRONMENT_MODE ||
  FIT_LIVE !== null ||
  SWEEP_LIVE ||
  FIRST_RUN ||
  IPC_ONLY ||
  HIDDEN;
const PROFILE = process.env['KEPLER_PROFILE'] ?? join(tmpdir(), `kepler-harness-${process.pid}`);
if (THROWAWAY || process.env['KEPLER_CRASH_DRILL'] === '1') {
  /**
   * The profile directory is created before anything points at it. Electron will make a
   * `userData` path of its own, but a profile a caller named does not exist yet, and a
   * SQLite open inside `app.whenReady` throws on it — which took every channel registered
   * after the ledger with it, so the window opened with half a bridge.
   */
  mkdirSync(PROFILE, { recursive: true });
  app.setPath('userData', PROFILE);
}

/**
 * The demo: the real refusal path in the real main process, with the model replaced by
 * the committed canned proposals and `KEPLER_AI=off` set by the runner. It prints one
 * JSON line for the script to assert on, then quits so nothing is left running.
 */
async function runDemo(): Promise<void> {
  const fixture = process.env['KEPLER_DEMO_FIXTURE'];
  const started = Date.now();
  const report = await runDemoPass(fixture ?? 'fixtures/demo');
  createWindow(() => {
    const payload = {
      wrongKeyRefused: report.wrongKey.refused,
      retargetedRenders: report.retargeted.renders,
      retargetedCloses: report.retargeted.closes,
      egressRows: report.egressRows,
      windowReadyMs: Date.now() - started,
    };
    console.log(`kepler-demo: ${JSON.stringify(payload)}`);
    app.quit();
  });
}

/**
 * The release check: does the packaged application load its window, and can it open the
 * database the product actually uses? A dmg that opens into a blank window, or one whose
 * native module was left out of the bundle, is worse than no dmg, so both are asserted
 * here rather than assumed from hdiutil's exit code.
 */
async function runSmoke(): Promise<void> {
  const started = Date.now();
  /**
   * A packaged macOS app's stdout is not a reliable channel, so the smoke report goes to a
   * file the runner names. This is evidence rather than convenience: the check has to read
   * what the app wrote, not what a terminal happened to keep.
   */
  const reportFile = process.env['KEPLER_SMOKE_OUT'];
  const mark = (stage: string, extra: Record<string, unknown> = {}): void => {
    const line = `${JSON.stringify({ stage, at: Date.now() - started, ...extra })}\n`;
    if (reportFile) appendFileSync(reportFile, line);
    console.log(`kepler-smoke: ${line.trim()}`);
  };
  mark('main-ready');

  createWindow(() => {
    void (async () => {
      let sqlite = false;
      let sqliteError: string | null = null;
      try {
        const { default: Database } = await import('better-sqlite3');
        const database = new Database(':memory:');
        database.exec('CREATE TABLE probe (n INTEGER)');
        database.close();
        sqlite = true;
      } catch (error) {
        sqliteError = String((error as Error).message ?? error);
      }
      /**
       * Launch: a packaged build also opens real data the way Data does: the shipped ROS 2 example
       * (MCAP readers, the quality ranking, one camera frame), so a dmg missing a runtime package
       * fails here instead of on a stranger's Mac.
       */
      let data: Record<string, unknown> = {};
      try {
        const root = join(app.getAppPath(), 'examples', 'datasets', 'ros2-arm-takes');
        const { openDataset } = await import('./ipc/helpers.ts');
        const { anyDatasetQuality } = await import('./data/any.ts');
        const { mcapFiles, mcapFrameAt } = await import('./data/mcap.ts');
        const index = await openDataset(root);
        const quality = await anyDatasetQuality(root);
        const files = await mcapFiles(root);
        const frame = files[0] === undefined ? null : await mcapFrameAt(files[0], 1);
        data = { episodes: index.episodes.length, ranked: quality.episodes.length, frameBytes: frame?.bytes.length ?? 0 };
      } catch (error) {
        data = { dataError: String((error as Error).message ?? error) };
      }
      mark('loaded', { windowReadyMs: Date.now() - started, sqlite, sqliteError, profile: PROFILE, ...data });
      app.quit();
    })();
  });
}

/**
 * The one window this process makes. The ready callback goes on **before** the load starts,
 * because a small local page finishes loading in the same tick the load begins and a harness
 * that attaches late waits for an event that already happened. That defect has now cost three
 * runs and the fix belongs in one place.
 */
/**
 * The application menu, which is where a person on macOS looks for a setting.
 *
 * Without this the application carries Electron's default menu, whose "Settings" item does nothing
 * because this build has no settings channel to point it at. The item here opens the one setting the
 * product has: the Kaggle credential a submitted fit runs on. It is also the only path a stranger
 * who installed the dmg has to that credential, since the environment variables it can also read are
 * something no application menu can set.
 */
/**
 * What this build says it is.
 *
 * `scripts/package.mjs` writes `build-info.json` beside `out/` **and** beside the packaged
 * `package.json`, which is the folder `app.getAppPath()` names — `Contents/Resources/app` inside a
 * dmg. (It used to be read from `process.resourcesPath`, one level above it, so every packaged
 * build said `unknown` while the page beside it quoted a commit.) A checkout without the file falls
 * back to what Electron knows, which is the version alone. A build that cannot say which commit it
 * is cannot be supported, and guessing "unknown" here would put that guess in the About panel.
 */
interface BuildIdentity {
  readonly version: string;
  readonly commit: string;
  readonly builtAt: string;
  readonly dirty: boolean;
}

function buildIdentity(): BuildIdentity {
  try {
    const file = join(app.isPackaged ? app.getAppPath() : process.cwd(), 'build-info.json');
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<BuildIdentity>;
    return {
      version: typeof parsed.version === 'string' && parsed.version !== '' ? parsed.version : app.getVersion(),
      commit: typeof parsed.commit === 'string' && parsed.commit !== '' ? parsed.commit : 'unknown',
      builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : 'an unrecorded build',
      dirty: parsed.dirty === true,
    };
  } catch {
    return { version: app.getVersion(), commit: 'unknown', builtAt: 'an unrecorded build', dirty: false };
  }
}

function installMenu(): void {
  /** Read once: four calls to a function that reads and parses a file could disagree with itself. */
  const identity = buildIdentity();
  app.setAboutPanelOptions({
    applicationName: 'Kepler',
    applicationVersion: identity.version,
    version: identity.dirty ? `${identity.commit} (uncommitted changes)` : identity.commit,
    copyright: `Kyros Labs`,
  });
  const openUpdates = (): void => {
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    if (window !== undefined && !window.webContents.isDestroyed()) window.webContents.send('kepler:update:open');
  };
  const openFeedback = (): void => {
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    if (window !== undefined && !window.webContents.isDestroyed()) window.webContents.send('kepler:feedback:open');
  };
  const openCredentials = (): void => {
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    if (window !== undefined && !window.webContents.isDestroyed()) window.webContents.send(CRED_OPEN);
  };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Kepler',
        submenu: [
          { role: 'about' },
          { label: 'Check for Updates…', click: openUpdates },
          { type: 'separator' },
          { label: 'Kaggle Credentials…', accelerator: 'CommandOrControl+,', click: openCredentials },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: app.isPackaged
          ? [{ role: 'togglefullscreen' }]
          : [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }],
      },
      { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }] },
      {
        role: 'help',
        submenu: [
          { label: 'Send Feedback…', click: () => void shell.openExternal(FEEDBACK_URL) },
          { label: 'Report a Bug…', click: () => void shell.openExternal(BUG_REPORT_URL) },
          { type: 'separator' },
          { label: 'Save a Problem Report…', click: openFeedback },
        ],
      },
    ]),
  );
}

/**
 * The window size, which a run may name.
 *
 * `KEPLER_WINDOW=1280x800` exists so the demo and the smoke can be measured at the size a smaller
 * laptop gives them without a second registry: the frame is the same one, drawn narrower, and a
 * measurement that cannot name its window is not a measurement of anything in particular.
 */
function windowSize(): { readonly width: number; readonly height: number } {
  const named = process.env['KEPLER_WINDOW'];
  const match = named === undefined ? null : /^(\d{3,5})x(\d{3,5})$/.exec(named.trim());
  if (match === null) return { width: WINDOW.width, height: WINDOW.height };
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** The window icon for a platform that reads one from the window rather than the bundle. */
function windowIcon(): { readonly icon?: string } {
  if (process.platform === 'darwin') return {};
  const file = join(app.isPackaged ? process.resourcesPath : process.cwd(), 'build/icon.png');
  return existsSync(file) ? { icon: file } : {};
}

function createWindow(onReady?: (window: BrowserWindow) => void): BrowserWindow {
  const size = windowSize();
  const window = new BrowserWindow({
    width: size.width,
    height: size.height,
    minWidth: WINDOW.minWidth,
    minHeight: WINDOW.minHeight,
    show: false,
    backgroundColor: WINDOW.background,
    title: 'Kepler',
    /**
     * The window icon is the linux and windows dock icon; macOS takes the bundle's `.icns` instead,
     * which `scripts/package.mjs` writes from the same file. Guarded because build/ is not in a
     * packaged asar, and a missing icon path should leave the default rather than fail a launch.
     */
    ...windowIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      /** The preload needs only `electron`, so the renderer runs in Chromium's sandbox (pre-packaging review, 7 Dec). */
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (!HIDDEN && !DEMO && !SMOKE && !BEATS_MODE && !KEYS_MODE && !REOPEN_MODE) {
    window.once('ready-to-show', () => {
      window.show();
    });
  }

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  /** Beta security review: the window never leaves Kepler's own page; a web link goes to the browser. */
  window.webContents.on('will-navigate', (event, url) => {
    if (isOwnPage(url, window.webContents.getURL())) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
  });

  /**
   * The listener goes on before the load starts, not after: a small local page can finish
   * loading in the same tick the load begins, and a harness that attaches late waits for
   * an event that already happened.
   */
  /**
   * Whether the window is on screen, printed on every load — a reload included.
   *
   * A drill reads this to prove the window it killed and reloaded was never shown, which is the
   * only kind of launch this machine allows while somebody is using it. One line per document is
   * also the cheapest evidence that a recovery really loaded a new page rather than answering from
   * a frame the old one left behind.
   */
  window.webContents.on('did-finish-load', () => {
    console.log(`kepler-window: hidden ${String(HIDDEN)} · visible ${String(window.isVisible())}`);
  });

  if (onReady) {
    window.webContents.once('did-finish-load', () => onReady(window));
    window.webContents.once('did-fail-load', (_event, code, description) => {
      const file = process.env['KEPLER_SMOKE_OUT'];
      if (file) writeFileSync(file, `${JSON.stringify({ stage: 'load-failed', code, description })}\n`);
      onReady(window);
    });
  }

  /**
   * The folder and the dataset a run opens. A beat whose surface reads history or a
   * dataset refuses by name without them, so the runner names them and the window starts
   * with them open — through the same hash the application reads, not a special path.
   */
  const params = new URLSearchParams();
  const proposal = process.env['KEPLER_KEYS_PROPOSAL'];
  if (proposal) params.set('proposal', proposal);
  const fossils = process.env['KEPLER_BEATS_FOSSILS'];
  const dataset = process.env['KEPLER_BEATS_DATASET'];
  if (fossils) params.set('fossils', fossils);
  if (dataset) params.set('dataset', dataset);
  const hash = params.toString();
  const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
  if (rendererUrl) {
    void window.loadURL(hash === '' ? rendererUrl : `${rendererUrl}#${hash}`);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'), hash === '' ? {} : { hash });
  }

  return window;
}


/**
 * The beats, in the order the four minutes run them.
 *
 * A beat is claimed when the surface says so. The runner calls `window.kepler.demoBeat(name)`
 * and waits for `[data-beat-ready="<name>"]`, which the surface sets only once it has actually
 * rendered. No clicking, no guessing at DOM internals, and a beat whose surface does not exist
 * fails loudly instead of mounting the wrong body.
 *
 * The refusal beat is this side's and it is not a surface: it runs the real refusal path in
 * this process with the canned proposals and `KEPLER_AI=off`, and it is measured like the rest.
 */
const BEATS = ['brief', 'compare', 'audit', 'code-proposal', 'handoff'] as const;
/**
 * How long a beat may take. It is not a guess at the stations: the audit beat scans a real
 * dataset on the machine, which is seconds of parquet, and a runner that called that a gap
 * at five seconds would report a working product as broken.
 */
const BEAT_TIMEOUT_MS = 20_000;

interface BeatMark {
  readonly beat: string;
  readonly calledAtMs: number;
  readonly readyAtMs: number | null;
  readonly ms: number | null;
  readonly ready: boolean;
  /** Set when the beat could not be driven at all. */
  readonly gap: string | null;
}

async function runBeats(): Promise<void> {
  const started = Date.now();
  const reportFile = process.env['KEPLER_BEATS_OUT'];
  const marks: BeatMark[] = [];

  const write = async (): Promise<void> => {
    const ready = marks.filter((mark) => mark.ready);
    const gaps = ready.map((mark, index) => mark.calledAtMs - (ready[index - 1]?.readyAtMs ?? 0));
    const payload = {
      totalMs: Date.now() - started,
      marks,
      ready: ready.length,
      beats: BEATS.length + 1,
      longestGapMs: gaps.length === 0 ? 0 : Math.max(...gaps),
      timedOut: marks.filter((mark) => mark.gap === 'timed out').map((mark) => mark.beat),
      missing: marks
        .filter((mark) => mark.gap !== null && mark.gap !== 'timed out')
        .map((mark) => `${mark.beat}: ${mark.gap}`),
      typedAnything: false,
      egressRows: 0,
      fossils: process.env['KEPLER_BEATS_FOSSILS'] ?? null,
      dataset: process.env['KEPLER_BEATS_DATASET'] ?? null,
    };
    if (reportFile) await writeFile(reportFile, `${JSON.stringify(payload, null, 2)}\n`).catch(() => undefined);
    console.log(`kepler-beats: ${JSON.stringify(payload)}`);
  };

  const watchdog = setTimeout(() => {
    void write().finally(() => app.quit());
  }, 120_000);

  const waitReady = async (view: BrowserWindow, beat: string, until: number): Promise<boolean> => {
    while (Date.now() < until) {
      const found = await view.webContents
        .executeJavaScript(`document.querySelector('[data-beat-ready="${beat}"]') !== null`)
        .catch(() => false);
      if (found === true) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  };

  createWindow((view) => {
    view.webContents.on('console-message', (event) => {
      const line = `kepler-renderer: ${event.message}`;
      if (event.level === 'error' || line.includes('demoBeat')) console.log(line);
    });
    void (async () => {
      /**
       * What the two folders answer before any beat is called, so a beat that cannot read
       * history is reported with the reader's own error instead of a surface's summary of it.
       */
      for (const [what, probe] of [
        ['fossils', process.env['KEPLER_BEATS_FOSSILS']],
        ['dataset', process.env['KEPLER_BEATS_DATASET']],
      ] as const) {
        if (!probe) continue;
        const outcome = await view.webContents
          .executeJavaScript(
            what === 'fossils'
              ? `window.kepler.fossilIndex(${JSON.stringify(probe)}).then((i) => 'attempts ' + i.attempts.length + ', evaluations ' + i.evaluations.length).catch((e) => 'FAILED ' + e.message)`
              : `window.kepler.openDataset(${JSON.stringify(probe)}).then((i) => 'episodes ' + i.episodes.length).catch((e) => 'FAILED ' + e.message)`,
          )
          .catch((error: unknown) => `probe threw ${String(error)}`);
        console.log(`kepler-beats: probe ${what}: ${String(outcome)}`);
      }

      /**
       * The picker, called through the same channel a person's keystroke reaches. What the
       * dialog would have returned is supplied by the run, because a machine cannot answer a
       * dialog; the file then loads through the identical path.
       */
      const picked = await view.webContents
        .executeJavaScript('window.kepler.openFolder().then((p) => "picked " + p).catch((e) => "refused " + e.message)')
        .catch((error: unknown) => `picker threw ${String(error)}`);
      console.log(`kepler-beats: probe open-folder: ${String(picked)}`);

      if (process.env['KEPLER_BEATS_DATASET']) {
        const scanned = await view.webContents
          .executeJavaScript(
            `(async () => { const t = performance.now(); try { const r = await window.kepler.audit({ root: ${JSON.stringify(
              process.env['KEPLER_BEATS_DATASET'],
            )}, budgetMs: 4000 }); return 'flags ' + r.flags.length + ' of ' + r.episodes + ' episodes in ' + Math.round(performance.now() - t) + ' ms'; } catch (e) { return 'FAILED ' + e.message; } })()`,
          )
          .catch((error: unknown) => `probe threw ${String(error)}`);
        console.log(`kepler-beats: probe audit: ${String(scanned)}`);
      }

      for (const beat of BEATS) {
        const calledAtMs = Date.now() - started;
        const supported = await view.webContents
          .executeJavaScript('typeof window.kepler?.demoBeat === "function"')
          .catch(() => false);
        if (supported !== true) {
          marks.push({
            beat,
            calledAtMs,
            readyAtMs: null,
            ms: null,
            ready: false,
            gap: 'window.kepler.demoBeat is not exposed by this build',
          });
          continue;
        }

        /**
         * The surface's own answer is the evidence: it resolves false with a reason when
         * the beat could not be put on screen, and the runner keeps that reason rather than
         * reporting a bare timeout.
         */
        const answer = (await view.webContents
          .executeJavaScript(`window.kepler.demoBeat(${JSON.stringify(beat)})`)
          .catch((error: unknown) => ({ ok: false, reason: `the channel threw: ${String(error)}` }))) as {
          ok?: boolean;
          reason?: string;
        };

        const ready =
          answer?.ok === true ? await waitReady(view, beat, Date.now() + BEAT_TIMEOUT_MS) : false;
        const after = ready
          ? ''
          : ` (root says ${JSON.stringify(
              await view.webContents
                .executeJavaScript('JSON.stringify({ ...document.documentElement.dataset })')
                .catch(() => 'unreadable'),
            )})`;
        const readyAtMs = ready ? Date.now() - started : null;
        /**
         * A beat that renders a sentence is worth reading out of the window rather than
         * describing: the brief's line carries the interval's method, and the run should
         * show that it does instead of asserting it.
         */
        const said =
          ready && beat === 'brief'
            ? await view.webContents
                .executeJavaScript(
                  `[...document.querySelectorAll('.brief-line')].map((node) => node.textContent).join(' | ')`,
                )
                .catch(() => '')
            : '';
        if (said) console.log(`kepler-beats: ${beat} says: ${String(said)}`);

        marks.push({
          beat,
          calledAtMs,
          readyAtMs,
          ms: readyAtMs === null ? null : readyAtMs - calledAtMs,
          ready,
          gap: ready ? null : `${answer?.reason ?? 'timed out'}${after}`,
        });
        console.log(`kepler-beats: ${beat} ${ready ? `ready in ${readyAtMs! - calledAtMs} ms` : 'did not become ready'}`);
      }

      const refusalStart = Date.now();
      const demo = await runDemoPass(process.env['KEPLER_DEMO_FIXTURE'] ?? 'fixtures/demo');
      const refused = demo.wrongKey.refused && demo.retargeted.closes && demo.egressRows === 0;
      marks.push({
        beat: 'refusal',
        calledAtMs: refusalStart - started,
        readyAtMs: Date.now() - started,
        ms: Date.now() - refusalStart,
        ready: refused,
        gap: refused ? null : 'the refusal path did not refuse, retarget and close',
      });

      clearTimeout(watchdog);
      await write();
      app.quit();
    })().catch(async (error: unknown) => {
      console.error(`kepler-beats: failed: ${String(error)}`);
      clearTimeout(watchdog);
      await write();
      app.quit();
    });
  });
}


/**
 * `kepler --version` answers without a window.
 *
 * The identity is the bundle's `build-info.json`, the same file the About panel reads, so the two
 * cannot disagree. It runs before anything is created, which is what makes it usable from a shell:
 * a version query that opened a window would be a query that changed the screen.
 */
if (process.argv.includes('--version')) {
  const identity = buildIdentity();
  console.log(`kepler ${identity.version} (${identity.commit})`);
  app.exit(0);
}

/**
 * Safe mode, decided before anything is created.
 *
 * The GPU process starts with the app, so the decision has to be made first: a launch that reads
 * the previous run's fatal marker after `whenReady` has already paid for the thing it is turning
 * off. `decideSafeMode` consumes the marker, so safe mode is one boot wide and a normal launch is
 * one quit away — which is what the sentence it prints promises.
 */
const SAFE_MODE = decideSafeMode({
  argv: process.argv,
  env: process.env,
  crashesDir: join(app.getPath('userData'), 'crashes'),
});
const SAFE_BOOT = safeModeBoot(SAFE_MODE);
if (SAFE_BOOT.disableHardwareAcceleration) app.disableHardwareAcceleration();

/**
 * What this boot owes a person about the renderer the last launch lost.
 *
 * A renderer crash is not a fatal main crash, so it does not turn anything off and it does not
 * start safe mode. What it does owe is a sentence saying the window lost its renderer, naming the
 * report the previous run wrote, once. The marker is consumed here for the same reason the fatal
 * one is: a sentence repeated on every launch from then on is noise, not a record.
 */
const RENDERER_NOTICE = decideRendererNotice(join(app.getPath('userData'), 'crashes'));

/** What the window is told about a renderer it lost, this run or the last one. */
const CRASH_NOTICE: { current: CrashNotice } = { current: { on: RENDERER_NOTICE.sentence !== '', sentence: RENDERER_NOTICE.sentence, report: RENDERER_NOTICE.report } };

/** Every renderer death this run, so a burst is bounded rather than a reload loop. */
const RENDERER_DEATHS: RendererDeath[] = [];

app.whenReady().then(() => {
  app.setName('Kepler');
  /**
   * The log on disk, installed before anything else is created so the lines that explain a bad boot
   * are in the file the diagnostics bundle reads. It copies the console rather than replacing it:
   * every script that parses this process's stdout reads the same text it read before.
   */
  installLogFile(app.getPath('userData'));
  const crashesDir = join(app.getPath('userData'), 'crashes');
  installCrashHandlers({
    process,
    app,
    dir: crashesDir,
    version: buildIdentity().version,
    commit: buildIdentity().commit,
    exit: () => app.exit(1),
    // What the next boot reads to decide whether to start in safe mode. Written only for a fatal
    // crash, and consumed by `decideSafeMode`, so it describes exactly one boot.
    fatalMarker: join(crashesDir, FATAL_MARKER),
    // What the next boot reads to say what happened to the renderer, written on every renderer
    // death and consumed by `decideRendererNotice`.
    rendererMarker: join(crashesDir, RENDERER_MARKER),
    /**
     * The window that lost its renderer is reloaded, because a frame nothing can draw into is the
     * failure this handler exists to answer. The reload restores the station from the profile, so
     * the person is returned to where they were; the sentence they read after it comes from
     * `CRASH_NOTICE`, which the surface asks for on mount.
     *
     * A renderer that dies three times inside a minute is not answered with a fourth reload. At
     * that point the reloads would be the loop, so reloading stops and the record says why.
     */
    onRendererGone: ({ reason, report, contents }) => {
      const now = Date.now();
      RENDERER_DEATHS.push({ at: now, reason });
      while (RENDERER_DEATHS.length > 8) RENDERER_DEATHS.shift();
      const decision = decideRendererRecovery({ deaths: RENDERER_DEATHS, now, report });
      CRASH_NOTICE.current = { on: true, sentence: decision.sentence, report };
      console.log(`kepler-renderer-gone: ${reason} · ${decision.reload ? 'reloading' : 'not reloading'} · ${decision.sentence}`);
      if (!decision.reload) return;
      const window = BrowserWindow.fromWebContents(contents as WebContents) ?? BrowserWindow.getAllWindows()[0] ?? null;
      if (window === null || window.webContents.isDestroyed()) return;
      setTimeout(() => {
        if (!window.webContents.isDestroyed()) window.webContents.reload();
      }, 250);
    },
  });
  /**
   * The crash drill is a real thrown error in the packaged main process, not a simulated one. The
   * handler writes the report; the exit is what lets the drill script tell the difference between a
   * caught crash and a hung process.
   */
  if (process.env['KEPLER_CRASH_DRILL'] === '1') {
    setTimeout(() => {
      throw new Error('crash drill from the packaged app');
    }, 600);
    setTimeout(() => app.exit(1), 1_400);
  }

  /**
   * Video and pictures are answered from disk with byte ranges, so a decoder can seek inside a
   * dataset video and a canvas can still read its pixels afterwards. The scheme is declared
   * privileged at module scope, before the application is ready, because a declaration made after
   * the first window exists is a declaration Chromium has already finished not waiting for.
   */
  denyUnneededPermissions(session.defaultSession);
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const answer = await answerMedia({ url: request.url, headers: Object.fromEntries(request.headers) }).catch((error: unknown) => {
      if (FRAME_MODE) console.log(`kepler-media: failed ${String(error)}`);
      return { status: 500, headers: {}, body: null };
    });
    if (FRAME_MODE) console.log(`kepler-media: ${answer.status} ${request.url.slice(0, 80)}`);
    return new Response(answer.body, { status: answer.status, headers: answer.headers });
  });
  /**
   * The ledger is the application's own record: in the profile, never in the project, and
   * closed on quit so a harness cannot leave a lock behind for the next launch.
   */
  const ledgerFile = join(app.getPath('userData'), 'kepler.db');
  const ledger = new Ledger(ledgerFile);
  console.log(`kepler-ledger: ${ledgerFile}`);
  app.on('will-quit', () => ledger.close());
  // The workbench reads a folder a person opened, not a fixture: the tree and the text.
  // The hypotheses a folder holds, which `kepler test` and the inspector both read.
  /**
   * The credential: the login keychain, reached through `security` so an unsigned application never
   * has to ask for keychain access it cannot be granted. Registered with every other channel so the
   * first surface that needs it finds it, rather than a panel that works only in one launch mode.
   */
  installMenu();
  // The first launch asks this before it asks anything else: what does this machine already have.

  /**
   * The attempt book, beside the ledger in the profile. Rows that claim to be running and
   * whose process is gone become `unknown` before any window opens, so a person reopening
   * the application after killing it sees what became of the run rather than a lost attempt.
   */
  const attempts = new AttemptBook({ file: join(app.getPath('userData'), 'attempts.db') });
  app.on('will-quit', () => attempts.close());
  /**
   * Every parsed line goes to every window, unchanged. A surface watching a run is the point of
   * the loop, and a person should see an episode land rather than a row appear later.
   */
  const launcher = new Launcher({
    book: attempts,
    onEvent: (attemptId, event) => {
      const view = { attemptId, at: new Date().toISOString(), event: event.raw };
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send('kepler:attempt:event', view);
      }
    },
  });
  for (const lost of attempts.reconcile()) {
    console.log(`kepler-attempts: ${lost.id} is unknown: ${String(lost.note)}`);
  }
  /**
   * The glue pane: a shell in the folder a person opened, and the record of what they typed
   * into it. `node-pty` is required here, in the one module the application builds for
   * Electron, so the host itself stays loadable by a test without a native module.
   */
  const terminal = new TerminalHost({
    file: join(app.getPath('userData'), 'terminal.db'),
    spawn: (file, args, options) => pty.spawn(file, [...args], { ...options, name: 'xterm-256color' }),
    onOutput: (id, data) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send(TERMINAL_OUTPUT, { id, data });
      }
    },
  });
  app.on('will-quit', () => {
    for (const id of terminal.openSessions()) terminal.close(id);
  });
  /**
   * The agent's code surface. Its record shares the profile's ledger file, so what the agent read,
   * proposed and ran is written beside every other row this application keeps. Every event reaches
   * every window: a pane that opened late reads the record, and a pane that was there sees the
   * command's output as it lands.
   */
  const code = new CodeHost({
    file: ledgerFile,
    rulesFile: join(app.getPath('userData'), 'agent-rules.json'),
    emit: (event) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send(AGENT_EVENT, event);
      }
    },
  });
  app.on('will-quit', () => code.close());
  /**
   * The rig: one connection at a time, opened on demand from the panel, and closed when the
   * application quits so no python process outlives the window that asked for it.
   */
  const roots = simRoots({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, cwd: process.cwd() });
  const rigs = new RigSession({
    userData: app.getPath('userData'),
    open: () => simulatorRig({ userData: app.getPath('userData'), roots }),
  });
  /**
   * The recorder: the rig turned into data. It is constructed here with the same profile and the same
   * rig session, so the arm a person is watching is the arm being written down, and it is closed on
   * quit like the rig is — an open take is closed `incomplete` rather than left half written.
   */
  const recorder = liveRecorder(app.getPath('userData'), rigs);
  app.on('will-quit', () => {
    void recorder.close();
  });
  // A session that was interrupted is projected into its table the moment the application starts, so
  // the take a crash cut short is readable as `incomplete` rather than missing.
  void recoverSessions(app.getPath('userData'));
  app.on('will-quit', () => {
    void rigs.disconnect();
  });
  // The pins a folder holds, read for the data diff: nothing here writes one.
  /**
   * The index over the same record, in a file of its own.
   *
   * It reads the corpus through the same reader the drawer lists, so a hit and a row cannot disagree:
   * one call returns the ranked attempts, the rig timeline and how many documents were rewritten.
   * The verdicts come from the ledger by the folder an attempt ran in, which is the only attribution
   * the record supports.
   */
  const search = new SearchIndex({ file: searchFile(app.getPath('userData')) });
  app.on('will-quit', () => search.close());
  /**
   * The take table, and the questions saved against it. Chips live in the profile beside the
   * ledger: a question about a corpus outlives the corpus the question was first asked of.
   */
  // The registry lives in the profile, and its address is the bytes of what it admits.
  // And the suites and the release gate, which read that registry back from the same profile.

  /**
   * The simulation environment, built on request under the application's own data directory.
   * The base interpreter is the one this process is running on, which is the only one this
   * application can honestly claim exists.
   */
  /**
   * The intake ladder, which reads a foreign corpus into the same take table. It is registered with
   * the application's own data directory because the one format it cannot read in TypeScript runs on
   * the interpreter the environment build provisions there, and no other interpreter is guessed.
   */

  /**
   * A fit on somebody else's GPU, and the queue that shows every job in flight.
   *
   * The target is the request's, not the process's: the driver is built per submission from the
   * slug the person chose, so two fits to two kernels in one session are two kernels. Both scripts
   * are read from wherever this application's own python lives, so a packed build fits with the
   * same text it rolls out with, and a missing trainer is a packaging defect that says so before a
   * single submission is sent.
   */
  const fits = new FitRunner({
    book: attempts,
    driverFor: async (request) => {
      const scripts = simScripts(simRoots({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, cwd: process.cwd() }));
      const { readFile: read } = await import('node:fs/promises');
      return new KaggleDriver({
        slug: request.slug,
        runner: await read(scripts.rollout, 'utf8'),
        trainer: await read(scripts.train, 'utf8'),
        gpu: request.gpu,
      });
    },
  });
  /**
   * How a checkpoint is measured, in one place: the fit channel and every sweep run both read it,
   * because a sweep that measured its runs differently would be a second kind of result.
   */
  const measure = async (attemptId: string) => {
    /**
     * A checkpoint is measured by driving it, and driving it needs the interpreter this application
     * built for itself: the same one a local rollout uses, never one invented here.
     */
    const python = await usableEnvironment(app.getPath('userData'));
    if (python === null) {
      throw new Error('no interpreter: the simulation environment has not been built, so a checkpoint cannot be driven yet');
    }
    const checkpoint = await fits.checkpoint(fits.folder(attemptId));
    if (checkpoint === null) {
      throw new Error(`${attemptId} has not produced a checkpoint yet, so there is nothing to measure`);
    }
    const scripts = simScripts(simRoots({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, cwd: process.cwd() }));
    const request = fits.request(attemptId);
    return scoreFit({
      launcher,
      python,
      repoRoot: process.cwd(),
      checkpoint,
      into: join(fits.folder(attemptId), 'score'),
      episodes: request.episodes,
      attemptId: (arm) => `score-${attemptId}-${arm}`,
      runner: scripts.rollout,
    });
  };

  /**
   * Sweeps: the same runner, the same measurement, and a definition that outlives both. Each run is an
   * ordinary attempt, so nothing here is a second code path to keep honest.
   */
  const sweeps = new SweepBook(join(app.getPath('userData'), 'sweeps.db'));
  app.on('will-quit', () => sweeps.close());
  /** The designs a number carries, frozen at the write: the card reads this rather than inventing one. */
  const designs = new DesignBook({ file: join(app.getPath('userData'), 'designs.db') });
  app.on('will-quit', () => designs.close());

  /**
   * What the index reads: the same rows, the same rigs and the same verdicts the drawer lists, so a
   * hit and a row cannot disagree about what an attempt was.
   */
  const searchSources: IndexSources = {
    index: search,
    rows: async (root) => {
      const views = await fits.sightings();
      return readCorpus({
        book: attempts,
        takesOf: async (attemptId) => (await launcher.takes(attemptId)).length,
        serviceOf: (record) => views.get(record.id)?.service ?? 'this machine',
        index: typeof root === 'string' && root.trim() !== '' ? await fossilIndex(root).catch(() => null) : null,
        rigs: await readRigs(app.getPath('userData')),
        checkpointOf: async (record) => {
          const at = record.plan.argv.indexOf('--out');
          const out = at === -1 ? null : record.plan.argv[at + 1];
          if (out === undefined || out === null) return null;
          const file = path.join(out, record.plan.attemptId, 'checkpoint.json');
          return (await stat(file).catch(() => null))?.isFile() === true ? file : null;
        },
      });
    },
    verdictsAt: (root) =>
      ledger
        .verdictsFor(root)
        .flatMap((state) => (state.current === null ? [] : [state.current.reason])),
    cwdOf: (row) => (row.source === 'book' ? attempts.read(row.id)?.plan.cwd ?? null : null),
  };
  const takeQueries = new TakeQueryBook(join(app.getPath('userData'), 'take-queries.json'));
  /**
   * Every channel, mounted from one list rather than twenty calls in a row: the first-launch test
   * mounts the same list against a temporary profile, so the channels this application has and the
   * channels a test proves are registered cannot drift, and a lane adding one adds an entry to
   * `src/main/ipc/registry.ts` instead of a line every other lane's merge conflicts with.
   */
  // K30: every channel answers only Kepler's own page (Electron's validate-the-sender guidance).
  mountIpcRegistrars(guardedIpc(ipcMain), {
    userData: app.getPath('userData'),
    version: buildIdentity().version,
    commit: buildIdentity().commit,
    safeMode: { on: SAFE_MODE.on, sentence: SAFE_MODE.sentence },
    crashNotice: () => CRASH_NOTICE.current,
    simRoot: simRoots({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, cwd: process.cwd() }).root,
    home: homedir(),
    ledger,
    code,
    launcher,
    attempts,
    terminal,
    rigs,
    recorder,
    designs,
    sweeps,
    sweepRunner: { submit: (id, request) => fits.submit(id, request), poll: (id) => fits.poll(id), score: measure },
    fits,
    search: searchSources,
    takes: takeQueries,
    sightings: () => fits.sightings(),
    score: measure,
    basePython: () => process.env['KEPLER_BASE_PYTHON'] ?? null,
    corpusRigs: {
      read: () => readRigs(app.getPath('userData')),
      // The record is taken from the connected rig when there is one, so a run that had an arm
      // beside it names that arm rather than the host alone.
      write: (attemptId: string) => rigs.record(attemptId),
      /**
       * A checkpoint the attempt's own command points at: the launcher passes `--out`, and a fit
       * leaves `checkpoint.json` inside that folder. A command that names no folder answers null,
       * which is the truth rather than a guess at where the file might be.
       */
      checkpointOf: async (record: { plan: { argv: readonly string[]; attemptId: string } }) => {
        const at = record.plan.argv.indexOf('--out');
        const out = at === -1 ? null : record.plan.argv[at + 1];
        if (out === undefined || out === null) return null;
        const file = path.join(out, record.plan.attemptId, 'checkpoint.json');
        return (await stat(file).catch(() => null))?.isFile() === true ? file : null;
      },
    },
    envProgress: (progress: EnvProgress) => {
      console.log(`kepler-env: ${progress.kind} ${progress.kind === 'done' ? progress.python : progress.kind === 'failed' ? progress.reason : progress.text}`);
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send('kepler:env:progress', progress);
      }
    },
    sweepProgress: (progress: SweepProgress) => {
      console.log(`kepler-sweep: ${progress.kind} ${progress.attemptId ?? ''} ${progress.text}`);
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send(SWEEP_PROGRESS, progress);
      }
    },
    /**
     * The operation surface's model.
     *
     * With a provider configured and usable, the run is the gateway's: real providers, real keys, real
     * streaming, and the run's header row names the provider and model that answered. With none — the
     * state this machine is in with no account and no key — the same loop runs this build's own fixed
     * script, and the catalogue, the header row and the pane all say `scripted`, so a scripted run can
     * never be mistaken for a model's. Both are resolved per run, so a key pasted into the agent pane
     * changes the next run without a restart.
     */
    operation: {
      model: (request) =>
        resolveOperationModel(request, { profile: app.getPath('userData'), ledger }),
      policy: { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 },
    },
    intakeProgress: (progress) => {
      const reading = progress.find((step) => step.state === 'reading');
      if (reading !== undefined) {
        console.log(`kepler-intake: ${reading.label}${reading.detail === null ? '' : ` ${reading.detail}`}`);
      }
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send(INTAKE_PROGRESS, progress);
      }
    },
  });

  /**
   * A harness that times a window of its own asks for the bridge and not for a second window on
   * the frame it is measuring: `pnpm measure` sets this and then loads the renderer itself. The
   * channels are registered above, in this process, so the window it makes answers on the same
   * list the application uses, and this boot stops here rather than opening a window of its own.
   */
  if (IPC_ONLY) {
    return;
  }

  if (REOPEN_MODE) {
    createWindow((view) => {
      /** A restart that draws nothing is a renderer error until proven otherwise. */
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      view.webContents.on('did-fail-load', (_event, code, description) =>
        console.log(`kepler-reopen: load failed ${code} ${description}`),
      );
      void (async () => {
        const { runReopen } = await import('./demo/keys.ts');
        try {
          const result = await runReopen(view);
          const file = process.env['KEPLER_KEYS_OUT'];
          if (file) await writeFile(file, `${JSON.stringify(result, null, 2)}\n`).catch(() => undefined);
        } finally {
          app.quit();
        }
      })();
    });
    return;
  }

  if (ENVIRONMENT_MODE) {
    /** No window: the environment is a process tree, and what it produces is the evidence. */
    void (async () => {
      const { runEnvironmentLab } = await import('./demo/environment.ts');
      const run = await runEnvironmentLab({
        base: process.env['KEPLER_BASE_PYTHON'] ?? null,
        /** The bundle's own `sim/` when packaged, and the checkout's otherwise — as the product does. */
        roots: simRoots({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, cwd: process.cwd() }),
        episodes: Number(process.env['KEPLER_ROLLOUT_EPISODES'] ?? '1'),
      });
      console.log(
        `kepler-environment: ${JSON.stringify({
          builtFromNothing: run.built,
          steps: run.steps.length,
          stepTexts: run.steps,
          takes: run.takes.length,
          state: run.state,
          exitCode: run.exitCode,
          base: run.base,
          baseVersion: run.baseVersion,
          tried: run.tried,
          buildMs: run.buildMs,
          runMs: run.runMs,
          load: run.load.map((value) => Math.round(value * 100) / 100),
        })}`,
      );
    })()
      .then(() => app.quit())
      .catch((error: unknown) => {
        console.error(`kepler-environment: failed: ${String(error)}`);
        app.quit();
      });
    return;
  }

  if (FIRST_RUN) {
    /**
     * The first run of an installed bundle, read rather than described: how long the page took to
     * say anything, what the adoption scan found, and whether a surface is reachable from what it
     * found. It writes one JSON line and quits, because a packaged application's stdout is not a
     * channel anything should depend on.
     */
    const started = Date.now();
    createWindow((view) => {
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      void (async () => {
        const ask = async (expression: string): Promise<unknown> =>
          view.webContents.executeJavaScript(expression).catch(() => null);
        let readyMs: number | null = null;
        let adopt: string | null = null;
        for (let attempt = 0; attempt < 600; attempt += 1) {
          const state = await ask('document.readyState');
          if (state === 'complete' && readyMs === null) readyMs = Date.now() - started;
          adopt = (await ask("document.querySelector('[data-adopt]')?.getAttribute('data-adopt') ?? null")) as string | null;
          if (adopt === 'found' || adopt === 'empty') break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        const terms = (await ask("document.querySelector('[data-terms-gate]')?.getAttribute('data-terms-gate') ?? null")) as string | null;
        const sources = (await ask("[...document.querySelectorAll('[data-source]')].map((row) => row.getAttribute('data-source'))")) as string[] | null;
        const stations = (await ask("[...document.querySelectorAll('[data-station]')].map((row) => row.getAttribute('data-station'))")) as string[] | null;
        const bodies = (await ask("[...document.querySelectorAll('[data-station-body]')].map((row) => row.getAttribute('data-station-body'))")) as string[] | null;
        const adoptMs = Date.now() - started;
        console.log(
          `kepler-first-run: ${JSON.stringify({
            terms,
            readyMs,
            adoptMs,
            adopt,
            sources: sources ?? [],
            stations: stations ?? [],
            bodies: bodies ?? [],
            packaged: app.isPackaged,
            profile: app.getPath('userData'),
          })}`,
        );
      })()
        .then(() => app.quit())
        .catch((error: unknown) => {
          console.error(`kepler-first-run: failed: ${String(error)}`);
          app.quit();
          process.exitCode = 1;
        });
    });
    return;
  }

  if (SWEEP_LIVE) {
    createWindow((view) => {
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      void (async () => {
        const { runSweepLive } = await import('./demo/sweep.ts');
        const run = await runSweepLive({
          view,
          definition: {
            id: process.env['KEPLER_SWEEP_ID'] ?? 'sweep-live',
            name: process.env['KEPLER_SWEEP_NAME'] ?? 'coverage against epochs',
            base: {
              takes: process.env['KEPLER_FIT_TAKES'] ?? join(app.getPath('userData'), 'fits'),
              episodes: Number(process.env['KEPLER_FIT_EPISODES'] ?? '6'),
              epochs: Number(process.env['KEPLER_FIT_EPOCHS'] ?? '20'),
              slug: liveFitSlug(),
              gpu: process.env['KEPLER_FIT_GPU'] !== '0',
            },
            knobs: [{ name: 'epochs', values: (process.env['KEPLER_SWEEP_EPOCHS'] ?? '20,40').split(',').map(Number) }],
            metric: { name: 'coverage', direction: 'higher' },
            stop: { kind: 'all' },
            createdAt: new Date().toISOString(),
          },
        });
        console.log(`kepler-sweep-run: ${JSON.stringify(run)}`);
      })()
        .then(() => app.quit())
        .catch((error: unknown) => {
          console.error(`kepler-sweep-run: failed: ${String(error)}`);
          app.quit();
          process.exitCode = 1;
        });
    });
    return;
  }

  if (FIT_LIVE !== null) {
    /**
     * A fit from the page, through the bridge a surface uses. `queue` is the second process: it opens
     * the same profile with no launcher of its own, which is how a row whose view was forgotten is
     * still on screen.
     */
    createWindow((view) => {
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      void (async () => {
        const { readQueue, runFitLive } = await import('./demo/fit.ts');
        if (FIT_LIVE === 'queue') {
          const rows = await readQueue(view);
          console.log(`kepler-fit-queue: ${JSON.stringify(rows)}`);
          return;
        }
        const run = await runFitLive({
          view,
          slug: liveFitSlug(),
          takes: process.env['KEPLER_FIT_TAKES'] ?? join(app.getPath('userData'), 'fits'),
          episodes: Number(process.env['KEPLER_FIT_EPISODES'] ?? '10'),
          epochs: Number(process.env['KEPLER_FIT_EPOCHS'] ?? '40'),
          gpu: process.env['KEPLER_FIT_GPU'] !== '0',
          pollMs: Number(process.env['KEPLER_FIT_POLL_MS'] ?? '20000'),
          maxPolls: Number(process.env['KEPLER_FIT_MAX_POLLS'] ?? '90'),
          onPoll: (poll) => console.log(`kepler-fit-poll: ${JSON.stringify(poll)}`),
        });
        console.log(`kepler-fit: ${JSON.stringify(run)}`);
      })()
        .then(() => app.quit())
        .catch((error: unknown) => {
          console.error(`kepler-fit: failed: ${String(error)}`);
          app.quit();
          process.exitCode = 1;
        });
    });
    return;
  }

  if (BRIDGE_MODE) {
    /** A window that subscribes through the preload, and a run it therefore watches live. */
    createWindow((view) => {
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      void (async () => {
          const { runBridgeLab } = await import('./demo/bridge.ts');
          const run = await runBridgeLab({
            view,
            python: process.env['KEPLER_PYTHON'] ?? 'python3',
            repoRoot: process.cwd(),
            episodes: Number(process.env['KEPLER_ROLLOUT_EPISODES'] ?? '2'),
            submit: (plan) => void launcher.submit(plan),
            read: (id) => launcher.read(id),
          });
          console.log(
            `kepler-bridge: ${JSON.stringify({
              received: run.received,
              kinds: run.kinds,
              attemptIds: run.attemptIds,
              verbatimTakes: run.verbatimTakes,
              state: run.state,
              exitCode: run.exitCode,
              load: run.load.map((value) => Math.round(value * 100) / 100),
            })}`,
          );
        })()
        .then(() => app.quit())
        .catch((error: unknown) => {
          console.error(`kepler-bridge: failed: ${String(error)}`);
          app.quit();
        });
    });
    return;
  }

  if (ROLLOUT_MODE) {
    /** No window at all: the runner is a process, and the record is what is being proven. */
    void (async () => {
      const { runRolloutLab } = await import('./demo/rollout.ts');
      const run = await runRolloutLab({
        python: process.env['KEPLER_PYTHON'] ?? 'python3',
        repoRoot: process.cwd(),
        episodes: Number(process.env['KEPLER_ROLLOUT_EPISODES'] ?? '3'),
      });
      console.log(
        `kepler-rollout: ${JSON.stringify({
          state: run.state,
          exitCode: run.exitCode,
          lines: run.lines,
          takes: run.takes.length,
          successes: run.successes,
          meanCoverage: Math.round(run.meanCoverage * 1000) / 1000,
          bestCoverage: Math.round(run.bestCoverage * 1000) / 1000,
          steps: run.takes[0]?.steps ?? null,
          wallMs: run.wallMs,
          load: run.load.map((value) => Math.round(value * 100) / 100),
          argv: run.argv.slice(1),
          comparison: {
            differing: run.comparison.differing,
            delta: run.comparison.delta === null ? null : Math.round(run.comparison.delta.difference * 1000) / 1000,
            resolved: run.comparison.resolved,
            sentence: run.comparison.sentence,
          },
        })}`,
      );
    })()
      .then(() => app.quit())
      .catch((error: unknown) => {
        console.error(`kepler-rollout: failed: ${String(error)}`);
        app.quit();
      });
    return;
  }

  if (FRAME_MODE) {
    createWindow((view) => {
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      void (async () => {
        const { runFrames } = await import('./demo/frame.ts');
        const video = process.env['KEPLER_FRAME_VIDEO'] ?? 'fixtures/video/frame-lab.mp4';
        await runFrames(view, video);
      })()
        .then(() => app.quit())
        .catch((error: unknown) => {
          console.error(`kepler-frame: failed: ${String(error)}`);
          app.quit();
        });
    });
    return;
  }

  if (EDIT_MODE) {
    createWindow((view) => {
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      void (async () => {
        const { runEdit, seedPin } = await import('./demo/edit.ts');
        const folder = process.env['KEPLER_PICK_FOLDER'];
        if (folder !== undefined) await seedPin(folder).catch((error: unknown) => console.log(`kepler-edit: seed failed ${String(error)}`));
        await runEdit(view);
      })()
        .then(() => app.quit())
        .catch((error: unknown) => {
          console.error(`kepler-edit: failed: ${String(error)}`);
          app.quit();
        });
    });
    return;
  }

  if (KEYS_MODE) {
    createWindow((view) => {
      view.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.log(`kepler-renderer: ${event.message}`);
      });
      void runKeystrokes(view)
        .then(() => app.quit())
        .catch((error: unknown) => {
          console.error(`kepler-keys: failed: ${String(error)}`);
          app.quit();
        });
    });
    return;
  }

  if (BEATS_MODE) {
    void runBeats().catch((error: unknown) => {
      console.error(`kepler-beats: failed: ${String(error)}`);
      app.quit();
    });
    return;
  }

  if (SMOKE) {
    void runSmoke().catch((error: unknown) => {
      console.error(`kepler-smoke: failed: ${String(error)}`);
      app.quit();
    });
    return;
  }

  if (DEMO) {
    void runDemo().catch((error: unknown) => {
      console.error(`kepler-demo: failed: ${String(error)}`);
      app.quit();
    });
    return;
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', () => {
  /**
   * A throwaway profile is deleted on quit so no harness leaves state for the next one —
   * but a run that named its profile owns that folder, and a restart is exactly a second
   * launch of the same one. Deleting it there would erase the record the restart exists to
   * read, which is how the ring test failed while the ledger was working.
   */
  if (THROWAWAY && process.env['KEPLER_PROFILE'] === undefined) {
    rmSync(PROFILE, { recursive: true, force: true });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
