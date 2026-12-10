/**
 * What the core says when it won't start a bot's work, in English and Arabic. The core writes the English (a turn's
 * error, an RPC refusal's message), and both windows and the phone show it as it came, so in Arabic each line it knows is
 * said by its key, its number kept whole. The network hold's pool (apps/headless netHold.ts) takes its English from
 * here; the cloud computer's limit on agents at once is the core's own (apps/desktop chat.ts), and
 * test/refusals.test.ts reads that source so the two stay the same words.
 */
export type RefusalLang = 'en' | 'ar';

/** every session group of the cloud computer still has a program running (`NetPoolFull`) */
const NET_POOL_FULL = {
  en: 'Your cloud computer has {n} agent sessions with programs still running. Stop a bot’s background work, or wait for it to finish, and try again.',
  ar: 'بلغ كمبيوترك السحابي حدّه من جلسات الوكلاء، وهو {n}، وكلها ما زالت برامجها تعمل. أوقف عمل أحد الوكلاء في الخلفية أو انتظر حتى ينتهي، ثم حاول مجددًا.',
};

export const REFUSALS = {
  netPoolFull: NET_POOL_FULL,
  // apps/desktop/src/main/core/services/chat.ts, the cloud computer's agents at once
  cloudBotsCap: {
    en: 'Your cloud computer is already running {n} agents at once. Wait for one to finish, or stop it, and try again.',
    ar: 'يشغّل كمبيوترك السحابي الآن أقصى ما يتّسع له من الوكلاء معًا، وهو {n}. انتظر حتى ينتهي أحدها أو أوقفه، ثم حاول مجددًا.',
  },
  // the same line as a cloud computer from before 2026-12-10 writes it ("bots"): read, never written
  cloudBotsCapBefore: {
    en: 'Your cloud computer is already running {n} bots at once. Wait for one to finish, or stop it, and try again.',
    ar: 'يشغّل كمبيوترك السحابي الآن أقصى ما يتّسع له من الوكلاء معًا، وهو {n}. انتظر حتى ينتهي أحدها أو أوقفه، ثم حاول مجددًا.',
  },
  // the same file: a Labib computer whose plan stopped it
  computerPaused: { en: 'This Labib computer is paused', ar: 'كمبيوتر لبيب هذا متوقّف مؤقتًا.' },
} as const satisfies Record<string, { en: string; ar: string }>;

export type RefusalKey = keyof typeof REFUSALS;

/**
 * The core's other refusals a person's own action in the window can meet (an RPC's `message`, shown in an error notice:
 * a bot or group without a name, a voice model not downloaded, a sign-in that waited too long). Each is the core's exact
 * English (apps/desktop/src/main/core, read by test/refusals.test.ts); `{name}` stands for what the core puts in. The
 * ones written for a bot (a tool's answer) stay English: no one reads them in the window.
 */
export const CORE_ERRORS: Record<string, { en: string; ar: string }> = {
  botName: { en: 'Bot name is required', ar: 'اكتب اسمًا للوكيل.' },
  botNeedsName: { en: 'A bot needs a name', ar: 'يحتاج الوكيل إلى اسم.' },
  botNeedsNameField: { en: 'Name: a bot needs a name', ar: 'الاسم: يحتاج الوكيل إلى اسم.' },
  nameRequired: { en: 'Name is required', ar: 'الاسم مطلوب.' },
  groupName: { en: 'A group needs a name', ar: 'تحتاج المجموعة إلى اسم.' },
  groupBot: { en: 'A group needs at least one bot', ar: 'تحتاج المجموعة إلى وكيل واحد على الأقل.' },
  groupLead: { en: 'The lead must be one of the members', ar: 'يجب أن يكون القائد أحد أعضاء المجموعة.' },
  routineNamePrompt: { en: 'A routine needs a name and a prompt', ar: 'يحتاج الروتين إلى اسم وطلب.' },
  scheduleNever: { en: 'Schedule: this never runs', ar: 'الجدول: لن يعمل هذا أبدًا.' },
  skillName: { en: 'Give the skill a name', ar: 'أعطِ المهارة اسمًا.' },
  messageEmpty: { en: 'Message is empty', ar: 'الرسالة فارغة.' },
  commandRequired: { en: 'Command is required', ar: 'اكتب الأمر.' },
  promptRequired: { en: 'Prompt is required', ar: 'اكتب الطلب.' },
  pathAbsolute: { en: 'Path must be absolute', ar: 'يجب أن يكون المسار كاملًا.' },
  fileOver2gb: { en: 'File is larger than 2 GB', ar: 'الملف أكبر من \u20682 GB\u2069.' },
  providerName: { en: 'Give the provider a name.', ar: 'أعطِ المزوّد اسمًا.' },
  keyVariable: { en: 'Give the key a variable name, like OPENAI_API_KEY.', ar: 'أعطِ المفتاح اسم متغيّر، مثل OPENAI_API_KEY.' },
  providerKeyFirst: { en: 'Save the provider’s key first.', ar: 'احفظ مفتاح المزوّد أولًا.' },
  tenProviders: { en: 'Ten providers at most: remove one first.', ar: 'عشرة مزوّدين على الأكثر: احذف واحدًا أولًا.' },
  providerGone: { en: 'That provider isn’t here any more.', ar: 'لم يعد هذا المزوّد هنا.' },
  // apps/desktop core chat.ts `ENGINE_GONE`: a bot on an engine no longer on the computer
  engineGone: { en: 'This agent’s engine is no longer available. Pick another in its settings.', ar: 'لم يعد محرّك هذا الوكيل متاحًا. اختر محرّكًا آخر من إعداداته.' },
  builtInProvider: { en: 'Built-in providers cannot be deleted', ar: 'لا يمكن حذف المزوّدين المدمجين.' },
  serverCommand: { en: 'Enter the command that starts the server, like npx.', ar: 'اكتب الأمر الذي يشغّل الخادم، مثل npx.' },
  serverAddressLocal: { en: 'Enter the server’s address, like http://127.0.0.1:11434/v1.', ar: 'اكتب عنوان الخادم، مثل http://127.0.0.1:11434/v1.' },
  serverAddressMcp: { en: 'Enter the server’s address, like https://example.com/mcp.', ar: 'اكتب عنوان الخادم، مثل https://example.com/mcp.' },
  addressHttp: { en: 'The address should start with http:// or https://.', ar: 'يجب أن يبدأ العنوان بـ http:// أو https://.' },
  addressHttps: { en: 'The address should start with https:// or http://.', ar: 'يجب أن يبدأ العنوان بـ https:// أو http://.' },
  telegramTaken: { en: 'Another bot already uses this Telegram token', ar: 'وكيل آخر يستخدم رمز Telegram هذا.' },
  telegramNotToken: { en: 'Bot token: not a Telegram bot token (123456789:AAH…)', ar: 'رمز الوكيل: ليس رمز وكيل في Telegram (123456789:AAH…).' },
  telegramRequired: { en: 'Bot token: Required', ar: 'رمز الوكيل: مطلوب.' },
  noThread: { en: 'No such thread', ar: 'هذه المحادثة غير موجودة.' },
  routineGone: { en: 'That routine is gone.', ar: 'لم يعد هذا الروتين موجودًا.' },
  connectorGone: { en: 'That connector was removed.', ar: 'أُزيل هذا الموصّل.' },
  officeBuiltIn: { en: 'The Office manager is built in and cannot be deleted.', ar: 'مدير المكتب مدمج ولا يمكن حذفه.' },
  // apps/desktop core services/officeName.ts: Labib's own agent keeps its name (item 49)
  officeNameLocked: { en: 'This is Labib’s own agent: its name can’t be changed.', ar: 'هذا وكيل لبيب نفسه، ولا يمكن تغيير اسمه.' },
  addAgentsThere: { en: 'Add agents in Labib on the computer', ar: 'أضف الوكلاء من لبيب على الكمبيوتر نفسه.' },
  computerUseOff: { en: 'Computer use is turned off in Labib settings', ar: 'استخدام الكمبيوتر متوقف في إعدادات لبيب.' },
  voiceInUse: { en: 'Voice is in use. Try again in a moment.', ar: 'الصوت قيد الاستخدام. حاول بعد لحظة.' },
  voiceModelMissing: { en: 'The voice model is not downloaded yet. Download it in Settings › Voice.', ar: 'لم يُنزَّل نموذج الصوت بعد. نزّله من الإعدادات › الصوت.' },
  speechModelMissing: { en: 'The speech model is not downloaded yet. Download it in Settings › Voice.', ar: 'لم يُنزَّل نموذج الكلام بعد. نزّله من الإعدادات › الصوت.' },
  voiceSettingUp: { en: 'The voice is still being set up on this computer. Try again in a minute.', ar: 'لا يزال الصوت قيد الإعداد على هذا الكمبيوتر. حاول بعد دقيقة.' },
  voiceUnavailable: { en: 'Voice is not available on this computer.', ar: 'الصوت غير متاح على هذا الكمبيوتر.' },
  nothingHeard: { en: 'Nothing was heard in the recording', ar: 'لم يُسمع شيء في التسجيل.' },
  recordingTooLarge: { en: 'That recording is too large.', ar: 'هذا التسجيل كبير جدًا.' },
  teachBusy: { en: 'A teach session is already in progress', ar: 'هناك جلسة تعليم جارية بالفعل.' },
  drawingBusy: { en: 'Already drawing characters. Wait for those, or stop them.', ar: 'يجري رسم شخصيات بالفعل. انتظرها أو أوقفها.' },
  characterGone: { en: 'That character isn’t in the library any more', ar: 'لم تعد هذه الشخصية في المكتبة.' },
  signInAccount: { en: 'Sign in to your Labib account first.', ar: 'سجّل الدخول إلى حسابك في لبيب أولًا.' },
  signInSettings: { en: 'Sign in to Labib first (Settings › Account).', ar: 'سجّل الدخول إلى لبيب أولًا (الإعدادات › الحساب).' },
  signInSlow: { en: 'The sign-in took too long. Start it again from Settings › Account.', ar: 'استغرق تسجيل الدخول وقتًا طويلًا. ابدأه من جديد من الإعدادات › الحساب.' },
  noCodeWaiting: { en: 'No login is waiting for a code. Start it again.', ar: 'لا يوجد تسجيل دخول ينتظر رمزًا. ابدأه من جديد.' },
  noSignInWaiting: { en: 'No sign-in is waiting here any more. Start it again.', ar: 'لم يعد هنا تسجيل دخول ينتظر. ابدأه من جديد.' },
  noUpdate: { en: 'No update has been downloaded yet.', ar: 'لم يُنزَّل أي تحديث بعد.' },
  noSelfUpdate: { en: 'This build of Labib doesn’t update itself.', ar: 'هذا الإصدار من لبيب لا يحدّث نفسه.' },
  noSelfUpdateInstall: { en: 'This build of Labib doesn’t update itself. Install it from the download page to get updates.', ar: 'هذا الإصدار من لبيب لا يحدّث نفسه. ثبّته من صفحة التنزيل لتصلك التحديثات.' },
  stopped: { en: 'Stopped.', ar: 'توقّف.' },
  profilesOnly: { en: 'Only Claude Code, Codex and Google Antigravity can have profiles', ar: 'لا تكون الملفات الشخصية إلا لـ Claude Code وCodex وGoogle Antigravity.' },
  workspacesOff: { en: 'Workspaces aren’t on this computer.', ar: 'المساحات غير متاحة على هذا الكمبيوتر.' },
  channelsOff: { en: 'Chat channels are not available on this computer.', ar: 'قنوات الدردشة غير متاحة على هذا الكمبيوتر.' },
  liveViewOff: { en: 'Live view isn’t available on this computer', ar: 'العرض المباشر غير متاح على هذا الكمبيوتر.' },
  screenOff: { en: 'The screen is not available right now', ar: 'الشاشة غير متاحة الآن.' },
  notCloud: { en: 'Not a Labib Cloud computer', ar: 'هذا ليس كمبيوتر لبيب سحابيًا.' },
  bundleNoManifest: { en: 'That isn’t a bot bundle (no manifest).', ar: 'هذه ليست حزمة وكيل (لا بيان فيها).' },
  bundleTooLarge: { en: 'That bundle is too large to be a bot.', ar: 'هذه الحزمة أكبر من أن تكون وكيلًا.' },
  cardExpiry: { en: 'Write the expiry date as MM/YY.', ar: 'اكتب تاريخ الانتهاء بصيغة MM/YY.' },
  cardDigits: { en: 'A card number has 12 to 19 digits.', ar: 'رقم البطاقة من 12 إلى 19 رقمًا.' },
  // apps/desktop core services/vault.ts: an item whose saved secret the key here can't open (#81), a secret it can't seal
  vaultLocked: { en: 'This item’s saved secret can’t be opened on this computer. Enter it again and save it.', ar: 'تعذّر فتح السرّ المحفوظ في هذا العنصر على هذا الكمبيوتر. أدخله مرة أخرى واحفظه.' },
  // apps/desktop core services/connectors.ts: a connector whose saved values the key here can't open
  connectorLocked: { en: 'Its saved values or sign-in can’t be opened on this computer. Enter them again, or sign in again.', ar: 'تعذّر فتح القيم المحفوظة أو تسجيل الدخول لهذا الموصّل على هذا الكمبيوتر. أدخلها مرة أخرى، أو سجّل الدخول من جديد.' },
  vaultNotSealed: { en: 'The secret couldn’t be locked with this computer’s key, so it wasn’t saved.', ar: 'تعذّر قفل السرّ بمفتاح هذا الكمبيوتر، فلم يُحفظ.' },
  goalWords: { en: 'The goal needs a few words', ar: 'يحتاج الهدف إلى بضع كلمات.' },
  goalInGroup: { en: 'Goals run in your own chat, not in a group', ar: 'تعمل الأهداف في محادثتك أنت، لا في مجموعة.' },
  providerNotFound: { en: 'Provider not found: {id}', ar: 'لم يُعثر على المزوّد: {id}' },
  agentNotFound: { en: 'Agent not found: {id}', ar: 'لم يُعثر على الوكيل: {id}' },
  fileNotFound: { en: 'File not found: {path}', ar: 'لم يُعثر على الملف: {path}' },
  skillNameInvalid: { en: 'Invalid skill name: {name}', ar: 'اسم مهارة غير صالح: {name}' },
};

const fill = (text: string, params: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));

/** A refusal in English, as the core writes it. */
export function refusalText(key: RefusalKey, params: Record<string, string | number> = {}): string {
  return fill(REFUSALS[key].en, params);
}

/** first-strong isolates around a number or a name, so it keeps its own order inside Arabic */
const isolate = (s: string): string => `\u2068${s}\u2069`;

const SAID: Record<string, { en: string; ar: string }> = { ...REFUSALS, ...CORE_ERRORS };

const PATTERNS = Object.keys(SAID).map((key) => {
  const en = SAID[key]!.en;
  const names = [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
  // the apostrophe as either the typographic one or a straight one, and a full stop the core may leave off
  const parts = en.replace(/\.$/, '').split(/\{\w+\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[’']/g, "['’]"));
  return { key, names, re: new RegExp(`^${parts.join('(.+?)')}\\.?$`) };
});

const OLDER = PATTERNS.find((p) => p.key === 'cloudBotsCapBefore')!;

/**
 * The core's refusal `message` in `lang`: in Arabic, a line it knows is said in Arabic with its numbers kept whole;
 * anything else (an agent's own words) is returned as it came, as it is in English (but for an older computer's "bots").
 */
export function refusalWords(message: string, lang: RefusalLang): string {
  if (lang !== 'ar') {
    // an older cloud computer's "bots at once" reads as today's words in English too
    const before = OLDER.re.exec(message.trim());
    return before ? fill(REFUSALS.cloudBotsCap.en, { n: before[1]! }) : message;
  }
  const text = message.trim();
  for (const { key, names, re } of PATTERNS) {
    const m = re.exec(text);
    if (m) return fill(SAID[key]!.ar, Object.fromEntries(names.map((n, i) => [n, isolate(m[i + 1]!)])));
  }
  return message;
}
