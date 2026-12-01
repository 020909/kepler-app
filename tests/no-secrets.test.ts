// @vitest-environment node
/**
 * No settings file carries a secret.
 *
 * The keychain is where a key lives; the config tree is what ships and syncs. This walks the config
 * modules and the declared inventory, and fails on a key-shaped literal or a secret row with a
 * non-null default.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SETTINGS_GROUPS } from '../src/shared/settings.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const KEY = /(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----)/;

function filesUnder(dir: string): string[] {
  try {
    return readdirSync(dir).flatMap((entry) => {
      const full = path.join(dir, entry);
      return statSync(full).isDirectory() ? filesUnder(full) : full.endsWith('.ts') ? [full] : [];
    });
  } catch {
    return [];
  }
}

describe('secrets never land in a settings file', () => {
  it('has no key-shaped literal under src/main/config', () => {
    for (const file of filesUnder(path.join(ROOT, 'src', 'main', 'config'))) {
      const text = readFileSync(file, 'utf8');
      expect(KEY.test(text), file).toBe(false);
    }
  });

  it('gives every secret row a null default', () => {
    const secrets = SETTINGS_GROUPS.flatMap((group) => group.rows).filter((row) => row.kind === 'secret');
    expect(secrets.length).toBeGreaterThan(0);
    for (const row of secrets) expect(row.defaultValue, row.key).toBeNull();
  });
});
