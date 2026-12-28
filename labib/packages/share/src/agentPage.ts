/**
 * A shared agent's page (the share link of kind `agent`, `bots.share.link`): what someone with the link sees in a browser,
 * in their own language (the browser's Accept-Language, Arabic or English, else the language it was shared in). The
 * agent's face, name, the short description under it and its skills by name, an "Add to Labib" button that opens the
 * app (`labib://agent/add?link=…`, on the computer and the phone) and the file itself for someone who opens it
 * elsewhere (`?get=package`). Its instructions are not on the page: the app shows them, with every skill's text, before
 * anything is added.
 *
 * Labib writes this page itself (no bot's HTML in it), so its policy is stricter than a shared page's: no script at
 * all, nothing fetched, its pictures inline. It isn't sandboxed, so its own two links work (a download, and the app's
 * `labib://` link, which a sandboxed document may not open).
 */
import { LABIB_TOKENS, LOGO_COLORS_DARK, markSvg } from '@labib/brand';
import { avatarForBot, styleSvg } from '@labib/avatar/core';
import { AGENT_SHARE, agentDeepLink, type AgentSharePreview } from '@appubot/protocol';
import { PUBLIC_HEADERS, footerHtml, siteFor } from './document';
import { dateText, iso, type ShareLang } from './strings';

/** no script, nothing fetched, nobody frames it, it posts nothing */
export const AGENT_PAGE_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

export const AGENT_PAGE_HEADERS: Readonly<Record<string, string>> = { ...PUBLIC_HEADERS, 'content-security-policy': AGENT_PAGE_CSP };

/** the package's download (the link's `?get=package`): a file to save, never a page */
export function agentPackageHeaders(slug: string, bytes: number): Record<string, string> {
  const name = `${(slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'agent').slice(0, 60)}${AGENT_SHARE.ext}`;
  return {
    ...PUBLIC_HEADERS,
    'content-type': AGENT_SHARE.mime,
    'content-disposition': `attachment; filename="${name}"`,
    'content-security-policy': "default-src 'none'; sandbox",
    'content-length': String(bytes),
  };
}

/** what of the agent the link's page shows (kept with the link: the instructions and skill files stay in its package) */
export interface AgentCard {
  name: string;
  job: string;
  avatarStyle?: unknown;
  skills: { name: string; description: string }[];
}

export const agentCardOf = (p: AgentSharePreview): AgentCard => ({
  name: p.name, job: p.job, ...(p.avatarStyle ? { avatarStyle: p.avatarStyle } : {}),
  skills: p.skills.map((s) => ({ name: s.name, description: s.description.slice(0, 300) })),
});

/** the reader's language: the first of Arabic or English their browser asks for (by its q), else `fallback` */
export function readerLang(acceptLanguage: string | undefined, fallback: ShareLang): ShareLang {
  const tags = (acceptLanguage ?? '').split(',').map((part, i) => {
    const [tag, ...params] = part.trim().split(';');
    const q = Number(params.map((x) => x.trim()).find((x) => x.startsWith('q='))?.slice(2) ?? '1');
    return { tag: (tag ?? '').trim().toLowerCase(), q: Number.isFinite(q) ? q : 0, i };
  }).filter((x) => x.tag && x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { tag } of tags) {
    if (/^ar\b/.test(tag)) return 'ar';
    if (/^en\b/.test(tag)) return 'en';
  }
  return fallback;
}

/**
 * The permission picker's own name and description for Auto (@labib/ui appWords `labib.app.mode.auto` and
 * `labib.app.mode.desc.auto`; the phone's `level.auto`): a shared agent arrives on it, and the page says so in the
 * same words (apps/desktop agentShare.test.ts holds them equal)
 */
export const AUTO_MODE_WORDS = {
  en: { name: 'Auto', desc: 'Goes ahead with safe actions on its own and asks you about the rest.' },
  ar: { name: 'تلقائي', desc: 'يمضي في الخطوات الآمنة وحده، ويسألك عن الباقي.' },
} as const;

export const AGENT_PAGE_WORDS: Record<ShareLang, {
  title: (name: string) => string; skills: string; noSkills: string; add: string; download: string;
  how: string; get: string; safe: string; until: (date: string) => string; sharedAgent: string;
}> = {
  en: {
    title: (name) => `${name} · a Labib agent`,
    sharedAgent: 'A shared Labib agent',
    skills: 'Its skills',
    noSkills: 'It has no skills of its own yet: its instructions are all it brings.',
    add: 'Add to Labib',
    download: 'Download the file',
    how: 'Add to Labib opens Labib on this device. On a device without it, download the file and add it in Labib: Marketplace › Agents › Add a shared agent.',
    get: 'Don’t have Labib yet? Get it',
    safe: `Before anything is added, Labib shows you its instructions and skills in full. It arrives as a copy, on ${AUTO_MODE_WORDS.en.name}: ${AUTO_MODE_WORDS.en.desc} It uses your own sign-in, and its maker’s memory, chats, files and keys never come with it.`,
    until: (date) => `This link works until ${date}.`,
  },
  ar: {
    title: (name) => `${name} · وكيل من لبيب`,
    sharedAgent: 'وكيل مشترك من لبيب',
    skills: 'مهاراته',
    noSkills: 'ليست له مهارات خاصة بعد: تعليماته هي كل ما يأتي به.',
    add: 'إضافة إلى لبيب',
    download: 'تنزيل الملف',
    how: 'يفتح زر «إضافة إلى لبيب» تطبيق لبيب على هذا الجهاز. وعلى جهاز ليس فيه لبيب، نزّل الملف ثم أضفه من لبيب: المتجر › الوكلاء › إضافة وكيل مشترك.',
    get: 'تنزيل لبيب',
    safe: `قبل إضافة أي شيء يعرض عليك لبيب تعليماته ومهاراته كاملة. يصلك نسخة على «${AUTO_MODE_WORDS.ar.name}»: ${AUTO_MODE_WORDS.ar.desc} ويعمل بتسجيل دخولك أنت، ولا تأتي معه أبدا ذاكرة صاحبه ولا محادثاته ولا ملفاته ولا مفاتيحه.`,
    until: (date) => `يعمل هذا الرابط حتى ${date}.`,
  },
};

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** no direction marks or controls of the sharer's own inside the page's words */
const clean = (s: string): string => s.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();

const vars = (theme: 'light' | 'dark'): string => {
  const k = LABIB_TOKENS[theme];
  return `--fg:${k.ink};--muted:${k.inkMuted};--bg:${k.surface};--card:${k.surfaceRaised};--border:${k.line};--accent:${k.moss};--accent-fg:${k.onMoss};color-scheme:${theme};`;
};
const STYLE = [
  ':root{--font:"IBM Plex Sans Arabic",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;}',
  `:root{${vars('light')}}`,
  // on the dark ground the mark turns over: its first shape is the tile, the two after it the eyes
  `@media (prefers-color-scheme:dark){:root{${vars('dark')}}.brand rect{fill:${LOGO_COLORS_DARK.tile};}.brand rect+rect{fill:${LOGO_COLORS_DARK.eyes};}}`,
  'html{background:var(--bg);}',
  'body{margin:0 auto;max-width:560px;padding:28px 16px;background:var(--bg);color:var(--fg);font:15px/1.6 var(--font);-webkit-font-smoothing:antialiased;}',
  '.brand{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:13px;margin-block-end:20px;}',
  '.brand svg{width:22px;height:22px;}',
  '.card{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:24px 20px;}',
  '.who{display:flex;align-items:center;gap:16px;}',
  '.face{width:84px;height:84px;flex:none;}',
  '.face svg{width:84px;height:84px;}',
  'h1{font-size:22px;line-height:1.3;margin:0 0 4px;font-weight:600;}',
  '.job{margin:0;color:var(--muted);}',
  'h2{font-size:14px;font-weight:600;margin:22px 0 8px;color:var(--muted);}',
  'ul{list-style:none;margin:0;padding:0;display:grid;gap:8px;}',
  'li{border:1px solid var(--border);border-radius:10px;padding:9px 12px;}',
  'li b{display:block;font-weight:600;}',
  'li span{color:var(--muted);font-size:13px;}',
  '.actions{display:flex;flex-wrap:wrap;gap:10px;margin-block-start:22px;}',
  '.btn{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:0 18px;border-radius:10px;font-weight:600;text-decoration:none;border:1px solid var(--border);color:var(--fg);}',
  '.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-fg);}',
  'p.note{color:var(--muted);font-size:13px;margin:14px 0 0;}',
  'a{color:var(--accent);}',
].join('');

/** The agent's page, in the reader's language. `link`: the page's own address (what "Add to Labib" hands the app). */
export function agentDocument(card: AgentCard, o: { link: string; lang: ShareLang; expiresAt: number }): string {
  const w = AGENT_PAGE_WORDS[o.lang];
  const name = clean(card.name) || 'Agent';
  const job = clean(card.job);
  const face = styleSvg(avatarForBot({ id: name, name, avatarStyle: card.avatarStyle }), { id: 'agent', state: 'idle', framed: true });
  const skills = card.skills.length
    ? `<ul>${card.skills.map((s) => `<li><b><bdi>${esc(clean(s.name))}</bdi></b>${clean(s.description) ? `<span><bdi>${esc(clean(s.description))}</bdi></span>` : ''}</li>`).join('')}</ul>`
    : `<p class="note">${esc(w.noSkills)}</p>`;
  return '<!doctype html>'
    + `<html lang="${o.lang}" dir="${o.lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + '<meta name="robots" content="noindex, nofollow, noarchive"><meta name="referrer" content="no-referrer">'
    + `<title>${esc(w.title(name))}</title><style>${STYLE}</style></head><body>`
    + `<div class="brand">${markSvg}<span>${esc(w.sharedAgent)}</span></div>`
    + '<main class="card">'
    + `<div class="who"><div class="face">${face}</div><div><h1><bdi>${esc(name)}</bdi></h1>${job ? `<p class="job"><bdi>${esc(job)}</bdi></p>` : ''}</div></div>`
    + `<h2>${esc(w.skills)}</h2>${skills}`
    + `<div class="actions"><a class="btn primary" href="${esc(agentDeepLink(o.link))}">${esc(w.add)}</a><a class="btn" href="?get=package" download>${esc(w.download)}</a></div>`
    + `<p class="note">${esc(w.how)}</p>`
    + `<p class="note">${esc(w.safe)}</p>`
    + `<p class="note">${esc(w.until(iso(dateText(o.lang, o.expiresAt))))} <a href="${esc(siteFor(o.lang))}" target="_blank" rel="noopener noreferrer">${esc(w.get)}</a></p>`
    + '</main>'
    + footerHtml(o.lang)
    + '</body></html>';
}

