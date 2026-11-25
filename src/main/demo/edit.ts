/**
 * The acting half, performed by keystroke.
 *
 * `demo-keys` proved the frame: a person judges a take and the ring is still there after a
 * restart. This proves the other thing the phase claims — that Kepler is an editor. A person
 * judges an episode, opens the actions, chooses the exclusion, reads what it would do, backs
 * out without doing it, confirms it, and the number on screen moves before the next key.
 *
 * Everything here is a real keystroke through the real channel, and every assertion is an
 * expression over what is actually on screen. The one thing a machine supplies is the folder
 * dialog's answer and the pin the window is opened onto, both named in the run sheet.
 */
import type { BrowserWindow } from 'electron';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hashBytes } from '../hashing/blake3.ts';
import { readDatasetIndex } from '../lerobot/index.ts';
import { newestPin, pinReferenceSet } from '../pinning/index.ts';

interface Step {
  readonly press: string;
  readonly keys: readonly { readonly key: string; readonly meta?: boolean }[];
  /** A condition in the page that holds once the surface this key asked for exists. */
  readonly ready: string;
  /** A condition in the page that must hold after that, or the step is a wrong answer, not a gap. */
  readonly assert?: { readonly what: string; readonly expression: string; readonly subject: string };
  readonly budgetMs?: number;
}

export interface EditMark {
  readonly press: string;
  readonly keys: string;
  readonly ms: number | null;
  readonly ready: boolean;
  readonly assertion: { readonly what: string; readonly passed: boolean; readonly actual: string } | null;
  readonly reason?: string;
}

export interface EditRun {
  readonly marks: readonly EditMark[];
  /** The sentence in the preview, read before the confirm, and the sentence on screen after it. */
  readonly preview: string | null;
  readonly receipt: string | null;
  /** The keystroke to the screen answering: the number a person waits for. */
  readonly confirmedMs: number | null;
  readonly pinUnchanged: boolean;
  readonly rows: number;
  readonly escapedClean: boolean;
}

const PREVIEW = `document.querySelector('.actions-preview-text')?.textContent ?? ''`;
const RECEIPT = `document.querySelector('.actions-receipt')?.textContent ?? ''`;

const STEPS: readonly Step[] = [
  {
    press: 'stand on the dataset station',
    keys: [{ key: '4', meta: true }],
    ready: `!!document.querySelector('.standing-label')`,
    budgetMs: 15_000,
  },
  {
    press: 'open the folder the run is over',
    keys: [{ key: 'o', meta: true }],
    ready: `document.querySelectorAll('.audit-row').length > 0`,
    budgetMs: 25_000,
  },
  {
    press: 'arrive at the flagged frame',
    keys: [{ key: 'Enter' }],
    ready: `!!document.querySelector('.episode-row[data-selected="true"]')`,
    budgetMs: 15_000,
  },
  {
    press: 'judge the take',
    keys: [{ key: 'v' }],
    ready: `!!document.querySelector('.audit-reasons')`,
    budgetMs: 10_000,
  },
  {
    press: 'name the reason: a camera stall',
    keys: [{ key: 'Down' }],
    ready: `!!document.querySelector('.audit-reasons [role="option"][aria-selected="true"]')`,
    budgetMs: 10_000,
  },
  {
    press: 'record the judgement',
    keys: [{ key: 'Enter' }],
    ready: `!!document.querySelector('[data-judged]')`,
    budgetMs: 15_000,
  },
  {
    press: 'open the actions',
    keys: [{ key: 'k', meta: true }],
    ready: `!!document.querySelector('.actions')`,
    budgetMs: 10_000,
  },
  {
    press: 'move to the exclusion',
    keys: [{ key: 'Down' }, { key: 'Down' }, { key: 'Down' }, { key: 'Down' }],
    ready: `!!document.querySelector('.actions-entry[data-action="exclude-episode"][aria-selected="true"]')`,
    budgetMs: 10_000,
  },
  {
    press: 'open the confirm step',
    keys: [{ key: 'Enter' }],
    ready: `document.querySelector('[data-actions-phase]')?.getAttribute('data-actions-phase') === 'confirm'`,
    assert: {
      what: 'the preview names the smaller n and the reason before anything is confirmed',
      expression: `/\\d+ of \\d+ episodes: 1 episode excluded \\(#\\d+ camera-stall\\)/.test(${PREVIEW})`,
      subject: PREVIEW,
    },
    budgetMs: 10_000,
  },
  {
    press: 'back out without acting',
    keys: [{ key: 'Escape' }],
    ready: `document.querySelector('[data-actions-phase]')?.getAttribute('data-actions-phase') === 'list'`,
    assert: {
      what: 'the cursor is still on the exclusion',
      expression: `!!document.querySelector('.actions-entry[data-action="exclude-episode"][aria-selected="true"]')`,
      subject: `document.querySelector('.actions-entry[data-action="exclude-episode"]')?.textContent ?? ''`,
    },
    budgetMs: 10_000,
  },
  {
    press: 'open the confirm step again',
    keys: [{ key: 'Enter' }],
    ready: `document.querySelector('[data-actions-phase]')?.getAttribute('data-actions-phase') === 'confirm'`,
    budgetMs: 10_000,
  },
  {
    press: 'confirm the exclusion',
    keys: [{ key: 'Enter' }],
    ready: `document.querySelector('[data-actions-phase]')?.getAttribute('data-actions-phase') === 'done' && new RegExp('\\\\d+ of \\\\d+ episodes').test(${RECEIPT})`,
    assert: {
      what: 'the receipt names the number the exclusion left and the reason it left, on the surface that did it',
      expression: `/\\d+ of \\d+ episodes: 1 episode excluded \\(#\\d+ camera-stall\\)/.test(${RECEIPT})`,
      subject: RECEIPT,
    },
    budgetMs: 15_000,
  },
  {
    press: 'close it and open it again: it is not a one shot',
    keys: [{ key: 'Escape' }, { key: 'k', meta: true }],
    ready: `document.querySelector('[data-actions-phase]')?.getAttribute('data-actions-phase') === 'list' &&
            !!document.querySelector('.actions-entry[data-action="exclude-episode"]')`,
    assert: {
      what: 'the exclusion is still an entry, so the surface can be used again',
      expression: `document.querySelectorAll('.actions-entry').length === 5`,
      subject: `[...document.querySelectorAll('.actions-entry')].map((node) => node.getAttribute('data-action')).join(' ')`,
    },
    budgetMs: 15_000,
  },
];

const LABEL = (keys: readonly { key: string; meta?: boolean }[]): string =>
  keys.map((key) => `${key.meta === true ? 'Cmd ' : ''}${key.key}`).join(' ');

async function read(view: BrowserWindow, expression: string): Promise<unknown> {
  return view.webContents.executeJavaScript(`(() => (${expression}))()`).catch(() => undefined);
}

async function waitFor(view: BrowserWindow, expression: string, until: number): Promise<boolean> {
  while (Date.now() < until) {
    if ((await read(view, `Boolean(${expression})`)) === true) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
}

async function press(view: BrowserWindow, keys: readonly { key: string; meta?: boolean }[]): Promise<void> {
  for (const key of keys) {
    const modifiers: ('meta' | 'command')[] = key.meta === true ? ['meta'] : [];
    view.webContents.sendInputEvent({ type: 'keyDown', keyCode: key.key, modifiers });
    view.webContents.sendInputEvent({ type: 'keyUp', keyCode: key.key, modifiers });
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/**
 * What the window is opened onto: a reference set pinned over the folder.
 *
 * A pin is a person's act, so the run says plainly that it is seeding one rather than
 * pretending a set appeared. The hash per episode is a digest of the episode's declared
 * shape — index, length and task — because the demo's question is what the loop does with a
 * set, not whether the bytes hash to a particular value; that question belongs to the rig
 * record and is answered by a different path.
 */
export async function seedPin(folder: string): Promise<string | null> {
  /**
   * The run opens onto a folder with no exclusions in it. The ledger is the record and this
   * is a demo's folder, so the reset is stated in the run sheet rather than left to whoever
   * ran the demo last: a second run that found an episode already excluded would preview a
   * refusal and prove nothing.
   */
  const ledger = path.join(folder, '.kepler', 'exclusions.jsonl');
  const cleared = await rm(ledger, { force: true }).then(
    () => true,
    () => false,
  );
  if (cleared) console.log('kepler-edit: cleared the exclusion ledger the previous run left');

  const existing = await newestPin(folder);
  if (existing !== null) return existing.root;
  const index = await readDatasetIndex(folder).catch(() => null);
  if (index === null) return null;
  const entries = await Promise.all(
    index.episodes.map(async (episode) => ({
      episode: episode.index,
      hash: await hashBytes(new TextEncoder().encode(`${episode.index}:${episode.length}:${episode.tasks.join('|')}`)),
    })),
  );
  const pinned = await pinReferenceSet({
    datasetRoot: folder,
    /** The demo folder declares neither, and a pin that leaves them blank names no dataset. */
    datasetRepo: 'demo/kepler-lab',
    datasetRevision: `codebase-${index.info.codebaseVersion}`,
    entries,
  });
  console.log(`kepler-edit: seeded a reference set of ${entries.length} episodes · ${pinned.set.root}`);
  return pinned.set.root;
}

export async function runEdit(view: BrowserWindow): Promise<EditRun> {
  const folder = process.env['KEPLER_PICK_FOLDER'] ?? '';
  const pin = path.join(folder, '.kepler', 'reference');
  const pinFiles = await readdirSafe(pin);
  const pinBefore = new Map<string, string>();
  for (const file of pinFiles) pinBefore.set(file, await readFile(path.join(pin, file), 'utf8').catch(() => ''));

  const answered = await view.webContents
    .executeJavaScript('window.kepler.openFolder().then((p) => "picked " + p).catch((e) => "refused " + e.message)')
    .catch((error: unknown) => `picker threw ${String(error)}`);
  console.log(`kepler-edit: probe picker ${String(answered)}`);

  const marks: EditMark[] = [];
  let preview: string | null = null;
  let receipt: string | null = null;
  let confirmedMs: number | null = null;
  let escapedClean = false;

  for (const step of STEPS) {
    const started = Date.now();
    await press(view, step.keys);
    const ready = await waitFor(view, step.ready, started + (step.budgetMs ?? 10_000));
    const elapsed = ready ? Date.now() - started : null;
    const assertion =
      step.assert === undefined || !ready
        ? null
        : {
            what: step.assert.what,
            passed: (await read(view, step.assert.expression)) === true,
            actual: String((await read(view, step.assert.subject)) ?? '').slice(0, 200),
          };

    if (step.press === 'open the actions') {
      const list = await read(
        view,
        `[...document.querySelectorAll('.actions-entry')].map((node) => (node.getAttribute('data-action') ?? '') + (node.getAttribute('aria-selected') === 'true' ? '*' : '')).join(' ')`,
      );
      const answered = await read(
        view,
        `window.kepler.preview('exclude-episode', { root: ${JSON.stringify(process.env['KEPLER_PICK_FOLDER'] ?? '')}, params: { episode: ${JSON.stringify(Number(process.env['KEPLER_EDIT_EPISODE'] ?? '0'))} } })
           .then((shown) => JSON.stringify({ runnable: shown.runnable, refusal: shown.refusal?.code ?? null, summary: shown.result?.summary ?? null }))
           .catch((error) => 'refused ' + error.message)`,
      );
      console.log(`kepler-edit: list ${String(list)} · probe ${String(answered)}`);
    }
    if (step.press === 'open the confirm step') preview = String((await read(view, PREVIEW)) ?? '');
    if (step.press === 'close it and open it again: it is not a one shot' && !ready) {
      const seen = await read(
        view,
        `JSON.stringify({ phase: document.querySelector('[data-actions-phase]')?.getAttribute('data-actions-phase') ?? 'none', receipt: document.querySelector('.actions-receipt')?.textContent ?? null, entries: document.querySelectorAll('.actions-entry').length })`,
      );
      console.log(`kepler-edit: after the confirm the page holds ${String(seen)}`);
      /** A second press, because a keystroke that lands while React is committing is lost. */
      await press(view, [{ key: 'k', meta: true }]);
    }
    /** The number a person waits for: the confirm keystroke to the receipt carrying the new n. */
    if (step.press === 'confirm the exclusion' && ready) {
      confirmedMs = elapsed;
      receipt = String((await read(view, RECEIPT)) ?? '');
    }
    if (step.press === 'back out without acting') {
      escapedClean = (await read(view, `!document.querySelector('.actions-receipt')`)) === true;
    }

    const reason = ready
      ? undefined
      : String((await read(view, `document.documentElement.dataset['beatError'] ?? document.body.innerText.slice(0, 160)`)) ?? 'unreadable');
    marks.push({
      press: step.press,
      keys: LABEL(step.keys),
      ms: elapsed,
      ready,
      assertion,
      ...(reason === undefined ? {} : { reason }),
    });
    console.log(
      `kepler-edit: ${step.press.padEnd(38)} ${LABEL(step.keys).padEnd(12)} ${
        ready ? `${String(elapsed).padStart(5)} ms` : '  GAP'
      }${assertion === null ? '' : `  ${assertion.passed ? 'assert ok' : `ASSERT FAILED: ${assertion.what}`}`}`,
    );
  }

  /** The pin is a record: an exclusion is a row beside it, never a rewrite of it. */
  const pinAfter = await readdirSafe(pin);
  const unchanged = pinAfter.length === pinBefore.size;
  const pinUnchanged =
    unchanged &&
    (await Promise.all(
      [...pinBefore].map(async ([file, text]) => (await readFile(path.join(pin, file), 'utf8').catch(() => '')) === text),
    )).every((same) => same);

  const ledger = await readFile(path.join(folder, '.kepler', 'exclusions.jsonl'), 'utf8').catch(() => '');
  const rows = ledger.split('\n').filter((line) => line.trim() !== '').length;

  console.log(`kepler-edit: preview ${preview === null ? 'never shown' : JSON.stringify(preview.slice(0, 120))}`);
  console.log(`kepler-edit: receipt ${receipt === null ? 'never shown' : JSON.stringify(receipt.slice(0, 160))}`);
  console.log(`kepler-edit: confirm to screen ${confirmedMs === null ? 'GAP' : `${confirmedMs} ms`}`);
  console.log(`kepler-edit: pin byte identical ${pinUnchanged ? 'yes' : 'NO'} · exclusion rows ${rows} · escape wrote nothing ${escapedClean ? 'yes' : 'NO'}`);

  const result: EditRun = { marks, preview, receipt, confirmedMs, pinUnchanged, rows, escapedClean };
  const out = process.env['KEPLER_EDIT_OUT'];
  if (out !== undefined) await writeFile(out, `${JSON.stringify(result, null, 2)}\n`).catch(() => undefined);
  return result;
}

async function readdirSafe(directory: string): Promise<string[]> {
  const { readdir } = await import('node:fs/promises');
  return readdir(directory).catch(() => [] as string[]);
}
