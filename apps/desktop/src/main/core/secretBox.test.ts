import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SEALED_PREFIX, cloudSecretBox, defaultKeyFile, fileKey, fileSecretBox, keyedSecretBox, layeredSecretBox } from './secretBox';

const SECRET = 'sk-test-0000-fake';
const dirs: string[] = [];
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'labib-secretbox-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('the secret box without a keychain', () => {
  it('seals with a fresh nonce each time and opens only under its own key', () => {
    const a = keyedSecretBox(new Uint8Array(32).fill(1));
    const b = keyedSecretBox(new Uint8Array(32).fill(2));
    const one = a.encrypt(SECRET);
    expect(one.startsWith(SEALED_PREFIX)).toBe(true);
    expect(one).not.toContain(SECRET);
    expect(a.encrypt(SECRET)).not.toBe(one);
    expect(a.decrypt(one)).toBe(SECRET);
    expect(() => b.decrypt(one)).toThrow(/not this computer’s/);
    expect(() => a.decrypt('plain text')).toThrow();
    expect(() => a.decrypt(`${SEALED_PREFIX}AAAA`)).toThrow(/cut short/);
  });

  it('a cloud computer’s key follows its control token', () => {
    const sealed = cloudSecretBox('ctl_test_0000000000000000_a').encrypt(SECRET);
    expect(cloudSecretBox('ctl_test_0000000000000000_a').decrypt(sealed)).toBe(SECRET);
    expect(() => cloudSecretBox('ctl_test_0000000000000000_b').decrypt(sealed)).toThrow();
    expect(() => cloudSecretBox('short')).toThrow();
  });

  it('a desktop’s key file: made 0600 on the first seal, never made just to open', () => {
    const file = join(dir(), 'state', 'Labib', 'secrets.key');
    expect(() => fileSecretBox(file).decrypt(`${SEALED_PREFIX}AAAA`)).toThrow();
    expect(existsSync(file)).toBe(false);
    const sealed = fileSecretBox(file).encrypt(SECRET);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file)).toHaveLength(32);
    expect(fileSecretBox(file).decrypt(sealed)).toBe(SECRET);
    // a second maker reads the first's key
    expect(fileKey(file, true)).toEqual(fileKey(file, false));
    writeFileSync(file, 'not a key');
    expect(() => fileKey(file, true)).toThrow(/not a key/);
  });

  it('lives outside the data folder, under XDG_STATE_HOME', () => {
    expect(defaultKeyFile({ XDG_STATE_HOME: '/s' })).toBe('/s/Labib/secrets.key');
    expect(defaultKeyFile({ LABIB_SECRETS_KEY_FILE: '/k' })).toBe('/k');
  });

  it('layered: the keychain seals when it is there, and what the fallback sealed still opens', () => {
    const fallback = keyedSecretBox(new Uint8Array(32).fill(3));
    const keychain = { encrypt: (s: string) => `kc${Buffer.from(s).toString('base64')}`, decrypt: (s: string) => Buffer.from(s.slice(2), 'base64').toString() };
    const before = layeredSecretBox(undefined, fallback).encrypt(SECRET);
    const both = layeredSecretBox(keychain, fallback);
    expect(both.decrypt(before)).toBe(SECRET);
    const now = both.encrypt(SECRET);
    expect(now.startsWith('kc')).toBe(true);
    expect(both.decrypt(now)).toBe(SECRET);
    expect(() => layeredSecretBox(undefined, fallback).decrypt(now)).toThrow(/keychain/);
  });
});
