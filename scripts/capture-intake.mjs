#!/usr/bin/env node
/**
 * Renders the intake ladder: a real rosbag2 folder read into takes, its holes on the card, and the
 * sentence a person gets when the container is one this build refuses.
 *
 * Nothing on these frames is a fixture. The harness writes a rosbag2 directory the way rosbag2
 * writes one — a `metadata.yaml`, a sqlite3 container with the two tables its storage plugin
 * creates, and CDR-encoded JointState payloads — then opens the drawer with a keystroke, types the
 * folder into the field, and presses the button. The card that appears is the product's answer to a
 * real container: the states decoded from those bytes, the action and task it names as holes, and
 * the six checks reading the table the conversion actually wrote.
 *
 *   ~/.capy/work/kepler-mutex.sh intake-render npx electron scripts/capture-intake.mjs [outputDir]
 */
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import os from 'node:os';
import path from 'node:path';

const USER_DATA = path.join(os.tmpdir(), `kepler-intake-render-${process.pid}`);
mkdirSync(USER_DATA, { recursive: true });
app.setPath('userData', USER_DATA);
process.env['KEPLER_PROFILE'] = USER_DATA;
app.disableHardwareAcceleration();

const SIZES = [
  { width: 1280, height: 800, name: '1280x800' },
  { width: 2560, height: 1440, name: '2560x1440' },
];
const SETTLE_MS = 700;

const outputDir = path.resolve(process.argv[2] ?? 'renders/KEPL-82/intake');
const indexFile = path.resolve(import.meta.dirname, '../out/renderer/index.html');
const WORK = path.join(os.tmpdir(), `kepler-intake-corpus-${process.pid}`);
const BAG = path.join(WORK, 'session-2026-11-20');
const MCAP = path.join(WORK, 'session-mcap');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A CDR body writer with the alignment rules ros2 applies to the messages it writes. */
class Cdr {
  buffer = Buffer.alloc(64 * 1024);
  offset = 4;

  constructor() {
    this.buffer[0] = 0x00;
    this.buffer[1] = 0x01;
  }

  align(width) {
    const remainder = this.offset % width;
    if (remainder !== 0) this.offset += width - remainder;
  }

  i32(value) {
    this.align(4);
    this.buffer.writeInt32LE(value, this.offset);
    this.offset += 4;
    return this;
  }

  u32(value) {
    this.align(4);
    this.buffer.writeUInt32LE(value, this.offset);
    this.offset += 4;
    return this;
  }

  text(value) {
    const bytes = Buffer.from(`${value}\0`, 'utf8');
    this.u32(bytes.length);
    bytes.copy(this.buffer, this.offset);
    this.offset += bytes.length;
    return this;
  }

  doubles(values) {
    this.u32(values.length);
    this.align(8);
    for (const value of values) {
      this.buffer.writeDoubleLE(value, this.offset);
      this.offset += 8;
    }
    return this;
  }

  bytes() {
    return Buffer.from(this.buffer.subarray(0, this.offset));
  }
}

const JOINTS = ['shoulder', 'elbow', 'wrist', 'gripper'];

function jointState(seconds, positions) {
  const writer = new Cdr().i32(Math.floor(seconds)).u32(Math.round((seconds % 1) * 1e9)).text('base');
  writer.u32(JOINTS.length);
  for (const name of JOINTS) writer.text(name);
  return writer.doubles(positions).bytes();
}

/** The container and the YAML rosbag2 writes beside it, with one unreadable camera topic. */
function writeBag(root) {
  mkdirSync(root, { recursive: true });
  const db = new Database(path.join(root, 'bag_0.db3'));
  db.exec('CREATE TABLE topics (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, serialization_format TEXT NOT NULL, offered_qos_profiles TEXT NOT NULL)');
  db.exec('CREATE TABLE messages (id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL, timestamp INTEGER NOT NULL, data BLOB NOT NULL)');
  const topic = db.prepare('INSERT INTO topics (id, name, type, serialization_format, offered_qos_profiles) VALUES (?, ?, ?, ?, ?)');
  const message = db.prepare('INSERT INTO messages (topic_id, timestamp, data) VALUES (?, ?, ?)');
  topic.run(1, '/joint_states', 'sensor_msgs/msg/JointState', 'cdr', '');
  const frames = 120;
  for (let index = 0; index < frames; index += 1) {
    const stamp = index / 15;
    const positions = [Math.sin(index / 18) * 0.6, Math.cos(index / 22) * 0.4, index / 400, index / 240];
    message.run(1, Math.round(stamp * 1e9), jointState(stamp, positions));
  }
  topic.run(2, '/gripper/commands', 'sensor_msgs/msg/JointState', 'cdr', '');
  for (let index = 0; index < frames; index += 1) {
    const stamp = index / 15 + 0.002;
    message.run(2, Math.round(stamp * 1e9), jointState(stamp, [0, 0, index / 400, index / 240]));
  }
  topic.run(3, '/camera/wrist/image_raw', 'sensor_msgs/msg/Image', 'cdr', '');
  for (let index = 0; index < 6; index += 1) {
    message.run(3, Math.round((index / 15) * 1e9), Buffer.from([0, 0, 0, 0]));
  }
  db.close();
  writeFileSync(
    path.join(root, 'metadata.yaml'),
    `rosbag2_bagfile_information:
  version: 5
  storage_identifier: sqlite3
  relative_file_paths:
    - bag_0.db3
  message_count: ${frames + frames + 6}
  topics_with_message_count:
    - topic_metadata:
        name: /joint_states
        type: sensor_msgs/msg/JointState
        serialization_format: cdr
        offered_qos_profiles: ""
      message_count: ${frames}
    - topic_metadata:
        name: /gripper/commands
        type: sensor_msgs/msg/JointState
        serialization_format: cdr
        offered_qos_profiles: ""
      message_count: ${frames}
    - topic_metadata:
        name: /camera/wrist/image_raw
        type: sensor_msgs/msg/Image
        serialization_format: cdr
        offered_qos_profiles: ""
      message_count: 6
  compression_format: ""
  compression_mode: ""
`,
    'utf8',
  );
}

/** A container this build refuses, so the refusal sentence is rendered too. */
function writeRefusal(root) {
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, 'bag_0.mcap'), Buffer.from([0x89, 0x4d, 0x43, 0x41, 0x50, 0x32, 0x30]));
  writeFileSync(
    path.join(root, 'metadata.yaml'),
    'rosbag2_bagfile_information:\n  version: 5\n  storage_identifier: mcap\n  relative_file_names: []\n  relative_file_paths:\n    - bag_0.mcap\n  message_count: 0\n  topics_with_message_count: []\n',
    'utf8',
  );
}

function probe(webContents) {
  return webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? null;
    return {
      state: document.querySelector('[data-intake]')?.getAttribute('data-intake') ?? null,
      summary: text('[data-intake-summary]'),
      format: document.querySelector('[data-intake-detect-line]')?.getAttribute('data-format') ?? null,
      detectedBy: text('[data-intake-detect-line]'),
      counts: text('[data-intake-counts]'),
      episodes: [...document.querySelectorAll('[data-intake-episode]')].map((row) => row.textContent),
      fields: [...document.querySelectorAll('[data-intake-field]')].map((row) => row.textContent),
      holes: [...document.querySelectorAll('[data-intake-hole]')].map((row) => ({
        name: row.getAttribute('data-intake-hole'),
        sentence: row.textContent,
      })),
      ignored: [...document.querySelectorAll('[data-intake-ignored-entry]')].map((row) => row.textContent),
      checks: text('[data-intake-checks-line]'),
      flags: [...document.querySelectorAll('[data-intake-flag]')].map((row) => row.textContent),
      refusal: text('[data-intake-refusal]'),
      destination: text('[data-intake-destination]'),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
}

/**
 * The key toggles the drawer, so pressing it twice closes the thing the frame is about.
 *
 * The first attempt at this harness pressed it before each read and the second press shut the
 * drawer, which left the next `readFolder` typing into a field that was no longer on screen and
 * failing with "script failed to execute". Opening is now conditional on the drawer being absent,
 * and closing is its own call, so a capture cannot invert itself.
 */
async function openDrawer(webContents) {
  const open = await webContents.executeJavaScript(
    `(document.querySelector('[data-intake]') !== null)`,
  );
  if (open === true) return;
  await webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'I', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
  );
  await sleep(SETTLE_MS);
}

/** The drawer's own close, so the refusal is read on a drawer that mounted fresh. */
async function closeDrawer(webContents) {
  await webContents.executeJavaScript(
    `(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'I', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`,
  );
  await sleep(SETTLE_MS);
}

/** Types the folder the way a person does: the field's own value setter, then an input event. */
async function readFolder(webContents, folder) {
  await webContents.executeJavaScript(`(() => {
    const field = document.querySelector('[data-intake-folder]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(field, ${JSON.stringify(folder)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return field.value;
  })()`);
  await sleep(200);
  await webContents.executeJavaScript(`(document.querySelector('[data-intake-convert]').click(), true)`);
}

process.env['KEPLER_HIDDEN'] = '1';
await import(path.resolve(import.meta.dirname, '../out/main/index.js'));

app.whenReady().then(async () => {
  try {
    if (!existsSync(indexFile)) throw new Error(`nothing built at ${indexFile}`);
    for (const created of BrowserWindow.getAllWindows()) created.destroy();
    writeBag(BAG);
    writeRefusal(MCAP);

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
    await window.loadFile(indexFile, { hash: 'launch=ready&adopt=none' });
    await webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    // A cold mount: the keymap installs from the app's own effect, well after the load event.
    await sleep(2500);

    mkdirSync(outputDir, { recursive: true });
    for (const name of readdirSync(outputDir)) {
      if (name.startsWith('intake-') && name.endsWith('.png')) rmSync(path.join(outputDir, name));
    }

    const written = [];

    await openDrawer(webContents);
    await readFolder(webContents, BAG);
    // The card is the signal: the drawer says nothing until the main process answers with the
    // conversion, so the wait ends on the destination line rather than on a guess about duration.
    let converted = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const state = await webContents.executeJavaScript(
        `(document.querySelector('[data-intake-destination]')?.textContent ?? null)`,
      );
      if (typeof state === 'string' && state.startsWith('written to')) {
        converted = true;
        break;
      }
      await sleep(250);
    }

    for (const size of SIZES) {
      window.setContentSize(size.width, size.height);
      await sleep(SETTLE_MS);
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, `intake-rosbag2-${size.name}.png`);
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'rosbag2', probe: await probe(webContents) });
    }

    // The refusal: a drawer mounted fresh, reading a container this build will not fake.
    await closeDrawer(webContents);
    await openDrawer(webContents);
    await readFolder(webContents, MCAP);
    let refused = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const state = await webContents.executeJavaScript(
        `(document.querySelector('[data-intake-refusal]')?.textContent ?? null)`,
      );
      if (typeof state === 'string' && state.length > 0) {
        refused = true;
        break;
      }
      await sleep(250);
    }
    window.setContentSize(SIZES[0].width, SIZES[0].height);
    await sleep(SETTLE_MS);
    {
      const image = await webContents.capturePage();
      const png = image.toPNG();
      const file = path.join(outputDir, 'intake-mcap-refusal-1280x800.png');
      writeFileSync(file, png);
      const { width, height } = image.getSize();
      written.push({ file, width, height, bytes: png.length, state: 'mcap', probe: await probe(webContents) });
    }

    console.log(`KEPLER_INTAKE=${JSON.stringify({ converted, refused, written }, null, 2)}`);
    rmSync(USER_DATA, { recursive: true, force: true });
    rmSync(WORK, { recursive: true, force: true });
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, 'check-renders.mjs'), outputDir], {
      stdio: 'inherit',
    });
    app.exit(0);
  } catch (error) {
    console.error('capture-intake: failed', error);
    rmSync(USER_DATA, { recursive: true, force: true });
    rmSync(WORK, { recursive: true, force: true });
    app.exit(1);
  }
});
