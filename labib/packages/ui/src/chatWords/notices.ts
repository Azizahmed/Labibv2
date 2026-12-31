/**
 * The desktop core's own notices in the window's language, for main's process (no `t()` there): what
 * `NotificationsService.notify` raises as a system notification or an in-app toast ("Ada reached its goal",
 * "Gmail connected", "Labib 2026.1204.1 is ready", "Routines paused while Labib Cloud was paused"…). The core writes
 * them in English; in an Arabic window each one it wrote is said in Arabic here, names kept whole and in their own
 * order. A bot's own words (its question, its reply's preview, a file's caption, a goal's note) are left as they came.
 */
import { windowLanguage, type WindowLanguage } from './core';

/** first strong isolate … pop: a bot's, app's or file's name kept in its own order inside an Arabic line */
const iso = (s: string) => `⁨${s}⁩`;

type Rule = [RegExp, (m: RegExpExecArray) => string];

/** "used its 8 turns" / "used its 20 messages" / "out of time" / "It hit an error: …": why a goal paused (goals.ts, groups.ts) */
const WHY: Rule[] = [
  [/^used its (\d+) turns?$/, (m) => (m[1] === '1' ? 'استنفد دورته الوحيدة' : `استنفد دوراته الـ${m[1]}`)],
  [/^used its (\d+) messages?$/, (m) => (m[1] === '1' ? 'استنفد رسالته الوحيدة' : `استنفد رسائله الـ${m[1]}`)],
  [/^out of time$/, () => 'نفد وقته'],
  [/^It hit an error$/, () => 'واجه خطأ'],
  [/^It hit an error: (.+)$/s, (m) => `واجه خطأ: ${m[1]}`],
  [/^Stopped by you$/, () => 'أوقفته أنت'],
  [/^was stopped by you$/, () => 'أوقفته أنت'],
  [/^reached today’s limit on automatic work$/, () => 'اكتمل الحد اليومي للعمل التلقائي'],
];

function say(rules: Rule[], text: string): string | undefined {
  for (const [re, to] of rules) {
    const m = re.exec(text);
    if (m) return to(m);
  }
  return undefined;
}

/** Why a goal paused, as the core noted it, in `lang` (a bot's own note is kept). */
export function goalWhyWords(note: string, lang: WindowLanguage = windowLanguage()): string {
  return lang === 'ar' ? say(WHY, note) ?? note : note;
}

/** "Sarthak’s Cloud Computer", "Acme Cloud Computer", "My Cloud Computer" (chat-core `computerDisplayName`) */
function computerWords(where: string): string {
  if (where === 'My Cloud Computer') return 'كمبيوتري السحابي';
  if (where === 'Team Cloud Computer') return 'كمبيوتر الفريق السحابي';
  const m = /^(.+?)(?:['’]s?)? Cloud Computer$/.exec(where);
  return m ? `كمبيوتر ${iso(m[1]!)} السحابي` : iso(where);
}

/** a cloud bot's notice (chat-core `cloudNoticeTitle`), "· Acme Cloud Computer" after it on a team's */
function cloudTitle(name: string, kind: 'done' | 'needs' | 'failed', where?: string): string {
  const said = kind === 'done' ? `أنهى ${iso(name)} عمله` : kind === 'needs' ? `يحتاجك ${iso(name)}` : `لم يستطع ${iso(name)} الإنهاء`;
  return where ? `${said} · ${computerWords(where)}` : said;
}

const TITLES: Rule[] = [
  [/^Your agents reached today’s limit$/, () => 'وصل وكلاؤك إلى الحد اليومي'],
  [/^Your cloud computer ran out of memory and restarted$/, () => 'نفدت ذاكرة كمبيوترك السحابي فأُعيد تشغيله'],
  [/^(.+ Cloud Computer) ran out of memory and restarted$/s, (m) => `نفدت ذاكرة ${computerWords(m[1]!)} فأُعيد تشغيله`],
  [/^Approval needed: (.+)$/s, (m) => `مطلوب إذنك: ${iso(m[1]!)}`],
  [/^(.+) reached its goal$/s, (m) => `حقّق ${iso(m[1]!)} هدفه`],
  [/^(.+) needs you for its goal$/s, (m) => `يحتاجك ${iso(m[1]!)} لإكمال هدفه`],
  [/^(.+) paused its goal$/s, (m) => `أوقف ${iso(m[1]!)} هدفه مؤقتا`],
  [/^(.+) sent a file$/s, (m) => `أرسل ${iso(m[1]!)} ملفا`],
  [/^Labib (\S+) is ready$/, (m) => `لبيب ${iso(m[1]!)} جاهز`],
  [/^Updating Labib to (\S+)$/, (m) => `يجري تحديث لبيب إلى ${iso(m[1]!)}`],
  [/^Labib needs an update$/, () => 'يحتاج لبيب إلى تحديث'],
  [/^Labib is still running$/, () => 'لبيب ما زال يعمل'],
  [/^Labib was resting to save memory$/, () => 'توقف لبيب مؤقتا لتوفير الذاكرة'],
  [/^Telegram paired$/, () => 'رُبط Telegram'],
  [/^Device paired$/, () => 'رُبط جهاز'],
  [/^Apps are ready$/, () => 'التطبيقات جاهزة'],
  [/^Routines paused while Labib Cloud was paused$/, () => 'توقفت الروتينات أثناء إيقاف لبيب السحابي مؤقتا'],
  [/^Another (.+) account connected$/s, (m) => `رُبط حساب آخر في ${iso(m[1]!)}`],
  [/^(.+) (?:wasn't|isn't|wasn’t|isn’t) connected$/s, (m) => `لم يُربط ${iso(m[1]!)}`],
  [/^(.+) needs connecting again$/s, (m) => `يحتاج ${iso(m[1]!)} إلى ربطه من جديد`],
  [/^(.+) connected$/s, (m) => `رُبط ${iso(m[1]!)}`],
  [/^(.+) added$/s, (m) => `أُضيف ${iso(m[1]!)}`],
  [/^(.+) paired$/s, (m) => `رُبط ${iso(m[1]!)}`],
  [/^(.+) · (.+)['’]s chat$/s, (m) => `${iso(m[1]!)} · محادثة ${iso(m[2]!)}`],
  [/^(.+) finished(?: · (.+ Cloud Computer))?$/s, (m) => cloudTitle(m[1]!, 'done', m[2])],
  [/^(.+) needs you(?: · (.+ Cloud Computer))?$/s, (m) => cloudTitle(m[1]!, 'needs', m[2])],
  [/^(.+) couldn’t finish(?: · (.+ Cloud Computer))?$/s, (m) => cloudTitle(m[1]!, 'failed', m[2])],
];

/** "“a”, “b” and 2 more" (chat-core `skippedRoutinesText`) */
// each name isolated (FSI … PDI), so an English routine's name keeps its place in an Arabic line
const listWords = (list: string) => list.replace(/ and (\d+) more$/, ' و$1 غيرها').replace(/”, “/g, '\u2069»، «\u2068').replace(/“/g, '«\u2068').replace(/”/g, '\u2069»');

/** a person's name as the core says it, or its stand-in */
const someone = (who: string) => (who === 'A user' ? 'مستخدم' : who === 'Someone' ? 'شخص ما' : iso(who));

const BODIES: Rule[] = [
  [/^They start nothing by themselves until tomorrow\. You can still write to them, or raise the limit in Settings › General\.$/, () => 'يعود العمل التلقائي غدا. يمكنك مراسلتهم الآن، أو رفع الحد من الإعدادات › عام.'],
  [/^What was running there was cut off\. The files are still there\.$/, () => 'توقف ما كان يعمل عليه. الملفات باقية كما هي.'],
  [/^Done$/, () => 'انتهى'],
  [/^Error: (.+)$/s, (m) => `خطأ: ${m[1]}`],
  [/^Back in a moment\.$/, () => 'يعود بعد لحظة.'],
  [/^Labib restarts by itself to install it once your bots are idle, and they carry on where they left off\.$/, () => 'يعيد لبيب تشغيل نفسه لتثبيته عندما ينتهي وكلاؤك من عملهم، ثم يكملون من حيث توقفوا.'],
  [/^Your bots can use it now\.$/, () => 'يمكن لوكلائك استخدامه الآن.'],
  [/^The sign-in page was left unfinished\. Add it again to try once more\.$/, () => 'لم تكتمل صفحة تسجيل الدخول. أضف الحساب من جديد لإعادة المحاولة.'],
  [/^The sign-in did not finish\.$/, () => 'لم يكتمل تسجيل الدخول.'],
  [/^The sign-in did not finish: (.+)$/s, (m) => `لم يكتمل تسجيل الدخول: ${m[1]}`],
  [/^Its sign-in ended\. Connect it again in Apps\.$/, () => 'انتهت جلسة الدخول. أعد الربط من صفحة التطبيقات.'],
  [/^Connect apps for your bots in Apps\.$/, () => 'اربط التطبيقات لوكلائك من صفحة التطبيقات.'],
  [/^Your bots keep using (.+) unless they are told to use the new one\. Change the default in Apps\.$/s, (m) => `يواصل وكلاؤك استخدام ${iso(m[1]!)} ما لم يُطلب منهم استخدام الجديد. غيّر الافتراضي في التطبيقات.`],
  [/^(.+) can now control Labib\.$/s, (m) => `يمكن لـ${someone(m[1]!)} الآن التحكم في لبيب.`],
  [/^(.+?) can now message (.+?)( \(.+\))?\.$/s, (m) => `يمكن لـ${someone(m[1]!)} الآن مراسلة ${m[2] === 'your bot' ? 'وكيلك' : iso(m[2]!)}${m[3] ? ` ${iso(m[3].trim())}` : ''}.`],
  [/^It (.+)\. Resume it to keep going\.$/s, (m) => `${goalWhyWords(m[1]!, 'ar')}. استأنفه للمتابعة.`],
  [/^On (.+ Cloud Computer)$/, (m) => `على ${computerWords(m[1]!)}`],
  [/^Notifications are working\.$/, () => 'الإشعارات تعمل.'],
  [/^This version of Labib has stopped working\. Update to keep using it\.$/, () => 'لم يعد هذا الإصدار من لبيب مدعوما. حدّثه للمتابعة.'],
  [/^Labib keeps running in (the taskbar’s notification area|the system tray)\. To quit, use its icon there or press Ctrl\+Q in its window\.$/, (m) => `يبقى لبيب يعمل في ${m[1] === 'the system tray' ? 'علبة النظام' : 'منطقة الإشعارات في شريط المهام'}. لإنهائه استخدم أيقونته هناك أو اضغط Ctrl+Q في نافذته.`],
  [/^(A routine|(\d+) routines) didn’t run while your Labib computer was paused: (.+)\. (?:It runs|They run) again on schedule from now\.$/s, (m) => {
    const n = m[2] ? Number(m[2]) : 1;
    const head = n === 1 ? 'لم يعمل روتين' : n === 2 ? 'لم يعمل روتينان' : n <= 10 ? `لم تعمل ${n} روتينات` : `لم يعمل ${n} روتينا`;
    const tail = n === 1 ? 'يعود للعمل في موعده من الآن.' : 'تعود للعمل في مواعيدها من الآن.';
    return `${head} أثناء إيقاف كمبيوتر لبيب مؤقتا: ${listWords(m[3]!)}. ${tail}`;
  }],
];

/** what a phone push says that the core wrote (push.ts `pushText`, the `push.text` its callers give) */
const PUSH_LINES: Rule[] = [
  [/^Approval needed: (.+)$/s, (m) => `مطلوب إذنك: ${iso(m[1]!)}`],
  [/^Paused its goal: it (.+)$/s, (m) => `أوقف هدفه مؤقتا: ${goalWhyWords(m[1]!, 'ar')}`],
  [/^Couldn’t finish$/, () => 'تعذّر الإنهاء'],
];

/**
 * A phone push in `lang` (the phone's own, else the window's): with previews off "<bot> finished / needs you /
 * couldn’t finish" said whole; with previews on the bot's name or title as it is (none: «لبيب»), and the core's own line (an approval,
 * a paused goal, Done, an error's head) said in Arabic, the bot's own words as they came.
 */
export function pushWords(p: { title?: string; body: string; botName: string }, lang: WindowLanguage = windowLanguage()): { title?: string; body: string } {
  if (lang !== 'ar') return p;
  const name = p.botName || 'لبيب';
  if (p.title === undefined) {
    const off = /^(?:.+) (finished|needs you|couldn’t finish)$/s.exec(p.body);
    if (off) return { body: cloudTitle(name, off[1] === 'finished' ? 'done' : off[1] === 'needs you' ? 'needs' : 'failed') };
    return p;
  }
  return { title: p.title || 'لبيب', body: say(PUSH_LINES, p.body) ?? say(BODIES, p.body) ?? p.body };
}

/**
 * A notice's title and body in the window's language: in Arabic, what the core wrote said in Arabic, anything else
 * (a bot's words) as it came; in English exactly as given.
 */
export function noticeWords(n: { title: string; body?: string }, lang: WindowLanguage = windowLanguage()): { title: string; body: string } {
  const body = n.body ?? '';
  if (lang !== 'ar') return { title: n.title, body };
  return { title: say(TITLES, n.title) ?? n.title, body: body ? say(BODIES, body) ?? body : body };
}
