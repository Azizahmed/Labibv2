/**
 * The words a file is found by, made the same way for the text that is indexed and for the agent's query, so the
 * forms a person writes find each other:
 *
 * - Arabic letters folded: tashkeel and tatweel dropped; أ إ آ ٱ → ا, ة → ه, ى → ي; Arabic-Indic digits → 0-9;
 *   Arabic presentation forms (what some PDFs hold) back to plain letters (NFKC).
 * - Arabic words lightly stemmed (after Larkey's "light10", the usual light stemmer in Arabic search): the article with
 *   its joined prepositions and conjunctions (ال، لل، بال، كال، فال، وال، ولل), and the common endings (ها ان ات ون ين
 *   يه ه ي) while three letters stay. A first و، ف، ب، ل or ك that may be joined or may be the word's own gives two
 *   forms, both indexed and both searched. «الميزانية»، «ميزانية»، «للميزانية»، «بالميزانية»، «الميزانيات» all become
 *   «ميزان».
 * - English words are left whole here: the index's `porter` tokenizer stems them (budgets → budget, policies → polici)
 *   for the text and the query alike.
 *
 * test/normalize.test.ts holds the forms; test/arabicSearch.test.ts measures this against SQLite's trigram tokenizer.
 */

const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ]/g;
const TATWEEL = /\u0640/g;
/** bidi marks PDFs and pasted text carry (they are not letters and would split a word) */
const BIDI = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const ARABIC_LETTER = /[ء-يٱ-ۓ]/;

/** a run of text with its Arabic folded, its digits Latin and its case lowered; its length can change */
export function foldText(s: string): string {
  return s
    .normalize('NFKC')
    .replace(BIDI, '')
    .replace(TASHKEEL, '')
    .replace(TATWEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .toLowerCase();
}

/** the article with the prepositions and conjunctions that join it, longest first */
const ARTICLES = ['وال', 'بال', 'كال', 'فال', 'ولل', 'لل', 'ال'];
/** a joined conjunction or preposition before a word without the article: it may as well be the word's first letter */
const JOINED = ['و', 'ف', 'ب', 'ل', 'ك'];
/** the endings light10 strips, in its order (after folding: ة is ه, ى is ي) */
const SUFFIXES = ['ها', 'ان', 'ات', 'ون', 'ين', 'يه', 'ه', 'ي'];

/** a word without its endings, each stripped only while three letters stay («بيان» stays, «البيانات» → «بيان») */
function stripEndings(w: string): string {
  // a possessive ending after ة, which turns into ت before it («ميزانيتها», «ميزانيتهم»): the word as it stands alone
  const owned = /^(.{3,})ت(ها|هم|هما|هن|نا|كم)$/.exec(w);
  if (owned) w = `${owned[1]}ه`;
  for (const s of SUFFIXES) {
    if (w.endsWith(s) && w.length - s.length >= 3) w = w.slice(0, -s.length);
  }
  return w;
}

/**
 * One folded Arabic word's forms in the index: its light stem, and a second one when its first letter may be a joined
 * و، ف، ب، ل or ك («وزارة» is a ministry, «وبيانات» is "and data"): both are kept, for the text and the query alike,
 * so each finds the other however it is written. Any other word comes back as it is.
 */
export function arabicForms(word: string, joined = 0): string[] {
  if (!ARABIC_LETTER.test(word)) return [word];
  for (const a of ARTICLES) {
    if (word.startsWith(a) && word.length - a.length >= 2) return [stripEndings(word.slice(a.length))];
  }
  const whole = stripEndings(word);
  // at most two joined letters (a conjunction, then a preposition: «وبميزانية»)
  if (joined < 2 && word.length >= 4 && JOINED.includes(word[0]!)) {
    const rest = word.slice(1);
    // «وللميزانية» without its و: the article may follow
    const inner = arabicForms(rest, joined + 1);
    return [...new Set([whole, ...inner])];
  }
  return [whole];
}

/** the light stem alone (the first form) */
export const stemArabic = (word: string): string => arabicForms(word)[0]!;

/** the words of a text (letters and digits, Arabic and Latin), folded */
export function words(s: string): string[] {
  // a number joined to an Arabic word («2025م», «4500000ريال» from a PDF) is two words
  return (foldText(s).match(/[\p{L}\p{N}]+/gu) ?? []).flatMap((w) => (/\d[\u0621-\u064A]|[\u0621-\u064A]\d/.test(w) ? w.split(/(?<=\d)(?=[\u0621-\u064A])|(?<=[\u0621-\u064A])(?=\d)/) : [w]));
}

/** a text as the index holds it: every form of its words, folded and stemmed, one space apart */
export function indexForm(s: string): string {
  return words(s).flatMap((w) => arabicForms(w)).join(' ');
}

/** a query's terms for the index: each word's forms, each once (one letter on its own is dropped) */
export function queryTerms(q: string): string[] {
  const out: string[] = [];
  for (const w of words(q)) {
    for (const t of arabicForms(w)) {
      if (t.length < 2 && !/\d/.test(t)) continue;
      if (!out.includes(t)) out.push(t);
    }
  }
  return out.slice(0, 40);
}

/** an FTS5 query matching any of the terms (each quoted: nothing in it is query syntax), or null when none is left */
export function ftsQuery(q: string): string | null {
  const terms = queryTerms(q);
  if (!terms.length) return null;
  return terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ');
}

/** roughly how many model tokens a text takes: Arabic letters cost more than Latin ones */
export function estimateTokens(s: string): number {
  let arabic = 0;
  let other = 0;
  for (const ch of s) {
    if (/\s/.test(ch)) continue;
    if (ch >= '؀' && ch <= 'ۿ') arabic++;
    else other++;
  }
  return Math.ceil(arabic / 2.5 + other / 4);
}
