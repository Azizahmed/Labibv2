/**
 * A cloud computer has no keychain: its secrets are sealed with a key derived from the control token, which is never on
 * /data (#52). A copy of the data folder alone, opened by a computer with another token, opens none of them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, makeHeadless } from './support';

const BOT_TOKEN = 'MTIzNDU2Nzg5MDEyMzQ1Njc4.GhIjKl.test0000test0000test0000tes';
const API_KEY = 'sk-test-0000-fake-api-key';

afterEach(cleanup);

describe('a cloud computer’s secrets at rest', () => {
  it('seals chat channel tokens and Vault keys in /data, and another token can’t open them', async () => {
    const h = await makeHeadless();
    const s = h.core.ctx.s;
    expect(h.core.ctx.deps.secretBox).toBeDefined();
    const bot = s.bots.list()[0]!;
    const made = await s.chatChannels!.configure({ platform: 'discord', botId: bot.id, credentials: { botToken: BOT_TOKEN } });
    s.vault.save({ kind: 'apiKey', name: 'Test key', envName: 'TEST_KEY', secrets: { key: API_KEY } });

    const dataDir = h.cfg.dataDir;
    const channels = readFileSync(join(dataDir, 'labib-chat-channels.json'), 'utf8');
    expect(channels).not.toContain(BOT_TOKEN);
    expect(channels).toContain('lbk1:');
    expect(readFileSync(join(dataDir, 'vault.json'), 'utf8')).not.toContain(API_KEY);
    expect(s.chatChannels!.list().channels.find((c) => c.id === made.id)).toMatchObject({ saved: ['botToken'] });
    await h.stop();

    // the same /data under another control token (a backup restored elsewhere): kept, but locked
    const other = await makeHeadless({ root: h.root, env: { LABIB_CLOUD_CONTROL_TOKEN: 'another-control-token-0000000000' } });
    expect(other.core.ctx.s.chatChannels!.list().channels.find((c) => c.id === made.id)).toMatchObject({ locked: true, saved: [] });
    await other.stop();

    // and under its own token again: as it was
    const back = await makeHeadless({ root: h.root });
    expect(back.core.ctx.s.chatChannels!.list().channels.find((c) => c.id === made.id)).toMatchObject({ saved: ['botToken'] });
  });
});
