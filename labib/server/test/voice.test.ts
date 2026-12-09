import { describe, expect, it } from 'vitest';
import { FakeSpeechProvider } from '../src/adapters/speech/fake';
import { GeminiSpeechProvider, GEMINI_LIVE_PATH, type LiveSocket } from '../src/adapters/speech/gemini';
import { SpeechError } from '../src/adapters/speech/types';
import { backendTokenFor } from '../src/context';
import type { VoiceUsageRow } from '../src/db/tables';
import { PLANS, VOICE_HOURS_UNDECIDED } from '../src/plans';
import { voiceCharge, voiceLeft, type VoiceGrants } from '../src/services/voice';
import { harness, subscribe } from './helpers';

/** a server whose speech is the fake: every reading lasts `seconds` */
async function speaking(seconds = 60, env: Record<string, string> = {}) {
  const speech = new FakeSpeechProvider();
  speech.seconds = seconds;
  const h = await harness(env, undefined, { speech });
  return { h, speech };
}
const say = (h: Awaited<ReturnType<typeof harness>>, token: string, text = 'مرحبًا، كيف أساعدك اليوم؟') => h.call('POST', '/v1/voice/speak', { token, body: { text, language: 'ar' } });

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
    expect(speech.asked).toEqual([{ text: 'مرحبًا، كيف أساعدك اليوم؟', language: 'ar' }]);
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
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.remainingSeconds).toBe(840);
    expect((await h.call('GET', '/v1/voice/allowance', { token: bk })).json.remainingSeconds).toBe(840);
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

  it('holds the hours per plan as a setting the owner has not decided yet', () => {
    // a placeholder on purpose: this test changes with the owner's decision
    expect(VOICE_HOURS_UNDECIDED).toBe(0);
    for (const p of Object.values(PLANS)) expect(p.voiceHoursMonthly).toBe(VOICE_HOURS_UNDECIDED);
  });

  it('adds a paid plan’s hours once a plan has any', async () => {
    const before = PLANS.starter.voiceHoursMonthly;
    PLANS.starter.voiceHoursMonthly = 2;
    try {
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
    } finally { PLANS.starter.voiceHoursMonthly = before; }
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
    apiKey: KEY, model: 'gemini-4-live', voice: 'Kore', baseUrl: 'https://generativelanguage.googleapis.com', timeoutMs,
    connect: (url) => { const s = new ScriptedSocket(url, script); sockets.push(s); return s; },
  });

  it('sets up gemini-4-live for audio, sends the words as one turn, and joins the audio that comes back', async () => {
    const sockets: ScriptedSocket[] = [];
    const p = provider((s, m) => {
      if (m.setup) s.answer({ setupComplete: {} });
      if (m.clientContent) { s.answer(audio([1, 2, 3])); s.answer(audio([4, 5])); s.answer({ serverContent: { turnComplete: true } }); }
    }, sockets);
    const out = await p.speak({ text: 'مرحبًا بك في لبيب', language: 'ar' });
    expect(out.sampleRate).toBe(24_000);
    expect([...new Int16Array(out.pcm.buffer, out.pcm.byteOffset, out.pcm.byteLength / 2)]).toEqual([1, 2, 3, 4, 5]);
    const s = sockets[0]!;
    expect(s.url).toBe(`wss://generativelanguage.googleapis.com${GEMINI_LIVE_PATH}?key=${KEY}`);
    expect(s.sent[0].setup).toMatchObject({
      model: 'models/gemini-4-live',
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }, languageCode: 'ar' } },
    });
    expect(s.sent[1]).toEqual({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'مرحبًا بك في لبيب' }] }], turnComplete: true } });
    expect(s.closed).toBe(true);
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
});
