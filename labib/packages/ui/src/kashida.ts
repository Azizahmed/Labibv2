/**
 * The kashida (مدة) of a display heading: «اللغة» drawn as «اللغــة». One stretch a heading, in its last Arabic word
 * that has a joint for it, at the last such joint, as a calligrapher closes a line. It is for the eye only: the heading keeps its plain
 * words for its anchor, the search and a screen reader.
 */
const TATWEEL = '\u0640';
/** letters that join to the one after them */
const JOINS_NEXT = /[بتثجحخسشصضطظعغفقكلمنهيئ]/;
/** letters that take a join from the one before them (all but the lone hamza) */
const TAKES_JOIN = /[ابتثجحخدذرزسشصضطظعغفقكلمنهويىةأإآؤئ]/;
const ALEFS = /[اأإآ]/;
const MARK = /[\u064b-\u0652\u0670]/;
const WORD = /[\u0621-\u064a\u064b-\u0652\u0670]+/g;

/** where in `word` the stretch goes (the index it is put at), or -1 */
function joint(word: string): number {
  const letters = [...word].map((c, i) => ({ c, i })).filter(({ c }) => !MARK.test(c));
  // the article's own lam stays tight: «الـلغة» reads as a slip
  const from = /^[وفبك]?ال/.exec(word)?.[0].length ?? 0;
  for (let n = letters.length - 2; n >= from; n--) {
    const a = letters[n]!.c;
    const b = letters[n + 1]!;
    if (!JOINS_NEXT.test(a) || !TAKES_JOIN.test(b.c)) continue;
    if (a === 'ل' && (ALEFS.test(b.c) || b.c === 'ل')) continue; // لا is one shape, and لل stays together
    return b.i; // after the marks the first letter carries
  }
  return -1;
}

/** `text` with its last Arabic word that can be stretched by `length` tatweels; as it is when there is none, or one is there already */
export function kashida(text: string, length = 2): string {
  if (text.includes(TATWEEL)) return text;
  const words = [...text.matchAll(WORD)].reverse();
  // a word of two or three letters («لك») looks torn beside a longer one, so it is stretched only when it is all there is
  for (const word of [...words.filter((w) => w[0].length > 3), ...words.filter((w) => w[0].length <= 3)]) {
    const at = joint(word[0]);
    if (at < 0) continue;
    const cut = word.index + at;
    return text.slice(0, cut) + TATWEEL.repeat(length) + text.slice(cut);
  }
  return text;
}

/** A display heading's props: drawn with its مدة, read out without it. Give the element the `lb-title` class. */
export function heading(text: string): { 'aria-label'?: string; children: string } {
  const drawn = kashida(text);
  return drawn === text ? { children: text } : { 'aria-label': text, children: drawn };
}
