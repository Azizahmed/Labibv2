/**
 * Text direction, decided from a line's words when it is shown and never stored in the note (from the owner's gonote,
 * shared/dir.ts): each line of a note reads right to left when its first letter is Arabic, whatever the window's
 * language, with Markdown's own marks ("- [x]", "##", ">") left out of the choice.
 */
export type Dir = 'rtl' | 'ltr';

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
const LTR_CHAR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;

/** the direction of the first strong letter, or null when there is none (digits, symbols, nothing) */
export function firstStrongDir(text: string): Dir | null {
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return 'rtl';
    if (LTR_CHAR.test(ch)) return 'ltr';
  }
  return null;
}

// Markdown's marks at the start of a block must not decide ("- [x]" holds a Latin x)
const BLOCK_PREFIX = /^\s*(?:>\s*)*(?:\[![\w-]+\][+-]?\s*)?(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX/-]\]\s+)?)?(?:\[![\w-]+\][+-]?\s*)?/;

/** the direction of one Markdown line, its list, quote, heading and checkbox marks left out */
export function blockDir(line: string): Dir | null {
  const m = BLOCK_PREFIX.exec(line);
  return firstStrongDir(m ? line.slice(m[0].length) : line);
}
