/**
 * The words the core writes for share links, in the person's language: the card a bot's share asks on (a chat part, made
 * on the computer, as WebMCP's are: labib/packages/webmcp `strings.ts`), and the public pages a visitor meets (in both
 * languages, since nothing says which a visitor reads). The window's own words (Settings › Shared pages) are in
 * @labib/ui `shares/strings.ts`, through `t()`.
 */

export type ShareLang = 'en' | 'ar';

export const langOf = (tag: string | undefined): ShareLang => (/^ar\b/i.test(tag ?? '') ? 'ar' : 'en');

/** keeps a name or title in its own direction inside the sentence */
export const iso = (s: string): string => `⁨${s}⁩`;

export const SHARE: Record<ShareLang, string> = { en: 'Share', ar: 'مشاركة' };
export const DONT_SHARE: Record<ShareLang, string> = { en: "Don't share", ar: 'عدم المشاركة' };

/** whether a card's answer is Share, in either language (a phone or Telegram may answer in its own) */
export const isShare = (answer: string | null | undefined): boolean => {
  const a = (answer ?? '').trim().toLowerCase();
  return a === SHARE.en.toLowerCase() || a === SHARE.ar;
};

/** "30 days" / "30 يوما", with Arabic's number agreement */
export function daysText(lang: ShareLang, n: number): string {
  if (lang === 'en') return n === 1 ? '1 day' : `${n} days`;
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return n % 100 >= 11 && n % 100 <= 99 ? `${n} يوما` : `${n} يوم`;
}

/** a date as the person reads it, Latin digits and the Gregorian calendar in Arabic too */
export function dateText(lang: ShareLang, at: number): string {
  return new Date(at).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** a date and time as the person reads it ("6 December 2026 at 14:05"), in the computer's time zone (a cloud computer's TZ is the person's) */
export function dateTimeText(lang: ShareLang, at: number): string {
  return new Date(at).toLocaleString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

export interface AskShare {
  bot: string; title: string; days: number; expiresAt: number;
  /** when the bot showed the page in this chat */
  shownAt: number;
  /** the page's first heading (or first words), so the person knows which page it is */
  preview?: string;
}

/** the card: who shares what (the page, when it was shown, how it begins), that anyone with the link can open it, until when, and where to revoke it */
export function askShareText(lang: ShareLang, o: AskShare): string {
  const shown = dateTimeText(lang, o.shownAt);
  if (lang === 'ar') {
    return [
      `يريد ${iso(o.bot)} مشاركة الصفحة «${iso(o.title)}» برابط.`,
      '',
      `الصفحة: عُرضت في هذه المحادثة في ${shown}.${o.preview ? ` تبدأ بـ«${iso(o.preview)}».` : ''}`,
      '',
      `يستطيع أي شخص لديه الرابط فتح هذه الصفحة في المتصفح، دون لبيب ودون تسجيل دخول، حتى ${dateText(lang, o.expiresAt)} (${daysText(lang, o.days)}). يمكنك إلغاء الرابط في أي وقت من الإعدادات › الصفحات المشتركة. تبقى الصفحة على كمبيوتر لبيب.`,
    ].join('\n');
  }
  return [
    `${iso(o.bot)} wants to share the page “${iso(o.title)}” as a link.`,
    '',
    `The page: shown in this chat on ${shown}.${o.preview ? ` It begins “${iso(o.preview)}”.` : ''}`,
    '',
    `Anyone who has the link can open this page in a browser, without Labib and without signing in, until ${dateText(lang, o.expiresAt)} (${daysText(lang, o.days)}). You can revoke it at any time in Settings › Shared pages. The page stays on your Labib computer.`,
  ].join('\n');
}

/** the quiet line under every shared page (the owner's decision, 2026-12-06), in the language it was shared in */
export const MADE_WITH: Record<ShareLang, string> = { en: 'Made with Labib', ar: 'صُنع بلبيب' };

/** what a visitor reads when there is no page at that link (never, expired, revoked: all the same to them) */
export const GONE = {
  title: 'Page not available · الصفحة غير متاحة',
  en: 'This page isn’t available. The link may have expired or been revoked.',
  ar: 'هذه الصفحة غير متاحة. ربما انتهت صلاحية الرابط أو أُلغي.',
};

/** ...and when they (or everyone) asked too often */
export const BUSY = {
  title: 'Too many requests · طلبات كثيرة',
  en: 'Too many requests. Try again in a minute.',
  ar: 'طلبات كثيرة. أعد المحاولة بعد دقيقة.',
};

/** a protected link before its password: what it asks, in both languages, and nothing of the page behind it */
export const LOCKED = {
  title: 'Protected page · صفحة محمية',
  ar: { ask: 'هذه الصفحة محمية بكلمة مرور', how: 'أدخل كلمة المرور التي وصلتك مع الرابط.', field: 'كلمة المرور', open: 'فتح الصفحة', wrong: 'كلمة المرور غير صحيحة.' },
  en: { ask: 'This page is protected by a password', how: 'Enter the password you got with the link.', field: 'Password', open: 'Open the page', wrong: 'That password isn’t right.' },
} as const;

/** ...and when it was tried too often */
export const TRIES = {
  title: 'Too many tries · محاولات كثيرة',
  en: 'Too many tries with a wrong password. Wait a minute, then open the link again.',
  ar: 'محاولات كثيرة بكلمة مرور خاطئة. انتظر دقيقة ثم افتح الرابط من جديد.',
};

/**
 * The share host's refusals a person can meet (in a notice), by their code: the core sends the English, and the window says
 * it by the code through t() (@labib/ui serverWords `labib.server.error.<code>`, the same words; a test keeps them so).
 */
export const SHARE_ERRORS = {
  // a limited device asked for the links
  share_forbidden: {
    en: 'Shared pages are managed from your own devices with full access.',
    ar: 'تُدار الصفحات المشتركة من الأجهزة ذات الوصول الكامل.',
  },
  // a link that isn't there any more (revoked elsewhere, expired)
  share_not_found: {
    en: 'That shared page isn’t there any more.',
    ar: 'لم تعد هذه الصفحة المشتركة موجودة.',
  },
  // the Share card tapped on a device that may not allow it (a limited device, another team member's)
  share_answer_forbidden: {
    en: 'Only the agent’s owner can allow sharing this page, from a device with full access.',
    ar: 'يوافق على مشاركة هذه الصفحة صاحب الوكيل فقط، من جهاز له وصول كامل.',
  },
  // a team member asked to share a dashboard, which is the whole computer's
  share_dashboard_owner: {
    en: 'Only the owner of this computer can share a dashboard.',
    ar: 'مشاركة لوحة المعلومات متاحة لصاحب الكمبيوتر فقط.',
  },
  // too short or too long once the spaces around it are gone
  share_password: {
    en: 'The password needs 6 to 128 characters.',
    ar: 'كلمة المرور من 6 إلى 128 حرفا.',
  },
} as const satisfies Record<string, { en: string; ar: string }>;
export type ShareErrorCode = keyof typeof SHARE_ERRORS;
