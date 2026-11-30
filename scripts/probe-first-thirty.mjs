#!/usr/bin/env node
/**
 * The first thirty seconds, read out of the live DOM at both sizes.
 *
 * A picture from a hidden window on this Mac is not evidence — the window does not repaint and
 * `capturePage` hands back whatever frame the compositor had — so every claim this script makes is a
 * value it read from the page: computed styles, bounding boxes, the text as rendered. The PNGs are
 * written beside the JSON and hashed against each other, and the probe says out loud when two of them
 * are byte-identical, because that is the failure this build has hit five times.
 *
 * What it proves, in the order the brief asks for it:
 *
 *   1. the sentence field is the thing to do — its own geometry and type, and the example in it;
 *   2. the agent pane beside it leads with what it can do and what it needs, with its settings shut;
 *   3. the rail draws seven stations, two live and five dim, at a contrast that can be told apart;
 *   4. `pick up the wide cup`, pressed from the suggestion chip, answers with the refusal in the
 *      first hundred milliseconds having spent nothing — timed in the page, not by this process;
 *   5. the rate and its interval are the largest things on the screen once a run has produced a
 *      number, and an absent number is a dash rather than a zero.
 *
 *   ~/.capy/work/kepler-mutex.sh kepl118-probe ./node_modules/.bin/electron scripts/probe-first-thirty.mjs
 */
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

await import(path.join(import.meta.dirname, '../out/main/index.js'));

const USER_DATA = path.join(os.tmpdir(), `kepler-first-thirty-${process.pid}`);
app.setPath('userData', USER_DATA);
app.disableHardwareAcceleration();

const HOME = process.env.HOME ?? '';
const outputDir = path.resolve(process.argv[2] ?? path.join(HOME, '.capy/work/kepler-first-thirty'));
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Everything the probe reads, as one function that runs in the page.
 *
 * `style` returns an empty string rather than throwing when an element is missing, so a probe of a
 * surface that did not render reports the absence instead of dying halfway and implying the rest was
 * read.
 */
const READ = String.raw`(() => {
  const el = (selector) => document.querySelector(selector);
  const style = (selector, property, pseudo) => {
    const node = el(selector);
    return node === null ? null : getComputedStyle(node, pseudo ?? null).getPropertyValue(property);
  };
  const num = (value) => (value === null ? null : Number.parseFloat(value));
  const box = (selector) => {
    const node = el(selector);
    if (node === null) return null;
    const rect = node.getBoundingClientRect();
    return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
  };
  const text = (selector) => el(selector)?.textContent ?? null;

  const rows = [...document.querySelectorAll('[data-loop-step]')];
  const rowBoxes = rows.map((row) => Math.round(row.getBoundingClientRect().height));
  const chips = [...document.querySelectorAll('[data-loop-chip]')];
  const rail = [...document.querySelectorAll('.rail-station[data-station]')];

  return {
    page: {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
    },
    shell: {
      rail: box('.rail'),
      canvas: box('.column'),
      rightColumn: box('.column-right'),
      inspector: box('.inspector'),
    },
    loop: {
      state: el('[data-station-body="loop"]')?.getAttribute('data-surface-state') ?? null,
      stateWord: text('[data-loop-state-word]'),
      stateWordStyle: {
        size: num(style('[data-loop-state-word]', 'font-size')),
        color: style('[data-loop-state-word]', 'color'),
        transform: style('[data-loop-state-word]', 'text-transform'),
      },
      band: style('[data-station-body="loop"]', 'background-color', '::before'),
      bandWidth: style('[data-station-body="loop"]', 'width', '::before'),
      title: { text: text('#loop-title'), size: num(style('#loop-title', 'font-size')), weight: style('#loop-title', 'font-weight'), color: style('#loop-title', 'color') },
      statement: { text: text('.station-statement'), size: num(style('.station-statement', 'font-size')) },
      label: { text: text('.loop-label'), size: num(style('.loop-label', 'font-size')), transform: style('.loop-label', 'text-transform') },
      input: {
        text: el('[data-loop-sentence]')?.value ?? null,
        placeholder: el('[data-loop-sentence]')?.getAttribute('placeholder') ?? null,
        size: num(style('[data-loop-sentence]', 'font-size')),
        family: style('[data-loop-sentence]', 'font-family'),
        height: box('[data-loop-sentence]')?.height ?? null,
        width: box('[data-loop-sentence]')?.width ?? null,
        color: style('[data-loop-sentence]', 'color'),
      },
      run: { text: text('[data-loop-run]'), size: num(style('[data-loop-run]', 'font-size')), height: box('[data-loop-run]')?.height ?? null, border: style('[data-loop-run]', 'border-color'), disabled: el('[data-loop-run]')?.disabled ?? null },
      chips: chips.map((chip) => ({
        id: chip.getAttribute('data-loop-chip'),
        text: chip.textContent,
        size: num(getComputedStyle(chip).fontSize),
        height: Math.round(chip.getBoundingClientRect().height),
      })),
      answer: { text: text('[data-loop-answer]'), refusal: el('[data-loop-answer]')?.getAttribute('data-loop-refusal') ?? null, size: num(style('[data-loop-answer]', 'font-size')), color: style('[data-loop-answer]', 'color') },
      phase: el('[data-station-body="loop"]')?.getAttribute('data-loop-phase') ?? null,
      detail: text('[data-loop-detail]'),
      steps: {
        count: rows.length,
        states: rows.map((row) => row.getAttribute('data-state')),
        heights: rowBoxes,
        minHeight: rowBoxes.length === 0 ? null : Math.min(...rowBoxes),
        totalHeight: box('[data-loop-steps]')?.height ?? null,
        listScrolls: (() => { const list = el('[data-loop-steps]'); return list === null ? null : list.scrollHeight > list.clientHeight; })(),
        progress: text('[data-loop-progress]'),
      },
      absent: {
        present: el('[data-loop-result="none"]') !== null,
        mark: text('.loop-absent-mark'),
        markSize: num(style('.loop-absent-mark', 'font-size')),
        markWeight: style('.loop-absent-mark', 'font-weight'),
        markColor: style('.loop-absent-mark', 'color'),
        note: text('[data-loop-absent-note]'),
      },
      value: {
        present: el('[data-loop-result="present"]') !== null,
        rate: text('.loop-rate'),
        rateSize: num(style('.loop-rate', 'font-size')),
        rateWeight: style('.loop-rate', 'font-weight'),
        interval: text('[data-loop-interval]'),
        intervalSize: num(style('[data-loop-interval]', 'font-size')),
        intervalFamily: style('[data-loop-interval]', 'font-family'),
        what: text('[data-loop-what]'),
      },
      resultColumn: box('.loop-result-column'),
    },
    agent: {
      box: box('.agent'),
      state: el('.agent')?.getAttribute('data-surface-state') ?? null,
      stateWord: text('[data-agent-state-word]'),
      machineWord: text('.agent-state'),
      title: { text: text('.agent-title'), size: num(style('.agent-title', 'font-size')) },
      facts: [...document.querySelectorAll('[data-agent-facts] .agent-fact')].map((fact) => ({
        name: fact.querySelector('dt')?.textContent ?? null,
        sentence: fact.querySelector('dd')?.textContent ?? null,
        size: num(getComputedStyle(fact.querySelector('dd')).fontSize),
        height: Math.round(fact.getBoundingClientRect().height),
      })),
      sentence: { text: text('[data-agent-sentence]'), size: num(style('[data-agent-sentence]', 'font-size')) },
      setup: { present: el('[data-agent-setup]') !== null, open: el('[data-agent-setup]')?.open ?? null, summary: text('.agent-setup-summary') },
      fieldSize: num(style('[data-agent-setup] input', 'font-size')),
      height: box('.agent')?.height ?? null,
    },
    rail: {
      stations: rail.length,
      live: rail.filter((station) => station.getAttribute('data-live') === 'yes').length,
      dimmed: rail.filter((station) => station.getAttribute('data-live') === 'no').length,
      order: rail.map((station) => station.getAttribute('data-station')),
      liveColor: (() => { const node = rail.find((station) => station.getAttribute('data-live') === 'yes'); return node === null ? null : getComputedStyle(node).color; })(),
      dimColor: (() => { const node = rail.find((station) => station.getAttribute('data-live') === 'no'); return node === null ? null : getComputedStyle(node).color; })(),
      railBackground: style('.rail', 'background-color'),
    },
  };
})()`;

/** A contrast ratio, from two rgb() strings, so the dim glyph's visibility is a number. */
function luminance(colour) {
  const parts = /rgba?\(([^)]+)\)/.exec(colour ?? '');
  if (parts === null) return null;
  const channels = parts[1].split(',').map((part) => Number.parseFloat(part.trim()) / 255).slice(0, 3);
  const linear = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a, b) {
  const [first, second] = [luminance(a), luminance(b)];
  if (first === null || second === null) return null;
  const [high, low] = first > second ? [first, second] : [second, first];
  return Number(((high + 0.05) / (low + 0.05)).toFixed(2));
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}

async function waitFor(webContents, expression, what, attempts = 240) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const ready = await webContents.executeJavaScript(expression).catch(() => false);
    if (ready) return;
    await sleep(250);
  }
  throw new Error(`the window never reached ${what}`);
}

/**
 * Press the form and time the answer inside the page.
 *
 * This process's clock would put an IPC round trip and this loop's own sleep inside the measurement,
 * and the whole point of the number is that it is the product's latency rather than the harness's.
 * So the page measures from the submit to the frame that carries the answer.
 */
function press(webContents) {
  return webContents.executeJavaScript(String.raw`(async () => {
    const form = document.querySelector('[data-loop-form]');
    if (form === null) return { ms: null, answer: null };
    const before = document.querySelector('[data-loop-answer]')?.textContent ?? null;
    const t0 = performance.now();
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    let answer = before;
    while (performance.now() - t0 < 20000) {
      await new Promise((resolve) => setTimeout(resolve, 4));
      const node = document.querySelector('[data-loop-answer]');
      if (node !== null && node.textContent !== before) { answer = node.textContent; break; }
    }
    return { ms: Number((performance.now() - t0).toFixed(1)), answer };
  })()`);
}

/** Type a sentence into the field the way a person's keys would, through React's own setter. */
function type(webContents, sentence) {
  return webContents.executeJavaScript(`(() => {
    const input = document.querySelector('[data-loop-sentence]');
    if (input === null) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(sentence)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    mkdirSync(outputDir, { recursive: true });

    process.env['KEPLER_HIDDEN'] = '1';
    await sleep(200);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();

    const window = new BrowserWindow({
      width: SIZES[0].width,
      height: SIZES[0].height,
      show: false,
      webPreferences: {
        preload: path.resolve(import.meta.dirname, '../out/preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
      },
    });
    const webContents = window.webContents;
    // A first launch with no project and no key, which is the screen this probe is about; the
    // adoption scan is a surface of its own and would otherwise cover it.
    await window.loadFile(indexFile, { hash: 'adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await waitFor(webContents, `document.querySelector('[data-station-body="loop"]') !== null`, 'the loop');
    await waitFor(webContents, `document.querySelector('[data-agent-sentence]') !== null`, 'the agent pane');
    await sleep(600);

    const shots = [];
    const readings = [];

    /** One frame at one size, with its own probe and its own hashed PNG. */
    const frame = async (size, label) => {
      window.setContentSize(size.width, size.height);
      await sleep(500);
      const probe = await webContents.executeJavaScript(READ);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `${label}-${size.name}.png`);
      writeFileSync(file, png);
      shots.push({ file: path.relative(outputDir, file), bytes: png.length, sha: sha256(png) });
      readings.push({ label, size: size.name, probe });
      return probe;
    };

    // 1. The empty first screen, at both sizes.
    for (const size of SIZES) await frame(size, 'idle');

    // 2. A suggestion chip fills the field, and nothing else happens.
    const chip = await webContents.executeJavaScript(`(async () => {
      const button = document.querySelector('[data-loop-chip="wide"]');
      if (button === null) return null;
      const text = button.textContent;
      button.click();
      // React flushes a discrete event after its handler returns; read the field on the next turn.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const input = document.querySelector('[data-loop-sentence]');
      return { chip: text, value: input.value, focused: document.activeElement === input, runDisabled: document.querySelector('[data-loop-run]').disabled };
    })()`);

    // 3. The refusal, pressed, timed in the page. Both sizes: the answer is a surface of its own.
    const refusal = await press(webContents);
    for (const size of SIZES) await frame(size, 'refused');

    // 4. The run that produces a number, so the rate's own size can be read rather than described.
    await type(webContents, 'pick up the red cup and put it in the drawer');
    const began = Date.now();
    const started = await webContents.executeJavaScript(`(() => {
      const form = document.querySelector('[data-loop-form]');
      if (form === null) return false;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`);
    // The third state, while it is true: a run in flight, read at both sizes before it ends.
    let ran = started;
    if (started) {
      await sleep(2500);
      for (const size of SIZES) await frame(size, 'working');
    }
    if (started) {
      try {
        // A finished run is a number; a run that could not finish says so in its own words, and the
        // probe records the sentence rather than waiting out the clock for a number that is not coming.
        await waitFor(
          webContents,
          `document.querySelector('[data-loop-result="present"]') !== null || document.querySelector('[data-loop-detail]') !== null`,
          'a rate or a refusal',
          1200,
        );
        ran = true;
      } catch (error) {
        ran = String(error.message ?? error);
      }
    }
    const wallClockMs = Date.now() - began;
    for (const size of SIZES) await frame(size, 'number');

    // 5. The same three numbers, in a light theme, read the way this build would read them: the
    //    app is single-theme, so the probe records the one theme that exists and says so.
    const theme = await webContents.executeJavaScript(`(() => ({
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      body: getComputedStyle(document.body).backgroundColor,
      ink: getComputedStyle(document.body).color,
      prefersLight: matchMedia('(prefers-color-scheme: light)').matches,
    }))()`);

    const duplicates = [];
    for (let index = 0; index < shots.length; index += 1) {
      for (let other = index + 1; other < shots.length; other += 1) {
        if (shots[index].sha === shots[other].sha) duplicates.push([shots[index].file, shots[other].file]);
      }
    }

    const readingsWithContrast = readings.map((entry) => ({
      ...entry,
      contrast: {
        dimGlyphOnRail: contrast(entry.probe.rail.dimColor, entry.probe.rail.railBackground),
        liveGlyphOnRail: contrast(entry.probe.rail.liveColor, entry.probe.rail.railBackground),
        stateWordOnCanvas: contrast(entry.probe.loop.stateWordStyle.color, 'rgb(7, 8, 10)'),
      },
    }));

    const report = {
      head: 'read from the live DOM; the PNGs beside it are not evidence',
      at: new Date().toISOString(),
      sizes: SIZES.map((size) => size.name),
      theme,
      chip,
      refusal,
      run: { attempted: started, reachedANumber: ran === true, wallClockMs },
      duplicates,
      duplicatesNote:
        duplicates.length === 0
          ? 'no two frames were byte-identical, which is the least a capture can say'
          : 'BYTE-IDENTICAL FRAMES: the hidden window did not repaint, so those PNGs are not evidence of anything',
      readings: readingsWithContrast,
      shots,
    };

    writeFileSync(path.join(outputDir, 'first-thirty-probe.json'), `${JSON.stringify(report, null, 2)}\n`);

    const summary = readingsWithContrast.map((entry) => ({
      label: entry.label,
      size: entry.size,
      state: entry.probe.loop.state,
      rows: entry.probe.loop.steps.count,
      minRowHeight: entry.probe.loop.steps.minHeight,
      overflowX: entry.probe.page.overflowX,
      rate: entry.probe.loop.value.rate,
      rateSize: entry.probe.loop.value.rateSize,
      intervalSize: entry.probe.loop.value.intervalSize,
      agentHeight: entry.probe.agent.height,
      stations: `${String(entry.probe.rail.live)} live of ${String(entry.probe.rail.stations)}`,
      dimContrast: entry.contrast.dimGlyphOnRail,
    }));
    console.log(JSON.stringify({ refusal, chip, run: report.run, duplicates, summary }, null, 2));

    await rmSync(USER_DATA, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('probe: failed', error);
    app.exit(1);
  }
});
