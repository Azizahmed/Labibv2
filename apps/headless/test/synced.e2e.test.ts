/**
 * What the person connects once (docs/SYNC-PLAN.md, Phase 4), end to end on two machines (twoCopies.ts): a key entered on
 * the computer works in the cloud and the backend can't read it; and one Telegram bot is answered by the copy that runs,
 * each message once, as the computer goes, comes back and quits.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FakeTelegram } from './fakeTelegram';
import { twoCopies, type Copy, type TwoCopies } from './twoCopies';

const TOKEN = '123456:SECRET-telegram';
const tg = new FakeTelegram();
let two: TwoCopies;
let mac: Copy;
let cloud: Copy;
let channel: string;
const until = async (what: string, test: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 20)); }
};
const quiet = () => new Promise((r) => setTimeout(r, 500));
/** the answers people got, and which copy sent each */
const answers = () => tg.sent.filter((s) => s.text.startsWith('done on')).map((s) => `${s.text} by ${s.by}`);

beforeAll(async () => {
  two = await twoCopies((copy) => tg.fetch(copy));
  ({ mac, cloud } = two);
  tg.deliver = async (path, secret, body) => {
    const r = await fetch(`http://127.0.0.1:${cloud.core.gateway.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret }, body }).catch(() => null);
    return !!r?.ok;
  };
  await cloud.core.services.runner!.tick();
  await mac.core.services.runner!.tick();
  await cloud.core.services.runner!.tick();
  await cloud.core.services.channels.start();
  await mac.core.services.channels.start();
});
afterAll(() => two?.stop());

describe('what the person connects once', () => {
  it('works in the cloud too: a key and a password entered on the computer, sealed everywhere between', async () => {
    const item = mac.core.services.vault.save({ kind: 'login', name: 'Bank', username: 'sam', secrets: { password: 'SECRET-bank' } });
    await mac.core.services.cloudSync!.round('test');
    expect(cloud.core.services.vault.reveal(item.id, 'password')).toEqual({ value: 'SECRET-bank' });

    // changed while the two can't meet: the shelf has it
    mac.core.services.vault.save({ id: item.id, kind: 'login', name: 'Bank', username: 'sam', secrets: { password: 'SECRET-newer' } });
    expect(await mac.core.services.shelf!.flush()).toBe(true);
    expect(await cloud.core.services.shelf!.pull()).toBe(true);
    expect(cloud.core.services.vault.reveal(item.id, 'password')).toEqual({ value: 'SECRET-newer' });

    const rows = await two.h.ctx.repo.sealed.find();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.data).toMatch(/^lsk1:/);
    expect(JSON.stringify(rows)).not.toContain('SECRET-');
    for (const c of [mac, cloud]) for (const f of readdirSync(join(c.dataDir, 'sync'), { withFileTypes: true })) {
      if (f.isFile()) expect(readFileSync(join(c.dataDir, 'sync', f.name), 'latin1')).not.toContain('SECRET-');
    }
  });

  it('answers Telegram on the computer while it is there, the cloud only knowing the bot', async () => {
    const bot = mac.core.services.bots.list()[0]!;
    channel = mac.core.services.channels.add({ botId: bot.id }).id;
    await mac.core.services.channels.configure({ id: channel, token: TOKEN, enabled: true, allowedUsers: ['100'] });
    await mac.core.services.cloudSync!.round('test');
    await until('the cloud has it', () => cloud.core.services.channels.stored(channel)?.token === TOKEN);
    expect(cloud.core.services.channels.stored(channel)).toMatchObject({ allowedUsers: ['100'], enabled: true });
    await tg.say('hello');
    await until('an answer', () => answers().length === 1);
    await quiet();
    expect(answers()).toEqual(['done on mac by mac']);
    expect(cloud.core.services.channels.listening()).toEqual([]);
    expect(tg.moves).toEqual([]);
  }, 30_000);

  it('moves to the cloud when the computer is gone, with what came meanwhile, and back with it', async () => {
    two.net.online = false;
    await tg.say('are you there?');
    await quiet();
    expect(answers()).toHaveLength(1);
    await two.lapse();
    await cloud.core.services.runner!.tick();
    await until('the cloud answers', () => answers().length === 2);
    expect(cloud.core.services.channels.listening()).toEqual([channel]);
    await tg.say('and now?');
    await until('the cloud answers again', () => answers().length === 3);

    two.net.online = true;
    await mac.core.services.runner!.tick();
    await until('the webhook goes', () => tg.webhook === '');
    await cloud.core.services.runner!.tick();
    await tg.say('back?');
    await until('the computer answers', () => answers().length === 4, 25_000);
    await quiet();
    expect(answers()).toEqual(['done on mac by mac', 'done on cloud by cloud', 'done on cloud by cloud', 'done on mac by mac']);
    expect(tg.waiting).toBeLessThanOrEqual(1); // the last one is confirmed with the next look
    expect(cloud.core.services.channels.listening()).toEqual([]);
  }, 60_000);

  it('still sends an answer it began when it stops being the one that runs', async () => {
    let finish!: () => void;
    const held = new Promise<void>((r) => { finish = r; });
    mac.runtime.reply = async () => { await held; return 'done on mac'; };
    const n = answers().length;
    const asked = mac.runtime.prompts.length;
    await tg.say('a long one');
    await until('the computer took it', () => mac.runtime.prompts.length > asked);
    // the computer's Labib is quitting its hold: the cloud listens next
    await mac.core.services.channels.handOver();
    await two.lapse();
    await cloud.core.services.runner!.tick();
    await until('the cloud listens', () => !!tg.webhook);
    expect(tg.waiting).toBe(0);
    finish();
    await until('the answer', () => answers().length === n + 1);
    await quiet();
    expect(answers().slice(n)).toEqual(['done on mac by mac']);
    mac.runtime.reply = () => 'done on mac';
    await tg.say('next');
    await until('the cloud answers', () => answers().length === n + 2);
    expect(answers().at(-1)).toBe('done on cloud by cloud');
  }, 60_000);

  it('is the cloud’s at once when Labib quits on the computer', async () => {
    await mac.core.services.channels.start();
    await mac.core.services.runner!.tick();
    await until('the computer listens', () => tg.webhook === '' && mac.core.services.channels.listening().length === 1);
    await cloud.core.services.runner!.tick();
    const n = answers().length;
    await tg.say('one more');
    await until('the computer answers', () => answers().length === n + 1);
    await mac.core.stop();
    await tg.say('good night'); // nobody listens for a moment
    await cloud.core.services.runner!.tick(); // no minute to wait
    await until('the cloud answers', () => answers().length === n + 2);
    await quiet();
    expect(answers().slice(n)).toEqual(['done on mac by mac', 'done on cloud by cloud']);
  }, 60_000);
});
