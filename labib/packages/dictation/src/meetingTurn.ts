/**
 * Turn-based speech segmentation and speaker-echo guards for browser/desktop meetings.
 * Pure TypeScript: no DOM, no WebAssembly, no Worker — unit-tested directly in Node.
 */
export type MeetingChannel = 'you' | 'others' | 'room';

export interface CompletedTurn {
  channel: MeetingChannel;
  startMs: number;
  endMs: number;
  pcm: Int16Array;
}

export interface TurnSegmenterOptions {
  /** Sample rate in Hz (default 16_000). */
  sampleRate?: number;
  /** Online calls enable RMS speaker-echo gating on the `you` channel. */
  mode: 'online' | 'in-person';
  /** RMS threshold (0..1) above which a chunk counts as speech. */
  speechThreshold?: number;
  /** Trailing silence before a turn ends (ms). */
  hangoverMs?: number;
  /** Minimum spoken audio inside a turn before emitting (ms). */
  minTurnMs?: number;
  /** Maximum length of a single turn before splitting (ms). */
  maxTurnMs?: number;
  /** Ratio `youRms / othersRms` below which `you` is considered speaker echo when `others` is loud. */
  echoRatio?: number;
  /** Called once per echoed chunk burst when laptop-speaker echo is suspected. */
  onEchoDetected?: () => void;
}

interface ChannelBuf {
  active: boolean;
  startMs: number;
  lastVoiceMs: number;
  chunks: Int16Array[];
  samples: number;
  voicedSamples: number;
  echoedSamples: number;
}

const RATE = 16_000;

export function chunkRms(pcm: Int16Array): number {
  if (!pcm.length) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i]! / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / pcm.length);
}

function concatInt16(chunks: readonly Int16Array[], total: number): Int16Array {
  const out = new Int16Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

const emptyBuf = (): ChannelBuf => ({
  active: false, startMs: 0, lastVoiceMs: 0, chunks: [], samples: 0, voicedSamples: 0, echoedSamples: 0,
});

export class TurnSegmenter {
  private readonly rate: number;
  private readonly threshold: number;
  private readonly hangoverMs: number;
  private readonly minSamples: number;
  private readonly maxSamples: number;
  private readonly echoRatio: number;
  private readonly mode: 'online' | 'in-person';
  private readonly onEchoDetected?: () => void;

  private readonly bufs: Record<MeetingChannel, ChannelBuf> = {
    you: emptyBuf(),
    others: emptyBuf(),
    room: emptyBuf(),
  };

  /** Rolling envelope of recent `others` RMS values for the last ~350 ms. */
  private othersHistory: { atMs: number; rms: number }[] = [];
  private echoNotified = false;

  constructor(o: TurnSegmenterOptions) {
    this.rate = o.sampleRate ?? RATE;
    this.mode = o.mode;
    this.threshold = o.speechThreshold ?? 0.015;
    this.hangoverMs = o.hangoverMs ?? 900;
    this.minSamples = Math.round(((o.minTurnMs ?? 350) / 1000) * this.rate);
    this.maxSamples = Math.round(((o.maxTurnMs ?? 25_000) / 1000) * this.rate);
    this.echoRatio = o.echoRatio ?? 0.85;
    if (o.onEchoDetected) this.onEchoDetected = o.onEchoDetected;
  }

  private recentOthersRms(nowMs: number): number {
    this.othersHistory = this.othersHistory.filter((h) => nowMs - h.atMs <= 350);
    let max = 0;
    for (const h of this.othersHistory) if (h.rms > max) max = h.rms;
    return max;
  }

  /** Push one 16 kHz PCM chunk; returns any turns that just completed. */
  push(channel: MeetingChannel, pcm: Int16Array, atMs: number): CompletedTurn[] {
    if (!pcm.length) return [];
    const rms = chunkRms(pcm);
    const out: CompletedTurn[] = [];

    if (channel === 'others') {
      this.othersHistory.push({ atMs, rms });
    }

    const othersLoud = this.mode === 'online' && channel === 'you' ? this.recentOthersRms(atMs) : 0;
    const isEcho = this.mode === 'online'
      && channel === 'you'
      && othersLoud >= this.threshold * 1.4
      && rms >= this.threshold
      && rms <= othersLoud * this.echoRatio;

    const b = this.bufs[channel];
    const voiced = rms >= this.threshold && !isEcho;

    if (isEcho) {
      if (!this.echoNotified) {
        this.echoNotified = true;
        this.onEchoDetected?.();
      }
      if (b.active) b.echoedSamples += pcm.length;
    }

    if (voiced) {
      if (!b.active) {
        b.active = true;
        b.startMs = Math.max(0, atMs);
      }
      b.lastVoiceMs = atMs;
      b.chunks.push(pcm);
      b.samples += pcm.length;
      b.voicedSamples += pcm.length;
      if (b.samples >= this.maxSamples) {
        const done = this.emit(channel, atMs);
        if (done) out.push(done);
      }
      return out;
    }

    if (b.active) {
      if (!isEcho) {
        b.chunks.push(pcm);
        b.samples += pcm.length;
      }
      if (atMs - b.lastVoiceMs >= this.hangoverMs || b.samples >= this.maxSamples) {
        const done = this.emit(channel, atMs);
        if (done) out.push(done);
      }
    }
    return out;
  }

  /** Flush all open turns (called when pausing or finishing a meeting). */
  flush(atMs: number): CompletedTurn[] {
    const out: CompletedTurn[] = [];
    for (const ch of ['you', 'others', 'room'] as const) {
      const done = this.emit(ch, atMs);
      if (done) out.push(done);
    }
    return out;
  }

  private emit(channel: MeetingChannel, nowMs: number): CompletedTurn | null {
    const b = this.bufs[channel];
    if (!b.active) return null;
    const pcm = b.voicedSamples >= this.minSamples && b.echoedSamples < b.voicedSamples
      ? concatInt16(b.chunks, b.samples)
      : null;
    const startMs = b.startMs;
    const endMs = Math.max(startMs, nowMs);
    this.bufs[channel] = emptyBuf();
    return pcm ? { channel, startMs, endMs, pcm } : null;
  }
}

const TOKEN_SPLIT = /[\p{L}\p{N}]+/gu;

function normalizeTokens(text: string): string[] {
  const folded = text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
  return folded.match(TOKEN_SPLIT) ?? [];
}

export interface RecentOtherText {
  atMs: number;
  text: string;
}

/**
 * Returns true if a `you` segment appears to be speaker echo of an `others` segment committed within the last
 * `windowMs` (default 6 s): ≥75% token overlap across ≥2 tokens.
 */
export function isEchoDuplicate(
  youText: string,
  youAtMs: number,
  recentOthers: readonly RecentOtherText[],
  windowMs = 6_000,
): boolean {
  const youTokens = normalizeTokens(youText);
  if (youTokens.length < 2) return false;
  const otherWords = new Set<string>();
  for (const r of recentOthers) {
    if (youAtMs - r.atMs <= windowMs && r.atMs - youAtMs <= windowMs) {
      for (const tok of normalizeTokens(r.text)) otherWords.add(tok);
    }
  }
  if (!otherWords.size) return false;
  let hits = 0;
  for (const tok of youTokens) if (otherWords.has(tok)) hits++;
  return hits / youTokens.length >= 0.75;
}
