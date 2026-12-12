/**
 * The legal pages, read at build time from docs/legal/*.md. Each file holds the Arabic text, a `---` line, then the
 * English text under a heading ending in "(English)" (docs/legal/README.md). The page in each language shows its own
 * part; links between the drafts (`refunds.md`) become links to the same language's page; the fields the owner still
 * has to fill (`[CR number]`…) are marked so they stand out.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Marked } from 'marked';
import { href, LEGAL_DOCS, type LegalDoc } from './site';
import type { Lang } from './strings';

/** the only gaps the pages may have: the owner's company details (review row #40) */
export const OWNER_FIELDS = [
  'الاسم النظامي للمنشأة', 'رقم السجل التجاري', 'الرقم الضريبي', 'العنوان الوطني',
  'legal entity name', 'CR number', 'VAT number', 'address',
] as const;

const DOCS = path.join(process.cwd(), '..', '..', 'docs', 'legal');

export function readSource(doc: LegalDoc): string {
  return readFileSync(path.join(DOCS, `${doc}.md`), 'utf8').replace(/\r\n/g, '\n');
}

/** the two halves of a legal file: the Arabic part and the English part, comments and the `---` divider removed */
export function splitLanguages(source: string): Record<Lang, string> {
  const text = source.replace(/<!--[\s\S]*?-->/g, '').trim();
  const m = /^-{3,}\s*\n+(?=# .*\(English\)\s*$)/m.exec(text);
  if (!m) throw new Error('a legal page needs an English part: "---" then "# … (English)"');
  const ar = text.slice(0, m.index).trim();
  const en = text.slice(m.index + m[0].length).trim().replace(/^# (.*?)\s*\(English\)\s*$/m, '# $1');
  return { ar, en };
}

/** the `[field]`s left for the owner to fill, in order */
export function ownerFields(markdown: string): string[] {
  return [...markdown.matchAll(/\[([^\]\n]+)\](?!\()/g)].map((m) => m[1]!);
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface LegalPage { title: string; html: string }

export function renderLegal(doc: LegalDoc, lang: Lang): LegalPage {
  const md = splitLanguages(readSource(doc))[lang];
  const title = /^# (.+)$/m.exec(md)?.[1]?.trim() ?? doc;
  const body = md
    .replace(/^# .+\n+/, '')
    // a link to another draft: the same language's page on the site
    .replace(/\]\(([a-z-]+)\.md\)/g, (all, name: string) => ((LEGAL_DOCS as readonly string[]).includes(name) ? `](${href(lang, `/legal/${name}/`)})` : all))
    // a field the owner still fills: marked, so it is easy to spot and to find
    .replace(/\[([^\]\n]+)\](?!\()/g, (_all, field: string) => `<mark class="todo">[${escape(field)}]</mark>`)
    // the support address becomes a link
    .replace(/(?<![\w@.:/])(support@labib\.bot)(?![\w])/g, '[$1](mailto:$1)');
  const marked = new Marked({ gfm: true });
  // one language per page, so the page's own direction holds; Latin names inside Arabic sit right by the bidi rules
  const html = (marked.parse(body, { async: false }) as string)
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>');
  return { title, html };
}
