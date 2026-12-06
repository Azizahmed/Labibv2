/** Small text helpers shared by the parser and the mapping. Pure: no Node APIs, so the renderer can use them. */

const encoder = new TextEncoder();

/** characters as Rust's `chars().count()` counts them (code points, not UTF-16 units) */
export const cpLen = (s: string): number => {
  let n = 0;
  for (const _ of s) n += 1;
  return n;
};

export const byteLen = (s: string): number => encoder.encode(s).length;

/** Characters a catalogue file never holds: controls other than line breaks and tabs, and the bidi overrides and isolates. */
export function badChar(c: string): boolean {
  if (c === '\n' || c === '\t') return false;
  return /\p{Cc}/u.test(c) || /[‪-‮⁦-⁩]/.test(c);
}

/**
 * Arabic marks a search ignores: the harakat and tanween (fatha, damma, kasra, shadda, sukun and the rest of
 * U+064B–U+065F), the dagger alef (U+0670), the Quranic marks (U+06D6–U+06ED) and the tatweel (U+0640).
 */
const ARABIC_MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/**
 * Text as a search compares it, on both the query and the words searched: lower case, composed (so a hamza written
 * as alef + U+0654 stays أ), and without Arabic diacritics, so «نضيء» finds «نُضيء» and «نُضيء» finds «نضيء».
 */
export const foldForSearch = (s: string): string => s.normalize('NFC').toLowerCase().replace(ARABIC_MARKS, '');

export const isAlphanumeric = (c: string): boolean => /^[\p{Alphabetic}\p{N}]$/u.test(c);

/* ---------- SHA-256 (what an entry's review is of) ---------- */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** SHA-256 of `text` (UTF-8), as lower-case hex. */
export function sha256Hex(text: string): string {
  const data = encoder.encode(text);
  const bitLen = data.length * 8;
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0;
  }
  return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}

/* ---------- looks like a key or a token (Labib (Rust) `labib-core::memory::looks_secret`) ---------- */

const IGNORED = /[​-‏‪-‮⁠-⁤⁦-⁩﻿­᠎]/g;
const isAsciiAlnum = (c: string): boolean => /^[A-Za-z0-9]$/.test(c);

/**
 * `text` with every copy of a secret the computer knows (the Vault's values, agents' keys, tokens) replaced by `mark`:
 * the "by value" net Labib's redactors share (the Office manager's reads and audit, learning, the Inspector). Values
 * shorter than `minChars` are left alone (they would hide ordinary words); the longest go first, so a secret that
 * holds another is hidden whole.
 */
export function hideKnownSecrets(text: string, known: Iterable<string | undefined | null>, mark: string, minChars = 4): string {
  const values = [...new Set([...known].flatMap((k) => (typeof k === 'string' && [...k.trim()].length >= minChars ? [k.trim()] : [])))]
    .sort((a, b) => b.length - a.length);
  let out = text;
  for (const v of values) if (out.includes(v)) out = out.split(v).join(mark);
  return out;
}

/** Whether `input` holds what looks like an API key, a token or a private key: a catalogue never carries one. */
export function looksSecret(input: string): boolean {
  const text = input.replace(IGNORED, '');
  if (text.includes('PRIVATE KEY-----')) return true;
  const words = text.split(/[^A-Za-z0-9_-]/);
  const joined: string[] = [];
  for (let i = 0; i + 2 <= words.length; i++) joined.push(words[i]! + words[i + 1]!);
  for (let i = 0; i + 3 <= words.length; i++) joined.push(words[i]! + words[i + 1]! + words[i + 2]!);
  // A JSON Web Token: three base64url parts, the first a JSON header.
  for (const w of text.split(/[^A-Za-z0-9_.-]/)) {
    const parts = w.split('.');
    if (parts.length === 3 && w.startsWith('eyJ') && parts.every((p) => p.length >= 10)) return true;
  }
  // An AWS secret access key: 40 base64 characters with both cases and a digit, next to the word "secret".
  if (text.toLowerCase().includes('secret')) {
    for (const w of text.split(/[^A-Za-z0-9/+]/)) {
      if (w.length === 40 && /[A-Z]/.test(w) && /[a-z]/.test(w) && /[0-9]/.test(w)) return true;
    }
  }
  const after = (word: string, prefix: string): number | undefined =>
    word.startsWith(prefix) ? [...word.slice(prefix.length)].filter(isAsciiAlnum).length : undefined;
  const atLeast = (n: number | undefined, min: number): boolean => n !== undefined && n >= min;
  for (const word of [...words, ...joined]) {
    if (
      atLeast(after(word, 'sk-'), 20) || atLeast(after(word, 'ghp_'), 20) || atLeast(after(word, 'gho_'), 20) ||
      atLeast(after(word, 'github_pat_'), 20) || atLeast(after(word, 'glpat-'), 16) ||
      ['xoxa-', 'xoxb-', 'xoxp-', 'xoxr-'].some((p) => atLeast(after(word, p), 10)) ||
      atLeast(after(word, 'AIza'), 30) ||
      ['sk_live_', 'sk_test_', 'rk_live_', 'pk_live_', 'whsec_'].some((p) => atLeast(after(word, p), 16)) ||
      ['hf_', 'npm_', 'ghs_', 'ghu_', 'ghr_', 'pypi-', 'dop_v1_', 'xapp-'].some((p) => atLeast(after(word, p), 20)) ||
      atLeast(after(word, 'ya29'), 20) ||
      (word.length === 20 && word.startsWith('AKIA') && /^[A-Z0-9]+$/.test(word.slice(4)))
    ) {
      return true;
    }
  }
  return false;
}

