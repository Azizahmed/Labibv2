import { describe, expect, it } from 'vitest';
import { FakeSpeechProvider } from '../src/adapters/speech/fake';
import { GeminiSpeechProvider, GEMINI_LIVE_PATH, GEMINI_READER, type LiveSocket } from '../src/adapters/speech/gemini';
import { SpeechError } from '../src/adapters/speech/types';
import { backendTokenFor } from '../src/context';
import type { VoiceUsageRow } from '../src/db/tables';
import { PLANS } from '../src/plans';
import { voiceCharge, voiceLeft, type VoiceGrants } from '../src/services/voice';
import { harness, subscribe } from './helpers';

/** a server whose speech is the fake: every reading lasts `seconds` */
async function speaking(seconds = 60, env: Record<string, string> = {}) {
  const speech = new FakeSpeechProvider();
  speech.seconds = seconds;
  const h = await harness(env, undefined, { speech });
  return { h, speech };
}
const say = (h: Awaited<ReturnType<typeof harness>>, token: string, text = 'مرحبا، كيف أساعدك اليوم؟') => h.call('POST', '/v1/voice/speak', { token, body: { text, language: 'ar' } });

describe('spoken replies: the allowance', () => {
  it('gives every account 15 free minutes once, and says what one more hour costs', async () => {
    const { h } = await speaking();
    const token = await h.signIn('you@example.com');
    const r = await h.call('GET', '/v1/voice/allowance', { token });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({
      available: true, remainingSeconds: 900, free: { seconds: 900, usedSeconds: 0 }, bought: { seconds: 0, usedSeconds: 0 },
      extraHour: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true },
    });
    expect((await h.call('GET', '/v1/voice/allowance')).status).toBe(401);
  });

  it('counts each reading’s seconds on the server, per account', async () => {
    const { h, speech } = await speaking(60);
    const a = await h.signIn('a@example.com');
    const b = await h.signIn('b@example.com');
    const r = await say(h, a);
    expect(r.status).toBe(200);
    expect(r.json.sampleRate).toBe(24_000);
    expect(r.json.durationMs).toBe(60_000);
    // 60 s of 16-bit samples at 24 kHz
    expect(Buffer.from(r.json.audio, 'base64').byteLength).toBe(60 * 24_000 * 2);
    expect(r.json.allowance.remainingSeconds).toBe(840);
    expect(speech.asked).toEqual([{ text: 'مرحبا، كيف أساعدك اليوم؟', language: 'ar' }]);
    await say(h, a);
    expect((await h.call('GET', '/v1/voice/allowance', { token: a })).json.free).toEqual({ seconds: 900, usedSeconds: 120 });
    // another account's minutes are its own
    expect((await h.call('GET', '/v1/voice/allowance', { token: b })).json.remainingSeconds).toBe(900);
  });

  it('stops speaking when the free minutes end, and never gives them again', async () => {
    const { h, speech } = await speaking(400);
    const token = await h.signIn('you@example.com');
    expect((await say(h, token)).json.allowance.remainingSeconds).toBe(500);
    expect((await say(h, token)).json.allowance.remainingSeconds).toBe(100);
    // the reading that passes the end is the last one: it takes what was left
    expect((await say(h, token)).json.allowance.remainingSeconds).toBe(0);
    const over = await say(h, token);
    expect(over.status).toBe(402);
    expect(over.json.error.code).toBe('voice_allowance_ended');
    expect(speech.asked.length).toBe(3);
    // a year on, signed in again: once per account
    h.advance(400 * 86_400_000);
    const later = await h.signIn('you@example.com');
    expect((await say(h, later)).status).toBe(402);
    expect((await h.call('GET', '/v1/voice/allowance', { token: later })).json.free).toEqual({ seconds: 900, usedSeconds: 900 });
  });

  it('counts two readings that end together', async () => {
    const { h } = await speaking(100);
    const token = await h.signIn('you@example.com');
    const [x, y] = await Promise.all([say(h, token), say(h, token)]);
    expect([x.status, y.status]).toEqual([200, 200]);
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.remainingSeconds).toBe(700);
  });

  it('refuses words that are too long or empty', async () => {
    const { h } = await speaking();
    const token = await h.signIn('you@example.com');
    expect((await h.call('POST', '/v1/voice/speak', { token, body: { text: 'x'.repeat(4001) } })).status).toBe(400);
    expect((await h.call('POST', '/v1/voice/speak', { token, body: { text: '   ' } })).status).toBe(400);
  });
});

describe('spoken replies: an extra hour', () => {
  it('sells one hour for SAR 10 through the checkout, and writes the purchase down once', async () => {
    const { h } = await speaking(900);
    const token = await h.signIn('you@example.com');
    await say(h, token);
    expect((await say(h, token)).status).toBe(402);
    const co = await h.call('POST', '/v1/voice/checkout', { token, body: {} });
    expect(co.status).toBe(200);
    expect(co.json.checkoutUrl).toMatch(/^https?:\/\//);
    const order = await h.ctx.repo.payments.get(co.json.sessionId);
    expect(order).toMatchObject({ purpose: 'voice_hour', amount: 1000, currency: 'SAR', status: 'pending', meta: { voiceSeconds: 3600 } });
    // not paid yet: nothing to speak with
    expect((await say(h, token)).status).toBe(402);
    expect((await h.pay(co.json.sessionId)).json).toEqual({ status: 'ok' });
    expect((await h.ctx.repo.payments.get(co.json.sessionId))!.status).toBe('approved');
    expect(await h.ctx.repo.voicePurchases.find({})).toMatchObject([{ id: co.json.sessionId, seconds: 3600, amount: 1000, currency: 'SAR' }]);
    // the gateway delivers again: still one hour
    await h.pay(co.json.sessionId);
    const al = await h.call('GET', '/v1/voice/allowance', { token });
    expect(al.json.bought).toEqual({ seconds: 3600, usedSeconds: 0 });
    expect(al.json.remainingSeconds).toBe(3600);
    expect((await say(h, token)).json.allowance.bought).toEqual({ seconds: 3600, usedSeconds: 900 });
  });

  it('adds nothing for an order the gateway declined, or one paid a different amount', async () => {
    const { h } = await speaking();
    const token = await h.signIn('you@example.com');
    const a = await h.call('POST', '/v1/voice/checkout', { token, body: {} });
    await h.pay(a.json.sessionId, { status: 'Declined' });
    const b = await h.call('POST', '/v1/voice/checkout', { token, body: {} });
    // a signed delivery that names another amount than the order's
    const w = h.payments.webhookForOrder({ orderId: b.json.sessionId, amountHalalas: 1, saveCard: false });
    expect((await h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body })).status).toBe(200);
    expect(await h.ctx.repo.voicePurchases.count({})).toBe(0);
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.bought.seconds).toBe(0);
  });
});

describe('spoken replies: when speech can’t be had', () => {
  it('answers voice_unavailable with speech turned off, and says so in the allowance', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.available).toBe(false);
    const r = await say(h, token);
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe('voice_unavailable');
  });

  it('counts nothing when the provider fails, and keeps its words in the log alone', async () => {
    const { h, speech } = await speaking();
    const token = await h.signIn('you@example.com');
    speech.failWith = new SpeechError('auth', 'API key not valid.');
    const r = await say(h, token);
    expect(r.status).toBe(503);
    expect(r.json.error).toEqual({ code: 'voice_unavailable', message: 'Spoken replies can’t be reached right now.' });
    expect(h.logs.some((l) => l.includes('fake couldn’t read aloud (auth): API key not valid.'))).toBe(true);
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.remainingSeconds).toBe(900);
  });

  it('needs GEMINI_API_KEY for SPEECH_PROVIDER=gemini, and refuses the fake in production', async () => {
    await expect(harness({ SPEECH_PROVIDER: 'gemini' })).rejects.toThrow(/GEMINI_API_KEY is required/);
    const { loadConfig } = await import('../src/config');
    expect(() => loadConfig({ NODE_ENV: 'production', SPEECH_PROVIDER: 'fake', SERVER_SECRET: 'x'.repeat(40), DATABASE_URL: 'postgres://x', CONNECT_TICKET_SECRET_HEX: 'a'.repeat(64), PAYMENT_PROVIDER: 'edfapay', EDFAPAY_API_KEY: 'sk-test-0000', EDFAPAY_WEBHOOK_SECRET: 'whsec-test-0000', COMPUTE_PROVIDER: 'cranl', CRANL_API_KEY: 'sk-test-0000' }))
      .toThrow(/SPEECH_PROVIDER=fake is for development only/);
  });
});

describe('spoken replies: a cloud computer speaks for its owner', () => {
  it('spends the owner’s minutes with the computer’s own token, and refuses a made-up one', async () => {
    const { h } = await speaking(60);
    const { token } = await subscribe(h);
    const computer = (await h.ctx.repo.computers.find({}))[0]!;
    const bk = backendTokenFor(h.ctx, computer.id);
    const r = await say(h, bk);
    expect(r.status).toBe(200);
    // Starter's two hours a month and the 15 free minutes, less the minute just read
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.remainingSeconds).toBe(7200 + 840);
    expect((await h.call('GET', '/v1/voice/allowance', { token: bk })).json.remainingSeconds).toBe(7200 + 840);
    expect((await say(h, `bk_${computer.id}.${'0'.repeat(48)}`)).status).toBe(401);
    // buying is the person's own act, never a computer's
    expect((await h.call('POST', '/v1/voice/checkout', { token: bk, body: {} })).status).toBe(401);
  });
});

describe('spoken replies: what pays for a reading', () => {
  const zero: VoiceUsageRow = { id: 'acc', freeUsedMs: 0, planUsedMs: 0, planWindowStart: null, boughtUsedMs: 0, updatedAt: 0 };
  const g: VoiceGrants = { freeMs: 900_000, planMs: 3_600_000, planWindowStart: 1000, boughtMs: 3_600_000 };

  it('spends the plan’s hours first, then the free minutes, then bought hours', () => {
    const a = { ...zero, ...voiceCharge(zero, g, 3_500_000) };
    expect(a).toMatchObject({ planUsedMs: 3_500_000, planWindowStart: 1000, freeUsedMs: 0, boughtUsedMs: 0 });
    const b = { ...a, ...voiceCharge(a, g, 600_000) };
    expect(b).toMatchObject({ planUsedMs: 3_600_000, freeUsedMs: 500_000, boughtUsedMs: 0 });
    const c = { ...b, ...voiceCharge(b, g, 1_000_000) };
    expect(c).toMatchObject({ freeUsedMs: 900_000, boughtUsedMs: 600_000 });
    expect(voiceLeft(c, g).total).toBe(3_000_000);
  });

  it('starts the plan’s count again in a new month, and never the free minutes', () => {
    const used = { ...zero, planUsedMs: 3_600_000, planWindowStart: 1000, freeUsedMs: 900_000 };
    expect(voiceLeft(used, g)).toMatchObject({ plan: 0, free: 0 });
    const next: VoiceGrants = { ...g, planWindowStart: 2000 };
    expect(voiceLeft(used, next)).toMatchObject({ plan: 3_600_000, free: 0 });
    expect(voiceCharge(used, next, 1000)).toMatchObject({ planUsedMs: 1000, planWindowStart: 2000, freeUsedMs: 900_000 });
  });

  it('includes hours of voice a month by the plan’s price: 2, 5, 10 and 20, a team plan’s as the personal plan of its price', () => {
    expect(Object.fromEntries(Object.values(PLANS).map((p) => [p.id, [p.monthly / 100, p.voiceHoursMonthly]]))).toEqual({
      starter: [89, 2], pro: [199, 5], max: [299, 10], ultra: [409, 20], team: [199, 5], business: [299, 10], scale: [409, 20],
    });
  });

  it('adds a paid plan’s hours to the free minutes, and spends them first', async () => {
    const { h } = await speaking(60);
    const { token } = await subscribe(h);
    const al = (await h.call('GET', '/v1/voice/allowance', { token })).json;
    expect(al.plan).toMatchObject({ seconds: 7200, usedSeconds: 0 });
    expect(al.remainingSeconds).toBe(7200 + 900);
    expect((await say(h, token)).json.allowance).toMatchObject({ plan: { usedSeconds: 60 }, free: { usedSeconds: 0 } });
    // the next month: the plan's hours are whole again
    h.advance(31 * 86_400_000);
    const later = (await h.call('GET', '/v1/voice/allowance', { token })).json;
    if (later.plan) expect(later.plan.usedSeconds).toBe(0);
  });

  it('gives Pro five hours a month', async () => {
    const { h } = await speaking(60);
    const { token } = await subscribe(h, 'pro@example.com', { plan: 'pro', interval: 'monthly' });
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json).toMatchObject({ plan: { seconds: 5 * 3600, usedSeconds: 0 }, remainingSeconds: 5 * 3600 + 900 });
  });
});

/** a paying team of Alice's (its owner) with Bob in it, and its computer's own token */
async function acme(h: Awaited<ReturnType<typeof harness>>, plan = 'team') {
  const alice = await h.signIn('alice@acme.test');
  const co = await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan, interval: 'monthly', members: 3, teamName: 'Acme' } });
  expect(co.status).toBe(200);
  await h.pay(co.json.sessionId);
  await h.work();
  const computer = (await h.ctx.repo.computers.find({ ownerKind: 'team' }))[0]!;
  const inv = await h.call('POST', `/v1/teams/${computer.ownerId}/invites`, { token: alice, body: { email: 'bob@acme.test' } });
  expect(inv.status).toBe(200);
  const bob = await h.signIn('bob@acme.test');
  expect((await h.call('POST', '/v1/invites/accept', { token: bob, body: { token: new URL(h.mail.invites.at(-1)!.link).searchParams.get('token') } })).status).toBe(200);
  return { alice, bob, computer, bk: backendTokenFor(h.ctx, computer.id) };
}
const allowance = async (h: Awaited<ReturnType<typeof harness>>, token: string) => (await h.call('GET', '/v1/voice/allowance', { token })).json;

describe('spoken replies: a team’s cloud computer', () => {
  it('speaks: the team’s plan gives the month’s hours, and nobody else’s minutes move', async () => {
    const { h } = await speaking(60);
    const { alice, bob, bk } = await acme(h);
    // Team is SAR 199, as Pro: 5 hours a month, with the owner's 15 free minutes behind them
    expect(await allowance(h, bk)).toMatchObject({ plan: { seconds: 5 * 3600, usedSeconds: 0 }, free: { seconds: 900, usedSeconds: 0 }, remainingSeconds: 5 * 3600 + 900 });
    const r = await say(h, bk);
    expect(r.status).toBe(200);
    expect(r.json.allowance).toMatchObject({ plan: { usedSeconds: 60 }, free: { usedSeconds: 0 }, remainingSeconds: 5 * 3600 + 900 - 60 });
    expect(await allowance(h, bk)).toMatchObject({ plan: { usedSeconds: 60 } });
    // the owner's own account has no plan of its own: its free minutes are untouched, and so are a member's
    const own = await allowance(h, alice);
    expect(own.plan).toBeUndefined();
    expect(own.remainingSeconds).toBe(900);
    expect((await allowance(h, bob)).remainingSeconds).toBe(900);
  });

  it('spends the team owner’s free minutes and bought hours once the plan’s hours are gone, never a member’s', async () => {
    const { h } = await speaking(60, { VOICE_FREE_SECONDS: '90' });
    const { alice, bob, bk, computer } = await acme(h);
    expect((await say(h, bk)).json.allowance).toMatchObject({ plan: { usedSeconds: 60 }, free: { usedSeconds: 0 } });
    // the month's five hours are nearly spent: 30 seconds are left of them
    await h.ctx.repo.voiceCharge(computer.ownerId, h.ctx.clock(), () => ({ planUsedMs: 5 * 3_600_000 - 30_000 }));
    // the next minute ends the plan's hours and passes into the owner's free minutes; the one after takes the rest of them
    expect((await say(h, bk)).json.allowance).toMatchObject({ plan: { usedSeconds: 5 * 3600 }, free: { usedSeconds: 30 }, remainingSeconds: 60 });
    expect((await say(h, bk)).json.allowance).toMatchObject({ plan: { usedSeconds: 5 * 3600 }, free: { usedSeconds: 90 }, remainingSeconds: 0 });
    expect((await allowance(h, alice)).free).toEqual({ seconds: 90, usedSeconds: 90 });
    expect((await allowance(h, bob)).remainingSeconds).toBe(90);
    const over = await say(h, bk);
    expect(over.status).toBe(402);
    expect(over.json.error.code).toBe('voice_allowance_ended');
    // an hour the owner buys is the team's computer's to speak with
    const co = await h.call('POST', '/v1/voice/checkout', { token: alice, body: {} });
    expect(co.status).toBe(200);
    await h.pay(co.json.sessionId);
    expect((await allowance(h, bk)).remainingSeconds).toBe(3600);
    expect((await say(h, bk)).json.allowance).toMatchObject({ bought: { seconds: 3600, usedSeconds: 60 }, remainingSeconds: 3540 });
    // the rows: the team's holds only the plan's month, the owner's only what the plan did not cover
    expect(await h.ctx.repo.voiceUsage.get(computer.ownerId)).toMatchObject({ planUsedMs: 5 * 3_600_000, freeUsedMs: 0, boughtUsedMs: 0 });
    expect(await h.ctx.repo.voiceUsage.get((await h.ctx.repo.accounts.one({ email: 'alice@acme.test' }))!.id)).toMatchObject({ planUsedMs: 0, planWindowStart: null, freeUsedMs: 90_000, boughtUsedMs: 60_000 });
  });

  it('keeps the owner’s own plan count apart from the team’s', async () => {
    const { h } = await speaking(60);
    const { alice, bk } = await acme(h);
    const co = await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan: 'starter', interval: 'monthly' } });
    expect(co.status).toBe(200);
    await h.pay(co.json.sessionId);
    await h.work();
    expect((await say(h, alice)).json.allowance).toMatchObject({ plan: { seconds: 2 * 3600, usedSeconds: 60 } });
    expect((await say(h, bk)).json.allowance).toMatchObject({ plan: { seconds: 5 * 3600, usedSeconds: 60 } });
    expect((await say(h, alice)).json.allowance).toMatchObject({ plan: { seconds: 2 * 3600, usedSeconds: 120 } });
    expect((await allowance(h, bk)).plan).toMatchObject({ usedSeconds: 60 });
  });

  it('finds the payer by ids on the server: a made-up token, a deleted team or a suspended owner speaks for no one, and a computer never buys', async () => {
    const { h } = await speaking(60);
    const { alice, bk, computer } = await acme(h);
    expect((await say(h, `bk_${computer.id}.${'0'.repeat(48)}`)).status).toBe(401);
    expect((await h.call('POST', '/v1/voice/checkout', { token: bk, body: {} })).status).toBe(401);
    // nothing the computer sends names the payer
    const named = await h.call('POST', '/v1/voice/speak', { token: bk, body: { text: 'hello', accountId: 'acc_someone_else', teamId: 'team_other' } });
    expect([200, 400]).toContain(named.status);
    expect((await allowance(h, alice)).remainingSeconds).toBe(900);
    const owner = (await h.ctx.repo.accounts.one({ email: 'alice@acme.test' }))!;
    await h.ctx.repo.accounts.update(owner.id, { suspended: true });
    expect((await say(h, bk)).status).toBe(401);
    await h.ctx.repo.accounts.update(owner.id, { suspended: false });
    expect((await say(h, bk)).status).toBe(200);
    await h.ctx.repo.teams.update(computer.ownerId, { deletedAt: h.ctx.clock() });
    expect((await say(h, bk)).status).toBe(401);
  });
});

/** a streamed reading's lines, read as they come; `stopAfter`: the app hangs up after that many audio lines */
async function stream(h: Awaited<ReturnType<typeof harness>>, token: string, o: { text?: string; stopAfter?: number } = {}) {
  const res = await h.app.request('/v1/voice/speak/stream', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ text: o.text ?? 'مرحبا، كيف أساعدك اليوم؟', language: 'ar' }) });
  const lines: any[] = [];
  if (res.status !== 200) return { status: res.status, lines, json: await res.json() as any };
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    rest += dec.decode(value, { stream: true });
    for (let nl = rest.indexOf('\n'); nl !== -1; nl = rest.indexOf('\n')) { lines.push(JSON.parse(rest.slice(0, nl))); rest = rest.slice(nl + 1); }
    if (o.stopAfter && lines.filter((l) => l.audio).length >= o.stopAfter) { await reader.cancel(); break; }
  }
  return { status: 200, lines, json: null as any };
}

describe('spoken replies: a reading streamed while it is made', () => {
  it('hands the audio on piece by piece, then counts the whole reading', async () => {
    const { h, speech } = await speaking(2);
    const token = await h.signIn('you@example.com');
    const r = await stream(h, token);
    expect(r.status).toBe(200);
    const audio = r.lines.filter((l) => l.audio);
    // 2 s in pieces of 100 ms, each whole samples at the voice's rate
    expect(audio.length).toBe(20);
    expect(audio.every((l) => l.sampleRate === 24_000 && Buffer.from(l.audio, 'base64').byteLength === 4800)).toBe(true);
    const last = r.lines.at(-1);
    expect(last).toMatchObject({ done: true, durationMs: 2000, timing: { warm: false } });
    expect(last.cut).toBeUndefined();
    expect(last.allowance.remainingSeconds).toBe(898);
    expect(speech.asked).toEqual([{ text: 'مرحبا، كيف أساعدك اليوم؟', language: 'ar' }]);
  });

  it('refuses before any audio exactly as the whole reading does: signed out, the minutes used up, speech off', async () => {
    const { h, speech } = await speaking(900);
    const token = await h.signIn('you@example.com');
    expect((await stream(h, 'cs_nobody')).status).toBe(401);
    await say(h, token);
    const over = await stream(h, token);
    expect(over.status).toBe(402);
    expect(over.json.error.code).toBe('voice_allowance_ended');
    expect(speech.asked.length).toBe(1);
    const off = await harness();
    const t2 = await off.signIn('you@example.com');
    const none = await stream(off, t2);
    expect(none.status).toBe(503);
    expect(none.json.error.code).toBe('voice_unavailable');
  });

  it('counts only what the voice had made when the app hung up (the person talked over the reply)', async () => {
    const { h, speech } = await speaking(60);
    // a slow voice: 100 ms of audio every 20 ms, so most of the minute is never made
    speech.delays = { openMs: 0, firstMs: 0, pace: 5 };
    const token = await h.signIn('you@example.com');
    const r = await stream(h, token, { stopAfter: 3 });
    expect(r.lines.filter((l) => l.audio).length).toBeGreaterThanOrEqual(3);
    // the server notices the hang-up, stops the voice and counts
    let used = 0;
    for (let i = 0; i < 50 && !used; i++) { await new Promise((res) => setTimeout(res, 20)); used = (await h.call('GET', '/v1/voice/allowance', { token })).json.free.usedSeconds; }
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThan(5);
    // and the place is free again: three more may run at once
    speech.delays = null;
    speech.seconds = 1;
    const again = await Promise.all([say(h, token), say(h, token), say(h, token)]);
    expect(again.map((x) => x.status)).toEqual([200, 200, 200]);
  });

  it('over real HTTP, as the server is served: the first audio arrives while the rest is made, and hanging up stops the voice', async () => {
    const { serve } = await import('@hono/node-server');
    const { h, speech } = await speaking(3);
    // 100 ms of audio every 50 ms: three seconds take a second and a half to make
    speech.delays = { openMs: 0, firstMs: 0, pace: 2 };
    const token = await h.signIn('you@example.com');
    const server = serve({ fetch: h.app.fetch, port: 0, hostname: '127.0.0.1' });
    try {
      await new Promise<void>((res) => server.once('listening', () => res()));
      const port = (server.address() as { port: number }).port;
      const ask = (signal?: AbortSignal) => fetch(`http://127.0.0.1:${port}/v1/voice/speak/stream`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ text: 'مرحبا', language: 'ar' }), ...(signal ? { signal } : {}) });
      const t0 = Date.now();
      const res = await ask();
      expect(res.headers.get('content-type')).toContain('application/x-ndjson');
      const reader = res.body!.getReader();
      const first = await reader.read();
      const firstAt = Date.now() - t0;
      expect(new TextDecoder().decode(first.value)).toContain('"audio"');
      for (;;) { if ((await reader.read()).done) break; }
      const allAt = Date.now() - t0;
      expect(firstAt).toBeLessThan(600);
      expect(allAt).toBeGreaterThan(1200);
      expect((await h.call('GET', '/v1/voice/allowance', { token })).json.free.usedSeconds).toBe(3);
      // the app hangs up after the first piece: the voice stops, and far less than three seconds more is counted
      const stop = new AbortController();
      const cut = await ask(stop.signal);
      await cut.body!.getReader().read();
      stop.abort();
      let used = 3;
      for (let i = 0; i < 40 && used === 3; i++) { await new Promise((r) => setTimeout(r, 25)); used = (await h.call('GET', '/v1/voice/allowance', { token })).json.free.usedSeconds; }
      expect(used).toBeGreaterThan(3);
      expect(used).toBeLessThan(4.5);
    } finally { server.close(); }
  });

  it('says so in a line when the voice fails after the stream began', async () => {
    const { h, speech } = await speaking(2);
    const token = await h.signIn('you@example.com');
    speech.failWith = new SpeechError('server', 'overloaded');
    const r = await stream(h, token);
    expect(r.status).toBe(200);
    expect(r.lines).toEqual([{ error: { code: 'voice_unavailable', message: expect.any(String) } }]);
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.free.usedSeconds).toBe(0);
  });

  it('reads in the agent’s voice when one is asked for, and in the server’s own when the provider refuses it (feedback 2026-12-20 #8)', async () => {
    const { h, speech } = await speaking(2);
    const token = await h.signIn('you@example.com');
    expect((await h.call('POST', '/v1/voice/speak', { token, body: { text: 'Hello', language: 'en', voice: 'Varo' } })).status).toBe(200);
    expect(speech.asked.at(-1)).toMatchObject({ voice: 'Varo' });
    speech.refusesVoices = ['Varo'];
    expect((await h.call('POST', '/v1/voice/speak', { token, body: { text: 'Hello', language: 'en', voice: 'Varo' } })).status).toBe(200);
    expect(speech.asked.at(-1)!.voice).toBeUndefined();
    expect((await h.call('POST', '/v1/voice/speak', { token, body: { text: 'Hello', voice: 'not a voice!' } })).status).toBe(400);
  });

  it('gets the voice ready when a call starts, for an account with minutes left, and counts nothing', async () => {
    const { h, speech } = await speaking(900);
    const token = await h.signIn('you@example.com');
    expect((await h.call('POST', '/v1/voice/warm', { token, body: { language: 'ar' } })).json).toEqual({ ok: true });
    expect(speech.warmed).toEqual(['ar']);
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.free.usedSeconds).toBe(0);
    expect((await h.call('POST', '/v1/voice/warm', { body: {} })).status).toBe(401);
    // the minutes are gone: nothing is made ready for a reading that would be refused
    await say(h, token);
    await h.call('POST', '/v1/voice/warm', { token, body: { language: 'ar' } });
    expect(speech.warmed).toEqual(['ar']);
  });
});

/** a socket that answers as Google's Live API pages say it does */
class ScriptedSocket implements LiveSocket {
  binaryType = '';
  onopen: LiveSocket['onopen'] = null;
  onmessage: LiveSocket['onmessage'] = null;
  onerror: LiveSocket['onerror'] = null;
  onclose: LiveSocket['onclose'] = null;
  sent: any[] = [];
  closed = false;
  constructor(readonly url: string, private script: (s: ScriptedSocket, m: any) => void) { queueMicrotask(() => this.onopen?.({})); }
  send(data: string): void { const m = JSON.parse(data); this.sent.push(m); queueMicrotask(() => this.script(this, m)); }
  close(): void { this.closed = true; }
  /** a server message, as a binary frame (what Google sends) */
  answer(m: object): void { this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(m)).buffer }); }
}
const KEY = 'sk-test-0000-not-a-real-key';
const audio = (samples: number[]) => ({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.from(new Int16Array(samples).buffer).toString('base64') } }] } } });

describe('spoken replies: Google Gemini 4 Live (against a scripted socket; not checked live)', () => {
  const provider = (script: (s: ScriptedSocket, m: any) => void, sockets: ScriptedSocket[] = [], timeoutMs = 2000) => new GeminiSpeechProvider({
    apiKey: KEY, model: 'gemini-4-live', voice: 'Sulafat', baseUrl: 'https://generativelanguage.googleapis.com', timeoutMs,
    connect: (url) => { const s = new ScriptedSocket(url, script); sockets.push(s); return s; },
  });

  it('defaults GEMINI_VOICE to Sulafat (Warm) and reads Arabic in a warm, brisk Saudi white Arabic tone', async () => {
    const { loadConfig } = await import('../src/config');
    const def = loadConfig({ MEMORY_DB: '1' });
    expect(def.GEMINI_VOICE).toBe('Sulafat');
    expect(loadConfig({ MEMORY_DB: '1', GEMINI_VOICE: 'Puck' }).GEMINI_VOICE).toBe('Puck');
    expect(GEMINI_READER).toContain('word for word');
    expect(GEMINI_READER).toContain('Never answer it');
    expect(GEMINI_READER).toContain('Saudi white Arabic');
    expect(GEMINI_READER).toContain('اللهجة السعودية البيضاء');
    expect(GEMINI_READER).toMatch(/brisk/i);
    expect(GEMINI_READER).toMatch(/warm/i);
    expect(GEMINI_READER).toMatch(/English/i);
  });

  it('sets up gemini-4-live for audio, sends the words as one turn, and joins the audio that comes back', async () => {
    const sockets: ScriptedSocket[] = [];
    const p = provider((s, m) => {
      if (m.setup) s.answer({ setupComplete: {} });
      if (m.clientContent) { s.answer(audio([1, 2, 3])); s.answer(audio([4, 5])); s.answer({ serverContent: { turnComplete: true } }); }
    }, sockets);
    const out = await p.speak({ text: 'مرحبا بك في لبيب', language: 'ar' });
    expect(out.sampleRate).toBe(24_000);
    expect([...new Int16Array(out.pcm.buffer, out.pcm.byteOffset, out.pcm.byteLength / 2)]).toEqual([1, 2, 3, 4, 5]);
    const s = sockets[0]!;
    expect(s.url).toBe(`wss://generativelanguage.googleapis.com${GEMINI_LIVE_PATH}?key=${KEY}`);
    expect(s.sent[0].setup).toMatchObject({
      model: 'models/gemini-4-live',
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Sulafat' } }, languageCode: 'ar' } },
      systemInstruction: { parts: [{ text: GEMINI_READER }] },
    });
    expect(s.sent[1]).toEqual({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'مرحبا بك في لبيب' }] }], turnComplete: true } });
    expect(s.closed).toBe(true);
  });

  // LABIB: feedback 2026-12-20 #8: a male agent's replies read as Varo, a female one's in the server's own voice
  it('reads in the voice a reading asks for, and keeps a session ahead for that voice apart', async () => {
    const sockets: ScriptedSocket[] = [];
    const p = provider((s, m) => {
      if (m.setup) s.answer({ setupComplete: {} });
      if (m.clientContent) { s.answer(audio([1])); s.answer({ serverContent: { turnComplete: true } }); }
    }, sockets);
    await p.speak({ text: 'hello', language: 'en', voice: 'Varo' });
    expect(sockets[0]!.sent[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Varo');
    const out = await p.speak({ text: 'hello again', language: 'en' });
    expect(out.timing!.warm).toBe(false);
    const own = sockets.find((s) => s.sent[1]?.clientContent?.turns[0].parts[0].text === 'hello again')!;
    expect(own.sent[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Sulafat');
  });

  it('sorts a refused key as auth and never repeats the key', async () => {
    const p = provider((s, m) => { if (m.setup) s.answer({ error: { code: 400, status: 'INVALID_ARGUMENT', message: `API key not valid: ${KEY}. Pass a valid API key.` } }); });
    const e = await p.speak({ text: 'hello' }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SpeechError);
    expect((e as SpeechError).kind).toBe('auth');
    expect((e as SpeechError).message).not.toContain(KEY);
  });

  it('sorts a session closed for quota, and one that goes quiet', async () => {
    const quota = provider((s, m) => { if (m.setup) s.onclose?.({ code: 1011, reason: 'You exceeded your current quota' }); });
    expect(await quota.speak({ text: 'hello' }).catch((x: SpeechError) => x.kind)).toBe('quota');
    const silent = provider(() => undefined, [], 40);
    expect(await silent.speak({ text: 'hello' }).catch((x: SpeechError) => x.kind)).toBe('timeout');
    const empty = provider((s, m) => { if (m.setup) s.answer({ setupComplete: {} }); if (m.clientContent) s.answer({ serverContent: { turnComplete: true } }); });
    expect(await empty.speak({ text: 'hello' }).catch((x: SpeechError) => x.kind)).toBe('reply');
  });
  it('hands each piece of audio on as Google sends it, before the turn is complete', async () => {
    let more: (() => void) | undefined;
    const p = provider((s, m) => {
      if (m.setup) s.answer({ setupComplete: {} });
      if (m.clientContent) { s.answer(audio([1, 2])); more = () => { s.answer(audio([3])); s.answer({ serverContent: { turnComplete: true } }); }; }
    });
    const got: number[][] = [];
    const reading = p.speak({ text: 'hello', language: 'en' }, { onAudio: (pcm) => got.push([...new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength))]) });
    await new Promise((r) => setTimeout(r, 10));
    // the first piece is out while Google still speaks
    expect(got).toEqual([[1, 2]]);
    more!();
    const out = await reading;
    expect(got).toEqual([[1, 2], [3]]);
    expect(out.cut).toBeUndefined();
    expect(out.timing).toMatchObject({ warm: false });
    expect(out.timing!.firstMs).not.toBeNull();
  });

  it('reads on a session set up ahead of time: the words go at once, and another is made ready for the next sentence', async () => {
    const sockets: ScriptedSocket[] = [];
    const p = provider((s, m) => {
      if (m.setup) s.answer({ setupComplete: {} });
      if (m.clientContent) { s.answer(audio([7])); s.answer({ serverContent: { turnComplete: true } }); }
    }, sockets);
    p.warm('ar');
    await new Promise((r) => setTimeout(r, 5));
    expect(sockets.length).toBe(1);
    expect(sockets[0]!.sent.map((m) => Object.keys(m)[0])).toEqual(['setup']);
    const out = await p.speak({ text: 'أهلا', language: 'ar' });
    expect(out.timing!.warm).toBe(true);
    // the waiting session read it (one turn, then closed), and the next one is already being set up
    expect(sockets[0]!.sent[1]).toEqual({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'أهلا' }] }], turnComplete: true } });
    expect(sockets[0]!.closed).toBe(true);
    expect(sockets.length).toBe(2);
    const next = await p.speak({ text: 'ثانيا', language: 'ar' });
    expect(next.timing!.warm).toBe(true);
    expect(sockets[1]!.sent[1].clientContent.turns[0].parts[0].text).toBe('ثانيا');
    // a session never reads two turns: no reading carries another's words
    expect(sockets.every((s) => s.sent.filter((m) => m.clientContent).length <= 1)).toBe(true);
    // another language has no session waiting
    expect((await p.speak({ text: 'hello', language: 'en' })).timing!.warm).toBe(false);
  });

  it('opens a fresh session when the one that waited has gone stale', async () => {
    const sockets: ScriptedSocket[] = [];
    const p = provider((s, m) => {
      if (m.setup) s.answer({ setupComplete: {} });
      // the first session (the one that waited) breaks off when given its words
      if (m.clientContent && s === sockets[0]) s.onclose?.({ code: 1006 });
      else if (m.clientContent) { s.answer(audio([9])); s.answer({ serverContent: { turnComplete: true } }); }
    }, sockets);
    p.warm('ar');
    await new Promise((r) => setTimeout(r, 5));
    const out = await p.speak({ text: 'أهلا', language: 'ar' });
    expect([...new Int16Array(out.pcm.buffer, out.pcm.byteOffset, out.pcm.byteLength / 2)]).toEqual([9]);
    expect(out.timing!.warm).toBe(false);
  });

  it('stops when told to, and answers with what was made until then', async () => {
    const sockets: ScriptedSocket[] = [];
    const p = provider((s, m) => {
      if (m.setup) s.answer({ setupComplete: {} });
      if (m.clientContent) s.answer(audio([1, 2, 3]));
    }, sockets);
    const stop = new AbortController();
    const reading = p.speak({ text: 'a long reply' }, { signal: stop.signal });
    await new Promise((r) => setTimeout(r, 10));
    stop.abort();
    const out = await reading;
    expect(out.cut).toBe(true);
    expect(out.pcm.byteLength).toBe(6);
    expect(sockets[0]!.closed).toBe(true);
    // stopped before any audio: nothing to answer with
    const none = new AbortController();
    const quiet = provider((s, m) => { if (m.setup) s.answer({ setupComplete: {} }); });
    const r2 = quiet.speak({ text: 'x' }, { signal: none.signal }).catch((x: SpeechError) => x.kind);
    await new Promise((r) => setTimeout(r, 10));
    none.abort();
    expect(await r2).toBe('rejected');
  });
});
