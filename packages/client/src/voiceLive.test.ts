// LABIB: a live call's line (`openVoiceLive`): the start frame, the wait for `ready`, refusals as the server's codes,
// frames handed on, and the hang-up.
import { describe, expect, it } from 'vitest';
import { CloudApi, CloudApiError } from './cloudApi';
import { voiceLiveUrl, type VoiceLiveSocket } from './voiceLive';

const allowance = { available: true, remainingSeconds: 900, free: { seconds: 900, usedSeconds: 0 }, bought: { seconds: 0, usedSeconds: 0 }, extraHour: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true } };

class Sock implements VoiceLiveSocket {
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  sent: any[] = [];
  closed = false;
  constructor(readonly url: string, readonly token: string) { queueMicrotask(() => this.onopen?.({})); }
  send(data: string): void { this.sent.push(JSON.parse(data)); }
  close(): void { this.closed = true; }
  say(f: object): void { this.onmessage?.({ data: JSON.stringify(f) }); }
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('openVoiceLive', () => {
  it('connects with the bearer apart from the address, starts, and hands frames on once ready', async () => {
    let sock!: Sock;
    const frames: any[] = [];
    const closes: (CloudApiError | null)[] = [];
    const api = new CloudApi({ baseUrl: 'https://cloud.test/', token: 'cs_test-0000' });
    const opening = api.voiceLive({ start: { language: 'ar', systemInstruction: 'You are Appu.' }, connect: (url, token) => (sock = new Sock(url, token)), onFrame: (f) => frames.push(f), onClose: (e) => closes.push(e) });
    await tick();
    expect(sock.url).toBe('wss://cloud.test/v1/voice/live');
    expect(sock.url).not.toContain('cs_test');
    expect(sock.token).toBe('cs_test-0000');
    expect(sock.sent).toEqual([{ type: 'start', language: 'ar', systemInstruction: 'You are Appu.' }]);
    sock.say({ type: 'ready', allowance });
    const line = await opening;
    expect(line.allowance.remainingSeconds).toBe(900);
    line.send({ type: 'audio', pcm: 'AAAA' });
    sock.say({ type: 'audio', pcm: 'AAAA', sampleRate: 24000 });
    sock.say({ type: 'something-newer' });
    sock.say({ type: 'interrupted' });
    expect(frames.map((f) => f.type)).toEqual(['audio', 'interrupted']);
    line.close();
    expect(sock.sent.at(-1)).toEqual({ type: 'stop' });
    sock.say({ type: 'ended', why: 'stopped', durationMs: 1200, allowance });
    sock.onclose?.({ code: 1000 });
    expect(closes).toEqual([null]);
    expect(voiceLiveUrl('http://127.0.0.1:8787')).toBe('ws://127.0.0.1:8787/v1/voice/live');
  });

  it('rejects with the server’s code when the call is refused, and tells a cut in the call', async () => {
    let sock!: Sock;
    const api = new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_test-0000' });
    const refused = api.voiceLive({ start: {}, connect: (u, t) => (sock = new Sock(u, t)), onFrame: () => undefined, onClose: () => undefined });
    await tick();
    sock.say({ type: 'error', code: 'voice_allowance_ended', message: 'Used up.' });
    await expect(refused).rejects.toMatchObject({ code: 'voice_allowance_ended', status: 402 });
    expect(sock.closed).toBe(true);
    await expect(new CloudApi({ baseUrl: 'https://cloud.test' }).voiceLive({ start: {}, onFrame: () => undefined, onClose: () => undefined })).rejects.toMatchObject({ code: 'unauthorized' });

    const closes: (CloudApiError | null)[] = [];
    const opening = api.voiceLive({ start: {}, connect: (u, t) => (sock = new Sock(u, t)), onFrame: () => undefined, onClose: (e) => closes.push(e) });
    await tick();
    sock.say({ type: 'ready', allowance });
    await opening;
    sock.say({ type: 'error', code: 'voice_allowance_ended', message: 'Used up.' });
    sock.onclose?.({ code: 4402 });
    expect(closes[0]).toMatchObject({ code: 'voice_allowance_ended' });
    // a line that just drops
    const dropped: (CloudApiError | null)[] = [];
    const again = api.voiceLive({ start: {}, connect: (u, t) => (sock = new Sock(u, t)), onFrame: () => undefined, onClose: (e) => dropped.push(e) });
    await tick();
    sock.say({ type: 'ready', allowance });
    await again;
    sock.onclose?.({ code: 1006 });
    expect(dropped[0]).toMatchObject({ code: 'network' });
  });
});
