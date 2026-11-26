// @vitest-environment node
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeBundle } from '../src/main/bundle/index.ts';
import { newEnvelopeKey } from '../src/main/envelope/index.ts';
import { writeClaim } from '../src/main/claim/index.ts';
import type { Claim, ClaimNumber } from '../src/shared/claim.ts';

/** A person at the machine, standing in for the press that writes a bundle in the application. */
const HUMAN = { present: true, how: 'a person at this machine' } as const;

const run = promisify(execFile);

/** Every bundle the writer produces is signed, so every call names the key it signs with. */
const KEY = newEnvelopeKey('somebody');

const number: ClaimNumber = {
  metric: 'success rate',
  successes: 327,
  trials: 500,
  rate: 0.654,
  low: 0.611,
  high: 0.694,
  confidence: 0.95,
  method: 'wilson-score',
  reported: 0.654,
  recomputed: 0.654,
};

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-bundle-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

async function completeClaim(overrides: Record<string, unknown> = {}): Promise<Claim> {
  const written = await writeClaim({
    policyHash: 'blake3-policy',
    checkpointHash: 'blake3-checkpoint',
    referenceSetRoot: 'blake3-reference',
    evidenceHash: 'blake3-evidence',
    number,
    design: { pairing: 'single-arm', stopping: 'fixed-horizon', strata: 1, preregistered: true },
    rigDigest: 'blake3-rig',
    assistedBy: null,
    proposals: [],
    into: path.join(workspace, 'claims'),
    writtenAt: '2026-11-25T00:00:00.000Z',
    ...overrides,
  });
  return written.claim;
}

async function evidenceFile(name: string, body: string): Promise<string> {
  const file = path.join(workspace, name);
  await writeFile(file, body);
  return file;
}

async function verify(directory: string): Promise<{ code: number; lines: string[] }> {
  try {
    const { stdout } = await run(process.execPath, ['bin/kepler-verify.mjs', directory], {
      cwd: path.resolve('.'),
    });
    return { code: 0, lines: stdout.trim().split('\n') };
  } catch (error) {
    const failed = error as { code: number; stdout: string };
    return { code: failed.code, lines: failed.stdout.trim().split('\n') };
  }
}

describe('a bundle and its verifier', () => {
  it('verifies in six lines with no application and no network, the sixth being who signed it', async () => {
    const claim = await completeClaim();
    const evidence = await evidenceFile('eval_info.json', '{"per_episode":[]}');
    const bundle = await writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'bundle'), key: KEY });

    const result = await verify(bundle.directory);
    expect(result.code).toBe(0);
    expect(result.lines).toHaveLength(6);
    expect(result.lines[0]).toMatch(/^bundle {3}bundle$/);
    expect(result.lines[1]).toMatch(/^files {4}2 of 2 match the manifest$/);
    expect(result.lines[2]).toContain(bundle.manifest.root);
    expect(result.lines[3]).toContain(`${claim.id} · complete · 7 of 7 pins`);
    expect(result.lines[4]).toMatch(
      /^signed {3}ed25519 · somebody · fingerprint [0-9a-f ]+ · signed .+ · signed, not notarized · signed by [0-9a-f]+ · identity unverified · pin this key to say whose it is$/,
    );
    expect(result.lines[5]).toMatch(/^verdict {2}ok$/);
  });

  it('exits 1 on a flipped byte, and says which file', async () => {
    const claim = await completeClaim();
    const evidence = await evidenceFile('eval_info.json', '{"per_episode":[]}');
    const bundle = await writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'bundle'), key: KEY });

    const target = path.join(bundle.directory, 'evidence', 'eval_info.json');
    const bytes = await readFile(target, 'utf8');
    await writeFile(target, bytes.replace('[]', '[ ]'));

    const result = await verify(bundle.directory);
    expect(result.code).toBe(1);
    expect(result.lines).toHaveLength(6);
    expect(result.lines[5]).toMatch(/^verdict {2}refused: evidence\/eval_info\.json hashes/);
    expect(result.lines[2]).toMatch(/does not match the files/);
  });

  it('refuses an incomplete claim rather than bundling half of one', async () => {
    const claim = await completeClaim({ referenceSetRoot: null });
    const evidence = await evidenceFile('eval_info.json', '{"per_episode":[]}');
    await expect(
      writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'bundle'), key: KEY }),
    ).rejects.toThrow(/this claim is incomplete/);
  });

  it('refuses a claimed proposal with no egress row, and accepts it once the row exists', async () => {
    const claim = await completeClaim({
      assistedBy: [{ proposal: 'p-1', model: 'ollama/llama3.2', acceptedAt: '2026-11-25T16:41:00.000Z' }],
      proposals: ['p-1'],
    });
    const evidence = await evidenceFile('eval_info.json', '{"per_episode":[]}');

    await expect(
      writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'bundle'), key: KEY }),
    ).rejects.toThrow(/no egress row/);

    const bundle = await writeBundle({ human: HUMAN, 
      claim,
      evidence: [evidence],
      egress: [
        { proposal: 'p-1', bytes: 812, destination: 'api.example', classification: 'numeric', at: '2026-11-25T16:40:00.000Z' },
      ],
      into: path.join(workspace, 'bundle-ok'),
      key: KEY,
    });
    expect((await verify(bundle.directory)).code).toBe(0);
  });

  it('honours KEPLER_AI=off by refusing a claim that carries a proposal', async () => {
    const claim = await completeClaim({
      assistedBy: [{ proposal: 'p-1', model: 'ollama/llama3.2', acceptedAt: '2026-11-25T16:41:00.000Z' }],
      proposals: ['p-1'],
    });
    const evidence = await evidenceFile('eval_info.json', '{"per_episode":[]}');
    await expect(
      writeBundle({ human: HUMAN, 
        claim,
        evidence: [evidence],
        egress: [
          { proposal: 'p-1', bytes: 812, destination: 'api.example', classification: 'numeric', at: '2026-11-25T16:40:00.000Z' },
        ],
        into: path.join(workspace, 'bundle'),
        ai: 'off',
      }),
    ).rejects.toThrow(/KEPLER_AI=off/);
  });

  /**
   * The sentence the architecture rests on, in one test: the same claim, bundled twice,
   * verifies when the receipt for its proposal travelled with it and is refused when it did
   * not. One claim, two bundles, one difference.
   */
  it('bundles one claim twice and only the one carrying the receipt verifies', async () => {
    const claim = await completeClaim({
      assistedBy: [{ proposal: 'p-1', model: 'ollama/llama3.2', acceptedAt: '2026-11-25T16:41:00.000Z' }],
      proposals: ['p-1'],
    });
    const evidence = await evidenceFile('eval_info.json', '{"per_episode":[]}');
    const receipt = {
      proposal: 'p-1',
      bytes: 812,
      destination: 'api.example',
      classification: 'numeric' as const,
      at: '2026-11-25T16:40:00.000Z',
    };

    const carried = await writeBundle({ human: HUMAN, 
      claim,
      evidence: [evidence],
      egress: [receipt],
      key: KEY,
      into: path.join(workspace, 'bundle-with-receipt'),
    });
    expect((await verify(carried.directory)).code).toBe(0);
    expect(carried.manifest.egress).toHaveLength(1);

    await expect(
      writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'bundle-without-receipt'), key: KEY }),
    ).rejects.toThrow(/no egress row/);
  });

  it('verifies the same bundle twice with the same root', async () => {
    const claim = await completeClaim();
    const evidence = await evidenceFile('eval_info.json', '{"per_episode":[]}');
    const bundle = await writeBundle({ human: HUMAN, claim, evidence: [evidence], into: path.join(workspace, 'bundle'), key: KEY });
    const again = await verify(bundle.directory);
    const third = await verify(bundle.directory);
    expect(again.lines).toEqual(third.lines);
    expect(again.code).toBe(0);
  });
});
