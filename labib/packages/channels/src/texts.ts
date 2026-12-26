/**
 * What Labib itself says in a chat (not the bot's replies): pairing, commands, cards it can't show there. In Arabic to
 * someone who writes in Arabic, else in English.
 */
export type Lang = 'en' | 'ar';

export const langOf = (text: string): Lang => (/[؀-ۿ]/.test(text) ? 'ar' : 'en');

const EN = {
  private: 'This Labib is private. Open Labib on your computer → Settings → Channels → {platform}, then send:\npair <code>',
  wrongCode: "That code isn't right. The current one is in Labib → Settings → Channels → {platform}.",
  locked: 'Too many wrong codes. Try again in 15 minutes.',
  paired: 'Paired ✅ You can now talk to {bot} here. Send !help to see what you can do.',
  help: '{bot} is listening: just write. Each conversation here is its own chat in Labib.\n\n!new starts a new chat\n!stop stops what it is doing\n!help shows this',
  newChat: '✨ New chat started. What should we do?',
  stopped: '⏹ Stopped.',
  silence: "🎙 I couldn't hear anything in that voice message.",
  speechModel: '🎙 To have voice messages understood, open Labib on your computer → Settings → Voice and download the speech model.',
  fileTooBig: "📎 {name} is too big to send here. It's in Labib on your computer.",
  fileNotHere: "📎 {name}: {platform} doesn't take this kind of file from a bot. It's in Labib on your computer.",
  fetchTooBig: '{name} is too big for Labib to fetch (25 MB at most). Send it in the Labib app instead, or as a link.',
  fetchFailed: "Couldn't fetch {name} ({error}).",
  question: '❓ {question}\n\n{options}\n\nReply with a number, or with your own answer.',
  questionOpen: '❓ {question}\n\nReply with your answer.',
  secretCard: "🔐 {question}\n\nOpen Labib on your computer or phone to fill this in. Don't send passwords, card numbers, keys or tokens here.",
  appCard: '🔌 {question}\n\nOpen Labib on your computer or phone → Apps to finish this. It then goes on by itself.',
  form: '📝 {question}\n\n{fields}\n\nReply with these in one message, or fill in the form in Labib.',
  required: 'required',
  permission: '🔐 Approval needed: {title}\nReply allow or deny.',
  allowed: '✅ Allowed',
  denied: '🚫 Denied',
  answeredElsewhere: '🔐 {title}: answered in the app.',
  failed: '⚠️ {error}',
  somethingWrong: 'Something went wrong.',
};

const AR: typeof EN = {
  private: 'لبيب هذا خاص. افتح لبيب على كمبيوترك ← الإعدادات ← القنوات ← {platform}، ثم أرسل:\npair <الرمز>',
  wrongCode: 'هذا الرمز غير صحيح. الرمز الحالي في لبيب ← الإعدادات ← القنوات ← {platform}.',
  locked: 'رموز خاطئة كثيرة. حاول بعد 15 دقيقة.',
  paired: 'تم الاقتران ✅ يمكنك الآن التحدث مع {bot} هنا. أرسل ‎!help لترى ما يمكنك فعله.',
  help: '{bot} يسمعك: اكتب فقط. كل محادثة هنا محادثة مستقلة في لبيب.\n\n‎!new يبدأ محادثة جديدة\n‎!stop يوقف ما يعمل عليه\n‎!help يعرض هذه الرسالة',
  newChat: '✨ بدأت محادثة جديدة. ماذا نفعل؟',
  stopped: '⏹ توقف.',
  silence: '🎙 لم أسمع شيئا في هذه الرسالة الصوتية.',
  speechModel: '🎙 لتُفهم رسائلك الصوتية، افتح لبيب على كمبيوترك ← الإعدادات ← الصوت ونزّل نموذج الكلام.',
  fileTooBig: '📎 الملف {name} أكبر من أن يُرسل هنا. تجده في لبيب على كمبيوترك.',
  fileNotHere: '📎 {name}: لا يقبل {platform} هذا النوع من الملفات من البوتات. تجده في لبيب على كمبيوترك.',
  fetchTooBig: 'الملف {name} أكبر من أن يجلبه لبيب (25 ميغابايت على الأكثر). أرسله من تطبيق لبيب، أو أرسل رابطه.',
  fetchFailed: 'تعذّر جلب {name} ({error}).',
  question: '❓ {question}\n\n{options}\n\nردّ برقم، أو بإجابتك.',
  questionOpen: '❓ {question}\n\nردّ بإجابتك.',
  secretCard: '🔐 {question}\n\nافتح لبيب على كمبيوترك أو جوالك لتعبئة هذا. لا ترسل هنا كلمات مرور أو أرقام بطاقات أو مفاتيح أو رموز وصول.',
  appCard: '🔌 {question}\n\nافتح لبيب على كمبيوترك أو جوالك ← التطبيقات لإكمال هذا. ثم يكمل وحده.',
  form: '📝 {question}\n\n{fields}\n\nردّ بها كلها في رسالة واحدة، أو عبّئ النموذج في لبيب.',
  required: 'مطلوب',
  permission: '🔐 مطلوب إذنك: {title}\nردّ بـ allow للسماح أو deny للرفض.',
  allowed: '✅ سُمح',
  denied: '🚫 رُفض',
  answeredElsewhere: '🔐 {title}: أُجيب في التطبيق.',
  failed: '⚠️ {error}',
  somethingWrong: 'تعذّر تنفيذ الطلب.',
};

export type TextKey = keyof typeof EN;

export function say(lang: Lang, key: TextKey, vars: Record<string, string | number> = {}): string {
  const table = lang === 'ar' ? AR : EN;
  return table[key].replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
