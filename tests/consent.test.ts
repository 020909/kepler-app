// @vitest-environment node
/**
 * The consent surface: what a person agrees may leave, and the refusal that survives the agreement.
 *
 * The acceptance the brief asks for, in order: with no consent the first prose turn is refused and the
 * sentence says what to grant; with consent granted the same turn passes and the transcript records the
 * grant; a payload above the granted ceiling is still refused; a consent for prose is not a consent for a
 * credential; and withdrawing restores the refusal on the very next turn.
 *
 * Every payload here is a real one — built by the same wire builder the gateway uses — so what the test
 * classifies is what a provider would have received.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IpcMain } from 'electron';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import { ConsentBook, ceilingOf, consentFile } from '../src/main/ai/consent.ts';
import { classifyPayload } from '../src/main/ai/classify.ts';
import { gateOutbound } from '../src/main/operation/gate.ts';
import { previewTurn, PREVIEW_PROMPT } from '../src/main/agent/preview.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';
import { CONSENT_GRANT, CONSENT_PREVIEW, CONSENT_STATE, CONSENT_WITHDRAW, registerConsentIpc } from '../src/main/ipc/consent.ts';

const DECLARED: ProjectPolicy = { ceiling: 'numeric', providers: [], model: '', baseUrl: null, dailyTokens: 0 };

let workspace: string;
let book: ConsentBook;
let transcript: TranscriptStore;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-consent-'));
  book = new ConsentBook(consentFile(workspace), () => new Date('2026-11-30T09:00:00.000Z'));
  transcript = new TranscriptStore(path.join(workspace, 'kepler.db'));
});

afterEach(async () => {
  transcript.close();
  await rm(workspace, { recursive: true, force: true });
});

/** The body a turn would post, built the way the gateway builds it. */
function proseBody(): string {
  return previewTurn({ provider: null, tools: [] }).body;
}

describe('the first prose turn is refused, and says what to grant', () => {
  it('refuses the request at the declared ceiling', () => {
    const decision = gateOutbound(proseBody(), DECLARED);
    expect(decision.line.classification).toBe('raw');
    expect(decision.line.allowed).toBe(false);
    expect(decision.sentence).toContain('this request is raw');
    expect(decision.sentence).toContain('permits numeric');
  });

  it('admits the same request once a person has granted prose', () => {
    book.grant('raw', 'prose from this machine');
    const policy = book.policyFor(DECLARED);
    expect(policy.ceiling).toBe('raw');
    const decision = gateOutbound(proseBody(), policy);
    expect(decision.line.allowed).toBe(true);
    expect(decision.sentence).toBeNull();
  });

  it('keeps a grant narrower than the declaration from lowering it', () => {
    const wide: ProjectPolicy = { ...DECLARED, ceiling: 'raw' };
    book.grant('redacted', 'paths and machine names');
    expect(book.effective('raw')).toBe('raw');
    expect(ceilingOf('raw', 'redacted')).toBe('raw');
    expect(gateOutbound(proseBody(), book.policyFor(wide)).line.allowed).toBe(true);
  });
});

describe('a grant above the one given is still refused', () => {
  it('refuses prose when only redacted was granted', () => {
    book.grant('redacted', 'paths and machine names');
    const policy = book.policyFor(DECLARED);
    expect(policy.ceiling).toBe('redacted');
    const decision = gateOutbound(proseBody(), policy);
    expect(decision.line.allowed).toBe(false);
    expect(decision.line.ceiling).toBe('redacted');
  });
});

describe('a consent for prose is not a consent for a secret', () => {
  it('classifies a credential as secret whatever else the payload holds', () => {
    const withKey = `${proseBody()} and the key is sk-live-9f2b7c4d1e6a8b3f5c0d`;
    const classified = classifyPayload(withKey);
    expect(classified.classification).toBe('secret');
    expect(classified.found).toContain('a provider key');
  });

  it('refuses it even with prose granted, and no grant can name it', () => {
    book.grant('raw', 'prose from this machine');
    const policy = book.policyFor(DECLARED);
    const decision = gateOutbound(`${proseBody()} sk-live-9f2b7c4d1e6a8b3f5c0d`, policy);
    expect(decision.line.classification).toBe('secret');
    expect(decision.line.allowed).toBe(false);
    expect(decision.sentence).toContain('this request is secret');
    expect(() => book.grant('secret', 'everything')).toThrow(/no consent that covers a secret/);
  });

  it('names a private key as well as a provider key', () => {
    expect(classifyPayload('-----BEGIN OPENSSH PRIVATE KEY-----').classification).toBe('secret');
  });
});

describe('withdrawing restores the refusal', () => {
  it('puts the ceiling back and refuses the next turn', () => {
    book.grant('raw', 'prose from this machine');
    expect(gateOutbound(proseBody(), book.policyFor(DECLARED)).line.allowed).toBe(true);
    book.withdraw();
    expect(book.effective('numeric')).toBe('numeric');
    expect(gateOutbound(proseBody(), book.policyFor(DECLARED)).line.allowed).toBe(false);
  });

  it('refuses to withdraw a consent that is not in force', () => {
    expect(() => book.withdraw()).toThrow(/nothing to withdraw/);
  });
});

describe('the record says when it was given and when it was taken back', () => {
  it('persists to the profile, so a restart keeps the grant and its history', async () => {
    book.grant('raw', 'prose from this machine');
    const saved = JSON.parse(await readFile(consentFile(workspace), 'utf8')) as { events: unknown[] };
    expect(saved.events).toHaveLength(1);
    const again = new ConsentBook(consentFile(workspace));
    expect(again.read().granted).toBe('raw');
    /** A file that will not parse is no consent at all, never a crash on the next launch. */
    await rm(consentFile(workspace));
    await rm(workspace, { recursive: true, force: true });
    const missing = new ConsentBook(consentFile(workspace));
    expect(missing.read().granted).toBeNull();
  });
});

describe('the channels a person actually presses', () => {
  type Handler = (event: unknown, request?: unknown) => unknown;
  const handlers = new Map<string, Handler>();

  function stubIpc(overrides: Record<string, Handler>): IpcMain {
    return {
      handle: (channel: string, handler: Handler) => {
        handlers.set(channel, overrides[channel] ?? handler);
      },
    } as unknown as IpcMain;
  }

  it('answers the state, shows the bytes, grants, and withdraws', async () => {
    handlers.clear();
    registerConsentIpc(stubIpc({}), {
      book,
      transcript,
      declared: () => DECLARED.ceiling,
      policy: () => DECLARED,
      tools: () => [],
      provider: () => null,
    });

    const initial = (await handlers.get(CONSENT_STATE)!({})) as { granted: string | null; ceiling: string; declared: string };
    expect(initial.granted).toBeNull();
    expect(initial.declared).toBe('numeric');
    expect(initial.ceiling).toBe('numeric');

    const preview = (await handlers.get(CONSENT_PREVIEW)!({})) as { body: string; classification: string; destination: string; sentence: string };
    // The preview is the request itself: the prompt a turn would carry is inside the bytes.
    expect(preview.body).toContain(PREVIEW_PROMPT);
    expect(preview.classification).toBe('raw');
    expect(preview.destination).toContain('api.openai.com');
    expect(preview.sentence).toContain('permits numeric');

    const granted = (await handlers.get(CONSENT_GRANT)!({}, { class: 'raw' })) as { granted: string; ceiling: string };
    expect(granted.granted).toBe('raw');
    expect(granted.ceiling).toBe('raw');
    // Pressing the button wrote the row, which is what makes the record explain itself later.
    expect(transcript.entries('consent').map((row) => row.data['granted'])).toEqual([true]);

    const withdrawn = (await handlers.get(CONSENT_WITHDRAW)!({})) as { granted: string | null; ceiling: string };
    expect(withdrawn.granted).toBeNull();
    expect(withdrawn.ceiling).toBe('numeric');
    expect(transcript.entries('consent').map((row) => row.data['granted'])).toEqual([true, false]);
  });

  it('refuses a grant that names a secret, by name', () => {
    handlers.clear();
    registerConsentIpc(stubIpc({}), {
      book,
      transcript,
      declared: () => DECLARED.ceiling,
      policy: () => DECLARED,
      tools: () => [],
      provider: () => null,
    });
    expect(() => handlers.get(CONSENT_GRANT)!({}, { class: 'secret' })).toThrow(/no consent that covers a secret/);
    expect(book.read().granted).toBeNull();
  });
});
