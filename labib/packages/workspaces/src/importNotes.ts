/**
 * What a bot copied here from another workspace brings for the person to do by hand (the importer's `notes`: sign in to
 * its agent here, its routines arrived off, connect its apps here…), as one line in its chat (6B, ./copy.ts). Nobody is
 * at the window when it arrives (the workspace was closed), so the line waits in the bot's chat, as the account pool's
 * switch line does.
 *
 * The line is in the computer's language. The importer (AppuBot's `botBundle.ts`) writes its notes in English; each one
 * whose wording is known here is said in Arabic too, and one that isn't keeps the importer's words.
 */

export type NotesLang = 'ar' | 'en';

export const notesLangOf = (tag: string | undefined): NotesLang => (/^ar\b/i.test(tag ?? '') ? 'ar' : 'en');

/** a name set apart from the sentence around it (FSI … PDI), so a Latin name reads right inside Arabic */
const iso = (s: string): string => `⁨${s}⁩`;
/** "A, B and C" (the importer's list) → "A، B وC" */
const arList = (s: string): string => s.split(/, | and /).map(iso).join('، ').replace(/، (?=[^،]*$)/, ' و');

/** the importer's notes as they read in Arabic (botBundle.ts `import`); anything else keeps its words */
const AR: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^It used (.+) there, which this computer doesn’t have: it runs on (.+) here\. Change it in its settings\.$/,
    (m) => `كان يعمل على ${iso(m[1]!)} هناك، وهو غير موجود على هذا الكمبيوتر، فصار يعمل هنا على ${iso(m[2]!)}. غيّره من إعداداته.`],
  [/^Install (.+) here \(Settings › Agents\): the bot runs on it\.$/,
    (m) => `ثبّت ${iso(m[1]!)} هنا (الإعدادات › منصات الذكاء الاصطناعي)، فالوكيل يعمل عليه.`],
  [/^Sign in to (.+) here \(Settings › Agents\): logins stay with each computer\.$/,
    (m) => `سجّل الدخول إلى ${iso(m[1]!)} هنا (الإعدادات › منصات الذكاء الاصطناعي)، فتسجيلات الدخول تبقى على كل كمبيوتر.`],
  [/^It worked in a folder of its own choosing there; here it works in its own folder\. Pick another in its settings if you like\.$/,
    () => 'كان يعمل هناك في مجلد اختاره، وهنا يعمل في مجلده الخاص. اختر مجلدا آخر من إعداداته إن شئت.'],
  [/^The routine “(.+)” couldn’t be set up here: (.+)$/s,
    (m) => `تعذّر ضبط الروتين «${iso(m[1]!)}» هنا: ${m[2]!}`],
  [/^Its routines are here but off: turn them on when this computer should run them\.$/,
    () => 'روتيناته هنا لكنها متوقفة: شغّلها حين تريد أن يشغّلها هذا الكمبيوتر.'],
  [/^On Telegram it answered as @(\S+) there\. To move that too, disconnect it there and connect it here \(Settings › Channels\)\.$/,
    (m) => `كان يجيب في Telegram باسم ${iso(`@${m[1]!}`)} هناك. لنقل ذلك أيضا، افصله هناك ثم اربطه هنا (الإعدادات › القنوات).`],
  [/^It used (.+) there\. Apps connect per computer and person: connect (?:it|them) here \(Apps\) for it to keep using (?:it|them)\.$/,
    (m) => `كان يستخدم ${arList(m[1]!)} هناك. التطبيقات تُربط لكل كمبيوتر ولكل شخص، فاربطها هنا (التطبيقات) ليواصل استخدامها.`],
  [/^The Vault’s logins and the agents’ keys stayed where they were: they never travel\.$/,
    () => 'بقيت تسجيلات الدخول في الخزنة ومفاتيح الوكلاء حيث كانت، فهي لا تنتقل أبدا.'],
];

/** one of the importer's notes in `lang` */
export function importNote(lang: NotesLang, note: string): string {
  if (lang === 'en') return note;
  for (const [re, say] of AR) {
    const m = note.match(re);
    if (m) return say(m);
  }
  return note;
}

/** the line in the copied bot's chat: what arrived, then each thing to set up here, one to a line */
export function importNotesLine(lang: NotesLang, name: string, notes: string[]): string {
  const lead = lang === 'ar'
    ? `نُسخ ${iso(name)} إلى هنا من مساحة عمل أخرى. أمور قليلة تحتاج إلى ضبطها هنا يدويا:`
    : `${name} was copied here from another workspace. A few things to set up here by hand:`;
  return [lead, ...notes.map((n) => `• ${importNote(lang, n)}`)].join('\n');
}
