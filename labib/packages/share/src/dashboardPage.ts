/**
 * A shared dashboard as a visitor's browser gets it (`shares.createDashboard`, feedback 2026-12-29 #5): its name, when its
 * numbers last changed, and its cards, drawn by Labib on the computer each time the link is opened.
 *
 * Only what a card shows is on the page. Never who made it, the words the person asked for it with, the command or address
 * it is refreshed from, nor why a refresh failed. No script and nothing fetched: the charts are drawn as SVG
 * (`dashboardCharts.ts`), and the computer's own pictures are inside the page. What can't be shown that way (an interactive
 * card, a diagram, a video or a sound, a picture from another site: `inSharedDashboard`) has a line in its place.
 */
import { DashboardChartSchema, chartFromText, inSharedDashboard, type Dashboard, type DashboardBoard, type DashboardCard, type DashboardTone } from '@appubot/protocol';
import { AGENT_PAGE_CSP } from './agentPage';
import { BASE, PUBLIC_HEADERS, escapeHtml as esc, footerHtml } from './document';
import { chartSvg, num, withUnit, type Chart } from './dashboardCharts';
import { dateTimeText, type ShareLang } from './strings';

/** as strict as a shared agent's page: no script, pictures inside the page alone */
export const DASHBOARD_PAGE_HEADERS: Readonly<Record<string, string>> = { ...PUBLIC_HEADERS, 'content-security-policy': AGENT_PAGE_CSP };

/** the pictures one page may carry, together */
const PICTURES_BYTES_MAX = 8 * 1024 * 1024;
const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export const DASHBOARD_PAGE_WORDS: Record<ShareLang, { name: string; updated: (when: string) => string; empty: string; leftOut: string; done: string }> = {
  en: { name: 'Dashboard', updated: (when) => `Updated ${when}`, empty: 'This dashboard is empty for now.', leftOut: 'This card shows in Labib only.', done: 'done' },
  ar: { name: 'لوحة المعلومات', updated: (when) => `آخر تحديث: ${when}`, empty: 'هذه اللوحة فارغة حاليا.', leftOut: 'تظهر هذه البطاقة داخل لبيب فقط.', done: 'منجز' },
};

/** a board and its cards in their order; a card that names no board is on the first one */
export function boardOf(d: Dashboard, id: string): { board: DashboardBoard; cards: DashboardCard[] } | null {
  const boards = d.boards ?? [];
  const board = boards.find((b) => b.id === id);
  return board ? { board, cards: d.cards.filter((c) => (c.boardId ?? boards[0]!.id) === id) } : null;
}

export interface DashboardPageOptions {
  lang: ShareLang;
  /** a picture the computer keeps, by its file's id */
  picture: (fileId: string) => { mimeType: string; bytes: Buffer } | null;
}

const bdi = (s: string): string => `<bdi>${esc(s)}</bdi>`;
const tone = (t?: DashboardTone): string => (t ? ` data-tone="${t}"` : '');
const share = (v: number, min: number, max: number): number => (max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0);
const figure = (v: string | number, unit?: string): string => (typeof v === 'number' ? withUnit(v, unit) : unit ? `${v} ${unit}` : v);

/* ---------- a note's Markdown: the parts notes use, every character of it escaped first ---------- */

const linkTo = (url: string): string | null => (/^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(url) ? url : null);

function inline(text: string): string {
  const codes: string[] = [];
  // code first and set aside, so nothing inside it is read as Markdown
  let s = text.replace(/`([^`\n]+)`/g, (_m, c: string) => `\u0001${codes.push(`<code>${esc(c)}</code>`) - 1}\u0001`);
  const links: string[] = [];
  s = s.replace(/!?\[([^\]\n]*)\]\(([^)\s]+)[^)\n]*\)/g, (m, label: string, url: string) => {
    const to = linkTo(url);
    if (!to) return label || m;
    return `\u0002${links.push(`<a href="${esc(to)}" target="_blank" rel="noopener noreferrer">${esc(label.trim() || to)}</a>`) - 1}\u0002`;
  });
  return esc(s)
    .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, (_m, a?: string, b?: string) => `<strong>${a ?? b}</strong>`)
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
    .replace(/\u0002(\d+)\u0002/g, (_m, i: string) => links[Number(i)] ?? '')
    .replace(/\u0001(\d+)\u0001/g, (_m, i: string) => codes[Number(i)] ?? '');
}

const cellsOf = (line: string): string[] => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function noteHtml(text: string, lang: ShareLang): string {
  // the two marks `inline` sets code and links aside with can't come from the note itself
  const lines = text.replace(/[\u0001\u0002]/g, '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) out.push(`<p dir="auto">${para.map(inline).join('<br>')}</p>`); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^\s*```\s*([\w-]*)/.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]!)) code.push(lines[i]!);
      out.push(fenced(fence[1]!.toLowerCase(), code.join('\n'), lang));
      continue;
    }
    const head = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (head) { flush(); out.push(`<h3 dir="auto">${inline(head[2]!)}</h3>`); continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if (line.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      flush();
      const rows: string[][] = [];
      const cols = cellsOf(line);
      i++;
      while (lines[i + 1]?.includes('|')) rows.push(cellsOf(lines[++i]!));
      out.push(tableHtml(cols, rows, inline));
      continue;
    }
    const item = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const tag = item[1] ? 'ol' : 'ul';
      const items = [item[2]!];
      for (;;) {
        const next = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(lines[i + 1] ?? '');
        if (!next || !!next[1] !== !!item[1]) break;
        items.push(next[2]!);
        i++;
      }
      out.push(`<${tag}${item[1] && item[1] !== '1' ? ` start="${Number(item[1])}"` : ''}>${items.map((x) => {
        const box = /^\[([ xX])\]\s+(.*)$/.exec(x);
        return box ? `<li class="box" dir="auto">${box[1] === ' ' ? '☐' : '☑'} ${inline(box[2]!)}</li>` : `<li dir="auto">${inline(x)}</li>`;
      }).join('')}</${tag}>`);
      continue;
    }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      const said = [quote[1]!];
      while (/^\s*>/.test(lines[i + 1] ?? '')) said.push(lines[++i]!.replace(/^\s*>\s?/, ''));
      out.push(`<blockquote dir="auto">${said.map(inline).join('<br>')}</blockquote>`);
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    para.push(line);
  }
  flush();
  return out.join('');
}

function fenced(kind: string, code: string, lang: ShareLang): string {
  if (kind === 'mermaid') return leftOut(lang);
  if (kind === 'chart') {
    try {
      const r = DashboardChartSchema.safeParse(chartFromText(code));
      if (r.success) return chartHtml(r.data, r.data.type, 2, 2, lang);
    } catch { /* one that doesn't read stays code, as in the app */ }
  }
  return `<pre dir="ltr">${esc(code)}</pre>`;
}

const leftOut = (lang: ShareLang): string => `<p class="out">${esc(DASHBOARD_PAGE_WORDS[lang].leftOut)}</p>`;

/* ---------- the cards ---------- */

function tableHtml(columns: readonly string[], rows: readonly (readonly (string | number)[])[], text: (s: string) => string = esc): string {
  const numeric = columns.map((_, j) => rows.length > 0 && rows.every((r) => typeof r[j] === 'number' || r[j] === undefined));
  return `<div class="scroll"><table><thead><tr>${columns.map((c, j) => `<th dir="auto"${numeric[j] ? ' class="n"' : ''}>${text(c)}</th>`).join('')}</tr></thead><tbody>`
    + rows.map((r) => `<tr>${columns.map((_, j) => { const v = r[j]; return typeof v === 'number' ? `<td class="n">${esc(num(v))}</td>` : `<td dir="auto">${text(v ?? '')}</td>`; }).join('')}</tr>`).join('')
    + '</tbody></table></div>';
}

/** drawn twice, for a wide window and for a phone, so its words stay readable on both */
function chartHtml(data: Chart, title: string, w: number, h: number, lang: ShareLang): string {
  // a flow diagram's flows as they are: from, to, how much
  if (data.type === 'sankey') return tableHtml(['', '', ''], (data.links ?? []).map((l) => [l.source, l.target, withUnit(l.value, data.unit)]));
  const height = Math.max(150, h * 144 - 60);
  const wide = Math.max(230, w * 240 - 30);
  const legend = data.series.length > 1 && data.type !== 'pie' && data.type !== 'funnel'
    ? `<ul class="legend">${data.series.map((s, i) => `<li><i style="background:var(--s${(i % 8) + 1})"></i>${bdi(s.name)}</li>`).join('')}</ul>` : '';
  return `${legend}<div class="wide">${chartSvg(data, title, wide, height, lang)}</div><div class="narrow">${chartSvg(data, title, 320, Math.max(180, Math.min(height, 260)), lang)}</div>`;
}

function heatmapHtml(days: { date: string; value: number }[], unit: string | undefined, title: string): string {
  if (!days.length) return '';
  const DAY = 86_400_000;
  const by = new Map(days.map((d) => [Date.parse(d.date), d.value]));
  const times = [...by.keys()].sort((a, b) => a - b);
  const sunday = (t: number) => t - new Date(t).getUTCDay() * DAY;
  // a year of weeks at most, the newest
  const last = times.at(-1)!;
  const from = Math.max(sunday(times[0]!), sunday(last) - 52 * 7 * DAY);
  const max = Math.max(...by.values(), 0);
  const cells: string[] = [];
  for (let t = from; t <= last; t += DAY) {
    const week = Math.round((sunday(t) - from) / (7 * DAY));
    const v = by.get(t);
    const at = `x="${week * 13}" y="${new Date(t).getUTCDay() * 13}" width="11" height="11" rx="2.5"`;
    cells.push(v ? `<rect ${at} fill="var(--s1)" fill-opacity="${(0.25 + 0.75 * share(v, 0, max)).toFixed(2)}"><title>${esc(`${new Date(t).toISOString().slice(0, 10)}: ${withUnit(v, unit)}`)}</title></rect>` : `<rect ${at} fill="var(--track)"/>`);
  }
  const weeks = Math.round((sunday(last) - from) / (7 * DAY)) + 1;
  return `<div class="scroll"><svg class="heat" role="img" aria-label="${esc(title)}" viewBox="0 0 ${weeks * 13} 91" width="${weeks * 13}" height="91">${cells.join('')}</svg></div>`;
}

function gaugeHtml(d: { value: number; min?: number; max?: number; unit?: string; label?: string; tone?: DashboardTone }, title: string): string {
  const at = share(d.value, d.min ?? 0, d.max ?? 100);
  const arc = 'M 14 84 A 66 66 0 0 1 146 84';
  return `<svg class="gauge" role="img" aria-label="${esc(`${title}: ${withUnit(d.value, d.unit)}`)}" viewBox="0 0 160 98"${tone(d.tone)}>`
    + `<path d="${arc}" fill="none" stroke="var(--track)" stroke-width="12" stroke-linecap="round"/>`
    + (at > 0 ? `<path d="${arc}" fill="none" stroke="var(--tone,var(--s1))" stroke-width="12" stroke-linecap="round" pathLength="100" stroke-dasharray="${(at * 100).toFixed(1)} 200"/>` : '')
    + `<text x="80" y="80" text-anchor="middle" font-size="24" font-weight="600" fill="currentColor">${esc(withUnit(d.value, d.unit))}</text></svg>`
    + (d.label ? `<p class="under" dir="auto">${esc(d.label)}</p>` : '');
}

function bodyOf(c: DashboardCard, o: DashboardPageOptions, room: { pictures: number }): string {
  if (!inSharedDashboard(c)) return leftOut(o.lang);
  switch (c.kind) {
    case 'number': {
      const under = c.data.caption ?? c.data.change;
      return `<p class="big" dir="auto">${esc(figure(c.data.value, c.data.unit))}</p>${under ? `<p class="cap" dir="auto">${esc(under)}</p>` : ''}`;
    }
    case 'chart': return chartHtml(c.data, c.title, c.w, c.h, o.lang);
    case 'note': return `<div class="note">${noteHtml(c.data.text, o.lang)}</div>`;
    case 'table': return tableHtml(c.data.columns, c.data.rows);
    case 'list': return `<ul class="list">${c.data.items.map((it) => `<li${it.done ? ' class="done"' : ''}${tone(it.tone)}><i aria-hidden="true">${it.done ? '✓' : ''}</i>${it.done ? `<span class="sr">${esc(DASHBOARD_PAGE_WORDS[o.lang].done)}</span>` : ''}<span dir="auto">${esc(it.text)}</span>${it.meta ? `<small>${bdi(it.meta)}</small>` : ''}</li>`).join('')}</ul>`;
    case 'progress': return c.data.items.map((it) => `<div class="bar"${tone(it.tone)}><div><span dir="auto">${esc(it.label)}</span><small>${bdi(it.max === undefined ? `${num(it.value)}%` : `${num(it.value)} / ${num(it.max)}`)}</small></div><div class="track"><i style="width:${(share(it.value, 0, it.max ?? 100) * 100).toFixed(1)}%"></i></div></div>`).join('');
    case 'image': {
      const p = o.picture(c.data.url.slice('/files/'.length));
      if (!p || !PICTURE_TYPES.has(p.mimeType) || p.bytes.length > room.pictures) return leftOut(o.lang);
      room.pictures -= p.bytes.length;
      return `<img class="pic" alt="${esc(c.data.alt ?? c.title)}" src="data:${p.mimeType};base64,${p.bytes.toString('base64')}">`;
    }
    case 'code': return `${c.data.filename ? `<p class="cap" dir="ltr">${esc(c.data.filename)}</p>` : ''}<pre dir="ltr"${c.data.wrap ? ' class="wrap"' : ''}>${esc(c.data.code)}</pre>`;
    case 'kpis': return `<dl class="kpis">${c.data.items.map((it) => `<div><dt dir="auto">${esc(it.label)}</dt><dd>${bdi(figure(it.value, it.unit))}${it.change ? ` <small data-trend="${it.trend ?? 'flat'}">${bdi(it.change)}</small>` : ''}</dd></div>`).join('')}</dl>`;
    case 'gauge': return gaugeHtml(c.data, c.title);
    case 'heatmap': return heatmapHtml(c.data.days, c.data.unit, c.title);
    case 'timeline': return `<ol class="time">${c.data.items.map((it) => `<li${tone(it.tone)}><small>${bdi(it.time)}</small><b dir="auto">${esc(it.title)}</b>${it.detail ? `<span dir="auto">${esc(it.detail)}</span>` : ''}</li>`).join('')}</ol>`;
    case 'kanban': return `<div class="lanes">${c.data.columns.map((l) => `<section${tone(l.tone)}><h3><i></i>${bdi(l.name)} <small>${l.cards.length}</small></h3>${l.cards.map((x) => `<p${tone(x.tone)} dir="auto">${esc(x.text)}${x.meta ? `<small>${bdi(x.meta)}</small>` : ''}</p>`).join('')}</section>`).join('')}</div>`;
    default: return leftOut(o.lang);
  }
}

const STYLE = [
  ':root{--s1:#2f74c9;--s2:#c64d1d;--s3:#148a61;--s4:#6f62d6;--s5:#a86f00;--s6:#c4336b;--s7:#0f8aa6;--s8:#d03b3b;--ok:#148a61;--warn:#a86f00;--bad:#c62f2f;--info:#2f74c9;--track:rgba(28,28,28,.08);--card:#fff;--page:#f6f6f5;}',
  '@media (prefers-color-scheme:dark){:root{--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#9085e9;--s5:#c98500;--s6:#d55181;--s7:#2aa3bd;--s8:#e0524f;--ok:#4cb98a;--warn:#e0a83a;--bad:#f27d76;--info:#6aa8f0;--track:rgba(236,234,226,.1);--card:#30302e;--page:#262624;}}',
  'html,body{background:var(--page);}',
  'body{max-width:1160px;}',
  'header h1{margin:0;font-size:24px;}header p{margin:4px 0 0;color:var(--muted);font-size:13px;}',
  'main{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:minmax(132px,auto);grid-auto-flow:row dense;gap:12px;margin-block-start:20px;}',
  'article{min-width:0;padding:14px 16px;border-radius:16px;background:var(--card);border:1px solid var(--border);}',
  '.w2{grid-column:span 2}.w3{grid-column:span 3}.w4{grid-column:span 4}.h2{grid-row:span 2}.h3{grid-row:span 3}.h4{grid-row:span 4}',
  'article>h2{margin:0 0 10px;font-size:14px;overflow-wrap:anywhere;}',
  '.big{margin:0;font-size:28px;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;}',
  '.cap,.under{margin:4px 0 0;color:var(--muted);font-size:13px;}.under{text-align:center;}',
  '.out{margin:0;color:var(--muted);font-size:13px;}',
  'small{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums;}',
  '[data-tone=ok]{--tone:var(--ok)}[data-tone=warn]{--tone:var(--warn)}[data-tone=bad]{--tone:var(--bad)}[data-tone=info]{--tone:var(--info)}',
  '[data-trend=up]{color:var(--ok)}[data-trend=down]{color:var(--bad)}',
  '.scroll{overflow-x:auto;}.n{text-align:end;}th{white-space:nowrap;}td{overflow-wrap:anywhere;}table{font-size:14px;}',
  '.note{font-size:14px;overflow-wrap:anywhere;}.note h3{font-size:15px;margin-block:.6em .3em;}.note>:last-child{margin-bottom:0;}.note ul,.note ol{margin:0 0 .75em;padding-inline-start:1.4em;}.note .box{list-style:none;margin-inline-start:-1.2em;}.note a{color:var(--link);}',
  'blockquote{margin:0 0 .75em;padding-inline-start:12px;border-inline-start:3px solid var(--border);color:var(--muted);}hr{border:0;border-top:1px solid var(--border);}',
  'pre{margin:0;padding:10px 12px;border-radius:10px;background:var(--surface);overflow-x:auto;text-align:left;}pre.wrap{white-space:pre-wrap;overflow-wrap:anywhere;}',
  '.list,.time,.legend{list-style:none;margin:0;padding:0;}.list li{display:flex;align-items:center;gap:10px;padding:5px 0;font-size:14px;}.list li span{flex:1;min-width:0;overflow-wrap:anywhere;}',
  '.list i{flex:none;display:grid;place-items:center;width:10px;height:10px;border-radius:50%;background:var(--tone,var(--track));font:600 10px/1 var(--font);}.list .done i{background:none;color:var(--muted);}.list .done span{color:var(--muted);text-decoration:line-through;}',
  '.list .sr{flex:none;position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}',
  '.bar{margin-block-end:12px;font-size:14px;}.bar>div:first-child{display:flex;justify-content:space-between;gap:10px;}.track{margin-block-start:6px;height:7px;border-radius:9px;background:var(--track);overflow:hidden;}.track i{display:block;height:100%;border-radius:9px;background:var(--tone,var(--s1));}',
  '.pic{display:block;width:100%;height:auto;border-radius:10px;}',
  '.kpis{margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:14px;}dt{color:var(--muted);font-size:13px;}dd{margin:2px 0 0;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums;}',
  '.gauge{display:block;margin:0 auto;width:100%;max-width:220px;direction:ltr;}.heat{display:block;max-width:none;}',
  '.time li{display:grid;grid-template-columns:auto 1fr;gap:0 10px;padding:0 0 12px;padding-inline-start:16px;border-inline-start:2px solid var(--tone,var(--track));font-size:14px;}.time b{font-weight:600;}.time li>span{grid-column:1/-1;color:var(--muted);}',
  '.lanes{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;}.lanes section{padding:8px;border-radius:12px;background:var(--surface);}.lanes h3{display:flex;align-items:center;gap:6px;margin:0 0 8px;font-size:13px;}.lanes h3 i{width:8px;height:8px;border-radius:50%;background:var(--tone,var(--track));}.lanes p{margin:0 0 6px;padding:8px 10px;border-radius:9px;background:var(--card);border:1px solid var(--border);font-size:13px;overflow-wrap:anywhere;}.lanes p small{display:block;}',
  '.legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin-block-end:8px;font-size:12px;color:var(--muted);}.legend i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-inline-end:6px;}',
  '.wide svg,.narrow svg{display:block;width:100%;height:auto;direction:ltr;font-family:var(--font);}.narrow{display:none;}',
  '@media (max-width:760px){main{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:auto;}.w2,.w3,.w4{grid-column:1/-1;}.h2,.h3,.h4{grid-row:auto;}.wide{display:none;}.narrow{display:block;}}',
  '@media (min-width:761px) and (max-width:1000px){main{grid-template-columns:repeat(2,minmax(0,1fr));}.w3,.w4{grid-column:span 2;}}',
].join('');

export function dashboardDocument(board: DashboardBoard, cards: readonly DashboardCard[], o: DashboardPageOptions): string {
  const words = DASHBOARD_PAGE_WORDS[o.lang];
  // the first board is named by the core in English until the person names it
  const name = board.name === DASHBOARD_PAGE_WORDS.en.name ? words.name : board.name;
  const at = Math.max(0, ...cards.map((c) => Math.max(c.updatedAt, c.refreshedAt ?? 0)));
  const room = { pictures: PICTURES_BYTES_MAX };
  return `<!doctype html><html lang="${o.lang}" dir="${o.lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="robots" content="noindex, nofollow, noarchive"><meta name="referrer" content="no-referrer"><title>${esc(name)}</title><style>${BASE}${STYLE}</style></head><body>`
    + `<header><h1 dir="auto">${esc(name)}</h1>${at ? `<p>${esc(words.updated(dateTimeText(o.lang, at)))}</p>` : ''}</header>`
    + (cards.length ? `<main>${cards.map((c) => `<article class="w${c.w} h${c.h}"><h2 dir="auto">${esc(c.title)}</h2>${bodyOf(c, o, room)}</article>`).join('')}</main>` : `<p class="out" style="margin-block-start:24px">${esc(words.empty)}</p>`)
    + `${footerHtml(o.lang)}</body></html>`;
}
