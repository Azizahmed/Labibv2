/**
 * 16-bit little-endian PCM as base64 and back: what the native module and `voice.transcribe` take. Written out (not
 * `atob`/`btoa` through strings) because a turn can be seconds of audio and this runs on the JS thread. Pure.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
  const t = new Uint8Array(256).fill(255);
  for (let i = 0; i < ALPHABET.length; i++) t[ALPHABET.charCodeAt(i)] = i;
  t['-'.charCodeAt(0)] = 62;
  t['_'.charCodeAt(0)] = 63;
  return t;
})();

export function bytesToBase64(b: Uint8Array): string {
  const parts: string[] = [];
  const CHUNK = 3 * 4096;
  for (let start = 0; start < b.length; start += CHUNK) {
    const end = Math.min(b.length, start + CHUNK);
    let s = '';
    for (let i = start; i < end; i += 3) {
      const n = (b[i]! << 16) | ((i + 1 < end ? b[i + 1]! : 0) << 8) | (i + 2 < end ? b[i + 2]! : 0);
      s += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + (i + 1 < end ? ALPHABET[(n >> 6) & 63]! : '=') + (i + 2 < end ? ALPHABET[n & 63]! : '=');
    }
    parts.push(s);
  }
  return parts.join('');
}

export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/\-_]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i + 1 < clean.length; i += 4) {
    const a = LOOKUP[clean.charCodeAt(i)]!, b = LOOKUP[clean.charCodeAt(i + 1)]!;
    const c = i + 2 < clean.length ? LOOKUP[clean.charCodeAt(i + 2)]! : 0;
    const d = i + 3 < clean.length ? LOOKUP[clean.charCodeAt(i + 3)]! : 0;
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

export function toBase64Pcm(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) { const v = pcm[i]!; bytes[2 * i] = v & 255; bytes[2 * i + 1] = (v >> 8) & 255; }
  return bytesToBase64(bytes);
}

export function fromBase64Pcm(s: string): Int16Array {
  const b = base64ToBytes(s);
  const out = new Int16Array(b.length >> 1);
  for (let i = 0; i < out.length; i++) { const v = b[2 * i]! | (b[2 * i + 1]! << 8); out[i] = v >= 32768 ? v - 65536 : v; }
  return out;
}
