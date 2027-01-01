/**
 * Words the desktop's core says on its own, for main's process (no `t()` there: the window's strings never load in it).
 * The window reports its language (`labib:language`, @labib/wiring); main keeps it here and says a bot's question as
 * a system notification in it ("Ada has a question", «لدى Ada سؤال»). English unless the window said Arabic.
 */
import type { QuestionForm } from '@appubot/protocol';

export { sitePage } from '@labib/brand'; // a page of labib.bot in that language

export type WindowLanguage = 'en' | 'ar';

let language: WindowLanguage = 'en';

/** What the window said its language is (`en` until it says). */
export const windowLanguage = (): WindowLanguage => language;

let said = false;

/** The same, or undefined until the window (or the last run's file) has said it. */
export const saidWindowLanguage = (): WindowLanguage | undefined => (said ? language : undefined);

const languageWatchers = new Set<(lang: WindowLanguage) => void>();

/** Keep the window's language; anything but Arabic reads as English. Returns whether it changed. */
export function setWindowLanguage(next: unknown): boolean {
  const lang: WindowLanguage = next === 'ar' ? 'ar' : 'en';
  said = true;
  if (lang === language) return false;
  language = lang;
  for (const w of languageWatchers) {
    try { w(lang); } catch { /* one watcher's trouble isn't the others' */ }
  }
  return true;
}

/** Called whenever the window's language changes (the tray menu is drawn again in it); returns the way to stop. */
export function onWindowLanguage(watch: (lang: WindowLanguage) => void): () => void {
  languageWatchers.add(watch);
  return () => { languageWatchers.delete(watch); };
}

/** first strong isolate … pop: a bot's or app's Latin name kept in its own order inside an Arabic line */
const iso = (s: string) => `⁨${s}⁩`;

type Ask = 'question' | 'details' | 'vault' | 'app' | 'telegram' | 'routine' | 'routineChange' | 'botNew' | 'botChange';

/** [English (after the bot's name), Arabic ({bot} where the name goes)] */
const ASKS: Record<Ask, [string, string]> = {
  question: ['has a question', 'لدى {bot} سؤال'],
  details: ['needs a few details', 'يحتاج {bot} إلى بعض التفاصيل'],
  vault: ['needs something from your Vault', 'يحتاج {bot} إلى شيء من خزنتك'],
  app: ['needs {app}', 'يحتاج {bot} إلى {app}'],
  telegram: ['wants to connect Telegram', 'يريد {bot} ربط Telegram'],
  routine: ['proposes a routine', 'يقترح {bot} روتينا'],
  routineChange: ['proposes a change to a routine', 'يقترح {bot} تعديل روتين'],
  botNew: ['wants to make a new bot', 'يريد {bot} إنشاء وكيل جديد'],
  botChange: ['wants to change a bot', 'يريد {bot} تعديل وكيل'],
};

function askOf(form: Pick<QuestionForm, 'kind' | 'routine' | 'bot'> | undefined): Ask {
  switch (form?.kind) {
    case undefined: return 'question';
    case 'vault': return 'vault';
    case 'app': return 'app';
    case 'telegram': return 'telegram';
    case 'routine': return form.routine?.action === 'update' ? 'routineChange' : 'routine';
    case 'bot': return form.bot?.action === 'create' ? 'botNew' : 'botChange';
    default: return 'details';
  }
}

/**
 * A bot's question as a system notification's title (agentBridge `open`): "Ada has a question", "Ada needs Gmail",
 * "Ada proposes a routine"; in Arabic «لدى Ada سؤال», «يحتاج Ada إلى Gmail».
 */
export function questionTitle(botName: string, form: Pick<QuestionForm, 'kind' | 'routine' | 'bot' | 'app'> | undefined, lang: WindowLanguage = language): string {
  const [en, arabic] = ASKS[askOf(form)];
  const app = form?.app?.name ?? (lang === 'ar' ? 'تطبيق' : 'an app');
  if (lang !== 'ar') return `${botName} ${en.replace('{app}', app)}`;
  return arabic.replace('{bot}', iso(botName)).replace('{app}', iso(app));
}

/* ---------- a new bot's MEMORY.md ---------- */

/** The Arabic template's intro line; chat-core's `memoryIsEmpty` counts it as no memory, as it does the English one. */
export const MEMORY_INTRO_AR = 'حقائق وتفضيلات دائمة عُرفت أثناء العمل مع المستخدم.';

/**
 * A fresh MEMORY.md (a new bot's, or one cleared) in the window's language: chat-core's `memoryTemplate` (`english`)
 * as it is in English, its Arabic in Arabic. The bot's name stays as it is written.
 */
export function memoryTemplateWords(botName: string, english: string, lang: WindowLanguage = language): string {
  return lang === 'ar' ? `# الذاكرة - ${botName}\n\n${MEMORY_INTRO_AR}\n\n` : english;
}

// the core's own notices (NotificationsService.notify) and a goal's pause note, in the window's language
export { goalWhyWords, noticeWords, pushWords } from './notices';
// the menu bar / tray menu (wave 5 release fix: it stayed English in an Arabic window)
export { pcSignWords, type PcSignWords } from './pcSign'; // an agent in the cloud using this computer
export { trayWords, type LidState, type TrayWords } from './tray';
