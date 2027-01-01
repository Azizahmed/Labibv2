/**
 * A group room's own notes in the window's language: what the desktop core writes into a room as a system line
 * (apps/desktop main core/services/groups.ts `note`): the bots paused after too many messages, a bot that couldn't
 * answer, a goal on, done, on hold or paused, Stopped. Written in English by the core and kept so; said in Arabic
 * where it is drawn (the desktop's GroupView; the phone keeps the same words in labib/mobile src/core/groupNotes.ts).
 * A bot's own words inside one (an objective, a goal's note, an error) are left as they came. Pure: no `t()`.
 */
import { goalWhyWords } from '../chatWords/notices';

/** first strong isolate … pop: a bot's name kept in its own order inside an Arabic line */
const iso = (s: string) => `⁨${s}⁩`;

/** "8 رسائل", Arabic's count forms for a number of messages */
export function messagesAr(n: number): string {
  if (n === 1) return 'رسالة واحدة';
  if (n === 2) return 'رسالتين';
  if (n >= 3 && n <= 10) return `${n} رسائل`;
  return `${n} رسالة`;
}

const RULES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Paused: the bots have sent each other (\d+) messages since you last wrote\. Send a message to carry on\.$/, (m) => `توقف مؤقتا: تبادل الوكلاء ${messagesAr(Number(m[1]))} منذ آخر ما كتبت. أرسل رسالة للمتابعة.`],
  [/^(.+) couldn't answer: (.+)$/s, (m) => `لم يستطع ${iso(m[1]!)} الرد: ${m[2]}`],
  [/^(.+) couldn't answer\.$/s, (m) => `لم يستطع ${iso(m[1]!)} الرد.`],
  [/^Goal on: (.+)$/s, (m) => `بدأ العمل على الهدف: ${m[1]}`],
  [/^Goal done\.$/, () => 'تحقّق الهدف.'],
  [/^Goal done: (.+)$/s, (m) => `تحقّق الهدف: ${m[1]}`],
  [/^Goal on hold: the group needs you$/, () => 'الهدف معلّق: الوكلاء يحتاجون إليك'],
  [/^Goal on hold: (.+)$/s, (m) => `الهدف معلّق: ${m[1]}`],
  [/^Goal paused: it (.+)\. Resume it to carry on\.$/s, (m) => `أُوقف الهدف مؤقتا: ${goalWhyWords(m[1]!, 'ar')}. استأنفه للمتابعة.`],
  [/^Stopped\.$/, () => 'أُوقف.'],
  [/^Paused: today’s limit on automatic work is used up\.$/, () => 'توقف مؤقتا: اكتمل الحد اليومي للعمل التلقائي.'],
];

/** A room's system line in `lang`: in Arabic each one the core wrote, anything else as it came; English as given. */
export function groupNoteWords(text: string, lang: string): string {
  if (lang !== 'ar') return text;
  for (const [re, to] of RULES) {
    const m = re.exec(text);
    if (m) return to(m);
  }
  return text;
}
