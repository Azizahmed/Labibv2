/**
 * The direction a block of text reads in, from the text itself (HTML's `dir="auto"` rule: the first strong character
 * decides). A reply is often Arabic with a Latin word in it ("... منصة X؛ ..."), or English with an Arabic name: each
 * paragraph, list item, heading and table cell is laid out on its own text's direction, never on the app's. Pure.
 */

// Right-to-left scripts: Hebrew, Arabic and its supplements and presentation forms, Syriac, Thaana, NKo, Samaritan,
// Mandaic, and the historic ones of the supplementary planes. Only their letters count: the Arabic-Indic digits and
// the Arabic percent sign or comma sit in the same blocks but are weak. (The marks U+200E and U+200F are read as such.)
const RTL_BLOCK = /[֐-ࣿיִ-﷿ﹰ-﻿]|[\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const LETTER = /\p{L}/u;

/** `rtl` or `ltr` by the first strong character of `text`, or null when it has none (digits, symbols, emoji only). */
export function firstStrongDir(text: string): 'rtl' | 'ltr' | null {
  for (const ch of text) {
    if (ch === '‏') return 'rtl';
    if (ch === '‎') return 'ltr';
    if (LETTER.test(ch)) return RTL_BLOCK.test(ch) ? 'rtl' : 'ltr';
  }
  return null;
}
