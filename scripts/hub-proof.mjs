#!/usr/bin/env node
/**
 * The Hub client against the real Hub, from this laptop, with no token.
 *
 * This is a proof rather than a test. A gate that asserts a live repository still exists fails on a
 * network outage and passes on a lie; so the numbers here are printed, written to a JSON file beside
 * the report, and quoted in the report rather than asserted in CI. Nothing in this file is imported by
 * the suite.
 *
 * Three claims, in the order the brief asks for them:
 *
 * 1. A search returns real Hugging Face results with a licence on each, anonymously.
 * 2. An inspection reads a real dataset's metadata and no data, proven by the byte count against the
 *    dataset's own stored size.
 * 3. A fetch of one part survives a killed connection and resumes from where it stopped, and the
 *    folder it left behind refuses to be opened as a dataset.
 */
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fetchHub, inspectHub, openHubDataset, searchHub } from '../src/main/hub/index.ts';
import { fetchLine, inspectLine, searchLine, sizeText, HUB_RECORD } from '../src/shared/hub.ts';
import { nodeRangeRead } from '../src/main/hub/download.ts';

const evidence = { at: new Date().toISOString(), token: 'none', steps: {} };
const say = (line) => console.log(line);

/** A transport that dies once, after this many bytes, which is what a dropped connection does. */
function dyingRead(afterBytes, state) {
  return async (url, from, signal) => {
    const stream = await nodeRangeRead(url, from, signal);
    return {
      status: stream.status,
      headers: stream.headers,
      chunks: (async function* iterate() {
        for await (const chunk of stream.chunks) {
          if (state.dead) {
            say(`  connection dropped after ${sizeText(state.sent)} on ${path.basename(url)}`);
            throw new Error('the connection was reset mid-transfer');
          }
          state.sent += chunk.byteLength;
          if (state.sent > afterBytes) state.dead = true;
          yield chunk;
        }
      })(),
    };
  };
}

// 1. Search -------------------------------------------------------------------------------------
say('\n== 1. search, anonymously ==');
const search = await searchHub({ query: 'lerobot so101', limit: 20 });
say(searchLine(search));
for (const card of search.results.slice(0, 5)) say(`  ${card.id} \u00b7 ${card.licence ?? 'NO LICENCE'}`);
evidence.steps.search = {
  query: 'lerobot so101',
  results: search.results.length,
  licensed: search.licensed,
  bytesRead: search.bytesRead,
  sentence: searchLine(search),
  first: search.results.slice(0, 5).map((card) => ({ id: card.id, licence: card.licence, downloads: card.downloads })),
};

// 2. Inspect ------------------------------------------------------------------------------------
say('\n== 2. inspect, metadata only ==');
for (const id of ['lerobot/svla_so101_pickplace', 'lerobot/droid_1.0.1']) {
  const info = await inspectHub({ id });
  say(`  ${id}`);
  say(`    ${inspectLine(info)}`);
  say(`    read ${info.bytesRead} bytes; the repository stores ${sizeText(info.storageBytes ?? 0)}`);
  evidence.steps[id] = {
    episodes: info.totalEpisodes,
    frames: info.totalFrames,
    fps: info.fps,
    robotType: info.robotType,
    licence: info.licence,
    bytesRead: info.bytesRead,
    storageBytes: info.storageBytes,
    parts: info.parts,
    notes: info.notes,
  };
}

// 3. Fetch, killed, resumed ---------------------------------------------------------------------
say('\n== 3. a fetch of one part, killed and resumed ==');
const folder = await mkdtemp(path.join(tmpdir(), 'kepler-hub-proof-'));
const parts = ['data'];
const request = { id: 'lerobot/pusht', folder, part: parts };

/** The whole file first, so the resumed attempt has something real to be short of. */
const expected = await inspectHub({ id: 'lerobot/pusht' });
const dataBytes = expected.parts.data.bytes;
say(`  lerobot/pusht data part is ${sizeText(dataBytes)}`);

const state = { sent: 0, dead: false };
const killed = await fetchHub(request, { read: dyingRead(Math.floor(dataBytes / 3), state) });
say(`  after the drop: ${fetchLine(killed.report)}`);

const opened = await openHubDataset(folder);
say(`  opening the folder mid-fetch: ${opened.ok ? 'OPENED (wrong)' : opened.reason}`);

/** The metadata too, so the folder the proof ends with is one the application can actually open. */
const resumed = await fetchHub({ ...request, part: ['meta', 'data'] });
say(`  after resuming: ${fetchLine(resumed.report)}`);
const record = await stat(path.join(folder, HUB_RECORD));
const reopened = await openHubDataset(folder);
say(`  opening it again: ${reopened.ok ? `opened, ${reopened.index.episodes.length} episodes read` : reopened.reason}`);

evidence.steps.fetch = {
  id: 'lerobot/pusht',
  part: parts,
  dataBytes,
  killed: { state: killed.report.state, bytesFetched: killed.report.bytesFetched, refusals: killed.report.refusals },
  refusedWhilePartial: opened.ok ? null : opened.reason,
  resumed: {
    state: resumed.report.state,
    bytesFetched: resumed.report.bytesFetched,
    bytesResumed: resumed.report.bytesResumed,
    bytesPresent: resumed.report.bytesPresent,
    sentence: fetchLine(resumed.report),
  },
  recordBytes: record.size,
  opensAfterResume: reopened.ok,
  episodesRead: reopened.ok ? reopened.index.episodes.length : null,
};
await rm(folder, { recursive: true, force: true });

const file = path.join(process.env.HOME ?? '.', '.capy', 'work', 'kepler-hub-proof.json');
const { writeFile, mkdir } = await import('node:fs/promises');
await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
say(`\nwrote ${file}`);
