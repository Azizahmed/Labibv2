/**
 * The computer's REAL notification code through THIS relay: a full desktop core (apps/desktop/src/main/core), its
 * `PushService` asking for a nonce, signing with its Connect identity, showing the relay pass, and dealing with what
 * comes back. Only Google is a stand-in (fakeGoogle.ts).
 */
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeConnectTicket, roomIdForPublicKey } from '@appubot/protocol';
import { createCore, type Core } from '../../../apps/desktop/src/main/core/app';
import type { PushNotice } from '../../../apps/desktop/src/main/core/services/push';
import type { StoredDevice } from '../../../apps/desktop/src/main/core/store';
import { FakeRuntime } from '../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../apps/desktop/src/main/core/util';
import { FcmSender } from '../src/fcm';
import { FakeGoogle, UNREGISTERED, account } from './fakeGoogle';
import { TICKET_SECRET, startRelay, stopRelays, until } from './support';

let google: FakeGoogle;
let log: string[];
const cores: Core[] = [];
const roots: string[] = [];
beforeEach(async () => { google = await new FakeGoogle().start(); log = []; });
afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
  await stopRelays();
  await google.stop();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const sender = () => new FcmSender({ account: account(), inFlight: 200, fetch: google.fetch, log: (l) => log.push(l) });

/** a computer signed in to Labib (its account gives it a relay pass), its calls to the relay counted */
function computer(relayUrl: string, signedIn = true): { core: Core; calls: string[] } {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'labib-push-')));
  roots.push(root);
  const calls: string[] = [];
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-pc', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    connect: { relayUrl, spreadMs: 0 },
    fetch: (async (url: string | URL | Request, init?: RequestInit) => { if (String(url).endsWith('/push')) calls.push(init?.method ?? 'GET'); return fetch(url, init); }) as typeof fetch,
  });
  cores.push(core);
  core.services.settings.update({ connect: { ...core.services.settings.get().connect, enabled: false } });
  core.services.cloudAccount.connectTicket = async (pub) => {
    const expiresAt = Date.now() + 7 * 24 * 3600_000;
    return signedIn ? { ticket: makeConnectTicket(TICKET_SECRET, { room: roomIdForPublicKey(pub), account: 'acc_1', expiresAt }), expiresAt } : null;
  };
  return { core, calls };
}

/** a paired Android phone that registered for notifications as the phone app does (`devices.setPush`) */
function phone(core: Core, id: string, token: string, previews = true): void {
  const d: StoredDevice = { id, name: id, platform: 'android', role: 'full', pairedAt: 1, online: false, tokenHash: core.ctx.auth.newDeviceToken().hash };
  core.ctx.store.devices.update((f) => ({ ...f, devices: [...f.devices, d] }));
  core.services.devices.setPush(id, { token, platform: 'android', previews, kinds: ['done', 'needs-you', 'failed'], lang: 'ar' });
}
const registered = (core: Core, id: string): boolean => !!core.ctx.store.devices.get().devices.find((d) => d.id === id)?.push;
const notice = (nid: string, o: Partial<PushNotice> = {}): PushNotice => ({ nid, kind: 'done', botName: 'Ada', botId: 'bot_1', threadId: `thr_${nid}`, title: 'Ada', text: 'Sent 3 invoices.', ...o });

describe('the computer’s real push code through the relay', () => {
  it('reaches each phone with what it asked for, one nonce fetched for them all, and forgets a dead token', async () => {
    const { url, relay } = await startRelay({}, { push: sender(), log: (l) => log.push(l) });
    const { core, calls } = computer(url);
    phone(core, 'dev_a', 'token-a');
    phone(core, 'dev_b', 'token-b', false);
    phone(core, 'dev_dead', 'token-dead');
    google.answer = (s) => (s.token === 'token-dead' ? UNREGISTERED : { status: 200 });

    core.services.push.notice(notice('n1'));
    await until(() => core.services.push.stats.sent === 2 && core.services.push.stats.dropped === 1, 8000, 'the first notice');
    const byToken = Object.fromEntries(google.sends.map((s) => [s.token, s.message]));
    expect(byToken['token-a']).toMatchObject({ notification: { title: 'Ada', body: 'Sent 3 invoices.' }, data: { nid: 'n1', kind: 'done', deviceId: 'dev_a', threadId: 'thr_n1', botId: 'bot_1' }, android: { notification: { tag: 'thr_n1' } } });
    // previews off: who and what, in the phone's language, and nothing of what the bot said
    expect(byToken['token-b']!.notification).toEqual({ body: 'أنهى ⁨Ada⁩ عمله' });
    expect(JSON.stringify(byToken['token-b'])).not.toContain('invoices');
    expect([registered(core, 'dev_a'), registered(core, 'dev_b'), registered(core, 'dev_dead')]).toEqual([true, true, false]);

    core.services.push.notice(notice('n2', { kind: 'needs-you', text: 'Approval needed: send it?' }));
    await until(() => core.services.push.stats.sent === 4, 8000, 'the second notice');
    expect(calls).toEqual(['GET', 'POST', 'POST']);
    expect(google.sends.filter((s) => s.token === 'token-dead')).toHaveLength(1);
    expect(relay.stats().push).toMatchObject({ on: true, requests: 2, sent: 4, drop: 1 });
    expect(log.join('\n')).not.toMatch(/token-|invoices|Ada/);
  });

  it('goes on after the relay was restarted: its old nonce is refused and the new one used at once', async () => {
    const first = await startRelay({}, { push: sender() });
    const { core, calls } = computer(first.url);
    phone(core, 'dev_a', 'token-a');
    core.services.push.notice(notice('n1'));
    await until(() => core.services.push.stats.sent === 1, 8000, 'the first notice');
    const port = first.relay.port;
    await first.relay.close();
    const { Relay } = await import('../src/relay');
    const again = new Relay(first.relay.config, { push: sender() });
    await again.listen(port, '127.0.0.1');
    try {
      core.services.push.notice(notice('n2'));
      await until(() => core.services.push.stats.sent === 2, 8000, 'the second notice');
      expect(calls).toEqual(['GET', 'POST', 'POST', 'POST']);
      expect(core.services.push.stats).toMatchObject({ retried: 0, failed: 0 });
    } finally { await again.close(); }
  });

  it('is quiet with a relay that has no Firebase key, and with one that wants a pass it hasn’t got', async () => {
    for (const [relay, signedIn, calls1] of [
      [await startRelay({}, {}), true, ['GET']],
      [await startRelay({}, { push: sender() }), false, ['GET', 'POST']],
    ] as const) {
      const { core, calls } = computer(relay.url, signedIn);
      phone(core, 'dev_a', 'token-a');
      core.services.push.notice(notice('n1'));
      await until(() => core.services.push.stats.failed === 1, 8000, 'the refusal');
      for (const n of ['n2', 'n3', 'n4']) core.services.push.notice(notice(n));
      await new Promise((r) => setTimeout(r, 200));
      expect(calls).toEqual(calls1);
      expect(core.services.push.pending).toBe(0);
      expect(core.services.push.stats.retried).toBe(0);
      expect(registered(core, 'dev_a')).toBe(true);
    }
    expect(google.sends).toHaveLength(0);
  });
});
