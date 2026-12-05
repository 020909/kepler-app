/** Beta security review (5 Dec 2026): links, navigation and the media scheme. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isOwnPage, isSafeExternalUrl } from '../src/main/external-links.ts';
import { answerMedia } from '../src/main/media/index.ts';
import { mediaUrl } from '../src/shared/media.ts';

describe('what may leave the window', () => {
  it('passes web pages and mail to the browser and nothing else', () => {
    expect(isSafeExternalUrl('https://huggingface.co/lerobot')).toBe(true);
    expect(isSafeExternalUrl('mailto:someone@example.com')).toBe(true);
    for (const url of ['file:///Applications/Calculator.app', 'smb://host/share', 'x-apple.systempreferences:', 'javascript:alert(1)', 'not a url']) {
      expect(isSafeExternalUrl(url), url).toBe(false);
    }
  });

  it("keeps the window on Kepler's own page", () => {
    const here = 'file:///Applications/Kepler.app/Contents/Resources/app/out/renderer/index.html#station=data';
    expect(isOwnPage('file:///Applications/Kepler.app/Contents/Resources/app/out/renderer/index.html#station=train', here)).toBe(true);
    expect(isOwnPage('https://example.com/', here)).toBe(false);
    expect(isOwnPage('file:///tmp/evil.html', here)).toBe(false);
    expect(isOwnPage('http://localhost:5173/x', 'http://localhost:5173/')).toBe(true);
  });
});

describe('the media scheme', () => {
  it('answers video and pictures, and refuses any other file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kepler-media-sec-'));
    try {
      await writeFile(path.join(dir, 'id_rsa'), 'secret');
      await writeFile(path.join(dir, 'notes.txt'), 'secret');
      await writeFile(path.join(dir, 'clip.mp4'), 'video');
      expect((await answerMedia({ url: mediaUrl(path.join(dir, 'id_rsa')), headers: {} })).status).toBe(403);
      expect((await answerMedia({ url: mediaUrl(path.join(dir, 'notes.txt')), headers: {} })).status).toBe(403);
      expect((await answerMedia({ url: mediaUrl(path.join(dir, 'clip.mp4')), headers: {} })).status).toBe(200);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
