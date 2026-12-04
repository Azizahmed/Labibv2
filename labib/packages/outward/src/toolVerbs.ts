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
  ['Asked you a question', 'سألك سؤالًا'], ['Asking you a question', 'يسألك سؤالًا'],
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
  ['Pressed a key', 'ضغط مفتاحًا'], ['Pressing a key', 'يضغط مفتاحًا'],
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
  ['Messaged', 'راسل'], ['Messaging', 'يراسل'],
  ['Messaged every bot', 'راسل كل الوكلاء'], ['Messaging every bot', 'يراسل كل الوكلاء'],
  ['Posted to', 'نشر في'], ['Posting to', 'ينشر في'],
  ['Looked in your Mac’s folders', 'تصفّح مجلدات جهازك'], ['Looking in your Mac’s folders', 'يتصفّح مجلدات جهازك'],
  ['Searched your Mac for', 'بحث في جهازك عن'], ['Searching your Mac for', 'يبحث في جهازك عن'],
  ['Read from your Mac', 'قرأ من جهازك'], ['Reading from your Mac', 'يقرأ من جهازك'],
  ['Saved to your Mac', 'حفظ في جهازك'], ['Saving to your Mac', 'يحفظ في جهازك'],
  ['Listed its routines', 'عرض روتيناته'], ['Listing its routines', 'يعرض روتيناته'],
  ['Proposed a routine', 'اقترح روتينًا'], ['Proposing a routine', 'يقترح روتينًا'],
  ['Changed a routine', 'غيّر روتينًا'], ['Changing a routine', 'يغيّر روتينًا'],
  ['Deleted a routine', 'حذف روتينًا'], ['Deleting a routine', 'يحذف روتينًا'],
  ['Looked in your Vault', 'اطّلع على خزنتك'], ['Looking in your Vault', 'يطّلع على خزنتك'],
  ['Filled in from your Vault', 'ملأ من خزنتك'], ['Filling in from your Vault', 'يملأ من خزنتك'],
  ['Used a key from your Vault', 'استخدم مفتاحًا من خزنتك'], ['Using a key from your Vault', 'يستخدم مفتاحًا من خزنتك'],
  ['Asked you for a Vault item', 'طلب منك عنصرًا من الخزنة'], ['Asking you for a Vault item', 'يطلب منك عنصرًا من الخزنة'],
  ['Asked you to fill in a card', 'طلب منك تعبئة بطاقة'], ['Asking you to fill in a card', 'يطلب منك تعبئة بطاقة'],
  ['Proposed a goal', 'اقترح هدفًا'], ['Proposing a goal', 'يقترح هدفًا'],
  ['Finished its goal', 'أنهى هدفه'], ['Finishing its goal', 'ينهي هدفه'],
];

const AR_VERB = new Map(TOOL_VERBS);
const AR_THING: Record<string, string> = { 'a file': 'ملفًا', 'a bot': 'وكيلًا', 'a group': 'مجموعة' };
/** first strong isolate … pop: a file name or command kept in its own order inside an Arabic line */
const iso = (s: string): string => `\u2068${s}\u2069`;

/** A call's sentence as one line (chat-core `sentenceText`) in `lang`: the verb said, what it acted on kept whole. */
export function toolSentenceText(s: { verb: string; object?: string }, lang: 'ar' | 'en'): string {
  const verb = lang === 'ar' ? AR_VERB.get(s.verb) : undefined;
  if (!verb) return s.object ? `${s.verb} ${s.object}` : s.verb;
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
  if (!hit) return line;
  const object = line.slice(hit[0].length + 1);
  return toolSentenceText(object ? { verb: hit[0], object } : { verb: hit[0] }, lang);
}
