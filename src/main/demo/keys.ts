/**
 * The four minutes, performed by keystroke.
 *
 * Every other acceptance in this build drives the application through a channel that a
 * harness owns. This one presses the keys a person presses, in order, and times how long
 * the screen takes to answer — because a demo that only works when a script calls its
 * internals is a demo nobody can give.
 *
 * The one thing a machine cannot do is answer a folder dialog, so the run supplies the
 * answer the dialog would have returned (`KEPLER_PICK_FOLDER`) and everything after that is
 * the real path: the real channel, the real load, the real keys.
 */
import type { BrowserWindow } from 'electron';
import { writeFile } from 'node:fs/promises';

interface Step {
  /** What a person does, in their words, and the keys it is. */
  readonly press: string;
  readonly keys: readonly { readonly key: string; readonly meta?: boolean }[];
  /**
   * A condition in the page that only holds when the surface the key asked for exists.
   * It is an expression rather than a selector because one of them is an absence.
   */
  readonly ready: string;
  /** How long the screen may take before this step is a gap rather than a beat. */
  readonly budgetMs?: number;
  /**
   * A condition that must hold after the surface appeared, or the keystroke answered with the
   * wrong thing. `ready` says something is on screen; this says it is the right thing, which
   * is the difference between a list that opened and a cursor that moved.
   */
  readonly assert?: { readonly what: string; readonly expression: string; readonly subject: string };
}

export interface StepMark {
  readonly press: string;
  readonly keys: string;
  readonly ms: number | null;
  readonly ready: boolean;
  /** The root's own error, when the surface refused instead of appearing. */
  readonly reason?: string;
  /** What the screen held when the step finished, so "ready" can be checked against it. */
  readonly snap?: Record<string, number | string>;
  /** The assertion, when the step had one, and what the page actually held. */
  readonly assertion?: { readonly what: string; readonly passed: boolean; readonly actual: string } | null;
}

const SNAPSHOT = `({
  station: document.querySelector('[data-station-body]')?.getAttribute('data-station-body') ?? 'unknown',
  brief: document.querySelectorAll('.brief-row').length,
  compare: document.querySelectorAll('.compare-row').length,
  audit: document.querySelectorAll('.audit-row').length,
  reasons: document.querySelectorAll('.audit-reasons [role="option"]').length,
  judged: document.querySelectorAll('[data-judged]').length,
  slot: document.querySelectorAll('.slot').length,
  handoff: document.querySelectorAll('.handoff').length,
})`;

/**
 * The run sheet. Each step is one gesture a person makes, and the condition is the thing on
 * screen that only exists once that gesture has worked.
 */
const STEPS: readonly Step[] = [
  {
    press: 'stand on the dataset station',
    keys: [{ key: '4', meta: true }],
    ready: `!!document.querySelector('.standing-label')`,
    budgetMs: 15_000,
  },
  {
    press: 'open the folder the demo runs over',
    keys: [{ key: 'o', meta: true }],
    ready: `document.querySelectorAll('.episode-row').length > 0`,
    budgetMs: 25_000,
  },
  {
    press: 'the brief',
    keys: [{ key: '6', meta: true }],
    ready: `document.querySelectorAll('.brief-row').length > 0`,
    budgetMs: 15_000,
  },
  {
    press: 'the comparison',
    keys: [{ key: 'Enter' }],
    ready: `document.querySelectorAll('.compare-row').length > 0`,
    budgetMs: 15_000,
  },
  { press: 'the paired verdict', keys: [{ key: 'p' }], ready: `!!document.querySelector('.compare-verdict')`, budgetMs: 15_000 },
  {
    press: 'the audit',
    keys: [{ key: '4', meta: true }],
    ready: `document.querySelectorAll('.audit-row').length > 0`,
    budgetMs: 25_000,
  },
  {
    press: 'arrive at the flagged frame',
    keys: [{ key: 'Enter' }],
    ready: `!!document.querySelector('.episode-row[data-selected="true"]')`,
    budgetMs: 15_000,
  },
  { press: 'open the reason list', keys: [{ key: 'v' }], ready: `!!document.querySelector('.audit-reasons')`, budgetMs: 10_000 },
  {
    press: 'move to the second reason',
    keys: [{ key: 'Down' }],
    ready: `!!document.querySelector('.audit-reasons[role="listbox"]')`,
    /** The list being on screen proves nothing; the cursor leaving the first reason does. */
    assert: {
      what: 'the cursor left the first reason and is on the second',
      expression: `document.querySelector('.audit-reasons [aria-selected="true"]')?.getAttribute('data-reason') === 'camera-stall'`,
      subject: `[...document.querySelectorAll('.audit-reasons [role="option"]')].map((node) => (node.getAttribute('aria-selected') === 'true' ? '*' : '') + (node.getAttribute('data-reason') ?? '')).join(' ')`,
    },
    budgetMs: 10_000,
  },
  {
    press: 'commit the judgement',
    keys: [{ key: 'Enter' }],
    ready: `!!document.querySelector('[data-judged]')`,
    budgetMs: 15_000,
  },
  { press: 'the proposal slot', keys: [{ key: '1', meta: true }], ready: `!!document.querySelector('.slot')`, budgetMs: 15_000 },
  { press: 'the handoff card', keys: [{ key: 'h' }], ready: `!!document.querySelector('.handoff')`, budgetMs: 15_000 },
];

const LABEL = (keys: readonly { key: string; meta?: boolean }[]): string =>
  keys.map((key) => `${key.meta === true ? 'Cmd ' : ''}${key.key}`).join(' ');

async function present(view: BrowserWindow, expression: string): Promise<boolean> {
  return view.webContents.executeJavaScript(`(() => Boolean(${expression}))()`).catch(() => false);
}

async function waitFor(view: BrowserWindow, expression: string, until: number): Promise<boolean> {
  while (Date.now() < until) {
    if (await present(view, expression)) return true;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return false;
}

async function press(view: BrowserWindow, keys: readonly { key: string; meta?: boolean }[]): Promise<void> {
  for (const key of keys) {
    const modifiers: Parameters<BrowserWindow['webContents']['sendInputEvent']>[0] extends never ? never : ('meta' | 'command')[] =
      key.meta === true ? ['meta'] : [];
    view.webContents.sendInputEvent({ type: 'keyDown', keyCode: key.key, modifiers });
    view.webContents.sendInputEvent({ type: 'keyUp', keyCode: key.key, modifiers });
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

/** The newest judgement the record holds for an episode, read from the ledger rather than the page. */
async function recordedReason(view: BrowserWindow, root: string): Promise<{ episode: number; reason: string; rows: number }[]> {
  const stored = await view.webContents
    .executeJavaScript(
      `window.kepler.verdicts({ root: ${JSON.stringify(root)} })
         .then((states) => JSON.stringify(states.map((state) => ({ episode: state.target.id, reason: state.current?.reason ?? null, rows: state.history.length }))))
         .catch((error) => 'refused ' + error.message)`,
    )
    .catch((error: unknown) => `threw ${String(error)}`);
  try {
    return JSON.parse(String(stored)) as { episode: number; reason: string; rows: number }[];
  } catch {
    return [];
  }
}

export async function runKeystrokes(view: BrowserWindow): Promise<StepMark[]> {
  /**
   * What the picker answers, before any key is pressed, and every renderer error after it.
   * A key that "did nothing" is usually a channel that refused, and the refusal is only ever
   * in the renderer's console.
   */
  const answered = await view.webContents
    .executeJavaScript('window.kepler.openFolder().then((p) => "picked " + p).catch((e) => "refused " + e.message)')
    .catch((error: unknown) => `picker threw ${String(error)}`);
  console.log(`kepler-keys: probe picker ${String(answered)}`);
  const marks: StepMark[] = [];
  const out = process.env['KEPLER_KEYS_OUT'];
  let recorded = '';
  /** The reason the cursor was on when the commit key was pressed, and which episode it was about. */
  let chosen: { episode: number | null; reason: string | null } = { episode: null, reason: null };
  const pair = process.env['KEPLER_KEYS_PAIR'] !== 'off';
  const steps = pair ? STEPS : STEPS.filter((step) => step.press !== 'the paired verdict');
  if (!pair) console.log('kepler-keys: the paired verdict is off for this run');

  for (const step of steps) {
    const started = Date.now();
    /**
     * The judgement is read from the record, not from the page: `[data-judged]` proves some
     * verdict exists, and the question this step answers is whether this keystroke wrote one.
     */
    if (step.press === 'commit the judgement') {
      /** Read again at the commit: the person chose a reason two keystrokes ago, and state can move. */
      const before = await view.webContents
        .executeJavaScript(
          `JSON.stringify({
             reason: document.querySelector('.audit-reasons [aria-selected="true"]')?.getAttribute('data-reason') ?? null,
             episode: Number(document.querySelector('.audit-row.is-current')?.getAttribute('data-episode') ?? NaN),
           })`,
        )
        .catch(() => '{}');
      const parsed = JSON.parse(String(before)) as { reason: string | null; episode: number };
      if (Number.isFinite(parsed.episode)) chosen = { ...chosen, episode: parsed.episode };
      console.log(
        `kepler-keys: at the commit key the list shows ${String(parsed.reason)}; the person chose ${String(chosen.reason)} for episode ${String(chosen.episode)}`,
      );
    }
    await press(view, step.keys);
    const ready = await waitFor(view, step.ready, started + (step.budgetMs ?? 10_000));
    const reason = ready
      ? undefined
      : await view.webContents
          .executeJavaScript(
            `document.documentElement.dataset['beatError'] ?? document.body.innerText.slice(0, 160)`,
          )
          .catch(() => 'unreadable');
    const snap = (await view.webContents.executeJavaScript(SNAPSHOT).catch(() => ({}))) as Record<
      string,
      number | string
    >;
    const assertion =
      step.assert === undefined || !ready
        ? null
        : {
            what: step.assert.what,
            passed:
              (await view.webContents
                .executeJavaScript(`(() => Boolean(${step.assert.expression}))()`)
                .catch(() => false)) === true,
            actual: String(
              await view.webContents
                .executeJavaScript(`(() => (${step.assert.subject}))()`)
                .catch(() => ''),
            ).slice(0, 200),
          };
    if (step.press === 'move to the second reason' && ready) {
      chosen = {
        ...chosen,
        reason: String(
          (await view.webContents
            .executeJavaScript(`document.querySelector('.audit-reasons [aria-selected="true"]')?.getAttribute('data-reason') ?? null`)
            .catch(() => null)) ?? null,
        ),
      };
    }
    /** A commit that wrote a different judgement than the one chosen is a failed step. */
    let recordGap: string | null = null;
    if (step.press === 'commit the judgement' && ready) {
      const rows = await recordedReason(view, process.env['KEPLER_PICK_FOLDER'] ?? '');
      const forEpisode = rows.find((row) => row.episode === chosen.episode);
      if (forEpisode === undefined) {
        recordGap = `nothing was recorded for episode ${String(chosen.episode)}`;
      } else if (forEpisode.reason !== chosen.reason) {
        recordGap = `the cursor was on ${String(chosen.reason)} and the record holds ${String(forEpisode.reason)} (${forEpisode.rows} row${forEpisode.rows === 1 ? '' : 's'})`;
      } else {
        console.log(`kepler-keys: recorded ${forEpisode.episode}:${forEpisode.reason} (${forEpisode.rows} row${forEpisode.rows === 1 ? '' : 's'})`);
      }
      if (recordGap !== null) console.log(`kepler-keys: RECORD ${recordGap}`);
    }
    if (typeof snap['judged'] === 'number' && snap['judged'] > 0 && recorded === '') {
      recorded = String(
        await view.webContents
          .executeJavaScript(
            `[...document.querySelectorAll('[data-judged]')].map((node) => (node.getAttribute('data-episode') ?? '') + ':' + (node.getAttribute('data-judged') ?? '')).join(',')`,
          )
          .catch(() => ''),
      );
    }
    marks.push({
      press: step.press,
      keys: LABEL(step.keys),
      ms: ready ? Date.now() - started : null,
      ready: ready && recordGap === null,
      ...((recordGap ?? reason) === undefined ? {} : { reason: String(recordGap ?? reason) }),
      snap,
      ...(assertion === null ? {} : { assertion }),
    });
    console.log(
      `kepler-keys: ${step.press.padEnd(34)} ${LABEL(step.keys).padEnd(9)} ${
        ready ? `${Date.now() - started} ms` : 'GAP'
      }${assertion === null ? '' : `  ${assertion.passed ? 'assert ok' : `ASSERT FAILED: ${assertion.what} · saw ${assertion.actual}`}`}  ${JSON.stringify(snap)}`,
    );
  }

  /**
   * The ring is read from the record after the surface has drawn it, so the run says which
   * episode carries a person's judgement rather than that a key was pressed.
   */
  /** Read where it is drawn, not after the last station has covered it up. */
  const judged = recorded;
  console.log(`kepler-keys: judged ${judged || 'nothing'}`);

  if (out) {
    await writeFile(
      out,
      `${JSON.stringify({ marks, judged, at: new Date().toISOString() }, null, 2)}\n`,
    ).catch(() => undefined);
  }

  return marks;
}

/**
 * The restart: open the application again on the same profile, choose the same folder, and
 * look for the ring that was recorded before the quit.
 *
 * Nothing here writes a verdict. If a mark appears it came from the record, which is the
 * whole point — a ring drawn from this session's memory would come back empty.
 */
export interface ReopenResult {
  readonly openedMs: number | null;
  readonly marksMs: number | null;
  readonly judged: readonly { episode: string; value: string; reason: string | null }[];
}

export async function runReopen(view: BrowserWindow): Promise<ReopenResult> {
  const started = Date.now();
  /**
   * The window has to be interactive before a key means anything: a keystroke sent into a
   * page whose keymap has not mounted is discarded, which is what made the first restart
   * read its record and draw nothing.
   */
  const readyAt = await waitFor(view, `!!document.querySelector('.rail')`, started + 15_000);
  /** How warm the launch was: a page that paints in 40 ms is why a key can arrive before the keymap mounts. */
  console.log(`kepler-reopen: the rail was on screen after ${Date.now() - started} ms${readyAt ? '' : ' (never)'}`);
  /**
   * The keymap is installed in an effect, which runs after the first paint that `.rail` is a
   * part of, so a key sent the instant the rail appears can land before any listener exists.
   * The wait is for the listener to be installed, and the retry below is what proves which of
   * the two it was.
   */
  await new Promise((resolve) => setTimeout(resolve, 400));
  /**
   * Stand on the dataset station before looking for rows. The shell restores the station a
   * person left, and the first run leaves on the handoff card: a readiness check that asks
   * for `.audit-row` or `.episode-row` there is asking a station that cannot show either,
   * which reads as "the folder never opened" when the folder opened fine.
   */
  await press(view, [{ key: '4', meta: true }]);
  /** The sheet's order: choose the folder, then stand on the station. */
  await press(view, [{ key: 'o', meta: true }]);
  let opened = await waitFor(
    view,
    `document.querySelectorAll('.audit-row, .episode-row').length > 0`,
    Date.now() + 3_000,
  );
  let openedMs = opened ? Date.now() - started : null;
  console.log(`kepler-reopen: first Cmd O ${opened ? `opened in ${openedMs} ms` : 'did nothing'}`);
  if (!opened) {
    /** A second press, so "the key was never heard" is distinguishable from "the folder refused". */
    await press(view, [{ key: 'o', meta: true }]);
    opened = await waitFor(view, `document.querySelectorAll('.audit-row, .episode-row').length > 0`, Date.now() + 25_000);
    openedMs = opened ? Date.now() - started : null;
    console.log(`kepler-reopen: second Cmd O ${opened ? `opened in ${openedMs} ms` : 'did nothing either'}`);
  }

  /**
   * The record itself, before the ring: a missing mark means either the row was never
   * written or it was written and not drawn, and those are different failures.
   */
  const stored = await view.webContents
    .executeJavaScript(
      `window.kepler.verdicts({ root: ${JSON.stringify(process.env['KEPLER_PICK_FOLDER'] ?? '')} })
         .then((states) => JSON.stringify(states.map((state) => ({ episode: state.target.id, value: state.current?.value ?? null, reason: state.current?.reason ?? null, rows: state.history.length, reasons: state.history.map((row) => row.reason) }))))
         .catch((e) => 'refused ' + e.message)`,
    )
    .catch((error: unknown) => `threw ${String(error)}`);
  console.log(`kepler-reopen: record ${String(stored)}`);

  const auditStarted = Date.now();
  await press(view, [{ key: '4', meta: true }]);
  let shown = await waitFor(view, `document.querySelectorAll('.audit-row').length > 0`, auditStarted + 15_000);
  if (!shown) shown = await waitFor(view, `document.querySelectorAll('.audit-row').length > 0`, Date.now() + 10_000);
  const marksMs = shown ? Date.now() - auditStarted : null;
  await waitFor(view, `!!document.querySelector('[data-judged]')`, Date.now() + 5_000);

  const judged = (await view.webContents
    .executeJavaScript(
      `[...document.querySelectorAll('[data-judged]')].map((node) => ({
         episode: node.getAttribute('data-episode') ?? '',
         value: node.getAttribute('data-judged') ?? '',
         reason: node.querySelector('[data-judgement]')?.getAttribute('data-judgement') ?? null,
       }))`,
    )
    .catch(() => [])) as { episode: string; value: string; reason: string | null }[];

  console.log(`kepler-reopen: opened ${openedMs === null ? 'GAP' : `${openedMs} ms`} · audit ${marksMs === null ? 'GAP' : `${marksMs} ms`}`);
  console.log(`kepler-reopen: ring ${judged.length === 0 ? 'gone' : judged.map((mark) => `episode ${mark.episode} ${mark.value}`).join(', ')}`);
  return { openedMs, marksMs, judged };
}
