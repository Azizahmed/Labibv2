/**
 * A call's verb as the agents' core writes it (chat-core toolText `toolSentence`, workTrail `trailSentence`: "Read",
 * "Ran", "Sent you a message"), past and present, in Arabic: the bot is the one doing it. The window says them by its
 * `labib.app.tool.verb.*` keys (@labib/ui appWords/last.ts), the phone by `toolSentenceText`. A verb Labib doesn't
 * know (a click "at 120, 300", an app's own tool) keeps its English whole.
 */
export const TOOL_VERBS: [string, string][] = [
  ['Read', 'قرأ'], ['Reading', 'يقرأ'],
  ['Ran', 'شغّل'], ['Running', 'يشغّل'],
  ['Edited', 'عدّل'], ['Editing', 'يعدّل'],
  ['Deleted', 'حذف'], ['Deleting', 'يحذف'],
  ['Moved', 'نقل'], ['Moving', 'ينقل'],
  ['Searched for', 'بحث عن'], ['Searching for', 'يبحث عن'],
  ['Fetched', 'جلب'], ['Fetching', 'يجلب'],
  ['Searched the web for', 'بحث في الويب عن'], ['Searching the web for', 'يبحث في الويب عن'],
  ['Sent you', 'أرسل إليك'], ['Sending you', 'يرسل إليك'],
  ['Asked you a question', 'سألك سؤالا'], ['Asking you a question', 'يسألك سؤالا'],
  ['Notified you', 'نبّهك'], ['Notifying you', 'ينبّهك'],
  ['Saved to memory', 'حفظ في الذاكرة'], ['Saving to memory', 'يحفظ في الذاكرة'],
  ['Updated its memory', 'حدّث ذاكرته'], ['Updating its memory', 'يحدّث ذاكرته'],
  ['Removed from its memory', 'حذف من ذاكرته'], ['Removing from its memory', 'يحذف من ذاكرته'],
  ['Read its memory', 'قرأ ذاكرته'], ['Reading its memory', 'يقرأ ذاكرته'],
  ['Saved skill', 'حفظ المهارة'], ['Saving skill', 'يحفظ المهارة'],
  ['Listed the bots', 'عرض قائمة الوكلاء'], ['Listing the bots', 'يعرض قائمة الوكلاء'],
  ['Looked at a bot', 'اطّلع على وكيل'], ['Looking at a bot', 'يطّلع على وكيل'],
  ['Looked at its profile', 'اطّلع على ملفه'], ['Looking at its profile', 'يطّلع على ملفه'],
  ['Read a bot’s chat', 'قرأ محادثة وكيل'], ['Reading a bot’s chat', 'يقرأ محادثة وكيل'],
  ['Read its own chat', 'قرأ محادثته'], ['Reading its own chat', 'يقرأ محادثته'],
  ['Loaded tools', 'حمّل الأدوات'], ['Loading tools', 'يحمّل الأدوات'],
  ['Updated the plan', 'حدّث الخطة'], ['Updating the plan', 'يحدّث الخطة'],
  ['Switched mode', 'بدّل الوضع'], ['Switching mode', 'يبدّل الوضع'],
  ['Thought', 'فكّر'], ['Thinking', 'يفكّر'],
  ['Looked at the screen', 'نظر إلى الشاشة'], ['Looking at the screen', 'ينظر إلى الشاشة'],
  ['Waited for the screen', 'انتظر الشاشة'], ['Waiting for the screen', 'ينتظر الشاشة'],
  ['Pressed a key', 'ضغط مفتاحا'], ['Pressing a key', 'يضغط مفتاحا'],
  ['Typed', 'كتب'], ['Typing', 'يكتب'],
  ['Read the clipboard', 'قرأ الحافظة'], ['Reading the clipboard', 'يقرأ الحافظة'],
  ['Wrote the clipboard', 'كتب في الحافظة'], ['Writing the clipboard', 'يكتب في الحافظة'],
  ['Read the app’s controls', 'قرأ عناصر التطبيق'], ['Reading the app’s controls', 'يقرأ عناصر التطبيق'],
  ['Listed apps', 'عرض التطبيقات'], ['Listing apps', 'يعرض التطبيقات'],
  ['Listed windows', 'عرض النوافذ'], ['Listing windows', 'يعرض النوافذ'],
  ['Used the computer', 'استخدم الكمبيوتر'], ['Using the computer', 'يستخدم الكمبيوتر'],
  ['Looked for the right app tool', 'بحث عن أداة التطبيق المناسبة'], ['Looking for the right app tool', 'يبحث عن أداة التطبيق المناسبة'],
  ['Read how an app tool works', 'قرأ طريقة عمل أداة تطبيق'], ['Reading how an app tool works', 'يقرأ طريقة عمل أداة تطبيق'],
  ['Asked you to connect', 'طلب منك ربط'], ['Asking you to connect', 'يطلب منك ربط'],
  ['Sent you a message', 'أرسل إليك رسالة'], ['Sending you a message', 'يرسل إليك رسالة'],
  ['Sent you a voice message', 'أرسل إليك رسالة صوتية'], ['Sending you a voice message', 'يرسل إليك رسالة صوتية'],
  ['Made a photo', 'صنع صورة'], ['Making a photo', 'يصنع صورة'],
  ['Messaged', 'راسل'], ['Messaging', 'يراسل'],
  ['Messaged every bot', 'راسل كل الوكلاء'], ['Messaging every bot', 'يراسل كل الوكلاء'],
  ['Posted to', 'نشر في'], ['Posting to', 'ينشر في'],
  ['Looked in your Mac’s folders', 'تصفّح مجلدات جهازك'], ['Looking in your Mac’s folders', 'يتصفّح مجلدات جهازك'],
  ['Searched your Mac for', 'بحث في جهازك عن'], ['Searching your Mac for', 'يبحث في جهازك عن'],
  ['Read from your Mac', 'قرأ من جهازك'], ['Reading from your Mac', 'يقرأ من جهازك'],
  ['Saved to your Mac', 'حفظ في جهازك'], ['Saving to your Mac', 'يحفظ في جهازك'],
  ['Listed its routines', 'عرض روتيناته'], ['Listing its routines', 'يعرض روتيناته'],
  ['Proposed a routine', 'اقترح روتينا'], ['Proposing a routine', 'يقترح روتينا'],
  ['Changed a routine', 'غيّر روتينا'], ['Changing a routine', 'يغيّر روتينا'],
  ['Deleted a routine', 'حذف روتينا'], ['Deleting a routine', 'يحذف روتينا'],
  ['Looked in your Vault', 'اطّلع على خزنتك'], ['Looking in your Vault', 'يطّلع على خزنتك'],
  ['Filled in from your Vault', 'ملأ من خزنتك'], ['Filling in from your Vault', 'يملأ من خزنتك'],
  ['Used a key from your Vault', 'استخدم مفتاحا من خزنتك'], ['Using a key from your Vault', 'يستخدم مفتاحا من خزنتك'],
  ['Asked you for a Vault item', 'طلب منك عنصرا من الخزنة'], ['Asking you for a Vault item', 'يطلب منك عنصرا من الخزنة'],
  ['Asked you to fill in a card', 'طلب منك تعبئة بطاقة'], ['Asking you to fill in a card', 'يطلب منك تعبئة بطاقة'],
  ['Proposed a goal', 'اقترح هدفا'], ['Proposing a goal', 'يقترح هدفا'],
  ['Finished its goal', 'أنهى هدفه'], ['Finishing its goal', 'ينهي هدفه'],
  // Labib's own tools (chat-core workTrail LABIB_TOOLS)
  ['Opened a web page', 'فتح صفحة ويب'], ['Opening a web page', 'يفتح صفحة ويب'],
  ['Read a web page', 'قرأ صفحة ويب'], ['Reading a web page', 'يقرأ صفحة ويب'],
  ['Clicked on a web page', 'ضغط في صفحة ويب'], ['Clicking on a web page', 'يضغط في صفحة ويب'],
  ['Typed on a web page', 'كتب في صفحة ويب'], ['Typing on a web page', 'يكتب في صفحة ويب'],
  ['Moved through a web page', 'تصفح صفحة ويب'], ['Moving through a web page', 'يتصفح صفحة ويب'],
  ['Looked at a web page', 'نظر إلى صفحة ويب'], ['Looking at a web page', 'ينظر إلى صفحة ويب'],
  ['Closed a web page', 'أغلق صفحة ويب'], ['Closing a web page', 'يغلق صفحة ويب'],
  ['Checked what a web page can do', 'اطّلع على ما تتيحه صفحة ويب'], ['Checking what a web page can do', 'يطّلع على ما تتيحه صفحة ويب'],
  ['Used a web page', 'استخدم صفحة ويب'], ['Using a web page', 'يستخدم صفحة ويب'],
  ['Read your tasks', 'قرأ مهامك'], ['Reading your tasks', 'يقرأ مهامك'],
  ['Added a task', 'أضاف مهمة'], ['Adding a task', 'يضيف مهمة'],
  ['Changed a task', 'عدّل مهمة'], ['Changing a task', 'يعدّل مهمة'],
  ['Read your notes', 'قرأ ملاحظاتك'], ['Reading your notes', 'يقرأ ملاحظاتك'],
  ['Wrote a note', 'كتب ملاحظة'], ['Writing a note', 'يكتب ملاحظة'],
  ['Changed a note', 'عدّل ملاحظة'], ['Changing a note', 'يعدّل ملاحظة'],
  ['Read a meeting', 'قرأ اجتماعا'], ['Reading a meeting', 'يقرأ اجتماعا'],
  ['Looked in your meetings', 'بحث في اجتماعاتك'], ['Looking in your meetings', 'يبحث في اجتماعاتك'],
  ['Saved a meeting summary', 'حفظ ملخص اجتماع'], ['Saving a meeting summary', 'يحفظ ملخص اجتماع'],
];

const AR_VERB = new Map(TOOL_VERBS);
const AR_THING: Record<string, string> = { 'a file': 'ملفا', 'a bot': 'وكيلا', 'a group': 'مجموعة' };
/** first strong isolate … pop: a file name or command kept in its own order inside an Arabic line */
const iso = (s: string): string => `\u2068${s}\u2069`;

/** A call's sentence as one line (chat-core `sentenceText`) in `lang`: the verb said, what it acted on kept whole. */
export function toolSentenceText(s: { verb: string; object?: string }, lang: 'ar' | 'en'): string {
  const verb = lang === 'ar' ? AR_VERB.get(s.verb) : undefined;
  if (!verb) return (lang === 'ar' ? toolPhraseText(s.verb, s.object, lang) : undefined) ?? (s.object ? `${s.verb} ${s.object}` : s.verb);
  if (!s.object) return verb;
  return `${verb} ${AR_THING[s.object] ?? iso(s.object)}`;
}

const BY_LENGTH = [...TOOL_VERBS].sort((a, b) => b[0].length - a[0].length);

/**
 * A call's sentence already made one line ("Ran npm test", the phone's step text) in `lang`: the longest verb it starts
 * with is said, the rest kept whole. Unknown, or English, it comes back as it was.
 */
export function toolLineText(line: string, lang: 'ar' | 'en'): string {
  if (lang !== 'ar') return line;
  const hit = BY_LENGTH.find(([en]) => line === en || line.startsWith(`${en} `));
  // a whole sentence (a click "at 120, 300", "Typed “hi” in Notes", "Updated its name") is said as one
  const phrase = toolPhraseText(line, undefined, lang);
  if (phrase && hit?.[0] !== line) return phrase;
  if (!hit) return line;
  const object = line.slice(hit[0].length + 1);
  return toolSentenceText(object ? { verb: hit[0], object } : { verb: hit[0] }, lang);
}

/* ---------- whole sentences: the computer's actions and a bot's own changes ---------- */

/** [English, Arabic] verbs of a computer action (chat-core computerSummary `actionSentence`), past and present */
const ACTION_VERBS: [string, string][] = [
  ['Double-clicked', 'نقر نقرا مزدوجا'], ['Double-clicking', 'ينقر نقرا مزدوجا'],
  ['Right-clicked', 'نقر بالزر الأيمن'], ['Right-clicking', 'ينقر بالزر الأيمن'],
  ['Clicked', 'نقر'], ['Clicking', 'ينقر'],
  ['Moved the pointer', 'حرّك المؤشر'], ['Moving the pointer', 'يحرّك المؤشر'],
  ['Dragged', 'سحب'], ['Dragging', 'يسحب'],
  ['Scrolled', 'مرّر'], ['Scrolling', 'يمرّر'],
];
const AR_ACTION = new Map(ACTION_VERBS);
const ACTION = new RegExp(`^(${ACTION_VERBS.map(([en]) => en.replace(/[-]/g, '\\-')).join('|')})(?: (up|down|left|right))?( \\(\\d+, \\d+\\)(?: → \\(\\d+, \\d+\\))?)?(?: in (.+))?$`, 's');
const DIRECTION: Record<string, string> = { up: 'للأعلى', down: 'للأسفل', left: 'لليسار', right: 'لليمين' };
/** [English, Arabic, Arabic for the thing when the core had no name for it] */
const NAMED_ACTIONS: [RegExp, string, string][] = [
  [/^Opened (.+)$/s, 'فتح {x}', 'تطبيقا'], [/^Opening (.+)$/s, 'يفتح {x}', 'تطبيقا'],
  [/^Switched to (.+)$/s, 'انتقل إلى {x}', 'نافذة'], [/^Switching to (.+)$/s, 'ينتقل إلى {x}', 'نافذة'],
  [/^Looked at (.+)$/s, 'نظر إلى {x}', 'نافذة'], [/^Looking at (.+)$/s, 'ينظر إلى {x}', 'نافذة'],
  [/^Pressed (.+)$/s, 'ضغط {x}', ''], [/^Pressing (.+)$/s, 'يضغط {x}', ''],
  [/^Read (.+)’s controls$/s, 'قرأ عناصر {x}', ''], [/^Reading (.+)’s controls$/s, 'يقرأ عناصر {x}', ''],
];
const UNNAMED = new Set(['an app', 'a window']);
/** what a bot changed of itself or another bot (chat-core toolText `botFields`): [its, a bot's] */
const FIELDS: Record<string, [string, string]> = {
  name: ['اسمه', 'الاسم'], look: ['مظهره', 'المظهر'], job: ['وظيفته', 'الوظيفة'], instructions: ['تعليماته', 'التعليمات'],
  model: ['نموذجه', 'النموذج'], profile: ['ملفه', 'الملف'],
};
const andList = (items: string[]): string => (items.length > 1 ? `${items.slice(0, -1).join('، ')} و${items[items.length - 1]}` : items[0] ?? '');

/**
 * A whole sentence the verb table can't say by its first word, in `lang`: a computer action ("Clicked (120, 300) in
 * Safari", "Typed “hello” in Notes", "Scrolled down", "Opened Safari") and a bot's change ("Updated its name and job").
 * Coordinates, keys, typed text and names are kept whole. Undefined when it isn't one of these, or in English.
 */
export function toolPhraseText(verb: string, object: string | undefined, lang: 'ar' | 'en'): string | undefined {
  if (lang !== 'ar') return undefined;
  const line = object ? `${verb} ${object}` : verb;
  let m: RegExpExecArray | null;
  if ((m = /^(Updated|Updating) (its|a bot’s) (.+)$/s.exec(line))) {
    const own = m[2] === 'its';
    const names = m[3]!.split(/, | and /).map((f) => FIELDS[f]?.[own ? 0 : 1]);
    if (names.some((n) => !n)) return undefined;
    const said = andList(names as string[]);
    const done = m[1] === 'Updated';
    return own ? `${done ? 'حدّث' : 'يحدّث'} ${said}` : `${done ? 'حدّث' : 'يحدّث'} ${said} لوكيل`;
  }
  if ((m = /^(Typed|Typing) (“.*”)(?: in (.+))?$/s.exec(line))) {
    return `${m[1] === 'Typed' ? 'كتب' : 'يكتب'} ${iso(m[2]!)}${m[3] ? ` في ${iso(m[3])}` : ''}`;
  }
  if ((m = ACTION.exec(line))) {
    const said = [AR_ACTION.get(m[1]!)!];
    if (m[2]) said.push(DIRECTION[m[2]]!);
    if (m[3]) said.push(iso(m[3].trim()));
    if (m[4]) said.push(`في ${iso(m[4])}`);
    return said.join(' ');
  }
  for (const [re, ar, unnamed] of NAMED_ACTIONS) {
    const hit = re.exec(line);
    if (!hit) continue;
    const x = hit[1]!;
    if (UNNAMED.has(x)) return unnamed ? ar.replace('{x}', unnamed) : undefined;
    return ar.replace('{x}', iso(x));
  }
  return undefined;
}
