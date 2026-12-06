// @vitest-environment node
/**
 * The Hugging Face token: an item in the keychain, and a sentence about it.
 *
 * A gated dataset tells a person to add a Hub token in Settings, so there has to be a field that
 * writes one and a reader the Hub client uses. These tests hold the two rules that make that safe:
 * the token round-trips into the keychain and out to the client, and it never comes back to a
 * surface — `status`, `store` and `forget` answer with presence and one sentence, and there is no
 * field in any of them the value could travel in.
 *
 * The keychain is an in-memory `security` with the real one's argument shapes and item keying, so
 * this suite neither spawns a process nor writes over a token somebody actually saved.
 */
import { describe, expect, it } from 'vitest';
import type { KeychainAnswer, KeychainRun } from '../src/main/keychain/index.ts';
import {
  HUB_TOKEN_ACCOUNT,
  HUB_TOKEN_SERVICE,
  forgetHubToken,
  hubTokenStatus,
  readHubToken,
  storeHubToken,
} from '../src/main/hub/token.ts';

const TOKEN = 'hf_notarealtoken0123456789abcdef';

interface Call {
  readonly args: readonly string[];
  readonly input: string | undefined;
}

/**
 * `security`, in memory: the verbs this build uses, keyed on service *and* account, answering the
 * real one's failure code for a missing item.
 */
function fakeKeychain(): { run: KeychainRun; calls: Call[]; items: Map<string, string> } {
  const calls: Call[] = [];
  const items = new Map<string, string>();
  const keyOf = (service: string, account: string): string => `${service}\u0000${account}`;
  const answer = (code: number, stdout = '', stderr = ''): KeychainAnswer => ({ code, stdout, stderr });
  const flag = (args: readonly string[], name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args[at + 1];
  };
  const firstUnder = (service: string): string | undefined => {
    for (const key of items.keys()) if (key.startsWith(`${service}\u0000`)) return key.slice(service.length + 1);
    return undefined;
  };
  const run: KeychainRun = async (args, input) => {
    calls.push({ args: [...args], input });
    const service = flag(args, '-s') ?? '';
    const account = flag(args, '-a') ?? '';
    if (args[0] === '-i') {
      const words = (input ?? '').trim().split(' ');
      const word = (name: string): string => {
        const at = words.indexOf(name);
        return at === -1 ? '' : (words[at + 1] ?? '').replace(/^"|"$/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      };
      if (words[0] !== 'add-generic-password') return answer(1, '', `unexpected command ${String(words[0])}`);
      items.set(keyOf(word('-s'), word('-a')), word('-w'));
      return answer(0);
    }
    if (args[0] === 'find-generic-password') {
      const owner = account === '' ? firstUnder(service) : items.has(keyOf(service, account)) ? account : undefined;
      if (owner === undefined) return answer(44, '', 'could not be found in the keychain');
      if (args.includes('-w')) return answer(0, `${items.get(keyOf(service, owner)) ?? ''}\n`);
      return answer(0, `    "acct"<blob>="${owner}"\n`);
    }
    if (args[0] === 'delete-generic-password') {
      if (account === '') {
        const owner = firstUnder(service);
        if (owner === undefined) return answer(44, '', 'could not be found in the keychain');
        items.delete(keyOf(service, owner));
        return answer(0);
      }
      if (!items.delete(keyOf(service, account))) return answer(44, '', 'could not be found in the keychain');
      return answer(0);
    }
    return answer(1, '', `unexpected verb ${String(args[0])}`);
  };
  return { run, calls, items };
}

describe('the Hugging Face token', () => {
  it('is absent on a machine that never saved one, and says so without treating it as a fault', async () => {
    const keychain = fakeKeychain();
    const status = await hubTokenStatus(keychain.run);

    expect(status.present).toBe(false);
    expect(status.sentence).toContain('Public datasets work without one');
    expect(await readHubToken(keychain.run)).toBeNull();
  });

  it('round-trips into the keychain under one service and one account', async () => {
    const keychain = fakeKeychain();
    const saved = await storeHubToken(TOKEN, keychain.run);

    expect(saved.present).toBe(true);
    expect(await readHubToken(keychain.run)).toBe(TOKEN);
    expect([...keychain.items.keys()]).toEqual([`${HUB_TOKEN_SERVICE}\u0000${HUB_TOKEN_ACCOUNT}`]);
    expect(await hubTokenStatus(keychain.run)).toEqual({ present: true, sentence: saved.sentence });
  });

  it('never hands the token back to a surface', async () => {
    const keychain = fakeKeychain();
    const saved = await storeHubToken(TOKEN, keychain.run);
    const status = await hubTokenStatus(keychain.run);
    const forgotten = await forgetHubToken(keychain.run);

    /** The signatures are the rule: there is no field the value could travel in. */
    for (const answer of [saved, status, forgotten]) {
      expect(Object.keys(answer).sort()).toEqual(['present', 'sentence']);
      expect(JSON.stringify(answer)).not.toContain(TOKEN);
      expect(JSON.stringify(answer)).not.toContain(TOKEN.slice(3, 9));
    }
    expect(saved.present).toBe(true);
    expect(forgotten.present).toBe(false);
  });

  it('replaces the item rather than adding a second one, and reads by account', async () => {
    const keychain = fakeKeychain();
    await storeHubToken(TOKEN, keychain.run);
    await storeHubToken(`${TOKEN}-rotated`, keychain.run);

    expect(keychain.items.size).toBe(1);
    expect(await readHubToken(keychain.run)).toBe(`${TOKEN}-rotated`);

    /** The lookup names the account to `security`, so a second item could never answer for this one. */
    const reads = keychain.calls.filter((call) => call.args[0] === 'find-generic-password');
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) {
      expect(read.args).toContain('-a');
      expect(read.args[read.args.indexOf('-a') + 1]).toBe(HUB_TOKEN_ACCOUNT);
      expect(read.args.join(' ')).not.toContain(TOKEN);
    }
  });

  it('forgets it, and answers that nothing is saved', async () => {
    const keychain = fakeKeychain();
    await storeHubToken(TOKEN, keychain.run);

    const gone = await forgetHubToken(keychain.run);
    expect(gone.present).toBe(false);
    expect(keychain.items.size).toBe(0);
    expect(await readHubToken(keychain.run)).toBeNull();
  });

  it('refuses an empty token instead of writing one', async () => {
    const keychain = fakeKeychain();
    await expect(storeHubToken('   ', keychain.run)).rejects.toThrow(/cannot be empty/);
    expect(keychain.items.size).toBe(0);
  });
});
