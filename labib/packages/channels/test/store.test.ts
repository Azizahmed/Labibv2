/**
 * The chat channels' store at rest (#52): credentials are sealed on disk with the computer's key, plain files an older
 * version wrote are sealed on first read, and a missing or wrong key leaves them kept and the channel locked, never in
 * the log. The key here is the cloud computer's and the desktop's own AES box (apps/desktop/src/main/core/secretBox.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cloudSecretBox, keyedSecretBox } from '../../../../apps/desktop/src/main/core/secretBox';
import { ChatStore, STORE_FILE, type StoredChat } from '../src/store';
import type { ChannelsCore } from '../src/core';

const BOT_TOKEN = 'xoxb-test-0000-fake-bot-token';
const APP_TOKEN = 'xapp-test-0000-fake-app-token';
const CREDS = { botToken: BOT_TOKEN, appToken: APP_TOKEN };
const boxA = cloudSecretBox('ctl_test_0000000000000000_computer_a');
const boxB = cloudSecretBox('ctl_test_0000000000000000_computer_b');

type Box = ChannelsCore['deps']['secretBox'];

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function dataDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'labib-chat-store-'));
  dirs.push(d);
  return d;
}

function logger() {
  const lines: string[] = [];
  const say = (msg: string, meta?: unknown) => { lines.push(`${msg} ${meta === undefined ? '' : String(meta)}`); };
  return { lines, log: { info: say, warn: say } };
}

const open = (dir: string, secretBox: Box, log = logger().log) => new ChatStore({ paths: { dataDir: dir }, deps: secretBox ? { secretBox } : {} }, log);

const channel = (secrets: StoredChat['secrets']): StoredChat => ({
  id: 'slack-0001', platform: 'slack', enabled: true, status: 'running', allowedUsers: ['U000TEST'], ...(secrets ? { secrets } : {}),
});

const onDisk = (dir: string) => readFileSync(join(dir, STORE_FILE), 'utf8');

describe('chat channel credentials at rest', () => {
  it('round-trips through the key: what is saved is what comes back after a restart', () => {
    const dir = dataDir();
    const a = open(dir, boxA);
    a.add(channel(a.seal(CREDS)));
    const again = open(dir, boxA);
    const c = again.get('slack-0001')!;
    expect(again.credentials(c)).toEqual(CREDS);
    expect(again.locked(c)).toBe(false);
  });

  it('keeps no token text in the file on disk, and the file is this user’s only', () => {
    const dir = dataDir();
    const s = open(dir, boxA);
    s.add(channel(s.seal(CREDS)));
    const text = onDisk(dir);
    expect(text).not.toContain(BOT_TOKEN);
    expect(text).not.toContain(APP_TOKEN);
    expect(text).not.toContain('test-0000');
    expect(JSON.parse(text).channels[0].secrets).toMatchObject({ enc: true, v: expect.stringMatching(/^lbk1:/) });
    expect(statSync(join(dir, STORE_FILE)).mode & 0o777).toBe(0o600);
  });

  it('seals an old plain file on first read and leaves no plain copy behind', () => {
    const dir = dataDir();
    writeFileSync(join(dir, STORE_FILE), JSON.stringify({ channels: [channel({ v: JSON.stringify(CREDS) })] }), { mode: 0o600 });
    expect(onDisk(dir)).toContain(BOT_TOKEN);

    const { lines, log } = logger();
    const s = open(dir, boxA, log);
    const text = onDisk(dir);
    expect(text).not.toContain(BOT_TOKEN);
    expect(text).not.toContain(APP_TOKEN);
    expect(JSON.parse(text).channels[0].secrets.enc).toBe(true);
    expect(existsSync(join(dir, `${STORE_FILE}.tmp`))).toBe(false);
    expect(s.credentials(s.get('slack-0001')!)).toEqual(CREDS);
    // the rest of the channel is as it was
    expect(s.get('slack-0001')).toMatchObject({ enabled: true, allowedUsers: ['U000TEST'] });
    expect(lines.join('\n')).not.toContain('test-0000');
    // and a later start reads the sealed file as it is
    expect(open(dir, boxA).credentials(s.get('slack-0001')!)).toEqual(CREDS);
  });

  it('with the wrong key: keeps what was sealed, says the channel is locked, and never logs a token', () => {
    const dir = dataDir();
    const a = open(dir, boxA);
    a.add(channel(a.seal(CREDS)));
    const before = onDisk(dir);

    const { lines, log } = logger();
    const b = open(dir, boxB, log);
    const c = b.get('slack-0001')!;
    expect(b.locked(c)).toBe(true);
    expect(b.credentials(c)).toEqual({});
    b.credentials(c);
    // said once, without the secret
    expect(lines.filter((l) => l.includes('could not be opened'))).toHaveLength(1);
    expect(lines.join('\n')).not.toContain('test-0000');
    // nothing dropped: the sealed credentials are still there for the right key
    expect(onDisk(dir)).toBe(before);
    b.update(c.id, { status: 'error' });
    expect(open(dir, boxA).credentials(c)).toEqual(CREDS);
  });

  it('with no key at all for sealed credentials: locked, not empty and not dropped', () => {
    const dir = dataDir();
    const a = open(dir, boxA);
    a.add(channel(a.seal(CREDS)));
    const none = open(dir, undefined);
    const c = none.get('slack-0001')!;
    expect(none.locked(c)).toBe(true);
    expect(c.secrets?.enc).toBe(true);
  });

  it('a tampered file opens as locked, not as someone else’s credentials', () => {
    const dir = dataDir();
    const a = open(dir, boxA);
    a.add(channel(a.seal(CREDS)));
    const shape = JSON.parse(onDisk(dir));
    const raw = Buffer.from(shape.channels[0].secrets.v.slice(5), 'base64');
    raw[raw.length - 1] ^= 1;
    shape.channels[0].secrets.v = `lbk1:${raw.toString('base64')}`;
    writeFileSync(join(dir, STORE_FILE), JSON.stringify(shape));
    const s = open(dir, boxA);
    expect(s.locked(s.get('slack-0001')!)).toBe(true);
  });

  it('a key that refuses to seal: nothing is kept in the clear', () => {
    const dir = dataDir();
    const refusing = { encrypt: () => { throw new Error('refused'); }, decrypt: (s: string) => s };
    const s = open(dir, refusing);
    expect(() => s.seal(CREDS)).toThrow(/not saved/);
    // and an old plain file it can't seal stays readable rather than lost
    writeFileSync(join(dir, STORE_FILE), JSON.stringify({ channels: [channel({ v: JSON.stringify(CREDS) })] }));
    const again = open(dir, refusing);
    expect(again.credentials(again.get('slack-0001')!)).toEqual(CREDS);
  });

  it('a file that is not JSON is not quoted in the log', () => {
    const dir = dataDir();
    writeFileSync(join(dir, STORE_FILE), `{"channels": [ ${BOT_TOKEN}`);
    const { lines, log } = logger();
    expect(open(dir, boxA, log).all()).toEqual([]);
    expect(lines.join('\n')).not.toContain('test-0000');
  });

  it('the box: another key or a short key does not open it', () => {
    const sealed = boxA.encrypt(BOT_TOKEN);
    expect(boxA.decrypt(sealed)).toBe(BOT_TOKEN);
    expect(() => boxB.decrypt(sealed)).toThrow();
    expect(() => keyedSecretBox(new Uint8Array(16))).toThrow();
  });
});

describe('a channel whose credentials the key can’t open', () => {
  it('shows as locked with a reconnect line, and pasting them again reconnects it', async () => {
    const { startRig, fakeFetch } = await import('./harness');
    const { DISCORD, CREDENTIALS_LOCKED } = await import('../src');
    const fake = { ...DISCORD, make: () => ({ start: async () => ({ handle: '@fake' }), stop: async () => undefined, sendText: async () => undefined, sendFile: async () => false }) };
    const root = dataDir();
    const token = 'MTIzNDU2Nzg5MDEyMzQ1Njc4.GhIjKl.test0000test0000test0000tes';
    const first = await startRig({ fetch: fakeFetch(() => undefined).fetch, platforms: { discord: fake }, secretBox: boxA, root });
    const made = await first.host.configure({ platform: 'discord', botId: first.botId, enabled: true, credentials: { botToken: token } });
    await first.stop();
    expect(readFileSync(join(root, 'data', STORE_FILE), 'utf8')).not.toContain(token);

    const second = await startRig({ fetch: fakeFetch(() => undefined).fetch, platforms: { discord: fake }, secretBox: boxB, root });
    try {
      await second.host.configure({ id: made.id, enabled: true });
      const c = second.host.list().channels.find((x) => x.id === made.id)!;
      expect(c).toMatchObject({ status: 'error', error: CREDENTIALS_LOCKED, locked: true, saved: [] });
      const again = await second.host.configure({ id: made.id, credentials: { botToken: token } });
      expect(again.locked).toBeUndefined();
      expect(again).toMatchObject({ status: 'running', saved: ['botToken'] });
    } finally { await second.stop(); }
  });
});
