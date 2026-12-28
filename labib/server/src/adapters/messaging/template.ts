/**
 * How every email Labib sends looks (docs/design/emails): the mark over the edge of a card, as on the sign-in page, one
 * heading, short text, one button or a large code, and a quiet footer. An email is written once, as a `MailDoc`; both its
 * HTML and its plain text are made from it, so they can't say different things.
 *
 * Mail programs aren't browsers: tables and inline styles hold everything up, and the <style> blocks only add to it (dark
 * colours, less padding on a phone) where they are read. No script, no web font, no picture but the mark, which the
 * website serves (labib/packages/brand/scripts/make-email-mark.py), and nothing that tells us who opened or clicked.
 */
import { LABIB_TOKENS, SITE } from '@labib/brand';

export type MailLang = 'ar' | 'en';
export type MailBlock =
  | { p: string }
  /** small and quiet: what to do if it wasn't you */
  | { note: string }
  | { list: string[] }
  /** a heading inside a part */
  | { sub: string }
  /** the button; `href` is an address of ours */
  | { link: { label: string; href: string } }
  /** an alert's state, over the heading it is about */
  | { state: { label: string; title: string; good: boolean } };
export interface MailPart { lang: MailLang; heading: string; blocks: MailBlock[] }
export interface MailDoc {
  /** one language, or both with the first on top */
  parts: MailPart[];
  /** what the list of emails shows after the subject */
  preview: string;
  /** why the person got it, in each language it is in */
  why: Partial<Record<MailLang, string>>;
  /** a one-time code: shown once, large, under the headings */
  code?: string;
}
export interface MailLook { /** the website, which serves the mark */ site?: string; support?: string }

/** Gmail cuts an email off at 102 KB; ours are 10 to 15, and only a digest of many alerts could come near */
export const MAX_HTML_BYTES = 95_000;

const FSI = '\u2068';
const PDI = '\u2069';
const ZWSP = '\u200b';

/**
 * A name somebody chose (a team's), as it may stand in an email to a stranger: one line, no longer than a name, nothing
 * that reorders the text around it, no quotation mark that would end the ones around it and go on in our voice, and
 * nothing a mail app turns into a link: a zero-width space breaks "evil.com", "https://…" and a phone number without
 * changing how they look.
 */
export function mailName(name: string): string {
  const one = name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').replace(/[«»“”„‟‹›"]/g, '\'').trim();
  const cut = Array.from(one).slice(0, 60).join('').replace(/([.:@．。｡：＠])(?=\S)/g, `$1${ZWSP}`);
  return (cut.match(/\p{Nd}/gu)?.length ?? 0) >= 7 ? cut.replace(/(\p{Nd})(?=\p{Nd})/gu, `$1${ZWSP}`) : cut;
}
/** an email address as a name for its person. Its first part may be nearly anything ("evil.com/pay"@…): an unusual one is treated as a name */
export const mailAddress = (a: string): string => (/^[\w.+'-]{1,64}@[\w.-]{1,190}$/.test(a) ? a : mailName(a));
/** `mailName`, kept apart from the direction of the text it stands in; only this makes these marks (a name can't hold them) */
export const named = (name: string): string => `${FSI}${mailName(name)}${PDI}`;
export const namedAddress = (a: string): string => `${FSI}${mailAddress(a)}${PDI}`;

/**
 * SNDR fills `{{ … }}` in a subject and a body (https://sndr.sh/docs/api/emails/send-email.md), and `{{unsubscribe_url}}`
 * even when asked for nothing: a team called that would put a link into its invites.
 */
const inert = (s: string): string => s.replace(/\{(?=\{)/g, `{${ZWSP}`);
const bare = (s: string): string => s.replace(/[\u2068\u2069]/g, '');
/** a subject is one line of text */
export const subjectLine = (s: string): string => inert(bare(s).replace(/[\r\n]+/g, ' '));

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** text into HTML: escaped, then the names set apart */
const html = (s: string): string => inert(esc(s)).replace(/\u2068([^\u2068\u2069]*)\u2069/g, '<span dir="auto">$1</span>');

/** a day, as an email writes it: in Riyadh, with Western digits */
export const mailDate = (at: number, l: MailLang): string =>
  new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' }).format(at);

const L = LABIB_TOKENS.light;
const D = LABIB_TOKENS.dark;
/** the hard shadow under a button, as on the pages (webVars' `--block`): the charcoal's own would melt into it */
const BLOCK = '#a4a8ae';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,Arial,sans-serif";

/** what a class is in the dark, where the program lets an email say it (Apple Mail, Outlook's apps). Gmail makes its own dark colours */
const DARK: Record<string, string> = {
  page: `background-color:${D.surface}`, card: `background-color:${D.surfaceRaised};border-color:${D.line}`, well: `background-color:${D.surfaceSunken}`,
  ink: `color:${D.ink}`, muted: `color:${D.inkMuted}`, rule: `border-color:${D.line}`,
  btn: `background-color:${D.moss};box-shadow:4px 4px 0 ${D.shadowInk}`, on: `color:${D.onMoss}`,
  good: `background-color:${D.successSoft};color:${D.success}`, bad: `background-color:${D.dangerSoft};color:${D.danger}`,
};
const rules = (before = ''): string => Object.entries(DARK).map(([k, v]) => `${before}.${k}{${v.replace(/;|$/g, '!important$&')}}`).join('');

const HEAD = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">`
  + `<!--[if mso]><xml><o:OfficeDocumentSettings xmlns:o="urn:schemas-microsoft-com:office:office"><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><style>td,p,h1,h2,a,span,li{font-family:'Segoe UI',Tahoma,Arial,sans-serif!important}</style><![endif]-->`
  + `<style>@media only screen and (max-width:480px){.pad{padding:24px 20px 14px!important}.wide{width:100%!important}}</style>`
  + `<style>a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}</style>`
  + `<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${rules()}}</style>`
  + `<style>${rules('[data-ogsc] ')}</style>`;

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const BRAND = { ar: 'لبيب', en: 'Labib' } as const;
const FOOT = {
  ar: { what: 'لبيب فريق من وكلاء الذكاء الاصطناعي يعمل لك.', help: 'للمساعدة:' },
  en: { what: 'Labib is a team of AI agents that works for you.', help: 'Help:' },
} as const;
/** direction and side, said in every way some program needs */
const side = (l: MailLang): string => (l === 'ar' ? 'lang="ar" dir="rtl" align="right"' : 'lang="en" dir="ltr" align="left"');
const sideCss = (l: MailLang): string => (l === 'ar' ? 'direction:rtl;text-align:right' : 'direction:ltr;text-align:left');

function headingHtml(text: string, tag: 'h1' | 'h2', size: number): string {
  return `<${tag} class="ink" style="margin:0 0 12px;font-size:${size}px;line-height:1.35;font-weight:700;text-wrap:balance;color:${L.ink}">${html(text)}</${tag}>`;
}
/** `top`: it opens the card */
function blockHtml(b: MailBlock, top = false): string {
  if ('p' in b) return `<p class="ink" style="margin:0 0 14px;color:${L.ink}">${html(b.p)}</p>`;
  if ('note' in b) return `<p class="muted" style="margin:0 0 10px;font-size:15px;line-height:1.6;color:${L.inkMuted}">${html(b.note)}</p>`;
  if ('list' in b) return `<ul class="ink" style="margin:0 0 14px;padding:0 20px;color:${L.ink}">${b.list.map((i) => `<li>${html(i)}</li>`).join('')}</ul>`;
  if ('sub' in b) return `<h2 class="ink" style="margin:18px 0 4px;font-size:17px;line-height:1.4;font-weight:700;color:${L.ink}">${html(b.sub)}</h2>`;
  if ('state' in b) {
    const { label, title, good } = b.state;
    return `<p style="margin:${top ? 0 : 24}px 0 8px;font-size:14px;line-height:1.5"><span class="${good ? 'good' : 'bad'}" style="padding:3px 10px;border-radius:99px;font-weight:700;background-color:${good ? L.successSoft : L.dangerSoft};color:${good ? L.success : L.danger}">${html(label)}</span></p>${headingHtml(title, top ? 'h1' : 'h2', top ? 23 : 20)}`;
  }
  if (!/^https?:\/\/[^\s"'<>\\]+$/.test(b.link.href)) throw new Error('an email’s button goes to no web address');
  return `<table ${TABLE} class="wide" style="margin:8px 0 22px;border-collapse:separate"><tr><td class="btn" align="center" bgcolor="${L.moss}" style="border-radius:8px;background-color:${L.moss};box-shadow:4px 4px 0 ${BLOCK};mso-padding-alt:14px 28px">`
    + `<a class="on" href="${esc(b.link.href)}" target="_blank" style="display:block;padding:14px 28px;font-size:16px;line-height:1.35;font-weight:700;color:${L.onMoss};text-decoration:none;mso-padding-alt:0">${html(b.link.label)}</a></td></tr></table>`;
}
const codeHtml = (code: string): string =>
  `<table ${TABLE} width="100%" style="margin:8px 0 22px;border-collapse:separate"><tr><td class="well" dir="ltr" align="center" bgcolor="${L.surfaceSunken}" style="padding:16px 8px 16px 14px;border-radius:8px;background-color:${L.surfaceSunken};direction:ltr;text-align:center">`
  + `<span class="ink" style="font-size:40px;line-height:1.2;font-weight:700;letter-spacing:6px;color:${L.ink};-webkit-user-select:all;user-select:all">${html(code)}</span></td></tr></table>`;

const blocksHtml = (p: MailPart): string => p.blocks.map((b, i) => blockHtml(b, !i && !p.heading)).join('');

/** one language's piece of the card */
const pieceHtml = (l: MailLang, inner: string, ruled = false): string =>
  `<div ${side(l)} ${ruled ? `class="rule" style="margin-top:22px;padding-top:22px;border-top:1px solid ${L.line};` : 'style="'}${sideCss(l)}">${inner}</div>`;

export function mailHtml(doc: MailDoc, subject: string, look: MailLook = {}): string {
  const site = (look.site ?? SITE.web).replace(/\/+$/, '');
  const support = look.support ?? SITE.support;
  const first = doc.parts[0]!.lang;
  const heads = (p: MailPart, i: number) => (p.heading ? headingHtml(p.heading, i ? 'h2' : 'h1', i ? 20 : 26) : '');
  const card = doc.code
    // both headings, the code, then what each language says of it
    ? doc.parts.map((p, i) => pieceHtml(p.lang, heads(p, i))).join('') + codeHtml(doc.code) + doc.parts.map((p, i) => pieceHtml(p.lang, blocksHtml(p), i > 0)).join('')
    : doc.parts.map((p, i) => pieceHtml(p.lang, heads(p, i) + blocksHtml(p), i > 0)).join('');
  const foot = doc.parts.map((p, i) => {
    const f = FOOT[p.lang];
    return `<div ${side(p.lang)} style="${i ? 'margin-top:14px;' : ''}${sideCss(p.lang)}">${html(doc.why[p.lang] ?? '')}<br>${f.what} ${f.help} <a class="muted" href="mailto:${esc(support)}" dir="ltr" style="color:${L.inkMuted};text-decoration:underline">${esc(support)}</a></div>`;
  }).join('');
  const name = doc.parts.map((p) => BRAND[p.lang]).join(' · ');
  return `<!doctype html><html lang="${first}" dir="${first === 'ar' ? 'rtl' : 'ltr'}"><head>${HEAD}<title>${html(subject)}</title></head>`
    + `<body class="page" style="margin:0;padding:0;background-color:${L.surface};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">`
    // (the invisible run after it keeps the first words of the email out of the list)
    + `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${L.surface};mso-hide:all">${html(doc.preview)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>`
    + `<table ${TABLE} width="100%" class="page" bgcolor="${L.surface}" style="background-color:${L.surface}"><tr><td align="center" style="padding:24px 16px 32px">`
    + `<!--[if mso]><table ${TABLE} width="560"><tr><td><![endif]-->`
    + `<table ${TABLE} width="100%" style="max-width:560px;border-collapse:separate;font-family:${FONT};font-size:17px;line-height:1.65;word-break:break-word;overflow-wrap:anywhere">`
    + `<tr><td class="ink" align="center" style="font-size:20px;line-height:1.3;font-weight:700;color:${L.ink}"><img src="${esc(site)}/brand/email-mark.png" width="96" height="70" alt="${name}" style="display:block;margin:0 auto;width:96px;height:70px;border:0"></td></tr>`
    + `<tr><td class="card pad" bgcolor="${L.surfaceRaised}" style="padding:32px 32px 20px;border:1px solid ${L.line};border-radius:14px;background-color:${L.surfaceRaised}">${card}</td></tr>`
    + `<tr><td class="muted" style="padding:22px 8px 0;font-size:14px;line-height:1.6;color:${L.inkMuted}">${foot}</td></tr>`
    + `</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
}

const blockText = (b: MailBlock): string => {
  if ('p' in b) return b.p;
  if ('note' in b) return b.note;
  if ('list' in b) return b.list.map((i) => `- ${i}`).join('\n');
  if ('sub' in b) return `${b.sub}:`;
  if ('state' in b) return `${b.state.label}: ${b.state.title}`;
  return `${b.link.label}:\n${b.link.href}`;
};
/** what the email says, without its footer */
export function bodyText(doc: MailDoc): string {
  return bare(doc.parts.map((p) => [doc.code ? `${p.heading}: ${doc.code}` : p.heading, ...p.blocks.map(blockText)].filter(Boolean).join('\n\n')).join('\n\n---\n\n'));
}
const footText = (doc: MailDoc, look: MailLook): string => doc.parts.map((p) => `${doc.why[p.lang] ?? ''}\n${FOOT[p.lang].what} ${FOOT[p.lang].help} ${look.support ?? SITE.support}`.trim()).join('\n\n');

/** both forms of an email. `text`: the body, where it was written as text (an alert's) and says more than the document */
export function mailBodies(doc: MailDoc, subject: string, look: MailLook = {}, text = bodyText(doc)): { text: string; html: string } {
  let page = mailHtml(doc, subject, look);
  if (Buffer.byteLength(page) > MAX_HTML_BYTES) page = mailHtml(shorter(doc), subject, look);
  return { text: inert(`${text.trimEnd()}\n\n-- \n${footText(doc, look)}\n`), html: page };
}
/** as much of the last part as Gmail shows whole */
function shorter(doc: MailDoc): MailDoc {
  const last = doc.parts.at(-1)!;
  let left = MAX_HTML_BYTES - 20_000;
  const blocks = last.blocks.filter((b) => (left -= Buffer.byteLength(blockHtml(b))) > 0);
  return { ...doc, parts: [...doc.parts.slice(0, -1), { ...last, blocks: [...blocks, { note: 'There is more than an email can show. The rest is in the plain-text version of this email and in the backend’s log (lines with ALERT).' }] }] };
}

/** text written as text: paragraphs, "- " lists, and "Title:" before either */
function textBlocks(text: string): MailBlock[] {
  return text.split(/\n{2,}/).flatMap((para): MailBlock[] => {
    const lines = para.split('\n').filter((l) => l.trim());
    const out: MailBlock[] = [];
    if (lines.length > 1 && /^[^-].{0,60}:$/.test(lines[0]!)) out.push({ sub: lines.shift()!.slice(0, -1) });
    const items = lines.filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
    const rest = lines.filter((l) => !l.startsWith('- '));
    if (rest.length) out.push({ p: rest.join(' ') });
    if (items.length) out.push({ list: items });
    return out;
  });
}
/** an email that came as text alone */
export const textDoc = (subject: string, text: string, lang: MailLang): MailDoc => ({ parts: [{ lang, heading: subject, blocks: textBlocks(text) }], preview: '', why: {} });

/** between the alerts of a digest */
export const ALERT_BREAK = '\n----\n\n';
/** an alert (services/alerts.ts), made from its text: what is waiting in the database to be sent is text */
export function alertDoc(subject: string, text: string): MailDoc {
  const one = (s: string, t: string): MailBlock[] => {
    const m = /^\[Labib\] ([^:]+): (.+)$/s.exec(s);
    if (!m) return [{ sub: s }, ...textBlocks(t)];
    // (the text begins with the title again: said once here)
    const rest = t.split(/\n{2,}/);
    if (rest[0]!.includes(m[2]!.slice(0, 40))) rest.shift();
    return [{ state: { label: m[1]!, title: m[2]!, good: m[1] === 'Over' } }, ...textBlocks(rest.join('\n\n'))];
  };
  const pieces = text.split(ALERT_BREAK);
  const intro = pieces.length > 1 || !/^\[Labib\] [^:]+: /.test(subject) ? /^(.*?)\n\n(?=\[Labib\] )/s.exec(pieces[0]!) : null;
  const many = intro ? [pieces[0]!.slice(intro[0].length), ...pieces.slice(1)] : null;
  const blocks = many
    ? [{ p: intro![1]! }, ...many.flatMap((m) => one(m.split('\n')[0]!, m.split('\n').slice(1).join('\n')))]
    : one(subject, text);
  const firstList = blocks.find((b) => 'list' in b) as { list: string[] } | undefined;
  return {
    parts: [{ lang: 'en', heading: many ? subject.replace(/^\[Labib\] /, '') : '', blocks }],
    preview: firstList?.list[0]?.slice(0, 120) ?? '',
    why: { en: 'You got this because your address is on Labib’s list for alerts (the backend’s setting ALERT_EMAILS, or ALERT_ACCOUNTS).' },
  };
}
