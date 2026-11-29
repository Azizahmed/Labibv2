/**
 * What the user reads of WebMCP, in English and Arabic: the card that asks to allow a site, and the browser window's
 * title. They are written in the main process (the card's text travels to every client as it is), so the language is
 * the computer's (`CoreDeps.systemLanguage`), as the Office manager's cards. A name, an address or a page's title in
 * an Arabic sentence is isolated (U+2068 … U+2069) so it keeps its own direction and doesn't reorder the words around
 * it. What the bot reads stays English, as all of AppuBot's tools.
 */

export type WebLang = 'en' | 'ar';

export const langOf = (tag: string | undefined): WebLang => (/^ar\b/i.test(tag ?? '') ? 'ar' : 'en');

/** keeps a name, address or title in its own direction inside the sentence */
export const iso = (s: string): string => `⁨${s}⁩`;

export const ALLOW: Record<WebLang, string> = { en: 'Allow', ar: 'اسمح' };
export const DONT_ALLOW: Record<WebLang, string> = { en: "Don't allow", ar: 'لا تسمح' };

/** whether a card's answer is "Allow", in either language (a phone or Telegram may answer in its own) */
export const isAllow = (answer: string | null | undefined): boolean => {
  const a = (answer ?? '').trim().toLowerCase();
  return a === ALLOW.en.toLowerCase() || a === ALLOW.ar;
};

export interface AskSite { bot: string; site: string; tool: string; title: string }

export function askSiteText(lang: WebLang, o: AskSite): string {
  const host = (() => { try { return new URL(o.site).host; } catch { return o.site; } })();
  if (lang === 'ar') {
    return [
      `هل تسمح لـ${iso(o.bot)} باستخدام الأدوات التي يقدّمها ${iso(host)} في هذه المحادثة؟`,
      '',
      `يريد تشغيل الأداة ${iso(o.tool)} في صفحة ${iso(o.title || host)}. أداة الصفحة تعمل في الموقع نيابةً عنك وبحسابك، كأنك فعلت ذلك بنفسك.`,
      `لا يرى ${iso(o.bot)} إلا ما تجيب به الأداة، ولا يرى ملفات تعريف الارتباط ولا كلمات المرور ولا ما يحفظه الموقع في متصفحك.`,
    ].join('\n');
  }
  return [
    `Allow ${o.bot} to use the tools ${host} offers, in this chat?`,
    '',
    `It wants to run “${o.tool}” on “${o.title || host}”. A page's tool acts on the site for you, signed in as you, as if you did it there.`,
    `${o.bot} sees only what the tool answers, never your cookies, passwords or what the site keeps in your browser.`,
  ].join('\n');
}

/** the window's title: the page's, then which bot opened it */
export function windowTitle(lang: WebLang, page: string, bot: string | undefined): string {
  const brand = lang === 'ar' ? 'لبيب' : 'Labib';
  const who = bot ? `${lang === 'ar' ? iso(bot) : bot} · ${brand}` : brand;
  return page ? `${lang === 'ar' ? iso(page) : page} — ${who}` : who;
}

/** the window's title while a tool of the page waits for the user */
export function needsYouTitle(lang: WebLang, title: string): string {
  return lang === 'ar' ? `يحتاجك: ${title}` : `Needs you: ${title}`;
}
