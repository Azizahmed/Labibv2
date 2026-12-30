/**
 * Window-side handle for turn-based meeting transcription via a single TinyASR Web Worker.
 * Runs 100% locally in the user's browser or desktop renderer; no audio leaves the device.
 */
import { isEchoDuplicate, TurnSegmenter, type MeetingChannel, type RecentOtherText } from './meetingTurn';
import type { FromMeetingWorker, MeetingLang, ToMeetingWorker } from './meetingWorker';

export interface MeetingWorkerLike {
  postMessage(m: ToMeetingWorker): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<FromMeetingWorker>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

export interface MeetingSegmentEvent {
  channel: MeetingChannel;
  startMs: number;
  endMs: number;
  text: string;
  lang: string;
}

export interface MeetingHearingOptions {
  language: MeetingLang;
  mode: 'online' | 'in-person';
  onPartial(channel: MeetingChannel, text: string): void;
  onSegment(seg: MeetingSegmentEvent): void;
  onProgress?(value: number | null): void;
  onEcho?(): void;
  onError?(error: Error): void;
  /** Optional clock & worker factory for tests. */
  now?: () => number;
  makeWorker?: () => MeetingWorkerLike;
}

export interface MeetingHearing {
  readonly ready: Promise<void>;
  push(channel: MeetingChannel, pcm: Int16Array): void;
  pause(): void;
  resume(): void;
  finish(): Promise<void>;
  cancel(): void;
}

const realWorker = (): MeetingWorkerLike =>
  new Worker(new URL('./meetingWorker.ts', import.meta.url), { type: 'module' }) as unknown as MeetingWorkerLike;

export function startMeetingHearing(o: MeetingHearingOptions): MeetingHearing {
  const now = o.now ?? Date.now;
  const startedAt = now();
  const worker = (o.makeWorker ?? realWorker)();
  let paused = false;
  let closed = false;
  let loaded = false;
  let nextTurnId = 1;
  let pendingQueue: ToMeetingWorker[] = [];
  const pendingTurns = new Set<number>();
  const waiters: (() => void)[] = [];
  const recentOthers: RecentOtherText[] = [];

  let markReady!: () => void;
  let markFailed!: (e: Error) => void;
  const ready = new Promise<void>((ok, no) => { markReady = ok; markFailed = no; });
  ready.catch(() => undefined);

  const segmenter = new TurnSegmenter({
    mode: o.mode,
    onEchoDetected: () => o.onEcho?.(),
  });

  const settleWaiters = () => {
    if (pendingTurns.size === 0) {
      while (waiters.length) waiters.shift()!();
    }
  };

  const dispatch = (m: ToMeetingWorker) => {
    if (closed) return;
    if (!loaded && m.type !== 'load' && m.type !== 'close') {
      pendingQueue.push(m);
      return;
    }
    worker.postMessage(m);
  };

  const emitTurn = (channel: MeetingChannel, startMs: number, endMs: number, pcm: Int16Array) => {
    const id = nextTurnId++;
    pendingTurns.add(id);
    dispatch({ type: 'transcribeTurn', id, channel, startMs, endMs, pcm });
  };

  const fail = (err: Error) => {
    if (closed) return;
    closed = true;
    pendingQueue = [];
    pendingTurns.clear();
    settleWaiters();
    worker.terminate();
    markFailed(err);
    o.onError?.(err);
  };

  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      o.onProgress?.(m.value);
    } else if (m.type === 'loaded') {
      loaded = true;
      o.onProgress?.(null);
      markReady();
      const queued = pendingQueue;
      pendingQueue = [];
      for (const q of queued) worker.postMessage(q);
    } else if (m.type === 'partial') {
      o.onPartial(m.channel, m.text);
    } else if (m.type === 'segment') {
      pendingTurns.delete(m.id);
      const text = m.text.trim();
      if (text) {
        if (m.channel === 'others') {
          recentOthers.push({ atMs: m.endMs, text });
          // Trim history older than 15 s
          while (recentOthers.length && m.endMs - recentOthers[0]!.atMs > 15_000) recentOthers.shift();
          o.onSegment({ channel: m.channel, startMs: m.startMs, endMs: m.endMs, text, lang: m.lang });
        } else if (m.channel === 'you' && isEchoDuplicate(text, m.startMs, recentOthers)) {
          o.onEcho?.();
        } else {
          o.onSegment({ channel: m.channel, startMs: m.startMs, endMs: m.endMs, text, lang: m.lang });
        }
      }
      settleWaiters();
    } else if (m.type === 'failed') {
      fail(new Error(m.detail));
    }
  };

  worker.onerror = (e) => fail(new Error(e.message || 'Meeting transcription worker stopped'));

  worker.postMessage({ type: 'load', language: o.language });

  return {
    ready,
    push(channel, pcm) {
      if (closed || paused) return;
      const elapsed = Math.max(0, now() - startedAt);
      if (loaded) dispatch({ type: 'liveChunk', channel, pcm });
      const turns = segmenter.push(channel, pcm, elapsed);
      for (const t of turns) emitTurn(t.channel, t.startMs, t.endMs, t.pcm);
    },
    pause() {
      if (closed || paused) return;
      paused = true;
      const elapsed = Math.max(0, now() - startedAt);
      for (const t of segmenter.flush(elapsed)) emitTurn(t.channel, t.startMs, t.endMs, t.pcm);
    },
    resume() {
      if (closed) return;
      paused = false;
    },
    async finish() {
      if (closed) return;
      paused = true;
      const elapsed = Math.max(0, now() - startedAt);
      for (const t of segmenter.flush(elapsed)) emitTurn(t.channel, t.startMs, t.endMs, t.pcm);
      if (pendingTurns.size > 0 && loaded) {
        await Promise.race([
          new Promise<void>((r) => waiters.push(r)),
          new Promise<void>((r) => setTimeout(r, 8_000)),
        ]);
      }
      closed = true;
      try { worker.postMessage({ type: 'close' }); } catch { /* ignore */ }
      worker.terminate();
    },
    cancel() {
      if (closed) return;
      closed = true;
      pendingQueue = [];
      pendingTurns.clear();
      settleWaiters();
      worker.terminate();
    },
  };
}

export { isEchoDuplicate, TurnSegmenter, type MeetingChannel, type CompletedTurn, type RecentOtherText } from './meetingTurn';
export type { MeetingLang } from './meetingWorker';
