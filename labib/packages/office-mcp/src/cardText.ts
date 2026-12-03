/**
 * What the Office manager's cards say, in the person's language (`officeLang`: Arabic when the system's is). The cards
 * show in the chat, on the phone and on Telegram, so their words live here, beside the code that raises them, rather
 * than in the window's `t()`. What the tools answer the manager itself stays English: the manager answers the person in
 * their own language.
 */
import type { SafetyArea } from './spec';

export type CardLang = 'ar' | 'en';

/** The card's two answers. Only "Allow" lets a change through; whatever else comes back changes nothing. */
export const ANSWERS = {
  en: { allow: 'Allow', deny: "Don't allow" },
  ar: { allow: 'اسمح', deny: 'لا تسمح' },
} as const;

/** The manager's name when its bot can't be found (its own name, which the person may have changed, comes first). */
export const MANAGER_FALLBACK = { en: 'The Office manager', ar: 'مدير المكتب' } as const;

/** A bot field's change on a card: what it is, its new value, its old one. */
type Row = (now: string, was: string) => string;

interface CardText {
  setting(who: string): string;
  settingLine(label: string, shown: string, was: string): string;
  safety(who: string): string;
  newBotsAuto: string;
  botAuto(bot: string): string;
  openPage(who: string): string;
  openPageNote: string;
  pages: Record<SafetyArea, string>;
  hire(who: string): string;
  room(name: string): string;
  change(who: string, bot: string): string;
  rows: { name: Row; job: Row; instructions: Row; color: Row; effort: Row; model: Row };
  pinned(on: boolean): string;
  none: string;
  engineOwn: string;
}

export const CARD_TEXT: Record<CardLang, CardText> = {
  en: {
    setting: (who) => `${who} suggests a change to a setting:`,
    settingLine: (label, shown, was) => `• ${label}: ${shown} (now ${was})`,
    safety: (who) => `${who} suggests a safety change:`,
    newBotsAuto: '• New bots start on: Approve for me (now Full access)',
    botAuto: (bot) => `• ${bot}'s approval mode: Approve for me (now Full access)`,
    openPage: (who) => `${who} asks you to open a settings page:`,
    openPageNote: 'Whatever is typed there, you type: the Office manager never sees it.',
    pages: {
      providers: "the providers page (an engine's keys and sign-ins)",
      vault: 'the Vault page (passwords and cards the agents may use)',
      storage: 'the storage page (what Labib keeps, and clearing it)',
      updates: "Labib's updates",
      phone: 'the phone page (the paired devices)',
    },
    hire: (who) => `${who} wants to hire a team:`,
    room: (name) => `• A room: ${name}`,
    change: (who, bot) => `${who} wants to change ${bot}:`,
    rows: {
      name: (now, was) => `• Name: ${now} (was ${was})`,
      job: (now, was) => `• Job: ${now} (was ${was})`,
      instructions: (now, was) => `• Instructions: ${now} (was ${was})`,
      color: (now, was) => `• Colour: ${now} (was ${was})`,
      effort: (now, was) => `• Effort: ${now} (was ${was})`,
      model: (now, was) => `• Model: ${now} (was ${was})`,
    },
    pinned: (on) => `• Pinned: ${on ? 'yes' : 'no'}`,
    none: '(none)',
    engineOwn: "the engine's own",
  },
  ar: {
    setting: (who) => `يقترح ${who} تغيير إعداد:`,
    settingLine: (label, shown, was) => `• ${label}: ${shown} (الآن: ${was})`,
    safety: (who) => `يقترح ${who} تغييرًا في الأمان:`,
    newBotsAuto: '• يبدأ الوكلاء الجدد على: «وافق عنّي» (الآن: «وصول كامل»)',
    botAuto: (bot) => `• وضع الموافقة لدى ${bot}: «وافق عنّي» (الآن: «وصول كامل»)`,
    openPage: (who) => `يطلب منك ${who} فتح صفحة في الإعدادات:`,
    openPageNote: 'ما يُكتب هناك تكتبه أنت بنفسك: لا يراه مدير المكتب أبدًا.',
    pages: {
      providers: 'صفحة المزوّدين (مفاتيح المحرّكات وتسجيلات الدخول)',
      vault: 'صفحة الخزنة (كلمات المرور والبطاقات التي قد يستخدمها الوكلاء)',
      storage: 'صفحة التخزين (ما يحتفظ به لبيب، ومسحه)',
      updates: 'تحديثات لبيب',
      phone: 'صفحة الجوال (الأجهزة المقترنة)',
    },
    hire: (who) => `يريد ${who} توظيف فريق:`,
    room: (name) => `• غرفة: ${name}`,
    change: (who, bot) => `يريد ${who} تغيير ${bot}:`,
    rows: {
      name: (now, was) => `• الاسم: ${now} (كان: ${was})`,
      job: (now, was) => `• الوظيفة: ${now} (كانت: ${was})`,
      instructions: (now, was) => `• التعليمات: ${now} (كانت: ${was})`,
      color: (now, was) => `• اللون: ${now} (كان: ${was})`,
      effort: (now, was) => `• مستوى التفكير: ${now} (كان: ${was})`,
      model: (now, was) => `• النموذج: ${now} (كان: ${was})`,
    },
    pinned: (on) => `• مثبّت: ${on ? 'نعم' : 'لا'}`,
    none: '(لا شيء)',
    engineOwn: 'نموذج المحرّك نفسه',
  },
};
