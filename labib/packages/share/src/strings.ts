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

export const SHARE: Record<ShareLang, string> = { en: 'Share', ar: 'شارك' };
export const DONT_SHARE: Record<ShareLang, string> = { en: "Don't share", ar: 'لا تشارك' };

/** whether a card's answer is Share, in either language (a phone or Telegram may answer in its own) */
export const isShare = (answer: string | null | undefined): boolean => {
  const a = (answer ?? '').trim().toLowerCase();
  return a === SHARE.en.toLowerCase() || a === SHARE.ar;
};

/** "30 days" / "30 يومًا", with Arabic's number agreement */
export function daysText(lang: ShareLang, n: number): string {
  if (lang === 'en') return n === 1 ? '1 day' : `${n} days`;
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return n % 100 >= 11 && n % 100 <= 99 ? `${n} يومًا` : `${n} يوم`;
}

/** a date as the person reads it, Latin digits and the Gregorian calendar in Arabic too */
export function dateText(lang: ShareLang, at: number): string {
  return new Date(at).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export interface AskShare { bot: string; title: string; days: number; expiresAt: number }

/** the card: who shares what, that anyone with the link can open it, until when, and where to revoke it */
export function askShareText(lang: ShareLang, o: AskShare): string {
  if (lang === 'ar') {
    return [
      `يريد ${iso(o.bot)} مشاركة الصفحة «${iso(o.title)}» برابط.`,
      '',
      `يستطيع أي شخص لديه الرابط فتح هذه الصفحة في المتصفح، دون لبيب ودون تسجيل دخول، حتى ${dateText(lang, o.expiresAt)} (${daysText(lang, o.days)}). يمكنك إلغاء الرابط في أي وقت من الإعدادات › الصفحات المشتركة. تبقى الصفحة على كمبيوتر لبيب الخاص بك.`,
    ].join('\n');
  }
  return [
    `${iso(o.bot)} wants to share the page “${iso(o.title)}” as a link.`,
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
  ar: 'طلبات كثيرة. حاول مرة أخرى بعد دقيقة.',
};
