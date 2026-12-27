/**
 * What the computer's core puts on a form card in English (chat-core forms.ts and goals.ts, agentBridge's cards):
 * field labels and hints, a routine's choices, a bot's or routine's rows, a goal's question. The phone says them in
 * Arabic as the desktop does (@labib/ui chatWords `coreWords`); a bot's own words and names are kept as they came.
 */
type Lang = string;

/** [English, Arabic] */
const WORDS: [string, string][] = [
  // the Vault's fields
  ['Name in the Vault', 'الاسم في الخزنة'], ['Website or app', 'الموقع أو التطبيق'], ['Username or email', 'اسم المستخدم أو البريد'],
  ['Password', 'كلمة المرور'], ['Name on card', 'الاسم على البطاقة'], ['Card number', 'رقم البطاقة'], ['Expiry', 'تاريخ الانتهاء'],
  ['Security code', 'رمز الأمان'], ['Variable name', 'اسم المتغير'], ['Key', 'المفتاح'],
  ['The bot reads the key from this variable, never in the chat.', 'يقرأ الوكيل المفتاح من هذا المتغير، لا من المحادثة.'],
  ['Full name', 'الاسم الكامل'], ['Email', 'البريد الإلكتروني'], ['Phone', 'الهاتف'], ['Company', 'الشركة'], ['Address', 'العنوان'],
  ['Address line 2', 'سطر العنوان الثاني'], ['City', 'المدينة'], ['State or region', 'الولاية أو المنطقة'], ['Postal code', 'الرمز البريدي'],
  ['Country', 'الدولة'], ['Bot token', 'رمز البوت'],
  // a routine's fields and choices
  ['Name', 'الاسم'], ['Schedule (cron)', 'الموعد (cron)'], ['Minute, hour, day of month, month, day of week.', 'الدقيقة، الساعة، يوم الشهر، الشهر، يوم الأسبوع.'],
  ['Repeat', 'التكرار'], ['At minute', 'عند الدقيقة'], ['0 to 59', 'من 0 إلى 59'], ['At', 'الساعة'], ['For “Certain days”.', 'لـ«أيام محددة».'],
  ['Day of the month', 'يوم الشهر'], ['For “Monthly”: 1 to 31.', 'لـ«شهريا»: من 1 إلى 31.'], ['Results', 'النتائج'],
  ['Every hour', 'كل ساعة'], ['Every day', 'كل يوم'], ['Sunday to Thursday', 'من الأحد إلى الخميس'], ['Weekdays', 'من الاثنين إلى الجمعة'], ['Certain days', 'أيام محددة'], ['Monthly', 'شهريا'],
  ['Notify me when done', 'نبّهني عند الانتهاء'], ['Keep them in the chat', 'اتركها في المحادثة'],
  ['Sun', 'الأحد'], ['Mon', 'الاثنين'], ['Tue', 'الثلاثاء'], ['Wed', 'الأربعاء'], ['Thu', 'الخميس'], ['Fri', 'الجمعة'], ['Sat', 'السبت'],
  // a goal's fields and question
  ['Goal', 'الهدف'], ['Turns at most', 'أقصى عدد للدورات'], ['Messages between the bots, at most', 'أقصى عدد للرسائل بين الوكلاء'],
  ['Work on this until it’s done?', 'هل يعمل على هذا حتى يُنجزه؟'],
  // a bot's or routine's rows
  ['Runs on', 'يعمل على'], ['Computer use', 'استخدام الكمبيوتر'], ['Job', 'الوظيفة'], ['Instructions', 'التعليمات'], ['Apps', 'التطبيقات'],
  ['Permissions', 'الأذونات'], ['Chief', 'القائد'], ['It will send', 'سيرسل'], ['When', 'الموعد'], ['Turned on', 'التشغيل'],
  ['Off', 'متوقف'], ['(none)', '(لا شيء)'], ['Yes', 'نعم'], ['No', 'لا'],
  // the permission choices on a change card (an older card's "Approve for me" is Auto by its earlier name)
  ['Approve for me', 'تلقائي'], ['Ask first', 'يستأذن أولا'], ['Accept edits', 'قبول التعديلات'], ['Auto', 'تلقائي'], ['Full access', 'وصول كامل'],
  ['Full access: runs everything without asking', 'وصول كامل: ينفّذ كل شيء دون أن يسأل'],
  ['Accept edits: changes files freely and asks before anything else', 'قبول التعديلات: يغيّر الملفات بحرية ويستأذن قبل أي شيء آخر'],
  ['Auto: goes ahead with safe actions and asks about the rest', 'تلقائي: يمضي في الخطوات الآمنة ويسأل عن الباقي'],
  ['Yes: messages every bot at once and leads its groups', 'نعم: يراسل كل الوكلاء معا ويقود فِرقه'],
];
const AR = new Map(WORDS);

/** first strong isolate … pop: a name kept in its own order inside an Arabic line */
const iso = (s: string) => `⁨${s}⁩`;

/**
 * One of the core's words on a card in `lang`. `field`: it is a field's label (a routine's days field is "On", the
 * same word as a row's value "On").
 */
export function coreWord(text: string, lang: Lang, field = false): string {
  if (lang !== 'ar' || !text) return text;
  if (text === 'On') return field ? 'الأيام' : 'مفعّل';
  const said = AR.get(text);
  if (said) return said;
  if (/^On: this (Mac|PC|computer)['’]s apps, mouse and keyboard$/.test(text)) return 'مفعّل: تطبيقات هذا الكمبيوتر والماوس ولوحة المفاتيح';
  const group = /^Let (.+) work on this until it’s done\?$/s.exec(text);
  if (group) return `هل تعمل ${iso(group[1]!)} على هذا حتى تُنجزه؟`;
  return text;
}
