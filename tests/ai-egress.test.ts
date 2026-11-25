// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { propose, ActionRefusal } from '../src/main/ai/action.ts';
import { classifyPayload, allowed } from '../src/main/ai/classify.ts';
import { send, EgressRefusal } from '../src/main/ai/egress.ts';
import { deleteKey, storeKey } from '../src/main/ai/keychain.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import { renderRoute } from '../src/shared/ai.ts';
import type { ProjectPolicy } from '../src/shared/ai.ts';

const ACCOUNT = 'kepler-test-account';
const SECRET = 'sk-test-7f3a9c2b5e1d4a6c8b0f2e4d6c8a0b2d';

const policy: ProjectPolicy = {
  ceiling: 'numeric',
  providers: ['local'],
  model: 'qwen2.5-coder:1.5b',
  baseUrl: null,
  dailyTokens: 100_000,
};

let workspace: string;
let ledger: Ledger;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = '';

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-ai-'));
  ledger = new Ledger(path.join(workspace, 'ledger.db'));
});

afterEach(async () => {
  ledger.close();
  await rm(workspace, { recursive: true, force: true });
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
  }
});

async function localProvider(reply: string): Promise<string> {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server!.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

describe('the classifier', () => {
  it('calls a payload of counts numeric', () => {
    expect(classifyPayload('{"batch_size":64,"steps":20000,"strata":3}').classification).toBe('numeric');
  });

  it('calls a payload with a path in it redacted, and redacts it', () => {
    const result = classifyPayload('{"root":"/Users/aly/data/pusht","episodes":206}');
    expect(result.classification).toBe('redacted');
    expect(result.found).toContain('absolute path');
    expect(result.redacted).not.toContain('/Users/aly');
    expect(result.redacted).toContain('<path>');
  });

  it('calls prose raw, because redaction cannot make prose safe', () => {
    expect(classifyPayload('the policy fails because the image channel is not wired').classification).toBe('raw');
  });

  it('orders the classes so a ceiling can compare them', () => {
    expect(allowed('numeric', 'numeric')).toBe(true);
    expect(allowed('redacted', 'numeric')).toBe(false);
    expect(allowed('raw', 'redacted')).toBe(false);
  });
});

describe('the egress gate', () => {
  it('refuses a payload above the ceiling and records the attempt with its class and bytes', async () => {
    const body = JSON.stringify({ note: 'the arm drifted because the gripper is loose' });
    await expect(
      send(
        { provider: 'local', model: 'm', baseUrl: null, account: ACCOUNT, body, policy, proposalId: null },
        ledger,
      ),
    ).rejects.toBeInstanceOf(EgressRefusal);

    const rows = ledger.egressRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sent: false, classification: 'raw', refused: 'above-ceiling' });
    expect(rows[0]?.bytes).toBe(Buffer.byteLength(body, 'utf8'));
  });

  it('does not downgrade a payload it could have redacted', async () => {
    const body = '{"root":"/Users/aly/data/pusht","episodes":206}';
    await expect(
      send({ provider: 'local', model: 'm', baseUrl: null, account: ACCOUNT, body, policy, proposalId: null }, ledger),
    ).rejects.toThrow(/refused rather than downgraded/);
  });

  it('sends through a custom base URL and answers one action', async () => {
    baseUrl = await localProvider('{"batch_size":32}');
    if (process.platform === 'darwin') await storeKey(ACCOUNT, SECRET);
    try {
      const answer = await propose({
        ledger,
        action: 'config-repair',
        readSecret: async () => SECRET,
        provider: 'local',
        model: 'qwen2.5-coder:1.5b',
        baseUrl,
        account: ACCOUNT,
        policy: { ceiling: 'numeric' },
        selection: 'attempt 12, 4 fields',
        body: '{"batch_size":64,"steps":20000}',
      });
      expect(answer.proposal.output).toBe('{"batch_size":32}');
      expect(answer.line).toBe('local/qwen2.5-coder:1.5b · numeric · 31 bytes out');
      expect(renderRoute(answer.route)).toBe(answer.line);
      expect(ledger.receipt(new Date().toISOString().slice(0, 7)).calls).toBe(1);
    } finally {
      if (process.platform === 'darwin') await deleteKey(ACCOUNT);
    }
  });
});

describe('the ledger', () => {
  it('keeps twenty proposals as twenty rows, and tells never shown from rejected', async () => {
    for (let index = 0; index < 20; index += 1) {
      const proposal = ledger.recordProposal({
        action: 'config-repair',
        provider: 'local',
        model: 'qwen2.5-coder:1.5b',
        selection: `attempt ${index}`,
        inputHash: `sha-${index}`,
        output: `{"batch_size":${index}}`,
        verdicts: [{ name: 'json parses', passed: true, detail: 'parsed' }],
        payloadClass: 'numeric',
      });
      if (index < 6) ledger.recordDisposition({ proposalId: proposal.id, kind: 'accepted', actor: 'aly' });
      else if (index < 12) ledger.recordDisposition({ proposalId: proposal.id, kind: 'rejected', actor: 'aly', reason: 'wrong key' });
    }

    const proposals = ledger.proposals();
    expect(proposals).toHaveLength(20);
    const dispositions = ledger.dispositions();
    expect(dispositions.filter((entry) => entry.kind === 'accepted')).toHaveLength(6);
    expect(dispositions.filter((entry) => entry.kind === 'rejected')).toHaveLength(6);

    const neverShown = proposals.filter((proposal) => ledger.dispositionOf(proposal.id) === null);
    expect(neverShown).toHaveLength(8);

    ledger.recordDisposition({ proposalId: proposals[0]!.id, kind: 'not-shown', actor: null });
    expect(ledger.dispositionOf(proposals[0]!.id)).toBe('not-shown');
  });

  it('refuses to record a proposal when the layer is off', async () => {
    await expect(
      propose({
        ledger,
        action: 'config-repair',
        provider: 'local',
        model: 'm',
        baseUrl: null,
        account: ACCOUNT,
        policy: { ceiling: 'numeric' },
        selection: 'attempt 1',
        body: '{"batch_size":64}',
        ai: 'off',
      }),
    ).rejects.toBeInstanceOf(ActionRefusal);
    expect(ledger.proposals()).toEqual([]);
    expect(ledger.egressRows()).toEqual([]);
  });
});
