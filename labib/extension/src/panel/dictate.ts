/**
 * Dictation: the browser records, the connected computer writes it down (`voice.transcribe`, its own pipeline and
 * settings). The recording is turned into the 16 kHz mono PCM every Labib computer reads, and kept nowhere.
 */
import { CodedError } from '../shared/failure';

export const RATE = 16_000;
/** the most a computer hears at once is minutes; a line's frame is what bounds it here */
export const LONGEST_MS = 3 * 60_000;

export type MicAccess = 'granted' | 'ask' | 'denied';
export async function micAccess(): Promise<MicAccess> {
  try { const p = await navigator.permissions.query({ name: 'microphone' as PermissionName }); return p.state === 'prompt' ? 'ask' : p.state; } catch { return 'ask'; }
}

export function toPcm16(channels: readonly Float32Array[]): Uint8Array {
  const n = channels[0]?.length ?? 0;
  const out = new DataView(new ArrayBuffer(n * 2));
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const c of channels) v += c[i] ?? 0;
    v = Math.max(-1, Math.min(1, v / channels.length));
    out.setInt16(i * 2, Math.round(v < 0 ? v * 0x8000 : v * 0x7fff), true);
  }
  return new Uint8Array(out.buffer);
}
export function base64(b: Uint8Array): string { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }

export interface Recording { /** the words' sound, ready to send */ stop(): Promise<string>; cancel(): void; /** 0 to 1, for the meter */ level(): number }

export async function record(onLongest: () => void): Promise<Recording> {
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); } catch (e) {
    const name = (e as DOMException).name;
    throw new CodedError(name === 'NotAllowedError' || name === 'SecurityError' ? 'mic_blocked' : name === 'NotFoundError' ? 'mic_missing' : 'failed');
  }
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const ctx = new AudioContext();
  const meter = ctx.createAnalyser();
  meter.fftSize = 256;
  ctx.createMediaStreamSource(stream).connect(meter);
  const buf = new Uint8Array(meter.fftSize);
  const timer = setTimeout(onLongest, LONGEST_MS);
  const end = () => { clearTimeout(timer); for (const t of stream.getTracks()) t.stop(); void ctx.close(); };
  rec.start(500);
  return {
    level() { meter.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); return Math.min(1, m / 90); },
    cancel() { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); end(); },
    async stop() {
      await new Promise<void>((r) => { rec.onstop = () => r(); if (rec.state === 'inactive') r(); else rec.stop(); });
      end();
      const audio = await new Blob(chunks, { type: rec.mimeType }).arrayBuffer();
      if (!audio.byteLength) throw new CodedError('nothing_heard');
      // decoding into a 16 kHz context resamples on the way
      const heard = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(audio);
      const pcm = toPcm16(Array.from({ length: heard.numberOfChannels }, (_, i) => heard.getChannelData(i)));
      if (pcm.length < RATE / 5) throw new CodedError('nothing_heard');
      return base64(pcm);
    },
  };
}
