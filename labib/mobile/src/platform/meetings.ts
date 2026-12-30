/**
 * Live in-person meeting capture on the phone: runs turn-based transcription on-device (TinyASR on Android,
 * `platform/voice.ts` `hear()`) inside a sequential promise chain so audio never leaves the device and native calls
 * never overlap. Only plain-text segments are persisted to the paired computer (`meetings.append`).
 */
import { newId, type MeetingLanguage, type MeetingSegment } from '@appubot/protocol';
import { isConnected } from '../core/conn';
import { PhoneMeetingTurnBuffer } from '../core/meetings';
import { createStore } from '../core/observable';
import {
  appendPhoneMeeting,
  finishPhoneMeeting,
  holdComputer,
  model,
  startPhoneMeeting,
  summarizePhoneMeeting,
} from './app';
import { endAudioSession, hear, openMic, type MicChunk } from './voice';

export interface LivePhoneMeeting {
  meetingId: string;
  title: string;
  botId: string;
  botName: string;
  threadId?: string;
  language: MeetingLanguage;
  status: 'starting' | 'listening' | 'paused' | 'ending';
  startedAt: number;
  elapsedMs: number;
  level: number;
  transcribing: boolean;
  segments: MeetingSegment[];
  error?: string;
}

export const liveMeetingStore = createStore<LivePhoneMeeting | null>(null);

// Never switch computers while a meeting is actively being captured.
holdComputer(() => !!liveMeetingStore.get());

let closeMic: (() => void) | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let turnBuffer = new PhoneMeetingTurnBuffer();
let work: Promise<void> = Promise.resolve();
let activeRun = 0;
let accumulatedMs = 0;
let segmentStartedAt = 0;
let pendingTurns = 0;
const loud = { floor: -60 };

const patchLive = (fn: (s: LivePhoneMeeting) => LivePhoneMeeting) => {
  liveMeetingStore.set((s) => (s ? fn(s) : s));
};

function currentElapsedMs(): number {
  const s = liveMeetingStore.get();
  if (!s) return 0;
  if (s.status === 'listening' && segmentStartedAt > 0) {
    return accumulatedMs + Math.max(0, Date.now() - segmentStartedAt);
  }
  return accumulatedMs;
}

function stopTimer(): void {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
}

function startTimer(): void {
  stopTimer();
  segmentStartedAt = Date.now();
  tickTimer = setInterval(() => {
    const elapsedMs = currentElapsedMs();
    patchLive((s) => (s.status === 'listening' ? { ...s, elapsedMs } : s));
  }, 1000);
}

function stopMicOnly(): void {
  if (closeMic) {
    try { closeMic(); } catch { /* ignore */ }
    closeMic = null;
  }
}

function enqueueTurn(
  runId: number,
  meetingId: string,
  language: MeetingLanguage,
  turn: { startMs: number; endMs: number; pcm: Int16Array },
): void {
  pendingTurns++;
  patchLive((s) => ({ ...s, transcribing: true }));
  const forcedLang = language === 'auto' ? undefined : language;
  work = work
    .then(async () => {
      if (runId !== activeRun) return;
      const raw = await hear(turn.pcm, 60_000, forcedLang).catch(() => '');
      if (runId !== activeRun) return;
      const text = raw.trim();
      if (!text) return;
      const seg: MeetingSegment = {
        id: newId('seg'),
        atMs: turn.startMs,
        speaker: 'room',
        text,
        ...(forcedLang ? { lang: forcedLang } : {}),
      };
      patchLive((s) => (s.meetingId === meetingId ? { ...s, segments: [...s.segments, seg] } : s));
      await appendPhoneMeeting(meetingId, [seg]).catch(() => false);
    })
    .finally(() => {
      pendingTurns = Math.max(0, pendingTurns - 1);
      if (runId === activeRun && pendingTurns === 0) {
        patchLive((s) => ({ ...s, transcribing: false }));
      }
    });
}

async function openMeetingMic(runId: number, meetingId: string, language: MeetingLanguage): Promise<() => void> {
  const onChunk = (c: MicChunk) => {
    if (runId !== activeRun) return;
    const s = liveMeetingStore.get();
    if (!s || s.status !== 'listening') return;
    const x = Math.max(0, Math.min(1, (c.db - loud.floor - 6) / 30));
    loud.floor = c.db < loud.floor ? c.db : Math.min(-25, loud.floor + 0.08);
    const level = x * x;
    const elapsedMs = currentElapsedMs();
    patchLive((cur) => ({ ...cur, level, elapsedMs }));
    const turn = turnBuffer.push(c.pcm, c.probs, elapsedMs);
    if (turn) enqueueTurn(runId, meetingId, language, turn);
  };
  try {
    return await openMic('dictation', onChunk, { vad: true });
  } catch (e) {
    // Offline without Silero VAD downloaded yet: fall back to RMS-based turn detection.
    if ((e as { code?: string } | null)?.code === 'vad') {
      return await openMic('dictation', onChunk, { vad: false });
    }
    throw e;
  }
}

export type StartLiveMeetingResult =
  | { ok: true; meetingId: string }
  | { ok: false; code: 'already_live' | 'not_connected' | 'unavailable' | 'mic_failed' | 'failed' };

export async function startLivePhoneMeeting(opts: {
  botId: string;
  botName: string;
  threadId?: string;
  title: string;
  language: MeetingLanguage;
}): Promise<StartLiveMeetingResult> {
  if (liveMeetingStore.get()) return { ok: false, code: 'already_live' };
  if (!isConnected(model.get().conn)) return { ok: false, code: 'not_connected' };

  const meeting = await startPhoneMeeting({
    title: opts.title.trim() || undefined,
    mode: 'in-person',
    language: opts.language,
    botId: opts.botId,
    ...(opts.threadId ? { threadId: opts.threadId } : {}),
  });
  if (!meeting) {
    return { ok: false, code: model.get().meetings.unavailable ? 'unavailable' : 'failed' };
  }

  const runId = ++activeRun;
  turnBuffer = new PhoneMeetingTurnBuffer();
  accumulatedMs = 0;
  segmentStartedAt = 0;
  pendingTurns = 0;
  work = Promise.resolve();
  loud.floor = -60;

  liveMeetingStore.set(() => ({
    meetingId: meeting.id,
    title: meeting.title,
    botId: opts.botId,
    botName: opts.botName,
    ...(opts.threadId ? { threadId: opts.threadId } : {}),
    language: opts.language,
    status: 'starting',
    startedAt: meeting.startedAt,
    elapsedMs: 0,
    level: 0,
    transcribing: false,
    segments: [],
  }));

  try {
    closeMic = await openMeetingMic(runId, meeting.id, opts.language);
  } catch {
    stopTimer();
    stopMicOnly();
    endAudioSession();
    liveMeetingStore.set(() => null);
    await finishPhoneMeeting(meeting.id, 0).catch(() => null);
    return { ok: false, code: 'mic_failed' };
  }

  if (runId !== activeRun) {
    stopMicOnly();
    return { ok: false, code: 'failed' };
  }
  patchLive((s) => ({ ...s, status: 'listening' }));
  startTimer();
  return { ok: true, meetingId: meeting.id };
}

export function pauseLivePhoneMeeting(): void {
  const s = liveMeetingStore.get();
  if (!s || s.status !== 'listening') return;
  const elapsedMs = currentElapsedMs();
  accumulatedMs = elapsedMs;
  segmentStartedAt = 0;
  stopTimer();
  stopMicOnly();
  endAudioSession();
  const tail = turnBuffer.flush(elapsedMs);
  if (tail) enqueueTurn(activeRun, s.meetingId, s.language, tail);
  patchLive((cur) => ({ ...cur, status: 'paused', elapsedMs, level: 0 }));
}

export async function resumeLivePhoneMeeting(): Promise<boolean> {
  const s = liveMeetingStore.get();
  if (!s || s.status !== 'paused') return false;
  const runId = activeRun;
  try {
    closeMic = await openMeetingMic(runId, s.meetingId, s.language);
  } catch {
    patchLive((cur) => ({ ...cur, error: 'mic_failed' }));
    return false;
  }
  if (runId !== activeRun) {
    stopMicOnly();
    return false;
  }
  patchLive((cur) => ({ ...cur, status: 'listening', error: undefined }));
  startTimer();
  return true;
}

export function addLivePhoneMeetingNote(text: string): void {
  const s = liveMeetingStore.get();
  const trimmed = text.trim();
  if (!s || !trimmed) return;
  const seg: MeetingSegment = {
    id: newId('seg'),
    atMs: currentElapsedMs(),
    speaker: 'you',
    text: trimmed,
    note: true,
  };
  patchLive((cur) => ({ ...cur, segments: [...cur.segments, seg] }));
  void appendPhoneMeeting(s.meetingId, [seg]).catch(() => false);
}

export async function endLivePhoneMeeting(lang: 'en' | 'ar'): Promise<{ meetingId: string; botId: string; threadId?: string } | null> {
  const s = liveMeetingStore.get();
  if (!s || s.status === 'ending') return null;
  const elapsedMs = currentElapsedMs();
  accumulatedMs = elapsedMs;
  segmentStartedAt = 0;
  stopTimer();
  stopMicOnly();
  endAudioSession();
  patchLive((cur) => ({ ...cur, status: 'ending', elapsedMs, level: 0 }));

  const runId = activeRun;
  const tail = turnBuffer.flush(elapsedMs);
  if (tail) enqueueTurn(runId, s.meetingId, s.language, tail);

  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work.catch(() => undefined),
    new Promise<void>((ok) => { timer = setTimeout(ok, 12_000); }),
  ]);
  clearTimeout(timer);

  // Invalidate any late transcription callback before clearing state.
  activeRun++;
  const finalState = liveMeetingStore.get();
  const meetingId = s.meetingId;
  const finished = await finishPhoneMeeting(meetingId, elapsedMs);
  liveMeetingStore.set(() => null);

  if (finished) {
    void summarizePhoneMeeting(finished, s.botId, s.botName, lang);
  } else if (finalState) {
    void summarizePhoneMeeting({
      id: meetingId,
      title: finalState.title,
      mode: 'in-person',
      status: 'ended',
      language: finalState.language,
      botId: finalState.botId,
      ...(finalState.threadId ? { threadId: finalState.threadId } : {}),
      taskIds: [],
      shared: false,
      startedAt: finalState.startedAt,
      endedAt: Date.now(),
      durationMs: elapsedMs,
      segments: finalState.segments,
      createdAt: finalState.startedAt,
      updatedAt: Date.now(),
    }, s.botId, s.botName, lang);
  }
  return { meetingId, botId: s.botId, ...(s.threadId ? { threadId: s.threadId } : {}) };
}
