// @vitest-environment node
/**
 * A PNG in `docs/captures/` is evidence only when a probe of the same moment sits beside it.
 *
 * This build learned that the hard way: a hidden window on this Mac does not repaint, so a capture
 * could hand back an hour-old frame — or a black one — while reporting success. What makes a
 * picture checkable is the page's own reading of the frame: the station, its state attribute, the
 * heading, and how many rows were on it. A file with no probe is decoration, and a probe that
 * disagrees with the image it names is worse than no picture at all.
 *
 * The test also reads the PNG's own header rather than trusting the probe's word for the size,
 * because the two are written by the same script and a bug there would agree with itself.
 */
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const CAPTURES = path.join(ROOT, 'docs', 'captures');

/** Width and height out of a PNG's IHDR chunk, which is always the first chunk after the signature. */
export function pngSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** The probe's `key: value` lines, as an object. */
function parseProbe(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const at = line.indexOf(':');
    if (at <= 0) continue;
    fields[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return fields;
}

const REQUIRED = ['station', 'surface-state', 'heading', 'rows', 'pixels', 'sha256'] as const;

async function captures(): Promise<string[]> {
  try {
    const entries = await readdir(CAPTURES, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && entry.name.endsWith('.png')).map((entry) => entry.name);
  } catch {
    return [];
  }
}

describe('every committed capture carries a probe of the same frame', () => {
  it('pairs each PNG with a probe that names the station, the state, the heading and the rows', async () => {
    const files = await captures();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const stem = file.slice(0, -'.png'.length);
      const probeText = await readFile(path.join(CAPTURES, `${stem}.probe.txt`), 'utf8').catch(() => null);
      expect(probeText, `${file} has no ${stem}.probe.txt beside it`).not.toBeNull();
      const probe = parseProbe(String(probeText));
      for (const field of REQUIRED) {
        expect(Object.hasOwn(probe, field), `${stem}.probe.txt has no ${field}`).toBe(true);
      }
      // A station or a heading that reads empty is a frame of nothing, whatever the pixels show.
      expect(probe['station'], `${stem} names no station`).toBeTruthy();
      expect(Number(probe['text length']), `${stem} photographed an empty page`).toBeGreaterThan(200);
      /**
       * A frame of a refusal is a surface too, and the file it names is how the probe shows it drew
       * one: a scene with no rows is only evidence when it says what it refused and why.
       */
      const refused = probe['error file'] !== undefined && probe['error file'] !== 'null' && probe['error file'] !== '';
      if (refused) {
        expect(probe['error file'], `${stem} names an empty error file`).toBeTruthy();
        expect(String(probe['error sentence']).length, `${stem} refused without a sentence`).toBeGreaterThan(20);
      } else {
        expect(Number(probe['rows']), `${stem} read no rows`).toBeGreaterThan(0);
      }
    }
  });

  it('has the size the probe claims, read from the PNG itself', async () => {
    for (const file of await captures()) {
      const stem = file.slice(0, -'.png'.length);
      const buffer = await readFile(path.join(CAPTURES, file));
      const size = pngSize(buffer);
      expect(size, `${file} is not a PNG`).not.toBeNull();
      const probe = parseProbe(await readFile(path.join(CAPTURES, `${stem}.probe.txt`), 'utf8'));
      expect(`${size?.width}x${size?.height}`, `${stem} is ${size?.width}x${size?.height} but its probe says ${probe['pixels']}`).toBe(
        probe['pixels'],
      );
      // The probe carries the digest of the frame it describes, so a picture swapped afterwards is caught.
      const digest = createHash('sha256').update(buffer).digest('hex');
      expect(probe['sha256'], `${stem}'s probe names a different file`).toBe(digest);
    }
  });

  it('photographs the Record surface after its comparison has settled, not mid-load', async () => {
    /**
     * The first Connect writes one record; the comparison only appears once a second record is
     * written. A frame taken between those two states is a different page from its light-theme
     * neighbour, which is how the dark frame once shipped without the path table and with the
     * heading of the station underneath it.
     */
    const stems = ['1280x800-dark', '1280x800-light', '1440x900-dark', '1440x900-light'].map(
      (one) => `stranger-badge-record-${one}`,
    );
    const lengths: number[] = [];
    for (const stem of stems) {
      const probe = parseProbe(await readFile(path.join(CAPTURES, `${stem}.probe.txt`), 'utf8'));
      expect(probe['station'], `${stem} is not on Record`).toBe('record');
      expect(probe['heading'], `${stem} read the hidden station's heading`).toBe('Record');
      expect(probe['station title'], `${stem} read the hidden station's title`).toBe('Record');
      expect(Number(probe['text length']), `${stem} was taken before the path table arrived`).toBeGreaterThan(8000);
      lengths.push(Number(probe['text length']));
    }
    expect(Math.max(...lengths) - Math.min(...lengths), `Record frames disagree on content: ${lengths.join(', ')}`).toBeLessThan(100);
  });
});
