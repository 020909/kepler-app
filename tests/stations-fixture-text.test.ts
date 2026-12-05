// @vitest-environment node
/**
 * Fixture text, and where a station is still allowed to show it.
 *
 * A station that renders a fixture is a station that shows a number nobody measured wearing the same
 * clothes as one that was. That is the failure this file exists to keep countable: rather than a grep
 * that says "no fixtures anywhere" — which would be a lie about four capture paths that genuinely
 * need one — it holds an explicit inventory, one line per station that still imports a fixture module,
 * with the reason it is there. A new import fails this test until somebody writes the reason down.
 *
 * The second half is the rule that makes an allowlisted row safe: the file has to have a guard, either
 * the capture hash (`location.hash`, `…FromHash(`) or the demo channel's beat, so the fixture can only
 * be reached by a harness that asked for it.
 */
import { readFileSync } from 'node:fs';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const STATIONS = path.resolve(process.cwd(), 'src/renderer/src/stations');

/** Each file that still reads a fixture module, and why it is allowed to. */
const ALLOWED: Readonly<Record<string, string>> = {
  'brief/BriefStation.tsx': 'the handoff card is drawn from the demo beat, which only the capture harness pushes',
  'code/CodeStation.tsx': 'the repair card is named on the capture hash (#proposal=…), never by default',
  'compare/CompareStation.tsx': 'two evaluations are named on the capture hash (#design=…)',
  'episode/EpisodeStation.tsx': 'the audit and corpus are named on the capture hash (#audit=demo)',
  'train/FitPanel.tsx': 'the queue is named on the capture hash (#queue=…)',
  'train/TrainStation.tsx': 'takes are named on the capture hash (#takes=…)',
  'train/WatchRun.tsx': 'a watched run is named on the capture hash (#watch=demo), for the loss and success chart',
};

const FIXTURE_IMPORT = /from\s+['"][^'"]*(?:-fixtures|fixtures\/[^'"]*|canned)['"]/;

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/.test(entry) ? [full] : [];
  });
}

/** A fixture module is the fixture; the rule is about the surfaces that read one. */
const isFixtureModule = (key: string): boolean => /(^|\/)(canned|.*-fixtures)\.ts$/.test(key);

const sources = files(STATIONS)
  .map((full) => ({
    key: path.relative(STATIONS, full).split(path.sep).join('/'),
    text: readFileSync(full, 'utf8'),
  }))
  .filter((source) => !isFixtureModule(source.key));

describe('fixture text in the stations', () => {
  it('is imported only where the inventory says so', () => {
    const importing = sources
      .filter((source) => FIXTURE_IMPORT.test(source.text))
      .map((source) => source.key)
      .sort();
    expect(importing).toEqual(Object.keys(ALLOWED).sort());
  });

  it('is never reachable without a guard', () => {
    for (const source of sources) {
      if (!FIXTURE_IMPORT.test(source.text)) continue;
      const guarded =
        source.text.includes('location.hash') || source.text.includes('FromHash(') || source.text.includes('beat ===');
      expect(guarded, `${source.key} reads a fixture with no capture guard`).toBe(true);
    }
  });

  it('has no inventory row left behind by a file that stopped reading one', () => {
    // A stale row is how an allowlist turns into a licence: the file no longer imports anything, so
    // nothing stops the next fixture from being added there without a line being written.
    const importing = new Set(sources.filter((source) => FIXTURE_IMPORT.test(source.text)).map((source) => source.key));
    for (const key of Object.keys(ALLOWED)) expect(importing.has(key), key).toBe(true);
  });
});
