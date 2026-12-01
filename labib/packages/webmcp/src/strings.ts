/**
 * What the user reads of WebMCP, in English and Arabic: the cards that ask to allow a site (for its tools, or for the
 * page tools' clicks and typing), and the browser window's title. They are written in the main process (the card's
 * text travels to every client as it is), so the language is the computer's (`CoreDeps.systemLanguage`), as the
 * Office manager's cards. A name, an address or a page's title in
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
      `وإذا سمحت، يستطيع ${iso(o.bot)} أيضًا أن ينقر ويكتب في صفحات ${iso(host)} في هذه المحادثة.`,
    ].join('\n');
  }
  return [
    `Allow ${o.bot} to use the tools ${host} offers, in this chat?`,
    '',
    `It wants to run “${o.tool}” on “${o.title || host}”. A page's tool acts on the site for you, signed in as you, as if you did it there.`,
    `${o.bot} sees only what the tool answers, never your cookies, passwords or what the site keeps in your browser.`,
    `Allowing also lets ${o.bot} click and type on ${host}'s pages in this chat.`,
  ].join('\n');
}

/** what a page action is about to do, for the card */
export type PageAct = 'click' | 'type' | 'scroll';
export interface AskAct { bot: string; site: string; title: string; act: PageAct; target: string }

/**
 * The card before a bot's first click, typing or scroll on a site in a chat (`web_click`, `web_type`, `web_scroll`).
 * Its "Allow" is the same as web_call's: the site in this chat, for its tools and its pages.
 */
export function askActText(lang: WebLang, o: AskAct): string {
  const host = (() => { try { return new URL(o.site).host; } catch { return o.site; } })();
  const page = o.title || host;
  if (lang === 'ar') {
    const what = o.act === 'click'
      ? `يريد أن ينقر على ${iso(o.target)} في صفحة ${iso(page)}.`
      : o.act === 'type'
        ? `يريد أن يكتب في ${iso(o.target)} في صفحة ${iso(page)}.`
        : `يريد أن يمرّر صفحة ${iso(page)}.`;
    return [
      `هل تسمح لـ${iso(o.bot)} بالعمل في صفحات ${iso(host)} في هذه المحادثة؟`,
      '',
      `${what} ينقر ويكتب هناك نيابةً عنك وبحسابك، كأنك فعلت ذلك بنفسك، وقد يستخدم الأدوات التي يقدّمها الموقع أيضًا.`,
      `تراه يعمل في تبويب «المتصفح» في لوحة ${iso(o.bot)}، وتستطيع أن تتولّى الأمر متى شئت.`,
      'لا يكتب أبدًا كلمات المرور ولا بيانات البطاقات ولا رموز التحقق المؤقتة: هذه تكتبها أنت بنفسك.',
    ].join('\n');
  }
  const what = o.act === 'click'
    ? `It wants to click “${o.target}” on “${page}”.`
    : o.act === 'type'
      ? `It wants to type into “${o.target}” on “${page}”.`
      : `It wants to scroll “${page}”.`;
  return [
    `Allow ${o.bot} to work on ${host}'s pages, in this chat?`,
    '',
    `${what} It clicks and types there for you, signed in as you, as if you did it there, and may also use the tools the site offers.`,
    `You can watch it in the Browser tab of ${o.bot}'s panel and take over at any time.`,
    'It never types passwords, card details or one-time codes: those stay for you to type.',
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
