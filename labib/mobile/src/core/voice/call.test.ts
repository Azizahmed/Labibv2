import { describe, expect, test } from 'vitest';
import type { Message } from '@appubot/protocol';
import { Call, type CallDeps, type CallState, type MicChunk } from './call';
import { Speaker, type Part, type SpeakerVoice } from './speaker';

const CHUNK = 1024;
const tick = () => new Promise((r) => setTimeout(r, 0));

/** what the computer answers `voice.speak` with when it can't speak (its `voice_unavailable`); null: it speaks */
let refuse: unknown = null;
const unavailable = (why: string) => Object.assign(new Error('Your voice minutes are used up.'), { code: 'voice_unavailable', data: { why } });

/** a voice that makes a clip at once and plays it in an instant, noting what it read */
function fakeVoice() {
  const made: Part[] = [];
  let listener: ((e: { clip: number; state: 'start' | 'level' | 'end' | 'error'; db: number }) => void) | null = null;
  let next = 1;
  const voice: SpeakerVoice = {
    make: async (p) => { made.push(p); if (refuse) throw refuse; return { clip: next++, durationMs: 500 }; },
    play: (clip) => { setTimeout(() => { listener?.({ clip, state: 'start', db: -20 }); listener?.({ clip, state: 'end', db: -100 }); }, 1); },
    drop: () => undefined,
    stop: () => undefined,
    duck: () => undefined,
    onPlayback: (fn) => { listener = fn; return () => { listener = null; }; },
  };
  return { voice, made };
}

/** speech: a loud tone the VAD calls speech; quiet: near silence it doesn't */
function chunk(speech: boolean, i: number): MicChunk {
  const pcm = new Int16Array(CHUNK);
  for (let k = 0; k < CHUNK; k++) pcm[k] = speech ? Math.round(3000 * Math.sin((i * CHUNK + k) / 7)) : (k % 2 ? 2 : -2);
  const db = speech ? -20.5 : -84;
  return { pcm, probs: [speech ? 0.95 : 0.02, speech ? 0.95 : 0.02], db };
}

function setup(hearText = 'What is two plus two?', over: Partial<CallDeps> = {}) {
  let clock = 1_000_000;
  let onChunk: ((c: MicChunk) => void) | null = null;
  const states: CallState[] = [];
  const heard: number[] = [];
  const sent: string[] = [];
  const logs: string[] = [];
  const messages = new Map<string, Message>();
  const { voice, made } = fakeVoice();
  const speaker = new Speaker(voice);
  const deps: CallDeps = {
    now: () => clock,
    sleep: async () => undefined,
    openMic: async (fn) => { onChunk = fn; },
    closeMic: () => { onChunk = null; },
    hear: async (pcm) => { heard.push(pcm.length); return hearText; },
    speaker,
    connected: () => true,
    send: async (text, threadId) => { sent.push(text); return { threadId: threadId ?? 't1', replyId: 'r1' }; },
    answer: async () => undefined,
    cancel: async () => undefined,
    message: (_t, id) => messages.get(id),
    openQuestion: () => null,
    prepare: async () => undefined,
    readingLanguage: () => 'en',
    careful: () => false,
    hearsWhole: () => false,
    readsFar: () => false,
    onState: (s) => states.push(s),
    log: (what, data) => logs.push(`${what} ${JSON.stringify(data ?? {})}`),
    ...over,
  };
  const call = new Call(deps, 'b1', 't1');
  const feed = async (speech: boolean, ms: number) => {
    const n = Math.round(ms / 64);
    for (let i = 0; i < n; i++) {
      clock += 64;
      onChunk?.(chunk(speech, i));
      await tick();
    }
  };
  const feedWith = async (make: (i: number) => MicChunk, ms: number) => {
    for (let i = 0; i < Math.round(ms / 64); i++) { clock += 64; onChunk?.(make(i)); await tick(); }
  };
  return { call, feed, feedWith, states, heard, sent, logs, messages, made, phase: () => call.state.phase };
}

describe('a call on the phone (the desktop’s voice mode loop)', () => {
  // LABIB: Jadawel 1171 #85
  test('words for a question the computer no longer has (Labib restarted since) go to the bot as a message', async () => {
    const answered: string[] = [];
    const t = setup('The office first', { openQuestion: () => ({ questionId: 'q_gone', messageId: 'r0' }), answer: async (_q, text) => { answered.push(text); return false; } });
    await t.call.start();
    await t.feed(false, 500);
    await t.feed(true, 1800);
    await t.feed(false, 2500);
    expect(answered).toEqual(['The office first']);
    expect(t.sent).toEqual(['The office first']);
    expect(t.phase()).toBe('thinking');
    t.call.end();
  });

  test('words for a question still waiting answer it, and nothing is sent', async () => {
    const answered: string[] = [];
    const t = setup('The office first', { openQuestion: () => ({ questionId: 'q_1', messageId: 'r0' }), answer: async (_q, text) => { answered.push(text); } });
    await t.call.start();
    await t.feed(false, 500);
    await t.feed(true, 1800);
    await t.feed(false, 2500);
    expect(answered).toEqual(['The office first']);
    expect(t.sent).toEqual([]);
    t.call.end();
  });

  // items 76 and 77: Labib's server speaks within the account's minutes; without it the call goes on by reading
  test('a reply the voice can’t speak still follows what was heard, and is written on the board with why', async () => {
    refuse = unavailable('allowance');
    let minutes = false;
    try {
      const t = setup('What is two plus two?', { canSpeak: () => minutes });
      await t.call.start();
      await t.feed(false, 500);
      await t.feed(true, 1800);
      await t.feed(false, 2500);
      // what was heard went to the agent as always
      expect(t.sent).toEqual(['What is two plus two?']);
      t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'streaming', parts: [{ type: 'text', text: 'Two plus two is four. And' }], createdAt: 2 } as Message);
      t.call.onConvo();
      await t.feed(false, 200);
      expect(t.call.state.unspoken).toEqual({ r1: 'allowance' });
      const asked = t.made.length;
      t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'complete', parts: [{ type: 'text', text: 'Two plus two is four. And four plus four is eight. And eight plus eight is sixteen.' }], createdAt: 2 } as Message);
      t.call.onConvo();
      await t.feed(false, 300);
      // the voice was asked once and never again for this reply; no red error, and the call listens again
      expect(t.made.length).toBe(asked);
      expect(t.call.state.error).toBeNull();
      expect(t.phase()).toBe('listening');

      // the minutes are still out: the next reply is written without asking the voice at all
      await t.feed(true, 1800);
      await t.feed(false, 2500);
      t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'complete', parts: [{ type: 'text', text: 'Two plus two is four. And four plus four is eight. And eight plus eight is sixteen. Anything else?' }], createdAt: 2 } as Message);
      t.call.onConvo();
      await t.feed(false, 200);
      expect(t.made.length).toBe(asked);
      t.call.end();
    } finally { refuse = null; }
  });

  test('a voice that can’t be reached is asked again on the next reply', async () => {
    refuse = unavailable('unreachable');
    try {
      const t = setup('Hello there my friend');
      await t.call.start();
      await t.feed(false, 500);
      await t.feed(true, 1800);
      await t.feed(false, 2500);
      t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'complete', parts: [{ type: 'text', text: 'Hello to you.' }], createdAt: 2 } as Message);
      t.call.onConvo();
      await t.feed(false, 200);
      expect(t.call.state.unspoken).toEqual({ r1: 'unreachable' });
      expect(t.logs.join('\n')).not.toMatch(/Hello to you/);
      t.call.end();
    } finally { refuse = null; }
  });

  test('silence is not a turn: nothing is heard or sent', async () => {
    const t = setup();
    await t.call.start();
    expect(t.phase()).toBe('listening');
    await t.feed(false, 3000);
    expect(t.sent).toEqual([]);
    t.call.end();
  });

  test('you speak, pause; your words go to the bot; its reply is read as it streams', async () => {
    const t = setup();
    await t.call.start();
    await t.feed(false, 500);
    await t.feed(true, 1800);
    expect(t.call.state.heard === '' || t.call.state.heard === 'What is two plus two?').toBe(true);
    await t.feed(false, 2500);
    expect(t.heard.length).toBeGreaterThan(0);
    expect(t.sent).toEqual(['What is two plus two?']);
    expect(t.phase()).toBe('thinking');

    // the reply streams in: its first sentence is read before the rest comes
    t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'streaming', parts: [{ type: 'text', text: 'Two plus two is four. And' }], createdAt: 2 } as Message);
    t.call.onConvo();
    await t.feed(false, 200);
    expect(t.made.map((p) => p.text)).toEqual(['Two plus two is four.']);
    t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'complete', parts: [{ type: 'text', text: 'Two plus two is four. And four plus four is eight.' }], createdAt: 2 } as Message);
    t.call.onConvo();
    await t.feed(false, 300);
    expect(t.made.map((p) => p.text).join(' ')).toBe('Two plus two is four. And four plus four is eight.');
    expect(t.made.every((p) => p.live && p.owner === 'r1')).toBe(true);
    // each reading names the call's bot, so the computer reads it in that bot's own voice (voice.speak's botId)
    expect(t.made.every((p) => p.botId === 'b1')).toBe(true);
    // all read: it listens again
    expect(t.phase()).toBe('listening');
    t.call.end();
  });

  test('the call logs timing and state, never what the person said or what the bot read', async () => {
    const t = setup('My account number is 12345');
    await t.call.start();
    await t.feed(false, 500);
    await t.feed(true, 1800);
    await t.feed(false, 2500);
    expect(t.sent).toEqual(['My account number is 12345']);
    t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'complete', parts: [{ type: 'text', text: 'Your balance is 900 riyals.' }], createdAt: 2 } as Message);
    t.call.onConvo();
    await t.feed(false, 300);
    expect(t.made.map((p) => p.text).join(' ')).toContain('balance');
    const all = t.logs.join('\n');
    expect(t.logs.some((l) => l.startsWith('turn end'))).toBe(true);
    expect(t.logs.some((l) => l.startsWith('reading'))).toBe(true);
    expect(all).not.toMatch(/account number|12345|balance|riyals|"text"/);
    t.call.end();
  });

  test('audio far fainter than a voice is never sent (the VAD heard speech, the samples are a hum)', async () => {
    const t = setup();
    await t.call.start();
    await t.feed(false, 500);
    await t.feedWith((i) => ({ ...chunk(true, i), pcm: new Int16Array(CHUNK).fill(3), db: -80 }), 1800);
    await t.feed(false, 2500);
    expect(t.sent).toEqual([]);
    t.call.end();
  });

  test('muting closes the microphone; ending stops everything', async () => {
    const t = setup();
    await t.call.start();
    t.call.setMuted(true);
    expect(t.call.state.muted).toBe(true);
    await t.feed(true, 1500);
    await t.feed(false, 2000);
    expect(t.sent).toEqual([]);
    t.call.end();
    expect(t.call.alive).toBe(false);
  });

  test('ends a turn after OPEN_END_QUIET_MS (650 ms) or MAX_OPEN_QUIET_MS (900 ms) with careful=true and hearsWhole=false, and reports timing', async () => {
    const timings: { sttMs: number | null; botMs: number | null; ttsMs: number | null }[] = [];
    const t = setup('مرحبا لبيب', {
      careful: () => true,
      hearsWhole: () => false,
      onTiming: (x) => timings.push(x),
    });
    await t.call.start();
    // Under MIN_SEGMENT_MS (no intermediate transcript yet -> last === null -> 650 ms)
    await t.feed(false, 128);
    await t.feed(true, 400);
    await t.feed(false, 512);
    expect(t.sent).toEqual([]);
    await t.feed(false, 256);
    expect(t.sent).toEqual(['مرحبا لبيب']);

    t.messages.set('r1', { id: 'r1', threadId: 't1', role: 'agent', status: 'complete', parts: [{ type: 'text', text: 'أهلاً بك، كيف أساعدك؟' }], createdAt: 2 } as Message);
    t.call.onConvo();
    await t.feed(false, 200);
    expect(timings).toHaveLength(1);
    expect(timings[0]!.sttMs).toBeGreaterThanOrEqual(0);
    expect(timings[0]!.botMs).toBeGreaterThanOrEqual(0);
    expect(timings[0]!.ttsMs).toBeGreaterThanOrEqual(0);

    // Over MIN_SEGMENT_MS (intermediate unpunctuated transcript -> capped at 900 ms instead of 1500 ms)
    await t.feed(true, 1200);
    await t.feed(false, 768);
    expect(t.sent).toHaveLength(1);
    await t.feed(false, 256);
    expect(t.sent).toHaveLength(2);
    t.call.end();
  });
});
