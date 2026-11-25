/**
 * What the relay (labib/relay) asks of this server (docs/PLAN.md, 5.4): the computer's own call for a relay pass tells
 * the server which room is its; a phone joining that room while the computer is paused makes the relay ask
 * `POST /v1/relay/wake`, and the computer is woken. The relay's secret is the only way in.
 */
import { describe, expect, it } from 'vitest';
import { CloudComputerSchema, createIdentity, roomIdForPublicKey, toBase64Url } from '@appubot/protocol';
import { backendTokenFor } from '../src/context';
import { MINUTE } from '../src/util';
import { harness, subscribe, type Harness } from './helpers';

const RELAY_TOKEN = 'relay-token-relay-token-relay-token-01';
const computerRow = async (h: Harness) => (await h.ctx.repo.computers.find())[0]!;
const view = async (h: Harness, token: string) => CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json);
const wake = (h: Harness, room: string, token: string | null = RELAY_TOKEN) => h.call('POST', '/v1/relay/wake', { ...(token ? { token } : {}), body: { room } });

/** a subscribed account whose computer has a relay room (it asked for a pass with its backend token) and has gone to sleep */
async function sleeper(env: Record<string, string> = {}) {
  const h = await harness({ RELAY_TOKEN, IDLE_MINUTES: '15', ...env });
  const { token } = await subscribe(h);
  const id = createIdentity();
  const room = roomIdForPublicKey(id.edPublic);
  const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
  const t = await h.call('POST', '/v1/connect/ticket', { token: bk, body: { publicKey: toBase64Url(id.edPublic) } });
  expect(t.status).toBe(200);
  h.advance(20 * MINUTE);
  await h.worker.schedule(); await h.work();
  expect((await view(h, token)).state).toBe('asleep');
  return { h, token, room, id };
}

describe('POST /v1/relay/wake', () => {
  it('wakes the computer of a room the relay says a phone joined, once', async () => {
    const { h, token, room } = await sleeper();
    const r = await wake(h, room);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, state: 'waking', woke: true });
    expect((await view(h, token)).state).toBe('waking');
    // asked again while it wakes: nothing more is queued
    const again = await wake(h, room);
    expect(again.json).toMatchObject({ ok: true, state: 'waking', woke: false });
    await h.work();
    expect((await view(h, token)).state).toBe('running');
    expect([...h.compute.boxes.values()][0]!.status).toBe('running');
    expect((await h.ctx.repo.accessLog.find({ action: 'instance.wake' })).length).toBe(1);
    // and a running computer is left alone
    expect((await wake(h, room)).json).toEqual({ ok: true, state: 'running', woke: false });
  });

  it('is closed to anyone without the relay’s secret, and without one set', async () => {
    const { h, room } = await sleeper();
    expect((await wake(h, room, null)).status).toBe(401);
    expect((await wake(h, room, 'x'.repeat(40))).status).toBe(401);
    // a person's own session is not the relay
    const token = await h.signIn('other@example.com');
    expect((await wake(h, room, token)).status).toBe(401);
    expect((await h.call('GET', '/v1/computer', { token })).status).toBe(200);
    const closed = await harness();
    expect((await wake(closed, room, RELAY_TOKEN)).status).toBe(404);
  });

  it('refuses a room that isn’t one, and says nothing was found for a room nobody owns', async () => {
    const { h } = await sleeper();
    expect((await wake(h, 'not-a-room')).status).toBe(400);
    const stranger = roomIdForPublicKey(createIdentity().edPublic);
    const r = await wake(h, stranger);
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('not_found');
  });

  it('never wakes a computer that may not run (on hold, ended, suspended)', async () => {
    const { h, room } = await sleeper();
    const c = await computerRow(h);
    for (const [state, code] of [['on-hold', 'on_hold'], ['export-only', 'export_only'], ['suspended', 'suspended']] as const) {
      await h.ctx.repo.computers.update(c.id, { state });
      const r = await wake(h, room);
      expect(r.status, state).toBe(409);
      expect(r.json.error.code, state).toBe(code);
      expect((await computerRow(h)).state).toBe(state);
    }
    await h.ctx.repo.computers.update(c.id, { state: 'deleted' });
    expect((await wake(h, room)).status).toBe(404);
  });

  it('counts wrong secrets and slows them down', async () => {
    const { h, room } = await sleeper();
    let last = 0;
    for (let i = 0; i < 35; i++) last = (await wake(h, room, 'y'.repeat(40))).status;
    expect(last).toBe(429);
    // the right one still works (the limit is for wrong guesses only)
    expect((await wake(h, room)).status).toBe(200);
  });
});

describe('the room a computer asked a pass for', () => {
  it('is kept per computer, follows a changed key, and a person’s own pass records nothing', async () => {
    const h = await harness({ RELAY_TOKEN });
    const { token } = await subscribe(h);
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    const a = createIdentity();
    const b = createIdentity();
    // a Mac asking with its session (not a cloud computer) has no room here: nothing to wake
    await h.call('POST', '/v1/connect/ticket', { token, body: { publicKey: toBase64Url(a.edPublic) } });
    expect(await h.ctx.repo.relayRooms.count()).toBe(0);
    await h.call('POST', '/v1/connect/ticket', { token: bk, body: { publicKey: toBase64Url(a.edPublic) } });
    await h.call('POST', '/v1/connect/ticket', { token: bk, body: { publicKey: toBase64Url(a.edPublic) } });
    expect((await h.ctx.repo.relayRooms.find()).map((r) => r.id)).toEqual([roomIdForPublicKey(a.edPublic)]);
    await h.call('POST', '/v1/connect/ticket', { token: bk, body: { publicKey: toBase64Url(b.edPublic) } });
    expect((await h.ctx.repo.relayRooms.find()).map((r) => r.id)).toEqual([roomIdForPublicKey(b.edPublic)]);
  });
});
