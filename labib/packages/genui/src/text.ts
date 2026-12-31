/**
 * A card in words (markdown): what a place that doesn't draw cards shows instead (a phone on an older version,
 * Telegram, another bot reading the chat), and what `read_component` tells the bot it holds now.
 */
import { surfaceText, type A2uiComponent } from './a2ui';
import { invoiceTotals } from './money';
import { CARD_WORDS, type CardLang } from './words';
import type { AppProps, CardsProps, ChartProps, InvoiceProps, MatchProps, ScreensProps, StatsProps, TableProps, TasksProps, TimelineProps } from './schema';

const cell = (v: unknown) => (v === null || v === undefined ? '' : String(v)).replace(/\|/g, '\\|').replace(/\n/g, ' ');

function head(p: { title?: string; subtitle?: string }): string[] {
  return [...(p.title ? [`**${p.title}**`] : []), ...(p.subtitle ? [p.subtitle] : [])];
}

function buttons(acts: unknown): string {
  return Array.isArray(acts) && acts.length ? (acts as { label: string }[]).map((a) => `[${a.label}]`).join(' ') : '';
}

export function componentText(kind: string, props: Record<string, unknown>, o: { status?: string; message?: string; title?: string; lang?: CardLang } = {}): string {
  const w = CARD_WORDS[o.lang ?? 'en'];
  const title = o.title ?? (typeof props.title === 'string' ? props.title : undefined);
  if (o.status === 'loading') return `${title ? `**${title}**\n` : ''}⏳ ${o.message || w.loading}`;
  if (o.status === 'error') return `${title ? `**${title}**\n` : ''}⚠️ ${o.message || w.failed}`;
  const out: string[] = [];
  switch (kind) {
    case 'tasks': {
      const p = props as TasksProps;
      out.push(...head(p));
      for (const it of p.items) out.push(`- [${it.done ? 'x' : ' '}] ${it.text}${it.due ? ` (${it.due})` : ''}${it.note ? ` — ${it.note}` : ''}`);
      if (!p.items.length) out.push(`_${w.empty}_`);
      break;
    }
    case 'table': {
      const p = props as TableProps;
      out.push(...head(p));
      out.push(`| ${p.columns.map((c) => cell(c.label)).join(' | ')} |`, `| ${p.columns.map((c) => (c.align === 'end' ? '---:' : c.align === 'center' ? ':---:' : '---')).join(' | ')} |`);
      for (const [i, r] of p.rows.entries()) out.push(`| ${p.columns.map((c, k) => `${k === 0 && p.highlight?.includes(i) ? '★ ' : ''}${cell(r[c.key])}`).join(' | ')} |`);
      if (p.caption) out.push(`_${p.caption}_`);
      break;
    }
    case 'chart': {
      const p = props as ChartProps;
      out.push(...head(p));
      const unit = p.unit ? ` ${p.unit}` : '';
      if (p.series.length === 1) {
        const s = p.series[0]!;
        for (const [i, l] of p.labels.entries()) out.push(`- ${l}: ${s.values[i] ?? '—'}${s.values[i] === null ? '' : unit}`);
      } else {
        out.push(`| | ${p.series.map((s) => cell(s.name)).join(' | ')} |`, `| --- | ${p.series.map(() => '---:').join(' | ')} |`);
        for (const [i, l] of p.labels.entries()) out.push(`| ${cell(l)} | ${p.series.map((s) => (s.values[i] === null ? '—' : `${s.values[i]}${unit}`)).join(' | ')} |`);
      }
      break;
    }
    case 'stats': {
      const p = props as StatsProps;
      out.push(...head(p));
      for (const it of p.items) out.push(`- **${it.label}:** ${it.value}${it.unit ? ` ${it.unit}` : ''}${it.change ? ` (${it.change})` : ''}${it.note ? ` — ${it.note}` : ''}`);
      break;
    }
    case 'cards': {
      const p = props as CardsProps;
      out.push(...head(p));
      for (const it of p.items) {
        out.push(`- **${it.title}**${it.badge ? ` · ${it.badge}` : ''}${it.price ? ` · ${it.price}` : ''}${it.subtitle ? `\n  ${it.subtitle}` : ''}`);
        if (it.description) out.push(`  ${it.description}`);
        if (it.fields?.length) out.push(`  ${it.fields.map((f) => `${f.label}: ${f.value}`).join(' · ')}`);
        const from = [it.source && `${w.source}: ${it.source}`, it.date, it.unconfirmed && `(${w.unconfirmed})`].filter(Boolean).join(' · ');
        if (from) out.push(`  ${from}`);
        if (it.url) out.push(`  ${it.url}`);
        const b = buttons(it.actions);
        if (b) out.push(`  ${b}`);
      }
      break;
    }
    case 'timeline': {
      const p = props as TimelineProps;
      out.push(...head(p));
      const mark = { done: '✓', current: '●', upcoming: '○', failed: '✗' } as const;
      for (const it of p.items) out.push(`- ${mark[it.status]} ${it.time ? `${it.time} — ` : ''}${it.title}${it.detail ? `: ${it.detail}` : ''}`);
      break;
    }
    case 'invoice': {
      const p = props as InvoiceProps;
      const t = invoiceTotals(p);
      const money = (n: number) => `${n.toFixed(2)} ${p.currency}`;
      out.push(...head(p));
      const meta = [p.number && w.number(p.number), p.date, p.due && w.due(p.due), p.status].filter(Boolean).join(' · ');
      if (meta) out.push(meta);
      if (p.from) out.push(`${w.from}: ${p.from.name}${p.from.lines?.length ? `, ${p.from.lines.join(', ')}` : ''}`);
      if (p.to) out.push(`${w.to}: ${p.to.name}${p.to.lines?.length ? `, ${p.to.lines.join(', ')}` : ''}`);
      out.push(`| ${w.columns.join(' | ')} |`, '| --- | ---: | ---: | ---: |');
      for (const l of p.lines) out.push(`| ${cell(l.description)} | ${l.qty} | ${money(l.unitPrice)} | ${money(l.qty * l.unitPrice)} |`);
      out.push(`${w.subtotal}: ${money(t.subtotal)}`);
      if (t.discount) out.push(`${w.discount}: −${money(t.discount)}`);
      if (t.tax) out.push(`${w.tax(p.taxRate ?? 0)}: ${money(t.tax)}`);
      out.push(`**${w.total}: ${money(t.total)}**`);
      if (p.notes) out.push(`_${p.notes}_`);
      break;
    }
    case 'match': {
      const p = props as MatchProps;
      out.push(...head(p));
      const top = [p.competition, p.status === 'live' && p.minute ? `${w.match.live} ${p.minute}'` : w.match[p.status]].filter(Boolean).join(' · ');
      if (top) out.push(top);
      const played = p.home.score !== undefined && p.away.score !== undefined;
      out.push(played ? `**${p.home.name} ${p.home.score} – ${p.away.score} ${p.away.name}**` : `**${p.home.name} – ${p.away.name}**`);
      for (const side of [p.home, p.away]) {
        if (side.scorers?.length) out.push(`- ${side.name}: ${side.scorers.map((g) => `${g.name}${g.minute ? ` ${g.minute}'` : ''}${g.note ? ` (${g.note})` : ''}`).join(', ')}`);
      }
      if (p.note) out.push(p.note);
      const when = [p.date, p.venue].filter(Boolean).join(' · ');
      if (when) out.push(when);
      const from = [p.source && `${w.source}: ${p.source}`, p.unconfirmed && `(${w.unconfirmed})`].filter(Boolean).join(' ');
      if (from) out.push(from);
      if (p.url) out.push(p.url);
      break;
    }
    case 'app': {
      const p = props as AppProps;
      out.push(`**${p.name}**`, w.app.made);
      if (p.approval) out.push(w.app.approval);
      out.push(p.url);
      break;
    }
    case 'screens': {
      const p = props as ScreensProps;
      out.push(...head(p));
      for (const [i, it] of p.items.entries()) out.push(`${i + 1}. **${it.title}**: ${it.why}`);
      out.push(w.screens);
      break;
    }
    case 'ui': {
      out.push(...head(props as { title?: string; subtitle?: string }));
      const comps = Array.isArray(props.components) ? (props.components as A2uiComponent[]) : [];
      out.push(surfaceText({ components: comps, dataModel: props.dataModel }));
      break;
    }
    default:
      out.push(...head(props as { title?: string }));
  }
  const b = buttons(props.actions);
  if (b) out.push(b);
  return out.filter((l) => l !== '').join('\n').slice(0, 8000);
}
