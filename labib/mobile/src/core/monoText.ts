/**
 * Arabic inside code (owner, wave 2 #14; the computer's --font-mono in labib/packages/brand theme.css): a monospace face
 * draws each Arabic letter in a cell of its own, apart and unjoined, and a phone's text takes one font per run, with no
 * stack to fall through. So code is cut into runs: the Arabic ones take Noto Naskh Arabic (the same range as the
 * computer's @font-face) and the rest, Latin letters, digits, spaces and symbols, keep the monospace face.
 */
const ARABIC_RUN = /[؀-ۿݐ-ݿࡰ-࢟ࢠ-ࣿﭐ-﷿ﹰ-﻿‌‍]+/g;

export function arabicRuns(text: string): { text: string; arabic: boolean }[] {
  const out: { text: string; arabic: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(ARABIC_RUN)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), arabic: false });
    out.push({ text: m[0], arabic: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), arabic: false });
  return out;
}
