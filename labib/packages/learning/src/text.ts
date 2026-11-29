/**
 * Text helpers shared by the signals, the secret filter and the dedupe: one form of a text to compare (Arabic letters
 * folded the way people type them, Arabic-Indic digits as ASCII, no diacritics), its words, and how alike two texts
 * are. Pure.
 */

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits as ASCII. */
export function asciiDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Diacritics (tashkeel), tatweel and the invisible marks a pasted text may carry. */
const MARKS = /[ً-ٰٟۖ-ۭـ​-‏‪-‮⁦-⁩﻿]/g;

/**
 * A text in one form for comparing: lower case, no diacritics, the alefs (أ إ آ ٱ) as ا, ى as ي, ة as ه, ؤ as و,
 * ئ as ي, digits as ASCII, runs of spaces as one.
 */
export function fold(text: string): string {
  return asciiDigits(text)
    .normalize('NFKC')
    .replace(MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words too common to tell two texts apart (English and Arabic). */
const STOP = new Set([
  'a', 'an', 'the', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'is', 'are', 'be', 'it', 'its', 'this', 'that', 'with', 'as',
  'at', 'by', 'me', 'my', 'i', 'you', 'your', 'user', 'users', 'please', 'pls', 'so', 'do', 'does',
  'في', 'من', 'على', 'الى', 'الي', 'عن', 'و', 'او', 'ان', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'مع', 'لو', 'يا', 'هو', 'هي', 'انا', 'انت',
]);

/** A text's words for comparing (folded, punctuation dropped, common words left out, the Arabic article off). */
export function words(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
    .map((w) => (w.length > 3 && /^[a-z]+s$/.test(w) ? w.slice(0, -1) : w))
    .filter((w) => w && !STOP.has(w));
}

/** How alike two texts are, 0..1: their shared words over all their words (Jaccard). */
export function similarity(a: string, b: string): number {
  const x = new Set(words(a));
  const y = new Set(words(b));
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

/** How much of the shorter text the longer one says, 0..1 (a lesson the memory says in more words is still said). */
export function containment(a: string, b: string): number {
  const x = new Set(words(a));
  const y = new Set(words(b));
  if (!x.size || !y.size) return 0;
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  let shared = 0;
  for (const w of small) if (big.has(w)) shared++;
  return shared / small.size;
}

/** At most `max` characters (code points), with an ellipsis when cut. */
export function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

/** One line: runs of white space as one space. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
